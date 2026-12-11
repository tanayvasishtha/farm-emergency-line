// Phone line for feature phones. Answers calls with TwiML (Twilio's voice
// markup): language menu, spoken emergency, the same recorded first-aid steps
// as the app, one follow-up question, then 108. Point a Twilio number's voice
// webhook at https://<host>/voice/incoming and it works; no keys are stored
// here. The /phone page simulates a call against these same endpoints.

import { readFileSync } from "node:fs";
import path from "node:path";
import { prepareKeywords, matchEmergency, matchQuestion, matchReply, isGoodbye } from "./web/src/lib/matcher.js";

export function createVoice(DATA) {
  const read = (p) => JSON.parse(readFileSync(path.join(DATA, p), "utf8"));
  const kw = prepareKeywords(read("keywords.json"));
  const clips = read("audio/index.json");
  const packs = { mr: read("packs/mr.json"), hi: read("packs/hi.json"), kn: read("packs/kn.json") };
  const SPEECH = { mr: "mr-IN", hi: "hi-IN", kn: "kn-IN" };
  const MENU = { 1: "mr", 2: "hi", 3: "kn" };

  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const twiml = (body) => `<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`;

  const redirect = (url) => `<Redirect method="POST">${esc(url)}</Redirect>`;

  function base(req) {
    const proto = (req.headers["x-forwarded-proto"] || "http").toString().split(",")[0];
    return `${proto}://${req.headers.host}`;
  }

  // A recorded clip when there is one; otherwise Twilio's own voice.
  function say(req, lang, text) {
    const url = clips[lang]?.[text];
    return url ? `<Play>${esc(base(req) + url)}</Play>` : `<Say language="${SPEECH[lang]}">${esc(text)}</Say>`;
  }

  function gatherSpeech(req, lang, action, inner) {
    return `<Gather input="speech" language="${SPEECH[lang]}" speechTimeout="auto" timeout="6" action="${esc(action)}" method="POST">${inner}</Gather>`;
  }

  function incoming(req) {
    const menu = ["mr", "hi", "kn"].map((l) => `<Play>${esc(`${base(req)}/data/audio/ivr/menu_${l}.mp3`)}</Play>`).join("");
    return twiml(
      `<Gather input="dtmf" numDigits="1" timeout="5" action="/voice/start" method="POST">${menu}</Gather>` +
        `<Redirect method="POST">/voice/start?Digits=1</Redirect>`
    );
  }

  function start(req, q) {
    const lang = MENU[q.Digits] || "mr";
    const p = packs[lang];
    return twiml(gatherSpeech(req, lang, `/voice/emergency?lang=${lang}&try=1`, say(req, lang, p.say.greet)) + redirect(`/voice/emergency?lang=${lang}&try=1`));
  }

  function steps(req, lang, eid) {
    const e = packs[lang].emergencies[eid];
    return [...e.do_not, ...e.do_now].map((line) => say(req, lang, line)).join("");
  }

  // onCase(type, lang) is told which emergency was answered, for the district log.
  function emergency(req, q, onCase) {
    const lang = packs[q.lang] ? q.lang : "mr";
    const p = packs[lang];
    const heard = (q.SpeechResult || "").trim();
    const tries = Number(q.try || 1);
    let eid = heard ? matchEmergency(heard, kw).primary : null;
    if (!eid) {
      if (tries < 2) {
        const prompt = heard ? p.say.askWhich : p.say.notHeard;
        return twiml(gatherSpeech(req, lang, `/voice/emergency?lang=${lang}&try=2`, say(req, lang, prompt)) + redirect(`/voice/emergency?lang=${lang}&try=2`));
      }
      // Something was said but no emergency matched: general triage. Silence twice: 108.
      if (!heard) return twiml(`<Play>${esc(`${base(req)}/data/audio/ivr/end108_${lang}.mp3`)}</Play><Hangup/>`);
      eid = "general";
    }
    onCase?.(eid, lang);
    const body =
      steps(req, lang, eid) +
      `<Play>${esc(`${base(req)}/data/audio/ivr/end108_${lang}.mp3`)}</Play>` +
      gatherSpeech(req, lang, `/voice/question?lang=${lang}&e=${eid}&n=1`, say(req, lang, p.say.askQuestion)) +
      `<Hangup/>`;
    return twiml(body);
  }

  function question(req, q) {
    const lang = packs[q.lang] ? q.lang : "mr";
    const p = packs[lang];
    const eid = p.emergencies[q.e] ? q.e : "general";
    const heard = (q.SpeechResult || "").trim();
    const n = Number(q.n || 1);
    if (!heard || isGoodbye(heard, kw)) return twiml(`<Hangup/>`);
    if (matchReply(heard, kw) === "repeat") {
      return twiml(steps(req, lang, eid) + gatherSpeech(req, lang, `/voice/question?lang=${lang}&e=${eid}&n=${n + 1}`, say(req, lang, p.say.anotherQuestion)) + `<Hangup/>`);
    }
    const topic = matchQuestion(heard, kw);
    const answer = topic ? p.faq[topic]?.[eid] || p.faq[topic]?.default : p.say.faqUnknown;
    const more = n < 3 ? gatherSpeech(req, lang, `/voice/question?lang=${lang}&e=${eid}&n=${n + 1}`, say(req, lang, p.say.anotherQuestion)) : "";
    return twiml(say(req, lang, answer) + more + `<Hangup/>`);
  }

  return { incoming, start, emergency, question };
}
