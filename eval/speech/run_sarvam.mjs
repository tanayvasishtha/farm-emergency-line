// The same 288 clips as run_chrome.mjs, through the optional second engine
// (Sarvam Saaras v4 via the app's own /api/listen), so the two can be compared.
// Start the server with a key first:
//   SARVAM_API_KEY=... node server.js
//   node eval/speech/run_sarvam.mjs [baseUrl]
//   node eval/speech/score.mjs eval/speech/raw-sarvam-<date>.json
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.argv[2] || "http://localhost:3000";
const clipsDir = path.join(here, "clips");
const manifest = JSON.parse(readFileSync(path.join(clipsDir, "manifest.json"), "utf8"));

const health = await (await fetch(BASE + "/api/health")).json();
if (!health.serverSpeech) throw new Error("The server has no SARVAM_API_KEY, so /api/listen is off.");

const results = [];
for (const [i, c] of manifest.entries()) {
  const started = performance.now();
  let text = "";
  let why = "ok";
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(`${BASE}/api/listen?lang=${c.lang}`, { method: "POST", headers: { "Content-Type": "audio/wav" }, body: readFileSync(path.join(clipsDir, c.file)) });
    if (res.ok) {
      text = (await res.json()).text;
      why = "ok";
      break;
    }
    why = `http ${res.status}`;
    await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
  }
  results.push({ ...c, top: text, all: text, latencyMs: Math.round(performance.now() - started), why });
  if (i % 24 === 0) console.log(i, "/", manifest.length, c.lang, c.condition, "->", text, why);
  await new Promise((r) => setTimeout(r, 1100)); // the server allows 60 a minute per address
}
const out = path.join(here, `raw-sarvam-${new Date().toISOString().slice(0, 10)}.json`);
writeFileSync(out, JSON.stringify(results, null, 1));
console.log("saved", out);
