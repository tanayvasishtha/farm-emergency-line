// Farm Emergency Line: the voice flow, independent of the UI.
// greet -> listen -> match -> confirm -> "do not" -> "do now" -> hospital -> 108 card.
// Two failed listens in a row always end in the 108 card.
//
// The UI passes callbacks:
//   ui.status("idle" | "listening" | "speaking" | "thinking")
//   ui.add(item)            -> returns item id; item = { kind, title?, lines, meta? }
//   ui.highlight(id, index) -> line being read (-1 to clear)
//   ui.interim(text)        -> live transcript while listening

import { prepareKeywords, matchEmergency, matchReply } from "./matcher.js";
import { listen, speak, hush, stopListening, clearTyped } from "./speech.js";
import { parseCsv, nearestHospital, getPosition, placeName, townFromSpeech, formatCoords } from "./geo.js";

export const LANGS = ["mr", "hi", "kn"];

export async function loadData() {
  const get = (p) => fetch(p).then((r) => (p.endsWith(".csv") ? r.text() : r.json()));
  const [kw, facts, csv, ...packs] = await Promise.all([
    get("/data/keywords.json"),
    get("/data/emergencies.json"),
    get("/data/hospitals.csv"),
    ...LANGS.map((l) => get(`/data/packs/${l}.json`)),
  ]);
  return {
    kw: prepareKeywords(kw),
    facts,
    hospitals: parseCsv(csv),
    packs: Object.fromEntries(LANGS.map((l, i) => [l, packs[i]])),
  };
}

const fill = (tpl, vars) => tpl.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");
const isPhone = () => /Android|iPhone/i.test(navigator.userAgent);

export function createFlow(data, ui) {
  let lang = "mr";
  let runId = 0;
  let running = false;
  const pack = () => data.packs[lang];

  const cancelled = (id) => id !== runId;

  async function say(line, id) {
    if (cancelled(id)) throw new Error("cancelled");
    ui.add({ kind: "say", lines: [line] });
    ui.status("speaking");
    await speak(line, pack().voiceFallback);
    ui.status("idle");
  }

  async function hear(id, opts) {
    if (cancelled(id)) throw new Error("cancelled");
    ui.status("listening");
    const result = await listen(pack().speech, { ...opts, onInterim: ui.interim });
    ui.interim("");
    ui.status("idle");
    if (cancelled(id)) throw new Error("cancelled");
    if (result?.text) {
      const shown = result.display || result.text;
      ui.add({ kind: "heard", lines: [shown], meta: { via: result.via } });
    }
    return result;
  }

  async function readBlock(kind, title, lines, id) {
    if (cancelled(id)) throw new Error("cancelled");
    const itemId = ui.add({ kind, title, lines });
    ui.status("speaking");
    for (let i = 0; i < lines.length; i++) {
      if (cancelled(id)) throw new Error("cancelled");
      ui.highlight(itemId, i);
      await speak(lines[i], pack().voiceFallback);
    }
    ui.highlight(itemId, -1);
    ui.status("idle");
  }

  async function playEmergency(eid, id) {
    const p = pack();
    const e = p.emergencies[eid];
    await readBlock("donot", p.ui.doNot, e.do_not, id);
    await readBlock("donow", p.ui.doNow, e.do_now, id);
    await say(p.say.commands, id);
    const reply = await hear(id, { maxMs: 5000, silenceMs: 1200 });
    if (reply && matchReply(reply.text, data.kw) === "repeat") {
      await readBlock("donot", p.ui.doNot, e.do_not, id);
      await readBlock("donow", p.ui.doNow, e.do_now, id);
    }
  }

  async function findEmergency(id) {
    const p = pack();
    for (let attempt = 1; attempt <= 2; attempt++) {
      const heard = await hear(id, { maxMs: 8000, silenceMs: 1500 });
      if (heard?.text) {
        ui.status("thinking");
        const m = matchEmergency(heard.text, data.kw);
        if (m.primary) return m;
        if (attempt === 1) {
          await say(p.say.askWhich, id);
          continue;
        }
        return null;
      }
      if (attempt === 1) await say(p.say.notHeard, id);
    }
    return null;
  }

  async function locate(id) {
    ui.status("thinking");
    // 10 s leaves time to tap "Allow" on the first location prompt.
    const here = await getPosition(10000);
    if (here) {
      const name = navigator.onLine ? await placeName(here, lang) : null;
      return { here, label: name ? `${name} (${formatCoords(here)})` : formatCoords(here) };
    }
    await say(pack().say.askVillage, id);
    const reply = await hear(id, { maxMs: 10000 });
    const town = reply && townFromSpeech(reply.text, data.hospitals);
    if (town) return { here: { lat: town.lat, lon: town.lon }, label: `${town.town_local || town.town}, ${town.district}` };
    return { here: null, label: reply?.text || pack().ui.placeUnknown };
  }

  async function show108(nameLine, placeLabel, autoDial, id) {
    const p = pack();
    const line = fill(p.say.card108, { name: nameLine, place: placeLabel });
    ui.add({ kind: "card108", title: p.ui.card108, lines: [line] });
    ui.status("speaking");
    await speak(line, p.voiceFallback);
    ui.status("idle");
    if (autoDial && isPhone() && !cancelled(id)) window.location.href = "tel:108";
  }

  async function showHospital(eid, here, id) {
    const p = pack();
    const { hospital } = nearestHospital(data.hospitals, data.facts[eid].needs, here);
    const km = Math.max(1, Math.round(hospital.km));
    const line = fill(p.say.hospitalLine, { hospital: hospital.name, km });
    ui.add({ kind: "hospital", title: p.ui.hospital, lines: [line], meta: { hospital, km } });
    ui.status("speaking");
    await speak(line, p.voiceFallback);
    ui.status("idle");
    if (cancelled(id)) throw new Error("cancelled");
    return hospital;
  }

  function logCase(entry) {
    fetch("/api/log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...entry, lang }),
    }).catch(() => {});
  }

  async function giveUpTo108(id) {
    const p = pack();
    await say(p.say.goTo108, id);
    const where = await getPosition(4000);
    await show108("?", where ? formatCoords(where) : p.ui.placeUnknown, true, id);
    logCase({ type: "unknown", district: "unknown", called108: true });
  }

  async function run() {
    if (running) return;
    running = true;
    const id = ++runId;
    const p = pack();
    try {
      await say(p.say.greet, id);
      let match = await findEmergency(id);
      if (!match) return await giveUpTo108(id);

      await say(fill(p.say.confirm, { name: p.emergencies[match.primary].name }), id);
      const reply = await hear(id, { maxMs: 4000, silenceMs: 1000 });
      if (reply && matchReply(reply.text, data.kw) === "no") {
        await say(p.say.askWhich, id);
        const again = await hear(id, { maxMs: 6000 });
        const m2 = again ? matchEmergency(again.text, data.kw) : null;
        if (!m2?.primary) return await giveUpTo108(id);
        match = m2;
      }

      const eid = match.primary;
      ui.add({ kind: "badge", lines: [p.emergencies[eid].name], meta: { emergency: eid } });
      await playEmergency(eid, id);
      const { here, label } = await locate(id);
      const hospital = here ? await showHospital(eid, here, id) : null;
      await show108(p.emergencies[eid].name, label, false, id);
      logCase({ type: eid, district: hospital?.district || "unknown", called108: false });

      if (match.secondary) {
        await say(fill(p.say.second, { name: p.emergencies[match.secondary].name }), id);
        const yes = await hear(id, { maxMs: 4000 });
        if (yes && matchReply(yes.text, data.kw) === "yes") await playEmergency(match.secondary, id);
      }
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
    hush();
    stopListening();
    clearTyped();
    ui.interim("");
    ui.status("idle");
  }

  return {
    run,
    reset,
    isRunning: () => running,
    setLang(l) {
      lang = l;
    },
  };
}
