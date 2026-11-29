import { useEffect, useMemo, useState } from "react";
import { DownloadIcon, MicIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { prepareKeywords, matchEmergency } from "@/lib/matcher.js";
import { listen } from "@/lib/speech.js";
import { Shell } from "./Shell";

type Phrase = { text: string; lang: string; expect: string | null; at: string };
type Keywords = ReturnType<typeof prepareKeywords>;

const OPTIONS: [string, string][] = [
  ["snake", "Snakebite"],
  ["scorpion", "Scorpion"],
  ["pesticide", "Pesticide"],
  ["dog", "Dog bite"],
  ["heat", "Heat stroke"],
  ["", "Should not match"],
];

export default function EvalPage() {
  const [kw, setKw] = useState<Keywords | null>(null);
  const [phrases, setPhrases] = useState<Phrase[]>(() => JSON.parse(localStorage.getItem("fel.recorded") || "[]"));
  const [expect, setExpect] = useState("snake");
  const [lang, setLang] = useState("mr-IN");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/data/keywords.json").then((r) => r.json()).then((raw) => setKw(prepareKeywords(raw)));
  }, []);

  useEffect(() => localStorage.setItem("fel.recorded", JSON.stringify(phrases)), [phrases]);

  const scored = useMemo(
    () => phrases.map((p) => ({ ...p, got: kw ? (matchEmergency(p.text, kw).primary as string | null) : null })),
    [phrases, kw]
  );
  const ok = scored.filter((p) => p.got === p.expect).length;

  async function record() {
    setBusy(true);
    const res = await listen(lang, { maxMs: 8000, silenceMs: 1500 });
    setBusy(false);
    if (!res?.text) return;
    setPhrases((prev) => [...prev, { text: res.text, lang: lang.slice(0, 2), expect: expect || null, at: new Date().toISOString() }]);
  }

  function download() {
    const body = { _note: "Transcripts from real speakers, collected with consent on /eval. Text only, no audio.", phrases };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(body, null, 2)], { type: "application/json" }));
    a.download = "recorded.json";
    a.click();
  }

  return (
    <Shell title="Phrase test" subtitle="Collect real speakers and measure the matcher">
      <p className="text-sm text-muted-foreground">
        Pick what happened, press Record, and let the speaker say it their own way. Each phrase is matched with the same code the line uses.
        Download the set as <code>eval/recorded.json</code> and run <code>node eval/run.mjs</code>.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <select value={expect} onChange={(e) => setExpect(e.target.value)} className="h-11 rounded-xl border bg-card px-3">
          {OPTIONS.map(([v, l]) => (
            <option key={l} value={v}>
              {l}
            </option>
          ))}
        </select>
        <select value={lang} onChange={(e) => setLang(e.target.value)} className="h-11 rounded-xl border bg-card px-3">
          <option value="mr-IN">Marathi</option>
          <option value="hi-IN">Hindi</option>
          <option value="kn-IN">Kannada</option>
        </select>
        <Button size="lg" className="h-11 rounded-xl" onClick={record} disabled={busy || !kw}>
          <MicIcon />
          {busy ? "Listening…" : "Record"}
        </Button>
        <Button size="lg" variant="outline" className="h-11 rounded-xl" onClick={download} disabled={!phrases.length}>
          <DownloadIcon />
          Download JSON
        </Button>
        {phrases.length > 0 && (
          <Badge variant="secondary" className="h-8 px-3 text-base tabular-nums">
            {ok}/{phrases.length} correct
          </Badge>
        )}
      </div>
      <Card className="py-2 shadow-none">
        <CardContent className="px-2">
          {!scored.length && <p className="p-3 text-sm text-muted-foreground">No phrases yet.</p>}
          <ul className="divide-y">
            {[...scored].reverse().map((p, i) => (
              <li key={p.at + i} className="flex items-center gap-3 px-2 py-2.5">
                <span className="min-w-0 flex-1 truncate">{p.text}</span>
                <span className="text-xs text-muted-foreground">
                  {p.expect ?? "none"} → {p.got ?? "none"}
                </span>
                <Badge variant={p.got === p.expect ? "secondary" : "destructive"}>{p.got === p.expect ? "ok" : "miss"}</Badge>
                <button
                  aria-label="Delete"
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => setPhrases((prev) => prev.filter((x) => x !== phrases[phrases.length - 1 - i]))}
                >
                  <Trash2Icon className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </Shell>
  );
}
