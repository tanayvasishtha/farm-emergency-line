// Optional second speech engine: Sarvam's Saaras v4, made for Indian languages.
// Without SARVAM_API_KEY the app uses the browser's own recognition and nothing
// here runs. With a key, the app sends a short clip here when the browser cannot
// recognise speech or did not understand the first try. Audio is passed on for
// transcription and never written to disk.

import { readFileSync } from "node:fs";
import path from "node:path";

const URL_STT = process.env.SARVAM_URL || "https://api.sarvam.ai/speech-to-text";
const LANG = { mr: "mr-IN", hi: "hi-IN", kn: "kn-IN" };
const TYPES = { "audio/webm": "webm", "audio/mp4": "mp4", "audio/ogg": "ogg", "audio/wav": "wav" };
const MAX_BYTES = 1_000_000; // about a minute of phone audio; the app records 10 seconds at most
const DAILY_LIMIT = Number(process.env.SARVAM_DAILY_LIMIT || 1500); // the link is public, so cap the spend
const TIMEOUT_MS = 8000;

// Up to 50 words to listen for: the words that name each emergency, taken in
// turn so that every emergency is represented.
function keyterms(emergencies, lang) {
  const script = lang === "kn" ? /[ಀ-೿]/ : /[ऀ-ॿ]/;
  const lists = Object.values(emergencies).map((e) => e.strong.filter((w) => script.test(w)));
  const out = new Set();
  for (let i = 0; out.size < 50 && lists.some((l) => i < l.length); i++) {
    for (const l of lists) if (l[i] && out.size < 50) out.add(l[i]);
  }
  return [...out];
}

export function createListener(DATA, key = process.env.SARVAM_API_KEY) {
  const { emergencies } = JSON.parse(readFileSync(path.join(DATA, "keywords.json"), "utf8"));
  const terms = Object.fromEntries(Object.keys(LANG).map((l) => [l, JSON.stringify(keyterms(emergencies, l))]));
  let day = "";
  let used = 0;

  // Returns { status, body }.
  async function transcribe(req, lang) {
    if (!key) return { status: 503, body: { error: "no speech key set" } };
    const type = (req.headers["content-type"] || "").split(";")[0].trim();
    if (!LANG[lang] || !TYPES[type]) return { status: 400, body: { error: "unsupported language or audio type" } };

    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BYTES) return { status: 413, body: { error: "audio too long" } };
      chunks.push(chunk);
    }
    if (!size) return { status: 400, body: { error: "no audio" } };

    const today = new Date().toISOString().slice(0, 10);
    if (today !== day) {
      day = today;
      used = 0;
    }
    if (++used > DAILY_LIMIT) return { status: 429, body: { error: "daily limit reached" } };

    const form = new FormData();
    form.append("file", new Blob(chunks, { type }), `speech.${TYPES[type]}`);
    form.append("model", "saaras:v4");
    form.append("mode", "transcribe");
    form.append("language_code", LANG[lang]);
    form.append("keyterms", terms[lang]);
    try {
      const res = await fetch(URL_STT, { method: "POST", headers: { "api-subscription-key": key }, body: form, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) {
        console.error(`speech engine answered ${res.status}`);
        return { status: 502, body: { error: "speech engine failed" } };
      }
      const { transcript } = await res.json();
      return { status: 200, body: { text: (transcript || "").trim() } };
    } catch (err) {
      console.error(`speech engine: ${err.name}`);
      return { status: 502, body: { error: "speech engine failed" } };
    }
  }

  return { enabled: Boolean(key), transcribe };
}
