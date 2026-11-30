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
// Errors after which the mic will not come back by itself.
const FATAL = new Set(["not-allowed", "service-not-allowed", "audio-capture", "network", "language-not-supported"]);

// Android Chrome repeats results in continuous mode, so it gets one sentence per
// session. Desktop Chrome ends a non-continuous session at the first short pause
// ("majhya bhavala ... saap chavla" loses the snake), so it listens continuously
// and our own silence timer decides when the person has finished.
const isAndroid = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);

export function listen(lang, { maxMs = 8000, silenceMs = 1500, onInterim, onMicError, onReady } = {}) {
  if (queuedText) {
    const text = queuedText;
    queuedText = null;
    return Promise.resolve({ text, confidence: 1, via: "typed" });
  }
  if (!canListen) onReady?.();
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
    rec.continuous = !isAndroid;

    let finalText = ""; // every alternative, for matching
    let topText = ""; // best guess only, for showing on screen
    let interimText = ""; // words not yet final when the session is cut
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
      // Words still marked interim count too: they were heard, just not sealed.
      const text = (finalText + " " + interimText).trim();
      const display = (topText + " " + interimText).trim();
      resolve(text ? { text, display, confidence, via: "voice" } : null);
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
      interimText = interim;
      onInterim?.((topText + " " + interim).trim());
      clearTimeout(silenceTimer);
      silenceTimer = setTimeout(finish, silenceMs);
    };
    let fatal = false;
    // The mic takes up to two seconds to open. Say "listening" only once it has.
    rec.onaudiostart = () => onReady?.();
    rec.onerror = (e) => {
      if (FATAL.has(e.error)) {
        fatal = true;
        onMicError?.(e.error);
      }
    };
    // Android ends a session after a short silence. While time is left and the
    // mic is fine, start it again so the person can still speak.
    rec.onend = () => {
      if (done) return;
      if (!finalText.trim() && !fatal && Date.now() - started < maxMs - 800) {
        try {
          rec.start();
          return;
        } catch {
          /* fall through */
        }
      }
      finish();
    };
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
  // Re-check when an earlier call found none: Android fills the list late.
  if (voicesReady && speechSynthesis.getVoices().length) return Promise.resolve(speechSynthesis.getVoices());
  if (voicesReady) return voicesReady.then((v) => (v.length ? v : speechSynthesis.getVoices()));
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

let currentClip = null;

// Play a pre-recorded clip. Resolves true when it played to the end.
function playClip(url) {
  return new Promise((resolve) => {
    const audio = new Audio(url);
    currentClip = audio;
    const done = (ok) => {
      if (currentClip === audio) currentClip = null;
      resolve(ok);
    };
    audio.onended = () => done(true);
    audio.onerror = () => done(false);
    audio.play().catch(() => done(false));
  });
}

// Speak one line. A recorded clip (same neural voice on every phone, works
// offline) is used when one exists for this exact text; otherwise the phone's
// own speech engine. Without a matching voice it waits roughly as long as
// reading the line would take, so the screen keeps pace.
export async function speak(text, langs, { rate = 0.9, clip } = {}) {
  if (clip && (await playClip(clip))) return true;
  const readingPause = () => new Promise((r) => setTimeout(r, Math.min(6000, 900 + text.length * 55)));
  if (!canSpeak) {
    await readingPause();
    return false;
  }
  const voice = await pickVoice(langs);
  // No voice for this language: show the line and give reading time. Letting
  // the browser pick a default voice reads Devanagari as garbled English.
  if (!voice) {
    await readingPause();
    return false;
  }
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = rate;
    const safety = setTimeout(() => resolve(true), 4000 + text.length * 120);
    u.onend = () => { clearTimeout(safety); resolve(true); };
    // A failed line still gets reading time, so instructions never flash past.
    u.onerror = (e) => {
      clearTimeout(safety);
      if (e.error === "interrupted" || e.error === "canceled") return resolve(false);
      readingPause().then(() => resolve(false));
    };
    // cancel() right before speak() can drop the new line in Chrome, so only cancel when needed.
    if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
    speechSynthesis.speak(u);
  });
}

export function hush() {
  if (currentClip) {
    currentClip.pause();
    currentClip.onended?.(new Event("ended"));
  }
  if (canSpeak) speechSynthesis.cancel();
}
