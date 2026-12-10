import { useEffect, useState } from "react";
import { MicIcon, CheckIcon, XIcon, Share2Icon, CopyIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { prepareKeywords, matchEmergency } from "@/lib/matcher.js";
import { listen, canListen } from "@/lib/speech.js";
import { cn } from "@/lib/utils";

// Guided test for friends and family: eight picture prompts, the person says
// what they would say in that emergency in their own words, and sees whether
// the line understood. At the end one tap shares a short result text (what was
// heard, what was matched) on WhatsApp to whoever is running the test. Nothing
// is stored on our server.

type Lang = "mr" | "hi" | "kn";
type Keywords = ReturnType<typeof prepareKeywords>;
type Result = { id: string; heard: string; got: string | null };

const PROMPTS: { id: string; icon: string; scene: Record<Lang, string> }[] = [
  { id: "snake", icon: "🐍", scene: { mr: "शेतात काम करताना पायाला काहीतरी लांब, काळं चावलं", hi: "खेत में काम करते हुए पैर पर किसी लंबे काले जीव ने डसा", kn: "ಹೊಲದಲ್ಲಿ ಕೆಲಸ ಮಾಡುವಾಗ ಉದ್ದದ ಕಪ್ಪು ಜೀವಿ ಕಾಲಿಗೆ ಕಚ್ಚಿತು" } },
  { id: "scorpion", icon: "🦂", scene: { mr: "दगडाखाली हात घातला आणि नांगी असलेल्या किड्याने डंख मारला", hi: "पत्थर के नीचे हाथ डाला और डंक वाले कीड़े ने डंक मारा", kn: "ಕಲ್ಲಿನ ಕೆಳಗೆ ಕೈ ಹಾಕಿದಾಗ ಕೊಂಡಿಯ ಕೀಟ ಕುಟುಕಿತು" } },
  { id: "pesticide", icon: "🧪", scene: { mr: "फवारणीची बाटली तोंडाला लावली", hi: "छिड़काव वाली बोतल मुंह से लगा ली", kn: "ಸಿಂಪಡಿಸುವ ಬಾಟಲಿಯನ್ನು ಬಾಯಿಗೆ ಹಾಕಿಕೊಂಡ" } },
  { id: "dog", icon: "🐕", scene: { mr: "रस्त्यावरच्या प्राण्याने मुलाच्या पायाला दात लावले", hi: "गली के जानवर ने बच्चे के पैर पर दांत गड़ा दिए", kn: "ಬೀದಿ ಪ್ರಾಣಿ ಮಗುವಿನ ಕಾಲಿಗೆ ಹಲ್ಲು ಹಾಕಿತು" } },
  { id: "heat", icon: "☀️", scene: { mr: "दुपारी उन्हात काम करताना कुणी कोसळलं", hi: "दोपहर की तेज़ धूप में काम करते हुए कोई गिर पड़ा", kn: "ಮಧ್ಯಾಹ್ನದ ಬಿಸಿಲಿನಲ್ಲಿ ಕೆಲಸ ಮಾಡುವಾಗ ಯಾರೋ ಕುಸಿದು ಬಿದ್ದರು" } },
  { id: "chest", icon: "❤️", scene: { mr: "आजोबा छाती धरून बसले आहेत", hi: "दादाजी सीना पकड़कर बैठे हैं", kn: "ಅಜ್ಜ ಎದೆ ಹಿಡಿದು ಕುಳಿತಿದ್ದಾರೆ" } },
  { id: "burn", icon: "🔥", scene: { mr: "चुलीजवळ गरम पाणी अंगावर सांडलं", hi: "चूल्हे के पास गरम पानी शरीर पर गिर गया", kn: "ಒಲೆಯ ಬಳಿ ಬಿಸಿ ನೀರು ಮೈಮೇಲೆ ಬಿತ್ತು" } },
  { id: "general", icon: "🤒", scene: { mr: "मुलाचं अंग दोन दिवसांपासून गरम आहे", hi: "बच्चे का बदन दो दिन से गरम है", kn: "ಮಗುವಿನ ಮೈ ಎರಡು ದಿನದಿಂದ ಬಿಸಿಯಾಗಿದೆ" } },
];

const T: Record<Lang, Record<string, string>> = {
  mr: { title: "आवाज चाचणी", lead: "8 चित्रं दिसतील. असं घडलं तर तुम्ही फोनला काय सांगाल, ते तुमच्या शब्दांत बोला.", start: "सुरू करा", speak: "बोला", listening: "ऐकतोय…", heard: "ऐकलं", ok: "समजलं", miss: "चुकलं", next: "पुढे", done: "धन्यवाद!", score: "{n} पैकी {k} समजलं", send: "निकाल WhatsApp वर पाठवा", copy: "कॉपी करा", nomic: "या ब्राउझरमध्ये माइक नाही. फोनवर Chrome मध्ये उघडा." },
  hi: { title: "आवाज़ टेस्ट", lead: "8 तस्वीरें दिखेंगी. ऐसा हो तो आप फ़ोन को क्या कहेंगे, अपने शब्दों में बोलिए.", start: "शुरू करें", speak: "बोलिए", listening: "सुन रहा हूं…", heard: "सुना", ok: "समझा", miss: "चूका", next: "आगे", done: "धन्यवाद!", score: "{n} में से {k} समझा", send: "नतीजे WhatsApp पर भेजें", copy: "कॉपी करें", nomic: "इस ब्राउज़र में माइक नहीं है. फ़ोन पर Chrome में खोलिए." },
  kn: { title: "ಧ್ವನಿ ಪರೀಕ್ಷೆ", lead: "8 ಚಿತ್ರಗಳು ಬರುತ್ತವೆ. ಹೀಗಾದರೆ ನೀವು ಫೋನ್‌ಗೆ ಏನು ಹೇಳುತ್ತೀರಿ, ನಿಮ್ಮ ಮಾತಿನಲ್ಲಿ ಹೇಳಿ.", start: "ಶುರು ಮಾಡಿ", speak: "ಹೇಳಿ", listening: "ಕೇಳುತ್ತಿದ್ದೇನೆ…", heard: "ಕೇಳಿದ್ದು", ok: "ಅರ್ಥವಾಯಿತು", miss: "ತಪ್ಪಿತು", next: "ಮುಂದೆ", done: "ಧನ್ಯವಾದ!", score: "{n} ರಲ್ಲಿ {k} ಅರ್ಥವಾಯಿತು", send: "ಫಲಿತಾಂಶ WhatsApp ನಲ್ಲಿ ಕಳುಹಿಸಿ", copy: "ನಕಲಿಸಿ", nomic: "ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಮೈಕ್ ಇಲ್ಲ. ಫೋನ್‌ನಲ್ಲಿ Chrome ನಲ್ಲಿ ತೆರೆಯಿರಿ." },
};
const SPEECH: Record<Lang, string> = { mr: "mr-IN", hi: "hi-IN", kn: "kn-IN" };
const LABEL: Record<Lang, string> = { mr: "मराठी", hi: "हिंदी", kn: "ಕನ್ನಡ" };

export default function Test() {
  const [kw, setKw] = useState<Keywords | null>(null);
  const [lang, setLang] = useState<Lang | null>(null);
  const [step, setStep] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Result[]>([]);
  const [last, setLast] = useState<Result | null>(null);

  useEffect(() => {
    fetch("/data/keywords.json").then((r) => r.json()).then((raw) => setKw(prepareKeywords(raw)));
  }, []);

  const t = T[lang ?? "mr"];
  const p = PROMPTS[step];

  async function speak() {
    if (!lang || !kw || !p) return;
    setBusy(true);
    setLast(null);
    const res = await listen(SPEECH[lang], { maxMs: 9000, silenceMs: 1600 });
    setBusy(false);
    if (!res?.text) return;
    const got = matchEmergency(res.text, kw).primary as string | null;
    const r = { id: p.id, heard: res.display || res.text, got };
    setLast(r);
    setResults((prev) => [...prev.filter((x) => x.id !== p.id), r]);
  }

  const summary = () =>
    [`FEL-TEST ${lang} ${new Date().toISOString().slice(0, 10)}`, ...results.map((r) => `${r.id}|${r.got ?? "none"}|${r.heard}`)].join("\n");
  const okCount = results.filter((r) => r.got === r.id).length;

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col gap-5 bg-background px-5 py-6 text-foreground">
      <header>
        <h1 className="text-2xl font-semibold">Farm Emergency Line · {t.title}</h1>
        {step === -1 && <p className="mt-1 text-muted-foreground">{t.lead}</p>}
      </header>

      {!canListen && <p className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{t.nomic}</p>}

      {step === -1 && (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-3 gap-2">
            {(["mr", "hi", "kn"] as Lang[]).map((l) => (
              <button
                key={l}
                onClick={() => setLang(l)}
                className={cn("h-14 rounded-2xl border text-lg font-semibold", lang === l ? "bg-[oklch(0.255_0.03_135)] text-[oklch(0.97_0.012_85)]" : "bg-card")}
              >
                {LABEL[l]}
              </button>
            ))}
          </div>
          <Button className="h-14 rounded-2xl text-lg" disabled={!lang || !kw} onClick={() => setStep(0)}>
            {t.start}
          </Button>
        </div>
      )}

      {p && lang && (
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="text-sm text-muted-foreground tabular-nums">{step + 1} / {PROMPTS.length}</div>
          <div className="text-7xl">{p.icon}</div>
          <p className="text-xl leading-snug font-medium text-balance">{p.scene[lang]}</p>
          <button
            onClick={speak}
            disabled={busy}
            className={cn("grid size-28 place-items-center rounded-full text-white shadow-lg transition-transform active:scale-95", busy ? "animate-pulse bg-[var(--go)]" : "bg-primary")}
            aria-label={t.speak}
          >
            <MicIcon className="size-10" />
          </button>
          <div className="min-h-6 text-sm text-muted-foreground">{busy ? t.listening : t.speak}</div>
          {last && (
            <div className={cn("w-full rounded-2xl border p-4 text-left", last.got === p.id ? "border-[var(--go)]/40 bg-[var(--go-bg)]" : "border-[var(--stop)]/40 bg-[var(--stop-bg)]")}>
              <div className="flex items-center gap-2 font-semibold">
                {last.got === p.id ? <CheckIcon className="size-4" /> : <XIcon className="size-4" />}
                {last.got === p.id ? t.ok : t.miss}
              </div>
              <div className="mt-1 text-sm">{t.heard}: “{last.heard}”</div>
            </div>
          )}
          <Button variant="outline" className="h-12 w-full rounded-2xl" onClick={() => { setLast(null); setStep((s) => s + 1); }}>
            {t.next}
          </Button>
        </div>
      )}

      {step >= PROMPTS.length && lang && (
        <div className="flex flex-col gap-3 text-center">
          <div className="text-5xl">🙏</div>
          <h2 className="text-2xl font-semibold">{t.done}</h2>
          <p className="text-lg">{t.score.replace("{n}", String(results.length)).replace("{k}", String(okCount))}</p>
          <Button asChild className="h-14 rounded-2xl bg-[#25D366] text-lg font-semibold text-[#0b3d1f] hover:bg-[#25D366]/90">
            <a href={`https://wa.me/?text=${encodeURIComponent(summary())}`} target="_blank" rel="noopener noreferrer">
              <Share2Icon />
              {t.send}
            </a>
          </Button>
          <Button variant="outline" className="h-12 rounded-2xl" onClick={() => navigator.clipboard?.writeText(summary())}>
            <CopyIcon />
            {t.copy}
          </Button>
        </div>
      )}
    </div>
  );
}
