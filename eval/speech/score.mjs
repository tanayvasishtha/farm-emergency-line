// Scores the end-to-end speech test: each Chrome transcript (all alternatives,
// exactly as the app passes them) goes through the app's matcher, and the
// result is compared with the emergency the sentence described.
// node eval/speech/score.mjs [raw-file]   -> prints tables, writes RESULTS.md
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prepareKeywords, matchEmergency } from "../../web/src/lib/matcher.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..", "..");
const rawFile = process.argv[2] || path.join(here, readdirSync(here).filter((f) => /^raw-.*\.json$/.test(f)).sort().pop());
const engine = rows => rows.find((r) => r.engine)?.engine;
const sarvam = /raw-(sarvam|wisprflow)/.test(path.basename(rawFile));
const rows = JSON.parse(readFileSync(rawFile, "utf8"));
const kw = prepareKeywords(JSON.parse(readFileSync(path.join(root, "data/keywords.json"), "utf8")));

const LANGS = ["mr", "hi", "kn"];
const CONDS = ["clean", "noise10", "noise4"];
const COND_NAME = { clean: "Clean", noise10: "Farm noise, moderate (about 10 dB below speech)", noise4: "Farm noise, loud (about 4 dB below speech)" };
const LANG_NAME = { mr: "Marathi", hi: "Hindi", kn: "Kannada" };

const scored = rows.map((r) => {
  const got = matchEmergency(r.all || r.top || "", kw).primary;
  return { ...r, got, ok: got === r.expect, heardNothing: !(r.top || "").trim() };
});

const cell = (f) => {
  const s = scored.filter(f);
  const ok = s.filter((r) => r.ok).length;
  return { ok, n: s.length, pct: s.length ? Math.round((100 * ok) / s.length) : 0 };
};

const lines = [];
lines.push(sarvam ? `# End-to-end speech test: ${engine(rows)}` : "# End-to-end speech test");
lines.push("");
lines.push(`Run: ${path.basename(rawFile)}. ${scored.length} clips: 16 situations (15 emergencies + general illness) x 3 languages x 2 neural voices (one male, one female) x 3 sound conditions.`);
lines.push((sarvam ? `Each clip went through ${engine(rows)} via the app's /api/listen,` : "Each clip went through Google Chrome's own speech recognition (the engine the app uses),") + " then the app's matcher. A clip counts as correct only if the matched emergency is the one the sentence described.");
lines.push("");
lines.push("Limits: the voices are synthetic, not villagers; the noise is synthetic wind and engine hum. Real speakers are measured separately on /test.");
lines.push("");
lines.push("| Condition | " + LANGS.map((l) => LANG_NAME[l]).join(" | ") + " | All |");
lines.push("|---|" + LANGS.map(() => "---").join("|") + "|---|");
for (const c of CONDS) {
  const per = LANGS.map((l) => cell((r) => r.condition === c && r.lang === l));
  const all = cell((r) => r.condition === c);
  lines.push(`| ${COND_NAME[c]} | ${per.map((p) => `${p.ok}/${p.n} (${p.pct}%)`).join(" | ")} | **${all.ok}/${all.n} (${all.pct}%)** |`);
}
const total = cell(() => true);
lines.push(`| **All** | ${LANGS.map((l) => { const p = cell((r) => r.lang === l); return `${p.ok}/${p.n} (${p.pct}%)`; }).join(" | ")} | **${total.ok}/${total.n} (${total.pct}%)** |`);
lines.push("");
const misses = scored.filter((r) => !r.ok);
if (misses.length) {
  lines.push(`## Misses (${misses.length})`);
  lines.push("");
  lines.push("| Lang | Condition | Expected | Got | Chrome heard |");
  lines.push("|---|---|---|---|---|");
  for (const m of misses) lines.push(`| ${m.lang} | ${m.condition} | ${m.expect} | ${m.got ?? "none"} | ${m.heardNothing ? "(nothing)" : m.top} |`);
}
const md = lines.join("\n") + "\n";
writeFileSync(path.join(here, sarvam ? `RESULTS-${engine(rows).toLowerCase().replace(/\W+/g, "")}.md` : "RESULTS.md"), md);
console.log(md);
