// Speech in and out using only what the browser ships (Web Speech API), so the app
// needs no API keys. Typed text (including text dictated by Wispr Flow into the
// input box) is accepted anywhere a spoken answer is expected.

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canListen = Boolean(Recognition);
export const canSpeak = "speechSynthesis" in window;

let typedWaiter = null;
let queuedText = null;
let activeRecognition = null;

// Called by the UI when the user submits the text box. Text sent while the app
// is still speaking is kept and used by the next listen().
export function submitTyped(text) {
  if (typedWaiter) {
    const resolve = typedWaiter;
    typedWaiter = null;
    activeRecognition?.abort();
    resolve({ text, confidence: 1, via: "typed" });
    return true;
  }
  queuedText = text;
  return false;
}

export function clearTyped() {
  queuedText = null;
}

function waitForTyped() {
  return new Promise((resolve) => {
    typedWaiter = resolve;
  });
}

// Listen once. Resolves { text, confidence, via } or null on silence or error.
// Stops after `maxMs`, or `silenceMs` after the last word heard.
export function listen(lang, { maxMs = 8000, silenceMs = 1500, onInterim } = {}) {
  if (queuedText) {
    const text = queuedText;
    queuedText = null;
    return Promise.resolve({ text, confidence: 1, via: "typed" });
  }
  const typed = waitForTyped();
  const started = Date.now();
  const typedUntil = (ms) =>
    Promise.race([typed, new Promise((r) => setTimeout(() => r(null), Math.max(0, ms)))]).then((res) => {
      typedWaiter = null;
      return res;
    });
  // No speech recognition at all: typing (or Wispr Flow dictation) is the input, so allow more time.
  if (!canListen) return typedUntil(maxMs * 3);

  const spoken = new Promise((resolve) => {
    const rec = new Recognition();
    activeRecognition = rec;
    rec.lang = lang;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    // One sentence per turn. continuous=true repeats results on Android Chrome.
    rec.continuous = false;

    let finalText = ""; // every alternative, for matching
    let topText = ""; // best guess only, for showing on screen
    let confidence = 0;
    let silenceTimer = null;
    let done = false;

    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(silenceTimer);
      clearTimeout(maxTimer);
      try { rec.stop(); } catch { /* already stopped */ }
      activeRecognition = null;
      const text = finalText.trim();
      resolve(text ? { text, display: topText.trim(), confidence, via: "voice" } : null);
    };

    const maxTimer = setTimeout(finish, maxMs);

    rec.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) {
          // Keep every alternative: a second guess often holds the keyword.
          const alts = [...result].map((a) => a.transcript);
          finalText += " " + alts.join(" ");
          topText += " " + alts[0];
          confidence = Math.max(confidence, result[0].confidence || 0);
        } else {
          interim += result[0].transcript;
        }
      }
      onInterim?.(interim || topText);
      clearTimeout(silenceTimer);
      silenceTimer = setTimeout(finish, silenceMs);
    };
    rec.onerror = () => finish();
    rec.onend = () => finish();
    try {
      rec.start();
    } catch {
      finish();
    }
  });

  // If the mic fails or hears nothing early (permission denied, no device),
  // keep the typed box open for the rest of the window.
  const spokenOrWait = spoken.then((res) => res || typedUntil(maxMs - (Date.now() - started)));
  return Promise.race([spokenOrWait, typed]).then((result) => {
    typedWaiter = null;
    return result;
  });
}

export function stopListening() {
  activeRecognition?.abort();
  // Release a pending typed-answer slot too, or the next typed text would go to a cancelled run.
  if (typedWaiter) {
    const resolve = typedWaiter;
    typedWaiter = null;
    resolve(null);
  }
}

let voicesReady = null;
function loadVoices() {
  if (!canSpeak) return Promise.resolve([]);
  if (voicesReady) return voicesReady;
  voicesReady = new Promise((resolve) => {
    const have = speechSynthesis.getVoices();
    if (have.length) return resolve(have);
    speechSynthesis.onvoiceschanged = () => resolve(speechSynthesis.getVoices());
    setTimeout(() => resolve(speechSynthesis.getVoices()), 1500);
  });
  return voicesReady;
}

export async function pickVoice(langs) {
  const voices = await loadVoices();
  for (const lang of langs) {
    const base = lang.split("-")[0];
    const exact = voices.find((v) => v.lang === lang) || voices.find((v) => v.lang.startsWith(base));
    if (exact) return exact;
  }
  return null;
}

// Speak one line. Resolves when finished. Without a matching voice, waits
// roughly as long as reading the line would take so the screen keeps pace.
export async function speak(text, langs, { rate = 0.9 } = {}) {
  const voice = canSpeak ? await pickVoice(langs) : null;
  if (!voice) {
    await new Promise((r) => setTimeout(r, Math.min(6000, 900 + text.length * 55)));
    return false;
  }
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = rate;
    const safety = setTimeout(() => resolve(true), 4000 + text.length * 120);
    u.onend = () => { clearTimeout(safety); resolve(true); };
    u.onerror = () => { clearTimeout(safety); resolve(false); };
    // cancel() right before speak() can drop the new line in Chrome, so only cancel when needed.
    if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
    speechSynthesis.speak(u);
  });
}

export function hush() {
  if (canSpeak) speechSynthesis.cancel();
}
