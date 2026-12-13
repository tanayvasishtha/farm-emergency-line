// Speech in and out using only what the browser ships (Web Speech API), so the app
// needs no API keys. Typed text (including text dictated by Wispr Flow into the
// input box) is accepted anywhere a spoken answer is expected.

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canListen = Boolean(Recognition);
export const canSpeak = "speechSynthesis" in window;

// Server speech engines (see listen.js: Wispr Flow, then Sarvam). Off unless
// the server has a key. Used when the browser has no recognition, when its recognition fails, or
// when the caller asks for it after a first try that was not understood.
const canRecord = typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
let serverSpeech = false;
let browserFailed = !canListen;
export function enableServerSpeech(on) {
  serverSpeech = Boolean(on) && canRecord;
}
export const canHear = () => canListen || serverSpeech;

let typedWaiter = null;
let queuedText = null;
let activeRecognition = null;
// Android Chrome gives a new session no audio if it starts while the last one
// is still closing, so the first listen works and the next ones hear nothing.
// Each session waits for the previous one to end.
let lastEnded = Promise.resolve();
let cancelActive = null; // ends the open mic session for good, so it cannot restart itself

// Called by the UI when the user submits the text box. Text sent while the app
// is still speaking is kept and used by the next listen().
export function submitTyped(text) {
  if (typedWaiter) {
    const resolve = typedWaiter;
    typedWaiter = null;
    cancelActive?.();
    resolve({ text, confidence: 1, via: "typed" });
    return true;
  }
  queuedText = text;
  return false;
}

// Tapping the mic while the line waits for an answer. iPhone browsers open the mic
// reliably only when a tap starts it, so a listen the line started by itself can
// hear nothing there. The tap replaces that session and keeps the same wait.
let handOverActive = null;
// iPhone: after a session the line opened by itself heard nothing, the next one
// usually hears nothing too. Wait for a tap instead, which always opens the mic.
let iphoneMissed = false;
let currentRecLang = "hi-IN";
export function tapToListen() {
  if (!typedWaiter || !Recognition) return false;
  const waiter = typedWaiter;
  handOverActive?.();
  const rec = new Recognition();
  rec.lang = onIPhone && FALLBACK_LANG[currentRecLang] ? FALLBACK_LANG[currentRecLang] : currentRecLang;
  rec.interimResults = false;
  rec.maxAlternatives = 3;
  rec.continuous = false;
  let text = "";
  let display = "";
  // Do not rely on the browser to end the session: stop shortly after the words, or after 8 s.
  let quiet = null;
  const stop = () => { try { rec.stop(); } catch { /* already stopped */ } };
  const cap = setTimeout(stop, 8000);
  rec.onresult = (event) => {
    clearTimeout(quiet);
    quiet = setTimeout(stop, 900);
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      if (!result.isFinal) continue;
      const alts = [...result].map((a) => a.transcript);
      text += " " + alts.join(" ");
      display += " " + alts[0];
    }
  };
  rec.onerror = () => {};
  rec.onend = () => {
    clearTimeout(quiet);
    clearTimeout(cap);
    if (activeRecognition === rec) {
      activeRecognition = null;
      cancelActive = null;
    }
    if (typedWaiter !== waiter) return;
    typedWaiter = null;
    if (text.trim()) iphoneMissed = false;
    waiter(text.trim() ? { text: text.trim(), display: display.trim(), confidence: 0.9, via: "voice" } : null);
  };
  activeRecognition = rec;
  cancelActive = () => {
    try { rec.abort(); } catch { /* already stopped */ }
  };
  try {
    rec.start();
  } catch {
    typedWaiter = null;
    waiter(null);
  }
  return true;
}

// True while the line is waiting for an answer (spoken or typed).
export const isWaiting = () => Boolean(typedWaiter);

export function clearTyped() {
  queuedText = null;
}

// One slot per listen(). release() frees only its own slot, so an old listen
// that times out late cannot close the text box of a newer one.
function waitForTyped() {
  let mine;
  const promise = new Promise((resolve) => {
    mine = resolve;
    typedWaiter = resolve;
  });
  const release = () => {
    if (typedWaiter === mine) typedWaiter = null;
  };
  return { promise, release };
}

// Listen once. Resolves { text, confidence, via } or null on silence or error.
// Stops after `maxMs`, or `silenceMs` after the last word heard.
// Errors after which the mic will not come back by itself.
const FATAL = new Set(["not-allowed", "service-not-allowed", "audio-capture", "network", "language-not-supported"]);

// Android Chrome repeats results in continuous mode, so it gets one sentence per
// session. Desktop Chrome ends a non-continuous session at the first short pause
// ("majhya bhavala ... saap chavla" loses the snake), so it listens continuously
// and our own silence timer decides when the person has finished.
// iPhone Safari (and every iPhone browser, all WebKit) behaves the same way:
// continuous mode is unreliable and a mic opened right after audio hears nothing.
const onIPhone =
  typeof navigator !== "undefined" &&
  (/iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
const isAndroid = typeof navigator !== "undefined" && (/Android/i.test(navigator.userAgent) || onIPhone);

// Many Android phones have no Marathi in their speech engine and refuse mr-IN,
// while Hindi works. Both are written in Devanagari and the matcher knows the
// Marathi words, so when Marathi is refused we listen with the Hindi engine.
// Everything the line says and shows stays in Marathi.
const FALLBACK_LANG = { "mr-IN": "hi-IN" };
// Phones refuse in different ways: an error ("language-not-supported", "network",
// "no-speech", "service-not-allowed") or a session that closes without hearing
// anything. Any of these in Marathi switches to the Hindi engine. Only a mic
// problem does not, since another engine cannot fix that.
const MIC_PROBLEM = new Set(["not-allowed", "audio-capture", "aborted"]);
const refusedLangs = new Set();

// iPhone opens the mic only for a session started inside a tap (see tapToListen).
export const isIPhone = () => onIPhone;

export function listen(lang, { maxMs = 8000, silenceMs = 1500, onInterim, onMicError, onReady, onTapNeeded, second = false, immediate = false } = {}) {
  if (queuedText) {
    const text = queuedText;
    queuedText = null;
    return Promise.resolve({ text, confidence: 1, via: "typed" });
  }
  const onServer = serverSpeech && navigator.onLine && (browserFailed || second);
  if (!canListen && !onServer) onReady?.();
  const { promise: typed, release } = waitForTyped();
  let started = Date.now();
  const typedUntil = (ms) =>
    Promise.race([typed, new Promise((r) => setTimeout(() => r(null), Math.max(0, ms)))]).then((res) => {
      release();
      return res;
    });
  // No speech recognition at all: typing (or Wispr Flow dictation) is the input, so allow more time.
  if (!canListen && !onServer) return typedUntil(maxMs * 3);
  // Remember the language for a tap that may replace this listen.
  currentRecLang = refusedLangs.has(lang) && FALLBACK_LANG[lang] ? FALLBACK_LANG[lang] : lang;
  // Only callers with a tap target (the main screen's orb) wait for a tap.
  if (onIPhone && iphoneMissed && onTapNeeded && !onServer && !immediate) {
    onTapNeeded?.();
    return typedUntil(maxMs * 2);
  }

  let cancelled = false;
  const spoken = onServer ? recordAndSend(lang, { maxMs, silenceMs, onMicError, onReady }, () => { cancelled = true; }) : new Promise((resolve) => {
    const rec = new Recognition();
    activeRecognition = rec;
    let markEnded;
    const ended = new Promise((r) => { markEnded = r; });
    const prevEnded = lastEnded;
    lastEnded = ended;
    // Apple's speech engine has no Marathi, so iPhones go straight to the fallback.
    let recLang = (onIPhone || refusedLangs.has(lang)) && FALLBACK_LANG[lang] ? FALLBACK_LANG[lang] : lang;
    let switchTo = null;
    rec.lang = recLang;
    currentRecLang = recLang;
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
      if (activeRecognition === rec) {
        activeRecognition = null;
        cancelActive = null;
        handOverActive = null;
      }
      // Words still marked interim count too: they were heard, just not sealed.
      const text = (finalText + " " + interimText).trim();
      const display = (topText + " " + interimText).trim();
      // A session cut short because the person left the app is not a miss.
      if (onIPhone && !cancelled && document.visibilityState === "visible") iphoneMissed = !text;
      resolve(text ? { text, display, confidence, via: "voice" } : null);
    };

    // The person's time starts when the mic opens, which can take two seconds.
    let opened = false;
    let maxTimer = setTimeout(finish, maxMs + 2500);

    // A tap takes over: stop this session but leave the wait open for the tap's answer.
    handOverActive = () => {
      if (done) return;
      done = true;
      clearTimeout(silenceTimer);
      clearTimeout(maxTimer);
      activeRecognition = null;
      cancelActive = null;
      handOverActive = null;
      try { rec.abort(); } catch { /* already stopped */ }
    };

    cancelActive = () => {
      if (done) return;
      done = true;
      cancelled = true;
      clearTimeout(silenceTimer);
      clearTimeout(maxTimer);
      activeRecognition = null;
      cancelActive = null;
      try { rec.abort(); } catch { /* already stopped */ }
      resolve(null);
    };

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
    rec.onaudiostart = () => {
      if (done) return;
      if (!opened) {
        opened = true;
        started = Date.now();
        clearTimeout(maxTimer);
        maxTimer = setTimeout(finish, maxMs);
      }
      onReady?.();
    };
    rec.onerror = (e) => {
      // This phone refuses the language: try again at once with the fallback engine.
      if (!MIC_PROBLEM.has(e.error) && FALLBACK_LANG[recLang] && !finalText.trim()) {
        refusedLangs.add(recLang);
        switchTo = FALLBACK_LANG[recLang];
        return;
      }
      if (FATAL.has(e.error)) {
        fatal = true;
        // The browser's engine is missing or unreachable, not the mic: use ours from now on.
        if (serverSpeech && e.error !== "not-allowed" && e.error !== "audio-capture") {
          browserFailed = true;
          return;
        }
        onMicError?.(e.error);
      }
    };
    // Android ends a session after a short silence. While time is left and the
    // mic is fine, start it again so the person can still speak.
    // Restarting the instant a session ends gets no audio on Android: wait a moment.
    const restart = () =>
      setTimeout(() => {
        if (done) return markEnded();
        try {
          rec.start();
        } catch {
          finish();
          markEnded();
        }
      }, onIPhone ? 400 : isAndroid ? 250 : 0);
    rec.onend = () => {
      if (done) {
        markEnded();
        return;
      }
      // Closed in Marathi without hearing a word: try the fallback engine once.
      if (!switchTo && FALLBACK_LANG[recLang] && !finalText.trim() && !interimText && !fatal) {
        refusedLangs.add(recLang);
        switchTo = FALLBACK_LANG[recLang];
      }
      if (switchTo) {
        recLang = switchTo;
        switchTo = null;
        rec.lang = recLang;
        currentRecLang = recLang;
        restart();
        return;
      }
      // Not on iPhone: every new session there can show the permission prompt again.
      if (!onIPhone && !finalText.trim() && !fatal && Date.now() - started < maxMs - 800) {
        restart();
        return;
      }
      finish();
      markEnded();
    };
    const go = () => {
      if (done) {
        markEnded();
        return;
      }
      try {
        rec.start();
      } catch {
        finish();
        markEnded();
      }
    };
    // Started by the tap itself: open the mic now, while the tap still counts.
    if (immediate) go();
    else Promise.race([prevEnded, new Promise((r) => setTimeout(r, 1500))]).then(() => setTimeout(go, onIPhone ? 600 : isAndroid ? 300 : 0));
  });

  // If the mic fails or hears nothing early (permission denied, no device),
  // keep the typed box open for the rest of the window.
  const spokenOrWait = spoken.then((res) => res || (cancelled ? null : typedUntil(maxMs - (Date.now() - started))));
  return Promise.race([spokenOrWait, typed]).then((result) => {
    release();
    return result;
  });
}

// Record one sentence and have the server transcribe it. Stops after `silenceMs`
// of quiet once the person has spoken, or after `maxMs`.
const RECORD_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
const SPEECH_OVER_NOISE = 2.2; // louder than the room by this factor counts as speech
const MIN_LEVEL = 0.012;

// Both server engines take 16 kHz mono WAV, which every browser can produce.
async function toWav16k(blob) {
  const decoder = new AudioContext();
  let audio;
  try {
    audio = await decoder.decodeAudioData(await blob.arrayBuffer());
  } finally {
    decoder.close().catch(() => {});
  }
  const rate = 16000;
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(audio.duration * rate)), rate);
  const src = offline.createBufferSource();
  src.buffer = audio;
  src.connect(offline.destination);
  src.start();
  const pcm = (await offline.startRendering()).getChannelData(0);
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const text = (at, s) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  out.setUint32(4, 36 + pcm.length * 2, true);
  text(8, "WAVEfmt ");
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true); // PCM
  out.setUint16(22, 1, true); // mono
  out.setUint32(24, rate, true);
  out.setUint32(28, rate * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  text(36, "data");
  out.setUint32(40, pcm.length * 2, true);
  pcm.forEach((v, i) => out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true));
  return new Blob([out], { type: "audio/wav" });
}

async function recordAndSend(lang, { maxMs, silenceMs, onMicError, onReady }, onCancel) {
  let stop = () => {};
  let dropped = false;
  const cancel = () => {
    dropped = true;
    onCancel();
    if (cancelActive === cancel) cancelActive = null;
    stop();
  };
  cancelActive = cancel;

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    if (cancelActive === cancel) cancelActive = null;
    onMicError?.(e.name === "NotFoundError" ? "audio-capture" : "not-allowed");
    return null;
  }
  const ac = new AudioContext();
  let timer = null;
  try {
    if (dropped) return null;
    const meter = ac.createAnalyser();
    ac.createMediaStreamSource(stream).connect(meter);
    ac.resume().catch(() => {});
    const samples = new Float32Array(meter.fftSize);
    const mimeType = RECORD_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 32000 } : undefined);
    const parts = [];
    rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
    const stopped = new Promise((r) => { rec.onstop = r; });
    stop = () => rec.state !== "inactive" && rec.stop();
    rec.start();
    onReady?.();

    const began = Date.now();
    let room = null;
    let lastLoud = 0;
    timer = setInterval(() => {
      meter.getFloatTimeDomainData(samples);
      const level = Math.sqrt(samples.reduce((a, x) => a + x * x, 0) / samples.length);
      // The room level follows quiet quickly and loudness slowly, so a running tractor is not taken for speech.
      room = room === null ? level : level < room ? room * 0.7 + level * 0.3 : room * 0.99 + level * 0.01;
      const now = Date.now();
      if (level > MIN_LEVEL && level > room * SPEECH_OVER_NOISE) lastLoud = now;
      if (now - began > maxMs || (lastLoud && now - lastLoud > silenceMs)) stop();
    }, 60);
    await stopped;
    if (dropped || !parts.length) return null;

    const wav = await toWav16k(new Blob(parts, { type: rec.mimeType || mimeType || "audio/webm" }));
    if (dropped) return null;
    const res = await fetch(`/api/listen?lang=${lang.slice(0, 2)}`, { method: "POST", headers: { "Content-Type": "audio/wav" }, body: wav, signal: AbortSignal.timeout(10000) });
    if (!res.ok) {
      // Down or out of quota: go back to what the browser offers.
      if (res.status !== 400) serverSpeech = false;
      return null;
    }
    const { text, engine } = await res.json();
    return text && !dropped ? { text, display: text, confidence: 1, via: "voice", engine } : null;
  } catch {
    return null;
  } finally {
    clearInterval(timer);
    stream.getTracks().forEach((t) => t.stop());
    ac.close().catch(() => {});
    if (cancelActive === cancel) cancelActive = null;
  }
}

export function stopListening() {
  cancelActive?.();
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

// One audio element for every clip. iPhones only let a page play sound from an
// element that was first started inside a tap, so unlockAudio() runs on the tap
// and the same element is reused afterwards.
const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
const isIOS = typeof navigator !== "undefined" && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
let player = null;
let endClip = null;
let unlocked = false;

export function unlockAudio() {
  iphoneMissed = false; // a fresh tap: let the line open the mic by itself again
  player ??= new Audio();
  if (unlocked) return;
  unlocked = true;
  player.src = SILENCE;
  player.play().catch(() => {});
  if (isIOS && canSpeak) speechSynthesis.speak(new SpeechSynthesisUtterance(" "));
}

// Play a pre-recorded clip. Resolves true when it played to the end. If the
// browser refuses the address, the clip is fetched whole and played from memory.
export function playClip(url) {
  player ??= new Audio();
  endClip?.(true);
  return new Promise((resolve) => {
    let blobUrl = null;
    let over = false;
    const done = (ok) => {
      if (over) return;
      over = true;
      if (endClip === done) endClip = null;
      player.onended = player.onerror = null;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      resolve(ok);
    };
    endClip = done;
    const from = (src) => {
      player.pause();
      player.onended = () => done(true);
      player.src = src;
      return player.play();
    };
    from(url)
      .catch(async () => {
        if (over) return;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`clip ${res.status}`);
        const blob = await res.blob();
        if (over) return;
        blobUrl = URL.createObjectURL(blob);
        await from(blobUrl);
      })
      .then(() => {
        // Playing now; a later decode error ends the clip instead of hanging the line.
        if (!over) player.onerror = () => done(false);
      })
      .catch(() => done(false));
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
  player?.pause();
  endClip?.(true);
  if (canSpeak) speechSynthesis.cancel();
}
