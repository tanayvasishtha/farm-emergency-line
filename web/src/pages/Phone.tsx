import { useEffect, useRef, useState } from "react";
import { PhoneIcon, PhoneOffIcon, MicIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Shell } from "./Shell";
import { listen, submitTyped, stopListening, playClip, unlockAudio, hush } from "@/lib/speech.js";

// Simulates a phone call to the feature-phone line. It runs the exact TwiML the
// server returns to a real telephony provider: plays the same clips, takes key
// presses and speech, and follows each action, so what you hear here is what a
// caller on a basic phone hears.

type LogLine = { who: "line" | "caller" | "system"; text: string };
const SPEECH: Record<string, string> = { "mr-IN": "mr-IN", "hi-IN": "hi-IN", "kn-IN": "kn-IN" };

export default function Phone() {
  const [log, setLog] = useState<LogLine[]>([]);
  const [live, setLive] = useState(false);
  const [keypad, setKeypad] = useState(false);
  const [listening, setListening] = useState(false);
  const [typed, setTyped] = useState("");
  const clipText = useRef<Record<string, string>>({});
  const keyWaiter = useRef<((d: string | null) => void) | null>(null);
  const callId = useRef(0);

  useEffect(() => {
    fetch("/data/audio/index.json")
      .then((r) => r.json())
      .then((idx: Record<string, Record<string, string>>) => {
        for (const lang of Object.values(idx)) for (const [text, url] of Object.entries(lang)) clipText.current[url] = text;
      });
  }, []);

  const add = (who: LogLine["who"], text: string) => setLog((l) => [...l, { who, text }]);

  const play = async (url: string) => {
    const path = new URL(url, window.location.href).pathname;
    const known = clipText.current[path];
    const menu = path.match(/ivr\/menu_(\w+)/);
    add("line", known ?? (menu ? `Menu: press ${({ mr: "1 for Marathi", hi: "2 for Hindi", kn: "3 for Kannada" } as Record<string, string>)[menu[1]]}` : path.includes("end108") ? "Now call 108. Help will come faster." : "(audio)"));
    await playClip(path);
  };

  const waitKey = (ms: number) =>
    new Promise<string | null>((resolve) => {
      setKeypad(true);
      keyWaiter.current = resolve;
      setTimeout(() => {
        if (keyWaiter.current === resolve) {
          keyWaiter.current = null;
          setKeypad(false);
          resolve(null);
        }
      }, ms);
    });

  async function post(action: string, fields: Record<string, string>, id: number): Promise<void> {
    if (id !== callId.current) return;
    let xml = "";
    try {
      const res = await fetch(action, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields) });
      if (!res.ok) throw new Error(`line answered ${res.status}`);
      xml = await res.text();
    } catch {
      if (id === callId.current) end("The call dropped. Check the connection and call again.");
      return;
    }
    const doc = new DOMParser().parseFromString(xml, "text/xml");
    await run(Array.from(doc.documentElement.children), id);
    // A phone network hangs up when the instructions run out.
    if (id === callId.current) end("Call ended by the line.");
  }

  async function run(verbs: Element[], id: number): Promise<void> {
    for (const v of verbs) {
      if (id !== callId.current) return;
      if (v.tagName === "Play") await play(v.textContent || "");
      else if (v.tagName === "Say") add("line", v.textContent || "");
      else if (v.tagName === "Hangup") return end("Call ended by the line.");
      else if (v.tagName === "Redirect") return post(v.textContent || "", {}, id);
      else if (v.tagName === "Gather") {
        const inner = Array.from(v.children);
        await run(inner, id);
        if (id !== callId.current) return;
        const action = v.getAttribute("action") || "";
        const timeout = Number(v.getAttribute("timeout") || 5) * 1000;
        if ((v.getAttribute("input") || "").includes("dtmf")) {
          const d = await waitKey(timeout + 3000);
          if (d) {
            add("caller", `Pressed ${d}`);
            return post(action, { Digits: d }, id);
          }
        } else {
          setListening(true);
          const lang = SPEECH[v.getAttribute("language") || "mr-IN"] || "mr-IN";
          const heard = await listen(lang, { maxMs: timeout + 4000, silenceMs: 1500 });
          setListening(false);
          if (heard?.text) {
            add("caller", heard.display || heard.text);
            return post(action, { SpeechResult: heard.text }, id);
          }
        }
        // No input: fall through to the next verb (usually a Redirect or Hangup).
      }
    }
  }

  const call = async () => {
    unlockAudio();
    const id = ++callId.current;
    setLog([{ who: "system", text: "Calling the Farm Emergency Line…" }]);
    setLive(true);
    await post("/voice/incoming", {}, id);
  };

  const end = (why = "You hung up.") => {
    callId.current++;
    hush();
    stopListening();
    setKeypad(false);
    setListening(false);
    setLive(false);
    add("system", why);
  };

  const press = (d: string) => {
    const w = keyWaiter.current;
    keyWaiter.current = null;
    setKeypad(false);
    w?.(d);
  };

  return (
    <Shell title="Phone line simulator" subtitle="What a caller on a basic phone hears">
      <p className="text-sm text-muted-foreground">
        Families without a smartphone call a number. This page plays the exact call flow the server gives a telephony provider (Twilio voice webhook at <code>/voice/incoming</code>): pick a language with a key, say what happened, hear the same recorded steps, ask one question.
      </p>
      <div className="grid gap-6 md:grid-cols-[320px_1fr]">
        <div className="rounded-[36px] bg-[#161b13] p-3 shadow-xl">
          <div className="flex min-h-[520px] flex-col rounded-[28px] bg-[oklch(0.97_0.012_85)] p-4">
            <div className="text-center">
              <div className="text-xs uppercase tracking-widest text-muted-foreground">{live ? (listening ? "Listening…" : "On call") : "Ready"}</div>
              <div className="mt-1 text-2xl font-semibold">Farm Emergency Line</div>
            </div>
            <div className="mt-auto grid grid-cols-3 gap-2">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"].map((d) => (
                <button
                  key={d}
                  onClick={() => press(d)}
                  disabled={!keypad}
                  className="h-14 rounded-2xl border bg-card text-xl font-semibold transition-colors enabled:hover:bg-primary/10 disabled:opacity-50"
                >
                  {d}
                </button>
              ))}
            </div>
            {listening && (
              <form
                className="mt-3 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (typed.trim()) submitTyped(typed.trim());
                  setTyped("");
                }}
              >
                <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="or type what you'd say" className="h-11 min-w-0 flex-1 rounded-xl border bg-card px-3 text-sm" />
                <Button type="submit" size="icon" className="size-11 rounded-xl" aria-label="Send">
                  <MicIcon />
                </Button>
              </form>
            )}
            <div className="mt-3">
              {live ? (
                <Button onClick={() => end()} className="h-14 w-full rounded-2xl bg-destructive text-lg font-bold text-white hover:bg-destructive/90">
                  <PhoneOffIcon />
                  Hang up
                </Button>
              ) : (
                <Button onClick={call} className="h-14 w-full rounded-2xl bg-[var(--go)] text-lg font-bold text-white hover:bg-[var(--go)]/90">
                  <PhoneIcon />
                  Call
                </Button>
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          {log.map((l, i) => (
            <div
              key={i}
              className={
                l.who === "caller"
                  ? "ml-auto max-w-[85%] rounded-2xl bg-[oklch(0.255_0.03_135)] px-4 py-2.5 text-[oklch(0.97_0.012_85)]"
                  : l.who === "line"
                    ? "max-w-[85%] rounded-2xl border bg-card px-4 py-2.5"
                    : "text-center text-xs text-muted-foreground"
              }
            >
              {l.text}
            </div>
          ))}
        </div>
      </div>
    </Shell>
  );
}
