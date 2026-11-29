// Runs every phrase through the same matcher the app uses and prints accuracy.
// Usage: node eval/run.mjs [file]   (default: eval/phrases.json; eval/recorded.json is added when present)

import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prepareKeywords, matchEmergency, matchQuestion } from "../web/src/lib/matcher.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = process.argv[2]
  ? [process.argv[2]]
  : ["eval/phrases.json", "eval/recorded.json"].filter((f) => existsSync(path.join(root, f)));

const kw = prepareKeywords(JSON.parse(await readFile(path.join(root, "data/keywords.json"), "utf8")));

let total = 0;
let right = 0;
const perType = {};
const misses = [];

for (const file of files) {
  const { phrases } = JSON.parse(await readFile(path.join(root, file), "utf8"));
  for (const p of phrases) {
    const m = matchEmergency(p.text, kw);
    const okPrimary = m.primary === p.expect;
    const okSecond = p.expectSecond === undefined || m.secondary === p.expectSecond;
    const ok = okPrimary && okSecond;
    const key = p.expect ?? "no match";
    perType[key] ??= { n: 0, ok: 0 };
    perType[key].n++;
    total++;
    if (ok) {
      right++;
      perType[key].ok++;
    } else {
      misses.push({ file, text: p.text, expect: p.expect, expectSecond: p.expectSecond, got: m.primary, gotSecond: m.secondary });
    }
  }
}

const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1) : "0.0");
console.log(`Files: ${files.join(", ")}`);
console.log(`Overall: ${right}/${total} correct (${pct(right, total)}%)\n`);
console.log("Emergency      correct   rate");
for (const [k, v] of Object.entries(perType)) {
  console.log(`${k.padEnd(14)} ${String(v.ok).padStart(3)}/${String(v.n).padEnd(4)} ${pct(v.ok, v.n).padStart(6)}%`);
}
if (misses.length) {
  console.log("\nMisses:");
  for (const x of misses) {
    console.log(`- "${x.text}" expected ${x.expect}${x.expectSecond ? "+" + x.expectSecond : ""}, got ${x.got}${x.gotSecond ? "+" + x.gotSecond : ""}`);
  }
}

// Follow-up questions ("paani deu ka?") -> answer topic.
const qFile = path.join(root, "eval/questions.json");
if (existsSync(qFile)) {
  const { questions } = JSON.parse(await readFile(qFile, "utf8"));
  const wrong = questions.filter((q) => matchQuestion(q.text, kw) !== q.expect);
  console.log(`
Questions: ${questions.length - wrong.length}/${questions.length} correct`);
  for (const q of wrong) console.log(`- "${q.text}" expected ${q.expect}, got ${matchQuestion(q.text, kw)}`);
}
process.exitCode = 0;
