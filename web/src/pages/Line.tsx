import { Component, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  MicIcon,
  PhoneIcon,
  RotateCcwIcon,
  SendIcon,
  SkipForwardIcon,
  HospitalIcon,
  MapPinIcon,
  OctagonXIcon,
  CircleCheckBigIcon,
  WifiOffIcon,
  CheckIcon,
  MessageCircleQuestionIcon,
  Share2Icon,
  SettingsIcon,
  UsersIcon,
  TimerIcon,
} from "lucide-react";
import { Setup, type Profile } from "@/components/Setup";
import { loadProfile, savedContacts, applyBigText } from "@/lib/profile.js";
import type { PersonaState } from "@/components/ai-elements/persona";
import { Conversation, ConversationContent, ConversationScrollButton } from "@/components/ai-elements/conversation";
import { Message, MessageContent } from "@/components/ai-elements/message";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { LANGS, createFlow, loadData } from "@/lib/flow.js";
import { submitTyped, canHear, unlockAudio, tapToListen } from "@/lib/speech.js";
import { cueFor } from "@/lib/cues.js";

// The animated orb (Rive, WebGL) loads after the page so the line itself appears at once.
// If the orb's chunk can't download (bad network, new deploy) only the orb is
// lost, never the whole screen.
const Persona = lazy(() =>
  import("@/components/ai-elements/persona")
    .then((m) => ({ default: m.Persona }))
    .catch(() => ({ default: () => null }))
);

class OrbBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

type Kind = "say" | "heard" | "donot" | "donow" | "hospital" | "card108" | "badge" | "answer";
type Item = { id: number; kind: Kind; title?: string; lines: string[]; meta?: Record<string, unknown> };
type Lang = "mr" | "hi" | "kn" | "en";
type Data = Awaited<ReturnType<typeof loadData>>;
type UiText = Record<string, any>;
type OrbVariant = "opal" | "mana" | "halo" | "glint" | "command" | "obsidian";

const ORB = (new URLSearchParams(window.location.search).get("orb") as OrbVariant) || "opal";
const LANG_LABEL: Record<Lang, string> = { mr: "मराठी", hi: "हिंदी", kn: "ಕನ್ನಡ", en: "English" };
// Ten big tiles on the home screen; every other emergency is reached by voice.
const TILES = ["snake", "scorpion", "pesticide", "dog", "heat", "chest", "bleeding", "burn", "fracture", "general"] as const;
const ICON: Record<string, string> = {
  snake: "🐍", scorpion: "🦂", pesticide: "🧪", dog: "🐕", heat: "☀️",
  chest: "❤️", stroke: "🧠", bleeding: "🩸", burn: "🔥", fracture: "🦴",
  drowning: "🌊", shock: "⚡", seizure: "🌀", breathing: "💨", labour: "🤰", general: "🤒",
};

// One tap sends a full sentence, exactly as if it had been spoken.
const PHRASE: Record<Lang, Record<string, string>> = {
  mr: {
    snake: "साप चावला", scorpion: "विंचू चावला", pesticide: "फवारणीचं औषध पिलं", dog: "कुत्रा चावला", heat: "उन्हात चक्कर येऊन पडला",
    chest: "छातीत खूप दुखतंय", bleeding: "खूप रक्त येतंय", burn: "हात भाजला", fracture: "पडला, हाड मोडलं", general: "खूप ताप आहे",
  },
  hi: {
    snake: "सांप ने काटा", scorpion: "बिच्छू ने काटा", pesticide: "कीटनाशक दवाई पी ली", dog: "कुत्ते ने काटा", heat: "धूप में चक्कर आकर गिर गया",
    chest: "सीने में बहुत दर्द है", bleeding: "बहुत खून बह रहा है", burn: "हाथ जल गया", fracture: "गिर गया, हड्डी टूटी", general: "तेज़ बुखार है",
  },
  kn: {
    snake: "ಹಾವು ಕಚ್ಚಿದೆ", scorpion: "ಚೇಳು ಕುಟುಕಿತು", pesticide: "ಕೀಟನಾಶಕ ಕುಡಿದ", dog: "ನಾಯಿ ಕಚ್ಚಿದೆ", heat: "ಬಿಸಿಲಿನಲ್ಲಿ ತಲೆ ಸುತ್ತು ಬಂದು ಬಿದ್ದ",
    chest: "ಎದೆ ನೋವು ಇದೆ", bleeding: "ತುಂಬಾ ರಕ್ತ ಬರುತ್ತಿದೆ", burn: "ಕೈ ಸುಟ್ಟಿದೆ", fracture: "ಬಿದ್ದು ಮೂಳೆ ಮುರಿದಿದೆ", general: "ತುಂಬಾ ಜ್ವರ ಇದೆ",
  },
  en: {
    snake: "A snake bit him", scorpion: "A scorpion stung her", pesticide: "He drank pesticide", dog: "A dog bit my child", heat: "He collapsed in the sun",
    chest: "Bad chest pain", bleeding: "Bleeding a lot", burn: "Hand got burnt", fracture: "Fell, broken bone", general: "High fever",
  },
};

const STEP_OF: Partial<Record<Kind, number>> = { badge: 0, donot: 1, donow: 2, hospital: 3, card108: 4 };

function startLang(): Lang {
  const saved = localStorage.getItem("fel.lang") as Lang | null;
  if (saved && LANGS.includes(saved)) return saved;
  const nav = (navigator.language || "").slice(0, 2) as Lang;
  // English is offered on the language bar but never picked on its own: most phones here are set to English.
  return nav !== "en" && LANGS.includes(nav) ? nav : "mr";
}

function OrbFallback({ state }: { state: PersonaState }) {
  return (
    <div
      className={cn(
        "size-full rounded-full bg-[radial-gradient(circle_at_35%_30%,oklch(0.86_0.11_70),oklch(0.62_0.19_42)_50%,oklch(0.38_0.12_35))] shadow-[0_30px_80px_-20px_oklch(0.56_0.18_40/0.7)] transition-transform duration-500",
        state === "listening" && "animate-pulse",
        state === "speaking" && "scale-[1.04]"
      )}
    />
  );
}

export default function Line() {
  const [data, setData] = useState<Data | null>(null);
  const [lang, setLang] = useState<Lang>(startLang);
  const [status, setStatus] = useState<PersonaState>("idle");
  const [items, setItems] = useState<Item[]>([]);
  // The red button dials the number for where the phone is, once a 108 card knows it.
  const ambulance = (items.findLast((it) => it.kind === "card108")?.meta?.number as string | undefined) || "108";
  const [highlight, setHighlight] = useState<{ id: number; index: number }>({ id: -1, index: -1 });
  const [interim, setInterim] = useState("");
  const [typed, setTyped] = useState("");
  const [running, setRunning] = useState(false);
  // Keep the screen on while the line is talking or listening, so the phone
  // does not lock in the middle of the advice. Released when it stops.
  useEffect(() => {
    if (!running || !("wakeLock" in navigator)) return;
    let lock: { release: () => Promise<void> } | null = null;
    let done = false;
    const take = () =>
      (navigator as Navigator & { wakeLock: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock
        .request("screen")
        .then((l) => {
          if (done) l.release().catch(() => {});
          else lock = l;
        })
        .catch(() => {});
    take();
    // The browser drops the lock when the page is hidden; take it again on return.
    const back = () => document.visibilityState === "visible" && !done && take();
    document.addEventListener("visibilitychange", back);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", back);
      lock?.release().catch(() => {});
    };
  }, [running]);
  const [orbFailed, setOrbFailed] = useState(false);
  const [orbLoaded, setOrbLoaded] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [micError, setMicError] = useState("");
  const [mode, setMode] = useState<"flow" | "questions" | "done">("flow");
  const [profile, setProfile] = useState<Profile>(() => loadProfile() as Profile);
  const [setupOpen, setSetupOpen] = useState(false);
  const [answerMs, setAnswerMs] = useState<number | null>(null);
  useEffect(() => applyBigText(profile.bigText), [profile.bigText]);
  const nextId = useRef(1);

  useEffect(() => {
    loadData().then(setData);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  const flow = useMemo(() => {
    if (!data) return null;
    return createFlow(data, {
      status: (s: string) => setStatus(s as PersonaState),
      add: (item: Omit<Item, "id">) => {
        const id = nextId.current++;
        setItems((prev) => [...prev, { ...item, id }]);
        return id;
      },
      update: (id: number, meta: Record<string, unknown>) =>
        setItems((prev) => prev.map((it) => (it.id === id ? { ...it, meta: { ...it.meta, ...meta } } : it))),
      highlight: (id: number, index: number) => setHighlight({ id, index }),
      interim: (t: string) => setInterim(t),
      micError: (code: string) => setMicError(code),
      mode: (m: string) => setMode(m as "questions" | "done"),
      timing: (ms: number) => setAnswerMs(ms),
    });
  }, [data]);

  // Fetch recorded clips in the background so the service worker caches them
  // and the advice still plays with no signal later. First the prompts and the
  // five farm emergencies (about 1 MB), then every other clip for this language
  // (about 9 MB), a few at a time. The second step is skipped on data saver or 2G.
  useEffect(() => {
    const clips = (data?.clips as Record<string, Record<string, string>> | undefined)?.[lang] ?? {};
    const p = data?.packs[lang];
    if (!p || !("serviceWorker" in navigator)) return;
    const texts: string[] = [...Object.values(p.say as Record<string, string>)];
    for (const e of ["snake", "scorpion", "pesticide", "dog", "heat"]) {
      const em = p.emergencies[e];
      if (em) texts.push(...em.do_not, ...em.do_now);
    }
    // The app's own code loaded before the service worker took over, so it was
    // not cached. Fetch it again now so the very first visit is enough offline.
    const code = performance
      .getEntriesByType("resource")
      .map((r) => r.name)
      .filter((u) => u.startsWith(location.origin + "/assets/"));
    const first = [...code, ...texts.map((t) => clips[t]).filter(Boolean)];
    const rest = Object.values(clips).filter((u) => !first.includes(u));
    const net = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    const light = net?.saveData || /2g/.test(net?.effectiveType || "");
    let stop = false;
    const pull = async (urls: string[]) => {
      for (let i = 0; i < urls.length && !stop; i += 4) {
        await Promise.all(urls.slice(i, i + 4).map((u) => fetch(u).catch(() => {})));
      }
    };
    const t = window.setTimeout(async () => {
      await pull(first);
      if (!light) await pull(rest);
    }, 4000);
    return () => {
      stop = true;
      window.clearTimeout(t);
    };
  }, [data, lang]);

  useEffect(() => {
    flow?.setLang(lang);
    localStorage.setItem("fel.lang", lang);
    document.documentElement.lang = lang;
  }, [flow, lang]);

  const start = useCallback(async () => {
    if (!flow || flow.isRunning()) return;
    unlockAudio();
    // After an emergency, the mic asks a follow-up first instead of wiping the screen.
    if (flow.hasEmergency()) {
      setMicError("");
      setRunning(true);
      const res = await flow.listenAgain();
      setRunning(flow.isRunning());
      if (!res?.fresh) return;
      submitTyped(res.fresh);
    }
    setItems([]);
    setMicError("");
    setMode("flow");
    setAnswerMs(null);
    setRunning(true);
    await flow.run();
    setRunning(flow.isRunning());
  }, [flow]);

  const reset = useCallback(() => {
    flow?.reset();
    setItems([]);
    setRunning(false);
    setHighlight({ id: -1, index: -1 });
  }, [flow]);

  const send = useCallback(
    (text: string) => {
      const t = text.trim();
      if (!t) return;
      setTyped("");
      unlockAudio();
      const answering = flow?.followUp(t);
      if (answering) {
        setRunning(true);
        answering.then(() => setRunning(flow!.isRunning()));
        return;
      }
      // Text sent before the flow starts is kept and used as the first answer.
      if (!submitTyped(t) && !flow?.isRunning()) start();
    },
    [flow, start]
  );

  const pack = data?.packs[lang];
  const ui: UiText | undefined = pack?.ui;
  const started = items.length > 0;
  const step = items.reduce((max, it) => Math.max(max, STEP_OF[it.kind] ?? -1), -1);
  const canSkip = running && step >= 0 && (mode === "flow" || status === "speaking");
  const micLabel = status === "listening" ? ui?.listening : status === "speaking" ? ui?.speaking : ui?.tap;

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-background text-foreground">
      {/* warm field glow behind everything */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[520px] bg-[radial-gradient(60%_60%_at_50%_0%,oklch(0.9_0.07_70/0.55),transparent)]" />

      <header className="relative z-10 flex items-center justify-between gap-2 px-3 pt-4 pb-2 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="hidden size-9 shrink-0 place-items-center rounded-xl sm:grid bg-[oklch(0.255_0.03_135)] text-[oklch(0.97_0.012_85)] shadow-sm">
            <PhoneIcon className="size-4" />
          </span>
          <div className="leading-tight">
            <h1 className="text-[13px] font-semibold tracking-tight sm:text-[15px] sm:whitespace-nowrap">Farm Emergency Line</h1>
            <p className="text-xs text-muted-foreground">First aid by voice · {ambulance}</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
        <button
          onClick={() => setSetupOpen(true)}
          aria-label={ui?.setupTitle}
          className="relative grid size-11 place-items-center rounded-full border bg-card/80 shadow-sm backdrop-blur hover:bg-card"
        >
          <SettingsIcon className="size-[18px]" />
          {savedContacts(profile).length > 0 && <span className="absolute top-2 right-2 size-2 rounded-full bg-[var(--go)]" />}
        </button>
        <nav className="flex gap-0.5 rounded-full border bg-card/80 p-1 shadow-sm backdrop-blur" aria-label="Language">
          {(LANGS as Lang[]).map((l) => (
            <button
              key={l}
              onClick={() => {
                reset();
                setLang(l);
              }}
              aria-pressed={l === lang}
              className={cn(
                "min-h-9 rounded-full px-1.5 text-sm sm:px-3.5 transition-all",
                l === lang ? "bg-[oklch(0.255_0.03_135)] font-semibold text-[oklch(0.97_0.012_85)] shadow" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {l === "en" ? (
                <>
                  <span className="sm:hidden">EN</span>
                  <span className="hidden sm:inline">English</span>
                </>
              ) : (
                LANG_LABEL[l]
              )}
            </button>
          ))}
        </nav>
        </div>
      </header>

      <main
        className={cn(
          "relative z-10 mx-auto flex min-h-0 w-full flex-1 flex-col px-4 sm:px-6",
          started ? "max-w-5xl lg:grid lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-8" : "max-w-xl overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        )}
      >
        {/* ---- left: orb, status, tiles ---- */}
        <section className={cn("flex flex-col items-center", started ? "gap-3 py-3 lg:sticky lg:top-0 lg:justify-center lg:py-8" : "gap-5 pt-6 pb-4 sm:pt-10 [@media(min-width:640px)_and_(max-height:1000px)]:gap-3 [@media(min-width:640px)_and_(max-height:1000px)]:pt-4")}>
          {!started && ui && (
            <div className="text-center">
              <h2 className="text-3xl [@media(max-height:700px)]:text-2xl font-semibold tracking-tight text-balance sm:text-4xl">{ui.headline}</h2>
              <p className="mx-auto mt-2 max-w-sm text-base text-pretty text-muted-foreground">{ui.lead}</p>
              {lang !== "en" && <p className="mx-auto mt-1.5 max-w-sm text-xs text-pretty text-muted-foreground/80" lang="en">
                Say what happened in Marathi, Hindi or Kannada, like "saap chavla" (snakebite). For English, tap EN above.
              </p>}
            </div>
          )}

          <button
            onClick={() => (running && status === "listening" ? tapToListen() : start())}
            disabled={!flow || (running && status !== "listening")}
            aria-label={micLabel}
            className={cn(
              "group relative grid shrink-0 place-items-center rounded-full outline-none transition-all duration-500 focus-visible:ring-4 focus-visible:ring-ring/40 disabled:cursor-default",
              started ? "size-28 lg:size-52 [@media(max-height:700px)]:size-20" : "size-52 sm:size-60 [@media(min-width:640px)_and_(max-height:1000px)]:size-44 [@media(max-height:760px)]:size-40"
            )}
          >
            {!running && <span aria-hidden className="absolute inset-[-10px] rounded-full border-2 border-primary/25 motion-safe:animate-[halo_2.4s_ease-out_infinite]" />}
            <div className={cn("absolute inset-0 transition-opacity duration-500", orbLoaded && !orbFailed ? "opacity-0" : "opacity-100")}>
              <OrbFallback state={status} />
            </div>
            {!orbFailed && (
              <div className="absolute inset-0">
                <OrbBoundary onError={() => setOrbFailed(true)}>
                  <Suspense fallback={null}>
                    <Persona state={status} variant={ORB} className="size-full" onLoad={() => setOrbLoaded(true)} onLoadError={() => setOrbFailed(true)} />
                  </Suspense>
                </OrbBoundary>
              </div>
            )}
            {!running && (
              <span className="relative grid size-[72px] place-items-center rounded-full bg-[oklch(0.255_0.03_135)] text-[oklch(0.97_0.012_85)] shadow-xl ring-4 ring-white/40 transition-transform group-hover:scale-105 group-active:scale-95">
                <MicIcon className="size-8" />
              </span>
            )}
          </button>

          <StatusPill status={status} label={micLabel} interim={interim} listening={ui?.listening} />

          {!canHear() && ui && <p className="text-center text-sm text-destructive">{ui.notSupported}</p>}
          {canHear() && micError && ui && (
            <p role="alert" className="max-w-xs rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-2 text-center text-sm text-destructive">
              {ui.micBlocked}
            </p>
          )}

          {!started && ui && (
            <div className="w-full">
              <p className="mb-2 text-center text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">{ui.orTap}</p>
              <div className="grid grid-cols-5 gap-2">
                {TILES.map((e) => (
                  <button
                    key={e}
                    onClick={() => send(PHRASE[lang][e])}
                    className="flex min-h-[84px] [@media(min-width:640px)_and_(max-height:1000px)]:min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-2xl border bg-card/90 px-1 py-2.5 shadow-[0_1px_0_oklch(0_0_0/0.04)] transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md active:translate-y-0 active:scale-[0.98]"
                  >
                    <span className="text-[28px] leading-none" aria-hidden>
                      {ICON[e]}
                    </span>
                    <span className="text-[13px] leading-tight font-medium text-balance">{ui.tiles[e]}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {!started && ui && savedContacts(profile).length === 0 && (
            <button
              onClick={() => setSetupOpen(true)}
              className="flex w-full items-center gap-3 rounded-2xl border border-dashed border-primary/40 bg-primary/5 px-4 py-3 text-left transition-colors hover:bg-primary/10"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
                <UsersIcon className="size-4" />
              </span>
              <span className="text-sm font-semibold">{ui.setupCta}</span>
            </button>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2">
            {pack && !pack.reviewed && !started && (
              <Badge variant="outline" className="border-dashed bg-card/60 font-normal text-muted-foreground">
                {ui?.reviewNote}
              </Badge>
            )}
            {!started && ui && (
              <Badge variant="outline" className="bg-card/60 font-normal text-muted-foreground">
                <WifiOffIcon className="size-3" />
                {ui.offline}
              </Badge>
            )}
            {!online && <Badge variant="destructive">offline</Badge>}
          </div>
        </section>

        {/* ---- right: progress + conversation ---- */}
        {started && (
          <section className="flex min-h-0 min-w-0 flex-1 flex-col">
            {ui && (
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <Stepper steps={ui.steps.map((s: string) => (s === "108" ? ambulance : s))} current={step} />
                </div>
                {answerMs !== null && (
                  <span className="flex shrink-0 items-center gap-1 rounded-full border bg-card/80 px-2.5 py-1 text-xs font-medium tabular-nums text-muted-foreground">
                    <TimerIcon className="size-3" />
                    {String(ui.timing).replace("{s}", (answerMs / 1000).toFixed(1))}
                  </span>
                )}
              </div>
            )}
            <Conversation className="min-h-0 flex-1">
              <ConversationContent className="gap-3 px-0 pt-3 pb-6">
                {items.map((item) => (
                  <FeedItem key={item.id} item={item} highlight={highlight} ui={ui} contacts={savedContacts(profile)} />
                ))}
              </ConversationContent>
              <ConversationScrollButton />
            </Conversation>
            {mode === "questions" && ui && (
              <div className="flex flex-col gap-2 border-t pt-3 pb-1">
                <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  <MessageCircleQuestionIcon className="size-3.5" />
                  {ui.askTitle}
                </span>
                <div className="flex flex-wrap gap-2">
                  {(ui.sampleQs as string[]).map((q) => (
                    <button
                      key={q}
                      onClick={() => send(q)}
                      className="rounded-full border bg-card px-3.5 py-2 text-sm font-medium shadow-sm transition-colors hover:border-primary/40 hover:bg-primary/5"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}
      </main>

      <footer className="relative z-10 border-t bg-background/85 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-md sm:px-6">
        <div className="mx-auto flex max-w-xl flex-col gap-2">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              send(typed);
            }}
          >
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={ui?.typeHint}
              aria-label="Type or dictate with Wispr Flow"
              className="h-12 min-w-0 flex-1 rounded-2xl border bg-card px-4 text-base shadow-sm outline-none transition-shadow placeholder:text-muted-foreground/80 focus-visible:ring-4 focus-visible:ring-ring/25"
            />
            <Button type="submit" size="icon" className="size-12 rounded-2xl" aria-label={ui?.send}>
              <SendIcon />
            </Button>
          </form>
          <div className="flex gap-2">
            <Button variant="outline" className={cn("h-12 rounded-2xl bg-card text-base", canSkip ? "w-12 shrink-0" : "flex-1")} onClick={reset} aria-label={ui?.again}>
              <RotateCcwIcon />
              {!canSkip && ui?.again}
            </Button>
            {canSkip && (
              <Button variant="outline" className="h-12 flex-1 rounded-2xl border-primary/40 bg-primary/10 text-base font-semibold text-primary" onClick={() => flow?.next()}>
                {ui?.next}
                <SkipForwardIcon />
              </Button>
            )}
            <Button asChild className="h-12 rounded-2xl bg-destructive px-6 text-lg font-bold text-white shadow-[0_8px_20px_-8px_oklch(0.52_0.2_27/0.8)] hover:bg-destructive/90">
              <a href={`tel:${ambulance}`}>
                <PhoneIcon />
                {ambulance}
              </a>
            </Button>
          </div>
          <p className="text-center text-[11px] text-muted-foreground">
            First-aid text follows national guidelines (NCDC, MoHFW). It does not replace a doctor. In any doubt, call {ambulance}.{" "}
            <a href="/about" className="underline underline-offset-2">About</a>
          </p>
        </div>
      </footer>
      <Setup open={setupOpen} onClose={() => setSetupOpen(false)} profile={profile} onSave={setProfile} ui={ui} />
    </div>
  );
}

function StatusPill({ status, label, interim, listening }: { status: PersonaState; label?: string; interim: string; listening?: string }) {
  const tone =
    status === "listening"
      ? "border-[var(--go)]/30 bg-[var(--go-bg)] text-[var(--go)]"
      : status === "speaking"
        ? "border-primary/30 bg-primary/10 text-primary"
        : status === "thinking"
          ? "border-border bg-muted text-muted-foreground"
          : "border-border bg-card/80 text-foreground";
  return (
    <div className={cn("flex min-h-11 max-w-full items-center gap-2 rounded-full border px-4 py-2 text-base font-medium shadow-sm backdrop-blur transition-colors", tone)}>
      {status === "listening" && (
        <span className="flex h-4 items-end gap-[3px]" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="w-[3px] rounded-full bg-current motion-safe:animate-[bounce_0.9s_ease-in-out_infinite]" style={{ height: `${8 + (i % 2) * 6}px`, animationDelay: `${i * 0.12}s` }} />
          ))}
        </span>
      )}
      {status === "listening" ? (
        interim ? <span className="truncate italic">{interim}</span> : <Shimmer>{listening ?? "…"}</Shimmer>
      ) : (
        <span className="truncate">{label}</span>
      )}
    </div>
  );
}

function Stepper({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="flex items-center gap-1 overflow-x-auto pt-2 pb-1 text-xs">
      {steps.map((s, i) => {
        const done = i < current;
        const now = i === current;
        return (
          <li key={s} className="flex shrink-0 items-center gap-1">
            <span
              className={cn(
                "flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium transition-colors",
                done && "border-transparent bg-[oklch(0.255_0.03_135)] text-[oklch(0.97_0.012_85)]",
                now && "border-primary/40 bg-primary/10 text-primary",
                !done && !now && "bg-card/70 text-muted-foreground"
              )}
            >
              {done ? <CheckIcon className="size-3" /> : <span className="tabular-nums">{i + 1}</span>}
              {s}
            </span>
            {i < steps.length - 1 && <span className={cn("h-px w-3", done ? "bg-foreground/40" : "bg-border")} />}
          </li>
        );
      })}
    </ol>
  );
}

// Message for the family: what happened, where, and a map pin. They are often
// the first to arrive, before 108.
function whatsappLink(item: Item, to = "") {
  const here = item.meta?.here as { lat: number; lon: number } | null | undefined;
  const lines = [`🚨 ${item.meta?.name ?? ""}`, `📍 ${item.meta?.place ?? ""}`];
  if (here) lines.push(`https://maps.google.com/?q=${here.lat.toFixed(5)},${here.lon.toFixed(5)}`);
  lines.push("Farm Emergency Line · 108");
  return `https://wa.me/${to}?text=${encodeURIComponent(lines.join("\n"))}`;
}

type SavedContact = { name: string; phone: string; wa: string };

function FeedItem({ item, highlight, ui, contacts = [] }: { item: Item; highlight: { id: number; index: number }; ui: UiText | undefined; contacts?: SavedContact[] }) {
  if (item.kind === "say") {
    return (
      <Message from="assistant">
        <MessageContent className="text-[15px] leading-relaxed text-muted-foreground">{item.lines[0]}</MessageContent>
      </Message>
    );
  }
  if (item.kind === "heard") {
    return (
      <Message from="user">
        <MessageContent className="rounded-2xl! bg-[oklch(0.255_0.03_135)]! text-base text-[oklch(0.97_0.012_85)]!">
          <span className="text-[11px] uppercase tracking-wider opacity-60">
            {ui?.heard}
            {item.meta?.via === "typed" ? " · typed" : item.meta?.engine ? ` · ${item.meta.engine}` : " · voice"}
          </span>
          <span>“{item.lines[0]}”</span>
        </MessageContent>
      </Message>
    );
  }
  if (item.kind === "answer") {
    return (
      <div className="flex gap-3 rounded-3xl border border-primary/20 bg-primary/5 p-4">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
          <MessageCircleQuestionIcon className="size-4" />
        </span>
        <p className="text-lg leading-snug font-medium text-pretty">{item.lines[0]}</p>
      </div>
    );
  }
  if (item.kind === "badge") {
    const e = item.meta?.emergency as string;
    return (
      <div className="flex justify-center py-1">
        <span className="inline-flex items-center gap-2 rounded-full border bg-card px-4 py-2 text-base font-semibold shadow-sm">
          <span aria-hidden>{ICON[e]}</span>
          {item.lines[0]}
        </span>
      </div>
    );
  }
  if (item.kind === "donot" || item.kind === "donow") {
    const stop = item.kind === "donot";
    return (
      <div
        className={cn(
          "overflow-hidden rounded-3xl border shadow-sm",
          stop ? "border-[var(--stop)]/20 bg-[var(--stop-bg)]" : "border-[var(--go)]/20 bg-[var(--go-bg)]"
        )}
      >
        <div className={cn("flex items-center gap-2 px-5 py-3 text-sm font-bold uppercase tracking-[0.12em] text-white", stop ? "bg-[var(--stop)]" : "bg-[var(--go)]")}>
          {stop ? <OctagonXIcon className="size-4" /> : <CircleCheckBigIcon className="size-4" />}
          {item.title}
        </div>
        <ol className="flex flex-col gap-1 p-3">
          {item.lines.map((line, i) => {
            const now = highlight.id === item.id && highlight.index === i;
            return (
              <li
                key={i}
                className={cn(
                  "flex gap-3 rounded-2xl px-3 py-2.5 text-[19px] leading-snug font-medium transition-all duration-300 sm:text-xl",
                  now ? "bg-white shadow-sm" : "bg-transparent"
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 grid size-7 shrink-0 place-items-center rounded-full text-sm font-bold",
                    stop ? "bg-[var(--stop)]/15 text-[var(--stop)]" : "bg-[var(--go)]/15 text-[var(--go)]",
                    now && (stop ? "bg-[var(--stop)] text-white" : "bg-[var(--go)] text-white")
                  )}
                >
                  {i + 1}
                </span>
                <span className="text-pretty">{line}</span>
                {cueFor(line) && (
                  <span aria-hidden className="ml-auto shrink-0 pl-2 text-2xl leading-none">
                    {cueFor(line)}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    );
  }
  if (item.kind === "hospital") {
    const h = item.meta?.hospital as { name: string; district: string; town?: string; phone?: string; lat: number; lon: number } | undefined;
    const links = item.meta?.links as { maps: string; find: string } | undefined;
    return (
      <div className="rounded-3xl border bg-card p-5 shadow-sm">
        <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
          <HospitalIcon className="size-4" />
          {item.title}
        </div>
        <p className="text-lg leading-snug font-semibold text-pretty">{item.lines[0]}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Badge variant="secondary">{h?.district}</Badge>
          {typeof item.meta?.drive === "string" && <Badge variant="secondary">{item.meta.drive}</Badge>}
          <Badge variant="outline">{ui?.callConfirm}</Badge>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">{h?.name}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {h && links && (
            <Button asChild variant="outline" className="h-11 rounded-2xl">
              <a href={`https://www.google.com/maps/dir/?api=1&destination=${h.lat},${h.lon}`} target="_blank" rel="noreferrer">
                <MapPinIcon />
                {links.maps}
              </a>
            </Button>
          )}
          {h?.phone ? (
            <Button asChild variant="outline" className="h-11 rounded-2xl">
              <a href={`tel:${h.phone}`}>
                <PhoneIcon />
                {ui?.callHospital}
              </a>
            </Button>
          ) : (
            h &&
            links && (
              <Button asChild variant="outline" className="h-11 rounded-2xl">
                <a href={`https://www.google.com/search?q=${encodeURIComponent(`${h.name} ${h.district} phone number`)}`} target="_blank" rel="noreferrer">
                  <PhoneIcon />
                  {links.find}
                </a>
              </Button>
            )
          )}
        </div>
      </div>
    );
  }
  if (item.kind === "card108") {
    return (
      <div className="rounded-3xl bg-[oklch(0.255_0.03_135)] p-5 text-[oklch(0.97_0.012_85)] shadow-lg">
        <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] opacity-70">
          <MapPinIcon className="size-4" />
          {item.title}
        </div>
        <p className="text-lg leading-snug font-semibold text-pretty">{item.lines[0]}</p>
        <Button asChild className="mt-4 h-14 w-full rounded-2xl bg-destructive text-lg font-bold text-white hover:bg-destructive/90">
          <a href={`tel:${(item.meta?.number as string) || "108"}`}>
            <PhoneIcon />
            {(item.meta?.callLabel as string) || ui?.call108}
          </a>
        </Button>
        {typeof item.meta?.or112 === "string" && (
          <a href="tel:112" className="mt-2 block text-center text-sm font-semibold underline underline-offset-4 opacity-80">
            {item.meta.or112}
          </a>
        )}
        {contacts.length > 0 ? (
          contacts.map((c) => (
            <div key={c.wa} className="mt-2 grid grid-cols-[1fr_auto] gap-2">
              <Button asChild className="h-12 rounded-2xl bg-[#25D366] text-base font-semibold text-[#0b3d1f] hover:bg-[#25D366]/90">
                <a href={whatsappLink(item, c.wa)} target="_blank" rel="noopener noreferrer">
                  <Share2Icon />
                  <span className="truncate">{String(ui?.whatsappPerson).replace("{name}", c.name || c.phone)}</span>
                </a>
              </Button>
              <Button asChild variant="outline" className="h-12 rounded-2xl border-white/30 bg-white/10 text-[oklch(0.97_0.012_85)] hover:bg-white/20" aria-label={String(ui?.callPerson).replace("{name}", c.name || c.phone)}>
                <a href={`tel:+${c.wa}`}>
                  <PhoneIcon />
                </a>
              </Button>
            </div>
          ))
        ) : (
          <Button asChild className="mt-2 h-12 w-full rounded-2xl bg-[#25D366] text-base font-semibold text-[#0b3d1f] hover:bg-[#25D366]/90">
            <a href={whatsappLink(item)} target="_blank" rel="noopener noreferrer">
              <Share2Icon />
              {ui?.shareFamily}
            </a>
          </Button>
        )}
      </div>
    );
  }
  return null;
}
