// Farm Emergency Line: zero-dependency Node server.
// Serves the built web app (web/dist), the language packs and hospital list, and keeps an anonymous case log
// (emergency type, district, time; never audio or text of what was said).

import http from "node:http";
import { readFile, appendFile, mkdir } from "node:fs/promises";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

const EMERGENCIES = new Set(["snake", "scorpion", "pesticide", "dog", "heat", "unknown"]);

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
  send(res, 200, { total: rows.length, byType, byDistrict, recent: rows.slice(-20).reverse() });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    const p = decodeURIComponent(url.pathname);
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
