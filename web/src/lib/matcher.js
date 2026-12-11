// Decides which emergency a spoken sentence is about. Pure functions, no DOM,
// so the same code runs in the browser and in the Node eval script.
//
// Rules:
// - Text and keywords are normalised the same way (case, nukta, anusvara, punctuation).
// - A "strong" word names the emergency (saap, vinchu, phavarni). A "weak" word only
//   describes it (chavla, padla, aushadh). An emergency counts when it has a strong
//   word, or two weak words that belong only to it, or when all the weak words in
//   the sentence point to that one emergency. So "saap chavla, vish chadhtay" stays
//   snakebite and does not turn into pesticide.
// - Several emergencies in one sentence are ordered by a fixed danger priority.
// - Spelling slips are tolerated with a small edit distance on longer words.

const STRIP = /[़ँंः಼ಂಃ‌‍]/g; // nukta, anusvara, chandrabindu, visarga, ZWJ/ZWNJ
const PUNCT = /[.,!?;:"'()\[\]{}।॥\-_/\\|]+/g;

export function normalize(text) {
  return String(text || "")
    .normalize("NFC")
    .toLowerCase()
    .replace(STRIP, "")
    .replace(PUNCT, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function editDistance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

// Short words get no spelling slack: "heat" must not match "head", "dawa" not "daya".
function allowedSlips(word) {
  const n = [...word].length;
  if (n >= 8) return 2;
  if (n >= 5) return 1;
  return 0;
}

// Case endings that may follow a base word. Indian scripts: any ending of up to
// 4 characters (सापाने, ಹಾವಿನಿಂದ). Romanised text: only common endings, so that
// "sapna", "vishal" and "nagpur" do not count as saap, vish and naag.
const LATIN_ENDINGS = new Set(["s", "ne", "ko", "la", "ni", "le", "ane", "yane", "ala", "chya", "cha", "che"]);
const isLatin = (s) => /^[a-z0-9]+$/.test(s);

// Kannada case endings run longer ("ಬೆಂಕಿಯಲ್ಲಿ" = ಬೆಂಕಿ + ಯಲ್ಲಿ), so it gets more room.
const isKannada = (s) => /[\u0C80-\u0CFF]/.test(s);

function hasEnding(tok, kw, known) {
  if (!tok.startsWith(kw)) return false;
  const rest = tok.slice(kw.length);
  if (isLatin(kw)) return LATIN_ENDINGS.has(rest);
  if ([...rest].length <= (isKannada(kw) ? 6 : 4)) return true;
  // Two words written as one ("ಚೇಳುಕುಟುಕಿದೆ" = ಚೇಳು + ಕುಟುಕಿದೆ): the rest starts with another keyword.
  if (known) for (const k of known) if ([...k].length >= 3 && rest.startsWith(k)) return true;
  return false;
}

// True when keyword `kw` (already normalised) appears in the normalised text.
// `known` holds tokens that are themselves keywords: they are matched exactly
// and never stretched by spelling slack to a different word ("saanp" is not "saans").
export function hasWord(normText, tokens, kw, known) {
  if (!kw) return false;
  if (kw.includes(" ")) return ` ${normText} `.includes(` ${kw} `);
  const kwLen = [...kw].length;
  const slips = allowedSlips(kw);
  for (const tok of tokens) {
    if (tok === kw) return true;
    if (kwLen >= 3 && hasEnding(tok, kw, known)) return true;
    if (slips && !known?.has(tok) && editDistance(tok, kw, slips) <= slips) return true;
  }
  return false;
}

export function prepareKeywords(raw) {
  const prep = (list) => [...new Set((list || []).map(normalize).filter(Boolean))];
  const emergencies = {};
  for (const [id, groups] of Object.entries(raw.emergencies)) {
    emergencies[id] = { strong: prep(groups.strong), weak: prep(groups.weak) };
  }
  // Describing words used by more than one emergency ("chavla" for snake and dog).
  const seen = new Map();
  for (const groups of Object.values(emergencies)) for (const w of groups.weak) seen.set(w, (seen.get(w) || 0) + 1);
  for (const groups of Object.values(emergencies)) groups.own = groups.weak.filter((w) => seen.get(w) === 1);
  const all = new Set();
  for (const groups of Object.values(emergencies)) for (const w of [...groups.strong, ...groups.weak]) if (!w.includes(" ")) all.add(w);
  return {
    all,
    priority: raw.priority,
    ignore: new Set(prep(raw.ignore)),
    emergencies,
    yes: prep(raw.yes),
    no: prep(raw.no),
    repeat: prep(raw.repeat),
    next: prep(raw.next),
    done: prep(raw.done),
    faq: Object.entries(raw.faq || {}).map(([topic, words]) => [topic, prep(words)]),
  };
}

// Returns { primary, secondary, ranked, heard } or primary = null when nothing matched.
export function matchEmergency(text, kw) {
  const tokens = normalize(text).split(" ").filter((t) => t && !kw.ignore.has(t));
  const norm = tokens.join(" ");
  const found = [];
  const heard = new Set();

  for (const [id, groups] of Object.entries(kw.emergencies)) {
    const strong = groups.strong.filter((w) => hasWord(norm, tokens, w, kw.all));
    const weak = groups.weak.filter((w) => hasWord(norm, tokens, w, kw.all));
    const own = groups.own.filter((w) => weak.includes(w));
    strong.forEach((w) => heard.add(w));
    if (strong.length || weak.length) found.push({ id, strong: strong.length, weak: weak.length, own: own.length });
  }

  // Named outright, or described by two words that belong only to it ("aushadh pila").
  let candidates = found.filter((f) => f.strong > 0 || f.own >= 2);
  if (!candidates.length) {
    // Only describing words. Accept when they point to a single emergency
    // ("chakkar yeun padla" is heat), not when they are shared ("chavla").
    const ownOnly = found.filter((f) => f.own > 0);
    const weakOnly = found.filter((f) => f.weak > 0);
    if (ownOnly.length === 1) candidates = ownOnly;
    else if (weakOnly.length === 1) candidates = weakOnly;
  }

  const rank = (id) => {
    const i = kw.priority.indexOf(id);
    return i === -1 ? 99 : i;
  };
  candidates.sort((a, b) => rank(a.id) - rank(b.id));

  return {
    primary: candidates[0]?.id ?? null,
    secondary: candidates[1]?.id ?? null,
    ranked: candidates.map((c) => c.id),
    heard: [...heard],
  };
}

// Short replies at the confirm step and voice commands during instructions.
// Pass the top transcript only: a stray "nahi" in a second guess must not flip a yes.
export function matchReply(text, kw) {
  const norm = normalize(text);
  const tokens = norm.split(" ").filter(Boolean);
  const any = (list) => list.some((w) => (w.includes(" ") ? hasWord(norm, tokens, w) : tokens.includes(w)));
  if (any(kw.repeat)) return "repeat";
  if (any(kw.next)) return "next";
  const yes = any(kw.yes);
  if (any(kw.no) && !yes) return "no";
  if (yes) return "yes";
  if (any(kw.done)) return "done";
  return null;
}

// "Nahi", "bas", "dhanyavaad" after "anything else?" ends the questions. Kept to
// short replies that name no topic and no emergency, so "shwas yet nahi" (not
// breathing) never counts as goodbye.
export function isGoodbye(text, kw) {
  const reply = matchReply(text, kw);
  if (reply !== "no" && reply !== "done") return false;
  if (normalize(text).split(" ").length > 4) return false;
  return !matchQuestion(text, kw) && !matchEmergency(text, kw).primary;
}

// Follow-up question ("paani deu ka?") -> topic id, or null. Topics are checked
// in a fixed order, so "haldi lagau ka, kiti vel?" answers the remedy first.
export function matchQuestion(text, kw) {
  const norm = normalize(text);
  const tokens = norm.split(" ").filter(Boolean);
  for (const [topic, words] of kw.faq) {
    if (words.some((w) => hasWord(norm, tokens, w, kw.all))) return topic;
  }
  return null;
}
