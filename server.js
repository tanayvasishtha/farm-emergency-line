// Farm Emergency Line: zero-dependency Node server.
// Serves the built web app (web/dist), the language packs and hospital list, and keeps an anonymous case log
// (emergency type, district, time; never audio or text of what was said).

import http from "node:http";
import { readFile, appendFile, mkdir } from "node:fs/promises";
import { existsSync, statSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createVoice } from "./voice.js";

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

// Every emergency id in the data, plus "unknown" for calls that went straight to 108.
const EMERGENCIES = new Set([...Object.keys(JSON.parse(readFileSync(path.join(DATA, "emergencies.json"), "utf8"))).filter((k) => !k.startsWith("_")), "unknown"]);

function send(res, status, body, type = "application/json; charset=utf-8", cache = "no-cache") {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": cache });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function serveFile(res, base, rel) {
  const target = path.normalize(path.join(base, rel));
  if (!target.startsWith(base + path.sep) || !existsSync(target) || !statSync(target).isFile()) return send(res, 404, { error: "not found" });
  const body = await readFile(target);
  // Built files and recorded clips have content-hashed names, so they never change.
  const immutable = /[\/](assets|audio)[\/]/.test(target);
  send(res, 200, body, TYPES[path.extname(target)] || "application/octet-stream", immutable ? "public, max-age=31536000, immutable" : "no-cache");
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
function tooMany(req) {
  const ip = (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").toString().split(",")[0].trim();
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > 20;
}

async function logCase(req, res) {
  if (tooMany(req)) return send(res, 429, { error: "too many requests" });
  const body = await readBody(req);
  if (!EMERGENCIES.has(body.type)) return send(res, 400, { error: "unknown emergency type" });
  const entry = {
    type: body.type,
    district: typeof body.district === "string" ? body.district.slice(0, 60) : "unknown",
    lang: typeof body.lang === "string" ? body.lang.slice(0, 5) : "",
    called108: Boolean(body.called108),
    // Rounded to about 5 km by the app; checked here to stay inside India.
    lat: Number.isFinite(body.lat) && body.lat > 6 && body.lat < 38 ? Math.round(body.lat * 20) / 20 : null,
    lon: Number.isFinite(body.lon) && body.lon > 68 && body.lon < 98 ? Math.round(body.lon * 20) / 20 : null,
    ashaVillage: body.asha && typeof body.asha.village === "string" ? body.asha.village.slice(0, 40) : null,
    at: new Date().toISOString(),
  };
  await mkdir(LOG_DIR, { recursive: true });
  await appendFile(LOG_FILE, JSON.stringify(entry) + "\n");
  send(res, 201, { ok: true });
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
    if (Date.parse(r.at) < weekAgo || r.type === "unknown") continue;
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
      return send(res, 200, voice[step](req, form), "text/xml; charset=utf-8");
    }
    if (p === "/api/health") return send(res, 200, { ok: true, keysNeeded: false });
    if (p === "/api/log" && req.method === "POST") return await logCase(req, res);
    if (p === "/api/stats") return await stats(res);
    if (p.startsWith("/data/")) return await serveFile(res, DATA, p.slice(6));
    const file = path.join(PUBLIC, p);
    if (p !== "/" && file.startsWith(PUBLIC + path.sep) && existsSync(file) && statSync(file).isFile()) return await serveFile(res, PUBLIC, p.slice(1));
    // Client-side pages (/, /district, /eval) all load the app shell.
    if (!existsSync(path.join(PUBLIC, "index.html"))) return send(res, 503, "App not built. Run: cd web && npm ci && npm run build", "text/plain");
    return await serveFile(res, PUBLIC, "index.html");
  } catch (err) {
    send(res, 500, { error: err.message });
  }
});

server.listen(PORT, () => console.log(`Farm Emergency Line on http://localhost:${PORT}`));
