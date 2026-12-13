// Farm Emergency Line: the voice flow, independent of the UI.
// greet -> listen -> match -> confirm -> "do not" -> "do now" -> hospital -> 108 card.
// Two silent listens in a row end in the 108 card. Speech that names no known
// emergency, even after one clarifying question, gets the general health triage.
//
// The UI passes callbacks:
//   ui.status("idle" | "listening" | "speaking" | "thinking")
//   ui.add(item)            -> returns item id; item = { kind, title?, lines, meta? }
//   ui.highlight(id, index) -> line being read (-1 to clear)
//   ui.interim(text)        -> live transcript while listening
//   ui.micError(code)       -> the mic is blocked or unavailable
//   ui.mode(name)           -> "questions" while follow-up questions are open, then "done"

import { prepareKeywords, matchEmergency, matchReply, matchQuestion, isGoodbye } from "./matcher.js";
import { canHear, listen, speak, hush, stopListening, clearTyped, enableServerSpeech, isIPhone } from "./speech.js";
import { loadProfile } from "./profile.js";
import { parseCsv, nearestHospital, getPosition, placeName, townFromSpeech, formatCoords, ambulanceNumber } from "./geo.js";

export const LANGS = ["mr", "hi", "kn", "en"];

export async function loadData() {
  const get = (p) => fetch(p).then((r) => (p.endsWith(".csv") ? r.text() : r.json()));
  const [kw, facts, csv, ...packs] = await Promise.all([
    get("/data/keywords.json"),
    get("/data/emergencies.json"),
    get("/data/hospitals.csv"),
    ...LANGS.map((l) => get(`/data/packs/${l}.json`)),
  ]);
  fetch("/api/health").then((r) => r.json()).then((h) => enableServerSpeech(h.serverSpeech)).catch(() => {});
  // Recorded clips are optional: without the index the phone's voice is used.
  const clips = await fetch("/data/audio/index.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  return {
    kw: prepareKeywords(kw),
    facts,
    hospitals: parseCsv(csv),
    packs: Object.fromEntries(LANGS.map((l, i) => [l, packs[i]])),
    clips,
  };
}

const fill = (tpl, vars) => tpl.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");
const MAX_HOSPITAL_KM = 120;
// Distances are recorded for each km up to 30 and every 5 km after that.
const spokenKm = (km) => (km <= 30 ? Math.max(1, Math.round(km)) : Math.min(MAX_HOSPITAL_KM, 5 * Math.round(km / 5)));
// The same split as part_lines() in scripts/make_audio.py: "Nearest hospital: X" + "about 12 km. Call first."
const splitAt = (tpl, sep) => [tpl.slice(0, tpl.indexOf(sep)) + ".", tpl.slice(tpl.indexOf(sep) + sep.length)];
const QUESTION_TURNS = 4;
// Rough drive time: straight-line km x 1.4 for village roads, at 40 km/h, rounded up to 5 minutes.
const driveMinutes = (km) => Math.max(5, 5 * Math.ceil((km * 1.4 * 60) / 40 / 5));
// Real drive time from OpenStreetMap routing when there is signal. Offline, or
// if it takes over 4 seconds, the rough estimate above stays on the card.
async function roadMinutes(from, to) {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 4000);
    const url = `https://router.project-osrm.org/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?overview=false`;
    const res = await fetch(url, { signal: ctl.signal });
    clearTimeout(t);
    const sec = (await res.json())?.routes?.[0]?.duration;
    return sec > 0 ? Math.max(5, 5 * Math.ceil(sec / 60 / 5)) : null;
  } catch {
    return null;
  }
}
const HOSPITAL_LINKS = {
  mr: { maps: "रस्ता दाखवा (Maps)", find: "फोन नंबर शोधा" },
  hi: { maps: "रास्ता देखें (Maps)", find: "फ़ोन नंबर खोजें" },
  kn: { maps: "ದಾರಿ ತೋರಿಸಿ (Maps)", find: "ಫೋನ್ ಸಂಖ್ಯೆ ಹುಡುಕಿ" },
  en: { maps: "Directions (Maps)", find: "Find phone number" },
};
const DRIVE = {
  mr: "रस्त्याने सुमारे {n} मिनिटे",
  hi: "सड़क से लगभग {n} मिनट",
  kn: "ರಸ್ತೆಯಲ್ಲಿ ಸುಮಾರು {n} ನಿಮಿಷ",
  en: "About {n} min by road",
};

// Opening WhatsApp or the dialer puts this page in the background. Wait for the
// person to come back before opening the mic.
const whenVisible = () =>
  document.visibilityState === "visible"
    ? Promise.resolve()
    : new Promise((resolve) => {
        const check = () => {
          if (document.visibilityState !== "visible") return;
          document.removeEventListener("visibilitychange", check);
          resolve();
        };
        document.addEventListener("visibilitychange", check);
      });

const GENERAL = { primary: "general", secondary: null, ranked: ["general"], heard: [] };

// ?at=17.45,73.40 sets a fixed location, for demos and judges outside Maharashtra.
const DEMO_AT = (() => {
  const m = new URLSearchParams(window.location.search).get("at")?.match(/^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/);
  return m ? { lat: Number(m[1]), lon: Number(m[2]) } : null;
})();

export function createFlow(data, ui) {
  let lang = "mr";
  let runId = 0;
  let running = false;
  const pack = () => data.packs[lang];

  const cancelled = (id) => id !== runId;
  let skipBlock = false; // "next" was tapped: leave the rest of this card unread
  let lastEid = null; // the emergency just handled, for questions typed after the flow ends
  let heardAt = null; // when the emergency was understood, for the answer-time badge
  // Ambulance number for where the phone is (102 in Delhi). Known from the last
  // location this phone had, then updated once this call gets a location. Every
  // shown and spoken line uses it; a line that changes loses its recorded clip
  // and is read by the phone's voice instead.
  const lastAt = () => {
    try {
      return JSON.parse(localStorage.getItem("fel.lastAt") || "null");
    } catch {
      return null;
    }
  };
  let ambulance = ambulanceNumber(DEMO_AT || lastAt());
  const sw = (t) =>
    typeof t !== "string" || ambulance === "108"
      ? t
      : t.replace(/108/g, ambulance).replace(new RegExp(`${ambulance} (या|or|किंवा|ಅಥವಾ) ${ambulance}`, "g"), ambulance);
  const rawAdd = ui.add;
  ui = { ...ui, add: (item) => rawAdd({ ...item, title: sw(item.title), lines: (item.lines || []).map(sw) }) };
  const talk = (line) => {
    const t = sw(line);
    return speak(t, pack().voiceFallback, { clip: t === line ? data.clips?.[lang]?.[line] : undefined });
  };

  // A line that changes per call, spoken as recorded parts. "Next" skips the rest.
  async function talkParts(parts, id) {
    skipBlock = false;
    for (const part of parts) {
      if (cancelled(id) || skipBlock) return;
      await talk(part);
    }
  }

  async function say(line, id) {
    if (cancelled(id)) throw new Error("cancelled");
    ui.add({ kind: "say", lines: [line] });
    ui.status("speaking");
    await talk(line);
    ui.status("idle");
  }

  async function hear(id, opts) {
    if (cancelled(id)) throw new Error("cancelled");
    let result = null;
    for (let interrupted = true; interrupted; ) {
      await whenVisible();
      if (cancelled(id)) throw new Error("cancelled");
      ui.status("thinking");
      let hidden = false;
      const onHide = () => {
        if (document.visibilityState !== "visible") hidden = true;
      };
      document.addEventListener("visibilitychange", onHide);
      result = await listen(pack().speech, {
        ...opts,
        onInterim: ui.interim,
        onMicError: ui.micError,
        onReady: () => ui.status("listening"),
        onTapNeeded: () => ui.status("idle"),
      });
      document.removeEventListener("visibilitychange", onHide);
      // Nothing heard because the person was in another app: listen again.
      interrupted = !result?.text && hidden && !cancelled(id);
    }
    ui.interim("");
    ui.status("idle");
    if (cancelled(id)) throw new Error("cancelled");
    if (result?.text) {
      const shown = result.display || result.text;
      ui.add({ kind: "heard", lines: [shown], meta: { via: result.via, engine: result.engine } });
    }
    return result;
  }

  async function readBlock(kind, title, lines, id) {
    if (cancelled(id)) throw new Error("cancelled");
    const itemId = ui.add({ kind, title, lines });
    if (kind === "donot" && heardAt !== null) {
      ui.timing?.(performance.now() - heardAt);
      heardAt = null;
    }
    ui.status("speaking");
    skipBlock = false;
    for (let i = 0; i < lines.length && !skipBlock; i++) {
      if (cancelled(id)) throw new Error("cancelled");
      ui.highlight(itemId, i);
      await talk(lines[i]);
    }
    ui.highlight(itemId, -1);
    ui.status("idle");
  }

  async function playEmergency(eid, id) {
    const p = pack();
    const e = p.emergencies[eid];
    await readBlock("donot", p.ui.doNot, e.do_not, id);
    await readBlock("donow", p.ui.doNow, e.do_now, id);
  }

  // After the critical steps, the person can keep asking by voice: "paani deu
  // ka?", "haldi lagau ka?", "kiti vel?". Answers are fixed text per topic and
  // emergency. Up to 4 questions; silence ends it.
  // A new emergency, not a question about the current one. Decided on the best
  // guess (what the screen shows): a stray word in Chrome's other guesses must
  // not turn "can I give water?" into drowning. Any guess that is a question wins.
  function newEmergency(q, current) {
    const top = q.display || q.text;
    if (matchQuestion(q.text, data.kw) || matchQuestion(top, data.kw)) return null;
    const named = matchEmergency(top, data.kw).primary;
    return named && named !== current ? named : null;
  }

  // Advice, hospital and ambulance card for one emergency.
  async function handleEmergency(eid, id) {
    const p = pack();
    lastEid = eid;
    ui.add({ kind: "badge", lines: [p.emergencies[eid].name], meta: { emergency: eid } });
    await playEmergency(eid, id);
    const { here, label } = await locate(id);
    const hospital = here ? await showHospital(eid, here, id) : null;
    await show108(p.emergencies[eid].name, label, id, here);
    if (cancelled(id)) return;
    logCase({ type: eid, district: hospital?.district || "unknown", called108: false, here });
  }

  async function questions(eid, id) {
    const p = pack();
    ui.mode("questions");
    await say(p.say.askQuestion, id);
    for (let turn = 1; turn <= QUESTION_TURNS; turn++) {
      const q = await hear(id, { maxMs: 9000, silenceMs: 1500 });
      if (!q?.text) break;
      const text = q.display || q.text;
      if (isGoodbye(text, data.kw)) break;
      // A new emergency ("now he got a shock"), not a question about this one: give its advice.
      const named = newEmergency(q, eid);
      if (named) {
        eid = named;
        await handleEmergency(eid, id);
      } else if (matchReply(text, data.kw) === "repeat") await playEmergency(eid, id);
      else await answerQuestion(q.text, eid, id);
      if (turn < QUESTION_TURNS) await say(p.say.anotherQuestion, id);
    }
    ui.mode("done");
  }

  async function answerQuestion(text, eid, id) {
    const p = pack();
    const topic = matchQuestion(text, data.kw);
    const answer = topic ? p.faq[topic]?.[eid] || p.faq[topic]?.default : null;
    if (answer) return answerLine(answer, id);
    // No answer for this question ("what can I do to save him?"): never leave
    // them with nothing. Read the "do this now" steps again, then the ambulance.
    const e = p.emergencies[eid];
    if (!e?.do_now?.length) return say(p.say.faqUnknown, id);
    await say(p.say.faqFallback || p.say.faqUnknown, id);
    await readBlock("donow", p.ui.doNow, e.do_now, id);
    await say(p.say.goTo108, id);
  }

  // Text typed after the flow has ended. A question about the same emergency is
  // answered under the cards already on screen; returns null when the text is a
  // new emergency, so the caller starts a fresh run.
  function followUp(text) {
    if (running || !lastEid) return null;
    // A question ("can I give water?") stays a question even if it holds an
    // emergency word ("water"); only a new emergency with no question starts over.
    const named = matchEmergency(text, data.kw).primary;
    if (named && !matchQuestion(text, data.kw)) return null;
    running = true;
    const id = ++runId;
    ui.add({ kind: "heard", lines: [text], meta: { via: "typed" } });
    return answerQuestion(text, lastEid, id)
      .catch((err) => {
        if (err?.message !== "cancelled") console.error(err);
      })
      .finally(() => {
        if (cancelled(id)) return;
        running = false;
        ui.status("idle");
      });
  }

  // Mic tapped after the flow has ended: listen once more. A question about the
  // same emergency is answered under the cards on screen. A different emergency
  // resolves to { fresh: text }, so the caller starts a new run with it.
  function listenAgain() {
    if (running || !lastEid) return null;
    running = true;
    const id = ++runId;
    return (async () => {
      try {
        ui.mode("questions");
        const q = await hear(id, { maxMs: 9000, silenceMs: 1500, immediate: isIPhone() });
        if (!q?.text) return null;
        const text = q.display || q.text;
        if (newEmergency(q, null)) return { fresh: text };
        if (isGoodbye(text, data.kw)) return null;
        if (matchReply(text, data.kw) === "repeat") await playEmergency(lastEid, id);
        else await answerQuestion(q.text, lastEid, id);
        return null;
      } catch (err) {
        if (err?.message !== "cancelled") console.error(err);
        return null;
      } finally {
        if (!cancelled(id)) {
          running = false;
          ui.mode("done");
          ui.status("idle");
        }
      }
    })();
  }

  async function answerLine(line, id) {
    if (cancelled(id)) throw new Error("cancelled");
    ui.add({ kind: "answer", lines: [line] });
    ui.status("speaking");
    await talk(line);
    ui.status("idle");
  }

  async function findEmergency(id) {
    const p = pack();
    for (let attempt = 1; attempt <= 2; attempt++) {
      const heard = await hear(id, { maxMs: 8000, silenceMs: 1500, second: attempt === 2, immediate: attempt === 1 && isIPhone() });
      if (heard?.text) {
        ui.status("thinking");
        const m = matchEmergency(heard.text, data.kw);
        if (m.primary) {
          heardAt = performance.now();
          return m;
        }
        if (attempt === 1) {
          await say(p.say.askWhich, id);
          continue;
        }
        // Heard something, but not one of the named emergencies: give the
        // general health triage (danger signs, PHC, 104) rather than nothing.
        return GENERAL;
      }
      if (attempt === 1) await say(p.say.notHeard, id);
    }
    return null;
  }

  async function locate(id) {
    ui.status("thinking");
    // 10 s leaves time to tap "Allow" on the first location prompt.
    const here = DEMO_AT || (await getPosition(10000));
    if (cancelled(id)) throw new Error("cancelled");
    if (here) {
      ambulance = ambulanceNumber(here);
      localStorage.setItem("fel.lastAt", JSON.stringify({ lat: Math.round(here.lat * 20) / 20, lon: Math.round(here.lon * 20) / 20 }));
      const name = navigator.onLine ? await placeName(here, lang) : null;
      return { here, label: name ? `${name} (${formatCoords(here)})` : formatCoords(here) };
    }
    await say(pack().say.askVillage, id);
    const reply = await hear(id, { maxMs: 10000 });
    const town = reply && townFromSpeech(reply.text, data.hospitals);
    if (town) return { here: { lat: town.lat, lon: town.lon }, label: `${town.town_local || town.town}, ${town.district}` };
    return { here: null, label: reply?.display || reply?.text || pack().ui.placeUnknown };
  }

  // Phones block opening the dialer without a fresh tap, so the card asks for
  // one tap on the red button instead of dialling by itself.
  async function show108(nameLine, placeLabel, id, here = null) {
    if (cancelled(id)) throw new Error("cancelled");
    const p = pack();
    if (here) ambulance = ambulanceNumber(here);
    const number = ambulance;
    const swap = (t) => (number === "108" ? t : t.replaceAll("108", number));
    const line = swap(fill(p.say.card108, { name: nameLine, place: placeLabel }));
    const OR112 = { mr: "किंवा 112 (सर्व भारत)", hi: "या 112 (पूरे भारत में)", kn: "ಅಥವಾ 112 (ಇಡೀ ಭಾರತ)", en: "Or 112 (all of India)" };
    ui.add({
      kind: "card108",
      title: swap(p.ui.card108),
      lines: [line],
      meta: { name: nameLine, place: placeLabel, here, number, callLabel: swap(p.ui.call108), or112: OR112[lang] || OR112.en },
    });
    ui.status("speaking");
    await talkParts(splitAt(p.say.card108, ". ").map((t) => fill(t, { name: nameLine, place: placeLabel })), id);
    ui.status("idle");
  }

  async function showHospital(eid, here, id) {
    if (cancelled(id)) throw new Error("cancelled");
    const p = pack();
    const { hospital } = nearestHospital(data.hospitals, data.facts[eid].needs, here);
    // Outside the districts we cover, don't name a hospital hundreds of km away.
    if (hospital.km > MAX_HOSPITAL_KM) {
      await say(p.say.noHospital, id);
      return null;
    }
    const km = spokenKm(hospital.km);
    const localName = hospital[`name_${lang}`] || hospital.name;
    const line = fill(p.say.hospitalLine, { hospital: localName, km });
    const driveText = (n) => fill(DRIVE[lang] || DRIVE.en, { n });
    const card = ui.add({ kind: "hospital", title: p.ui.hospital, lines: [line], meta: { hospital, km, drive: driveText(driveMinutes(hospital.km)), links: HOSPITAL_LINKS[lang] || HOSPITAL_LINKS.en } });
    roadMinutes(here, hospital).then((n) => n && ui.update?.(card, { drive: driveText(n) }));
    ui.status("speaking");
    await talkParts(splitAt(p.say.hospitalLine, ", ").map((t) => fill(t, { hospital: localName, km })), id);
    ui.status("idle");
    if (cancelled(id)) throw new Error("cancelled");
    return hospital;
  }

  // Anonymous case log for the district view. Location is rounded to about 5 km.
  function logCase(entry) {
    const p = loadProfile();
    const round = (v) => (typeof v === "number" ? Math.round(v * 20) / 20 : null);
    fetch("/api/log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...entry,
        lang,
        lat: round(entry.here?.lat),
        lon: round(entry.here?.lon),
        asha: p.asha?.on ? { village: (p.asha.village || "").slice(0, 40) } : null,
        here: undefined,
      }),
    }).catch(() => {});
  }

  async function giveUpTo108(id) {
    const p = pack();
    await say(p.say.goTo108, id);
    const where = DEMO_AT || (await getPosition(4000));
    await show108("?", where ? formatCoords(where) : p.ui.placeUnknown, id, where);
    if (cancelled(id)) return;
    logCase({ type: "unknown", district: "unknown", called108: true });
  }

  async function run() {
    if (running) return;
    running = true;
    lastEid = null;
    const id = ++runId;
    const p = pack();
    try {
      // iPhone: the tap that started the line must also open the mic, so the
      // greeting is shown, not spoken, and the first listen starts at once.
      if (isIPhone()) ui.add({ kind: "say", lines: [p.say.greet] });
      else await say(p.say.greet, id);
      let match = await findEmergency(id);
      if (!match) return await giveUpTo108(id);

      await say(fill(p.say.confirm, { name: p.emergencies[match.primary].name }), id);
      // Without speech recognition listen() allows three times as long for typing.
      // Five seconds: the mic can take two to open on Android, and a "no" missed here
      // means the wrong advice. Silence still goes on, since nobody should wait in an emergency.
      const reply = await hear(id, { maxMs: canHear() ? 5000 : 1500, silenceMs: 1000 });
      const answer = reply ? matchReply(reply.display || reply.text, data.kw) : null;
      // "No, a shock" or just "a shock": they named another emergency, so go straight to it.
      const named = reply && answer !== "yes" ? matchEmergency(reply.display || reply.text, data.kw) : null;
      if (named?.primary && named.primary !== match.primary) {
        match = named;
      } else if (answer === "no") {
        await say(p.say.askWhich, id);
        const again = await hear(id, { maxMs: 6000, second: true });
        const m2 = again ? matchEmergency(again.text, data.kw) : null;
        if (!again?.text) return await giveUpTo108(id);
        match = m2?.primary ? m2 : GENERAL;
      }

      const eid = match.primary;
      await handleEmergency(eid, id);
      if (cancelled(id)) return;

      if (match.secondary) {
        await say(fill(p.say.second, { name: p.emergencies[match.secondary].name }), id);
        const yes = await hear(id, { maxMs: 4000 });
        if (yes && matchReply(yes.display || yes.text, data.kw) === "yes") await playEmergency(match.secondary, id);
      }
      await questions(eid, id);
    } catch (err) {
      if (err?.message !== "cancelled") console.error(err);
    } finally {
      if (!cancelled(id)) {
        running = false;
        ui.status("idle");
      }
    }
  }

  function reset() {
    runId++;
    running = false;
    lastEid = null;
    hush();
    stopListening();
    clearTyped();
    ui.mode?.("done");
    ui.interim("");
    ui.status("idle");
  }

  return {
    run,
    reset,
    followUp,
    listenAgain,
    hasEmergency: () => !!lastEid,
    // Stop reading the current card and move on. The card stays on screen.
    next() {
      skipBlock = true;
      hush();
    },
    isRunning: () => running,
    setLang(l) {
      lang = l;
    },
  };
}
