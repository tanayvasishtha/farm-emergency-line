// Farm Emergency Line: zero-dependency Node server.
// Serves the built web app (web/dist), the language packs and hospital list, and keeps an anonymous case log
// (emergency type, district, time; never audio or text of what was said).

import http from "node:http";
import { readFile, appendFile, mkdir } from "node:fs/promises";
import { existsSync, statSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createVoice } from "./voice.js";
import { createListener } from "./listen.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = process.env.WEB_DIR || path.join(ROOT, "web", "dist");
const DATA = path.join(ROOT, "data");
const LOG_DIR = process.env.LOG_DIR || path.join(ROOT, "logs");
const LOG_FILE = path.join(LOG_DIR, "cases.jsonl");
const PORT = Number(process.env.PORT || 3000);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".mp3": "audio/mpeg",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

// Only districts in the hospital list are accepted in the log, so a public POST
// cannot put its own text on the district page.
const DISTRICTS = (() => {
  const [head, ...rows] = readFileSync(path.join(DATA, "hospitals.csv"), "utf8").trim().split(/\r?\n/);
  const col = head.split(",").indexOf("district");
  return new Set(rows.map((r) => r.split(",")[col]));
})();
const plainText = (s, max) => s.replace(/[^\p{L}\p{M}\p{N} .]/gu, "").trim().slice(0, max) || null;

// Every emergency id in the data, plus "unknown" for calls that went straight to 108.
const EMERGENCIES = new Set([...Object.keys(JSON.parse(readFileSync(path.join(DATA, "emergencies.json"), "utf8"))).filter((k) => !k.startsWith("_")), "unknown"]);

function send(res, status, body, type = "application/json; charset=utf-8", cache = "no-cache") {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": cache });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

// Safari asks for media in byte ranges and will not play a clip without them.
function byteRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header || "");
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start <= end ? { start, end } : null;
}

async function serveFile(res, base, rel, rangeHeader) {
  const target = path.normalize(path.join(base, rel));
  if (!target.startsWith(base + path.sep) || !existsSync(target) || !statSync(target).isFile()) return send(res, 404, { error: "not found" });
  const body = await readFile(target);
  // Built files and recorded clips have content-hashed names, so they never change.
  const immutable = /[\/](assets|audio)[\/]/.test(target);
  const type = TYPES[path.extname(target)] || "application/octet-stream";
  const cache = immutable ? "public, max-age=31536000, immutable" : "no-cache";
  if (path.extname(target) === ".mp3") {
    const r = byteRange(rangeHeader, body.length);
    const part = r ? body.subarray(r.start, r.end + 1) : body;
    const headers = { "Content-Type": type, "Cache-Control": cache, "Accept-Ranges": "bytes", "Content-Length": part.length };
    if (r) headers["Content-Range"] = `bytes ${r.start}-${r.end}/${body.length}`;
    res.writeHead(r ? 206 : 200, headers);
    return res.end(part);
  }
  send(res, 200, body, type, cache);
}

async function readBody(req, limit = 4096) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("body too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

async function readLog() {
  if (!existsSync(LOG_FILE)) return [];
  const text = await readFile(LOG_FILE, "utf8");
  return text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

// The log endpoint is public on the live link, so cap writes per address.
const hits = new Map();
function tooMany(req, bucket = "log", perMinute = 40) {
  // A whole hall or village can share one address, so the limit is per use and not tight.
  const ip = bucket + (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").toString().split(",")[0].trim();
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > perMinute;
}

async function logCase(req, res) {
  if (tooMany(req)) return send(res, 429, { error: "too many requests" });
  const body = await readBody(req);
  if (!EMERGENCIES.has(body.type)) return send(res, 400, { error: "unknown emergency type" });
  const entry = {
    type: body.type,
    district: DISTRICTS.has(body.district) ? body.district : "unknown",
    lang: ["mr", "hi", "kn", "en"].includes(body.lang) ? body.lang : "",
    called108: Boolean(body.called108),
    // Rounded to about 5 km by the app; checked here to stay inside India.
    lat: Number.isFinite(body.lat) && body.lat > 6 && body.lat < 38 ? Math.round(body.lat * 20) / 20 : null,
    lon: Number.isFinite(body.lon) && body.lon > 68 && body.lon < 98 ? Math.round(body.lon * 20) / 20 : null,
    ashaVillage: body.asha && typeof body.asha.village === "string" ? plainText(body.asha.village, 40) : null,
    at: new Date().toISOString(),
  };
  await writeCase(entry);
  send(res, 201, { ok: true });
}

async function writeCase(entry) {
  await mkdir(LOG_DIR, { recursive: true });
  await appendFile(LOG_FILE, JSON.stringify(entry) + "\n");
}

// Calls to the phone line are counted too. A call carries no location.
function logPhoneCase(req) {
  return (type, lang) => {
    if (tooMany(req)) return;
    writeCase({ type, district: "unknown", lang, called108: false, lat: null, lon: null, ashaVillage: null, at: new Date().toISOString() }).catch(() => {});
  };
}

async function stats(res) {
  const rows = await readLog();
  const byType = {};
  const byDistrict = {};
  for (const row of rows) {
    byType[row.type] = (byType[row.type] || 0) + 1;
    byDistrict[row.district] = (byDistrict[row.district] || 0) + 1;
  }
  // Hotspot: 3 or more cases of the same emergency in one district in 7 days.
  const weekAgo = Date.now() - 7 * 86400_000;
  const counts = {};
  for (const r of rows) {
    if (Date.parse(r.at) < weekAgo || r.type === "unknown" || r.district === "unknown") continue;
    const k = `${r.district}|${r.type}`;
    counts[k] = (counts[k] || 0) + 1;
  }
  const hotspots = Object.entries(counts)
    .filter(([, n]) => n >= 3)
    .map(([k, n]) => ({ district: k.split("|")[0], type: k.split("|")[1], cases: n }))
    .sort((a, b) => b.cases - a.cases);
  send(res, 200, { total: rows.length, byType, byDistrict, hotspots, recent: rows.slice(-500).reverse() });
}

const voice = createVoice(DATA);
const listener = createListener(DATA);

// Twilio posts form-encoded fields; the simulator may use the query string.
async function readForm(req, url) {
  const q = Object.fromEntries(url.searchParams);
  if (req.method !== "POST") return q;
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 8192) break;
  }
  return { ...q, ...Object.fromEntries(new URLSearchParams(raw)) };
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    const p = decodeURIComponent(url.pathname);
    if (p.startsWith("/voice/")) {
      const step = p.slice(7);
      if (!["incoming", "start", "emergency", "question"].includes(step)) return send(res, 404, { error: "not found" });
      const form = await readForm(req, url);
      return send(res, 200, voice[step](req, form, logPhoneCase(req)), "text/xml; charset=utf-8");
    }
    if (p === "/api/health") return send(res, 200, { ok: true, keysNeeded: false, serverSpeech: listener.enabled, speechEngines: listener.engines });
    if (p === "/api/log" && req.method === "POST") return await logCase(req, res);
    if (p === "/api/listen" && req.method === "POST") {
      if (tooMany(req, "listen", 60)) return send(res, 429, { error: "too many requests" });
      const { status, body } = await listener.transcribe(req, url.searchParams.get("lang"));
      return send(res, status, body);
    }
    if (p === "/api/stats") return await stats(res);
    if (p.startsWith("/data/")) return await serveFile(res, DATA, p.slice(6), req.headers.range);
    const file = path.join(PUBLIC, p);
    if (p !== "/" && file.startsWith(PUBLIC + path.sep) && existsSync(file) && statSync(file).isFile()) return await serveFile(res, PUBLIC, p.slice(1));
    // A missing built file must be a 404, not the app page, or browsers cache HTML as a script.
    if (p.startsWith("/assets/")) return send(res, 404, { error: "not found" });
    // Client-side pages (/, /district, /eval) all load the app shell.
    if (!existsSync(path.join(PUBLIC, "index.html"))) return send(res, 503, "App not built. Run: cd web && npm ci && npm run build", "text/plain");
    return await serveFile(res, PUBLIC, "index.html");
  } catch (err) {
    send(res, 500, { error: err.message });
  }
});

server.listen(PORT, () => console.log(`Farm Emergency Line on http://localhost:${PORT}`));
