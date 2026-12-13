// Optional server speech engines. Without a key the app uses the browser's own
// recognition and nothing here runs.
//
//   WISPR_API_KEY   Wispr Flow's Voice Interface API (first choice)
//   SARVAM_API_KEY  Sarvam's Saaras v4, made for Indian languages (fallback)
//
// The app sends a short 16 kHz WAV clip here when the browser cannot recognise
// speech, when the browser's engine is unreachable, or for the second try after
// a first try that was not understood. Audio is passed on for transcription and
// never written to disk.

import { readFileSync } from "node:fs";
import path from "node:path";

const WISPR_URL = process.env.WISPR_URL || "https://platform-api.wisprflow.ai/api/v1/dash/api";
const SARVAM_URL = process.env.SARVAM_URL || "https://api.sarvam.ai/speech-to-text";
const MAX_BYTES = 1_000_000; // 16 kHz mono WAV is 32 KB a second; the app records 10 seconds at most
const DAILY_LIMIT = Number(process.env.SPEECH_DAILY_LIMIT || process.env.SARVAM_DAILY_LIMIT || 1500); // the link is public, so cap the spend
const TIMEOUT_MS = 8000;

// Up to 50 words to listen for: the words that name each emergency, taken in
// turn so that every emergency is represented.
function keyterms(emergencies, lang) {
  const script = lang === "kn" ? /[ಀ-೿]/ : lang === "en" ? /^[a-z' ]+$/ : /[ऀ-ॿ]/;
  const lists = Object.values(emergencies).map((e) => e.strong.filter((w) => script.test(w)));
  const out = new Set();
  for (let i = 0; out.size < 50 && lists.some((l) => i < l.length); i++) {
    for (const l of lists) if (l[i] && out.size < 50) out.add(l[i]);
  }
  return [...out];
}

function wispr(key) {
  return {
    name: "Wispr Flow",
    async transcribe(wav, lang, terms) {
      const res = await fetch(WISPR_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          audio: wav.toString("base64"),
          language: [lang],
          context: { app: { name: "Farm Emergency Line", type: "other" }, dictionary_context: terms },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Wispr Flow answered ${res.status}`);
      return (await res.json()).text;
    },
  };
}

function sarvam(key) {
  const CODE = { mr: "mr-IN", hi: "hi-IN", kn: "kn-IN", en: "en-IN" };
  return {
    name: "Sarvam",
    async transcribe(wav, lang, terms) {
      const form = new FormData();
      form.append("file", new Blob([wav], { type: "audio/wav" }), "speech.wav");
      form.append("model", "saaras:v4");
      form.append("mode", "transcribe");
      form.append("language_code", CODE[lang]);
      form.append("keyterms", JSON.stringify(terms));
      const res = await fetch(SARVAM_URL, { method: "POST", headers: { "api-subscription-key": key }, body: form, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`Sarvam answered ${res.status}`);
      return (await res.json()).transcript;
    },
  };
}

export function createListener(DATA, env = process.env) {
  const { emergencies } = JSON.parse(readFileSync(path.join(DATA, "keywords.json"), "utf8"));
  const terms = Object.fromEntries(["mr", "hi", "kn", "en"].map((l) => [l, keyterms(emergencies, l)]));
  const engines = [env.WISPR_API_KEY && wispr(env.WISPR_API_KEY), env.SARVAM_API_KEY && sarvam(env.SARVAM_API_KEY)].filter(Boolean);
  let day = "";
  let used = 0;

  // Returns { status, body }.
  async function transcribe(req, lang) {
    if (!engines.length) return { status: 503, body: { error: "no speech key set" } };
    const type = (req.headers["content-type"] || "").split(";")[0].trim();
    if (!terms[lang] || type !== "audio/wav") return { status: 400, body: { error: "send 16 kHz WAV audio for mr, hi, kn or en" } };

    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BYTES) return { status: 413, body: { error: "audio too long" } };
      chunks.push(chunk);
    }
    if (size < 100) return { status: 400, body: { error: "no audio" } };

    const today = new Date().toISOString().slice(0, 10);
    if (today !== day) {
      day = today;
      used = 0;
    }
    if (++used > DAILY_LIMIT) return { status: 429, body: { error: "daily limit reached" } };

    const wav = Buffer.concat(chunks);
    for (const engine of engines) {
      try {
        const text = await engine.transcribe(wav, lang, terms[lang]);
        return { status: 200, body: { text: (text || "").trim(), engine: engine.name } };
      } catch (err) {
        console.error(`speech engine ${engine.name}: ${err.message}`);
      }
    }
    return { status: 502, body: { error: "speech engine failed" } };
  }

  return { enabled: engines.length > 0, engines: engines.map((e) => e.name), transcribe };
}
