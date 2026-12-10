// End-to-end speech test: every clip from make_clips.py goes through Google
// Chrome's own speech recognition (the same engine the app uses), fed as an
// audio track. Saves the transcripts and timing to eval/speech/raw-<date>.json;
// score.mjs then runs them through the app's matcher.
//
// Needs Google Chrome and Playwright:
//   PW_FROM=/path/with/node_modules node eval/speech/run_chrome.mjs [baseUrl]
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(process.env.PW_FROM ? path.join(process.env.PW_FROM, "x.js") : import.meta.url);
const { chromium } = require("playwright");
const BASE = process.argv[2] || "http://localhost:3000";
const clipsDir = path.join(here, "clips");
const manifest = JSON.parse(readFileSync(path.join(clipsDir, "manifest.json"), "utf8"));
const SPEECH = { mr: "mr-IN", hi: "hi-IN", kn: "kn-IN" };

const browser = await chromium.launch({ channel: "chrome", headless: false });
const ctx = await browser.newContext();
await ctx.route("**/__clip/*", (route) => {
  const name = decodeURIComponent(route.request().url().split("/").pop());
  route.fulfill({ status: 200, contentType: "audio/wav", body: readFileSync(path.join(clipsDir, name)) });
});
const page = await ctx.newPage();
await page.goto(BASE + "/eval");
await page.mouse.click(5, 5);

const results = [];
for (const [i, c] of manifest.entries()) {
  const r = await page.evaluate(
    async ({ file, lang }) => {
      window.__ac ??= new AudioContext();
      const ac = window.__ac;
      await ac.resume();
      const buf = await ac.decodeAudioData(await (await fetch("/__clip/" + encodeURIComponent(file))).arrayBuffer());
      const dest = ac.createMediaStreamDestination();
      const R = window.SpeechRecognition || window.webkitSpeechRecognition;
      const rec = new R();
      rec.lang = lang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 3;
      let finals = [];
      let interim = "";
      let firstFinalAt = null;
      let audioEnd = null;
      return await new Promise((resolve) => {
        const done = (why) => {
          try { rec.stop(); } catch {}
          setTimeout(() => resolve({
            top: (finals.map((f) => f[0]).join(" ") + " " + interim).trim(),
            all: (finals.flat().join(" ") + " " + interim).trim(),
            latencyMs: firstFinalAt && audioEnd ? Math.round(firstFinalAt - audioEnd) : null,
            why,
          }), 300);
        };
        rec.onresult = (e) => {
          interim = "";
          for (let k = e.resultIndex; k < e.results.length; k++) {
            const res = e.results[k];
            if (res.isFinal) {
              finals.push([...res].map((a) => a.transcript));
              firstFinalAt ??= performance.now();
            } else interim += res[0].transcript;
          }
        };
        rec.onerror = (e) => done("error:" + e.error);
        rec.start(dest.stream.getAudioTracks()[0]);
        setTimeout(() => {
          const src = ac.createBufferSource();
          src.buffer = buf;
          src.connect(dest);
          src.onended = () => {
            audioEnd = performance.now();
            setTimeout(() => done("timeout"), 2500);
          };
          src.start();
        }, 400);
      });
    },
    { file: c.file, lang: SPEECH[c.lang] }
  );
  results.push({ ...c, ...r });
  if (i % 24 === 0) console.log(i, "/", manifest.length, c.lang, c.condition, "->", r.top);
}
await browser.close();
const out = path.join(here, `raw-${new Date().toISOString().slice(0, 10)}.json`);
writeFileSync(out, JSON.stringify(results, null, 1));
console.log("saved", out);
