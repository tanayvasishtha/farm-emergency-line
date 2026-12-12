import { PhoneIcon, MicIcon, OctagonXIcon, CircleCheckBigIcon, HospitalIcon, ShieldCheckIcon, LockIcon, HeartHandshakeIcon, MapIcon, WifiOffIcon, LanguagesIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

const STEPS = [
  { icon: MicIcon, title: "Say what happened", text: "One sentence in Marathi, Hindi or Kannada. \"माझ्या वडिलांना साप चावला.\"" },
  { icon: OctagonXIcon, title: "Hear what not to do", text: "No cutting, no tight cloth, no healer. The harmful steps come first." },
  { icon: CircleCheckBigIcon, title: "Hear what to do now", text: "Short spoken steps with a picture on each, for people who can't read." },
  { icon: HospitalIcon, title: "Go to the right hospital", text: "The nearest government hospital of the right kind, with a reminder to call first, plus a ready line for 108 and one tap to family." },
];

const EMERGENCIES = ["🐍 Snakebite", "🦂 Scorpion", "🧪 Pesticide", "🐕 Dog bite", "☀️ Heat stroke", "❤️ Chest pain", "🧠 Stroke", "🩸 Bleeding", "🔥 Burns", "🦴 Fractures", "🌊 Drowning", "⚡ Electric shock", "🌀 Fits", "💨 Breathing", "🤰 Labour", "🤒 Fever, pain"];

export default function About() {
  return (
    <div className="min-h-full bg-background text-foreground">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-5">
        <a href="/" className="flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-xl bg-[oklch(0.255_0.03_135)] text-[oklch(0.97_0.012_85)]">
            <PhoneIcon className="size-4" />
          </span>
          <span className="font-semibold">Farm Emergency Line</span>
        </a>
        <nav className="flex items-center gap-4 text-sm">
          <a href="#districts" className="hidden text-muted-foreground hover:text-foreground sm:inline">For districts</a>
          <a href="#safety" className="hidden text-muted-foreground hover:text-foreground sm:inline">Safety</a>
          <a href="/phone" className="hidden text-muted-foreground hover:text-foreground sm:inline">Phone line</a>
          <Button asChild className="rounded-full">
            <a href="/">Open the line</a>
          </Button>
        </nav>
      </header>

      <section className="mx-auto max-w-5xl px-5 pt-10 pb-14">
        <p className="mb-4 text-sm font-bold uppercase tracking-[0.16em] text-primary">Free · Marathi · हिंदी · ಕನ್ನಡ</p>
        <h1 className="max-w-3xl text-5xl font-semibold tracking-tight text-balance sm:text-6xl">Say what happened. Hear what to do.</h1>
        <p className="mt-5 max-w-2xl text-xl text-pretty text-muted-foreground">
          A voice line for the first minutes of a rural emergency, for the family member holding the phone who can't search, read or type in that moment.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild size="lg" className="h-12 rounded-full px-6 text-base">
            <a href="/">Try it now</a>
          </Button>
          <Button asChild size="lg" variant="outline" className="h-12 rounded-full px-6 text-base">
            <a href="/phone">Hear the phone line</a>
          </Button>
        </div>
      </section>

      <section className="border-y bg-card/60">
        <div className="mx-auto grid max-w-5xl gap-6 px-5 py-12 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <div key={s.title}>
              <div className="mb-3 flex items-center gap-2">
                <span className="grid size-8 place-items-center rounded-full bg-[oklch(0.255_0.03_135)] text-sm font-bold text-[oklch(0.97_0.012_85)]">{i + 1}</span>
                <s.icon className="size-5 text-primary" />
              </div>
              <h3 className="text-lg font-semibold">{s.title}</h3>
              <p className="mt-1 text-muted-foreground">{s.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-5 py-14">
        <h2 className="text-3xl font-semibold tracking-tight">Fifteen emergencies and a general triage</h2>
        <p className="mt-2 max-w-2xl text-muted-foreground">Anything else it hears, like fever or vomiting, gets the danger signs that mean 108, and otherwise the PHC or the free 104 doctor line.</p>
        <div className="mt-6 flex flex-wrap gap-2">
          {EMERGENCIES.map((e) => (
            <span key={e} className="rounded-full border bg-card px-4 py-2 text-sm font-medium">{e}</span>
          ))}
        </div>
        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          <div className="rounded-3xl border bg-card p-5"><LanguagesIcon className="mb-2 size-5 text-primary" /><h3 className="font-semibold">Mixed languages</h3><p className="mt-1 text-sm text-muted-foreground">Marathi, Hindi and Kannada, even mixed in one sentence.</p></div>
          <div className="rounded-3xl border bg-card p-5"><WifiOffIcon className="mb-2 size-5 text-primary" /><h3 className="font-semibold">Advice works offline</h3><p className="mt-1 text-sm text-muted-foreground">Recorded voices, pictures and the hospital list stay on the phone after the first visit.</p></div>
          <div className="rounded-3xl border bg-card p-5"><PhoneIcon className="mb-2 size-5 text-primary" /><h3 className="font-semibold">Basic phones too</h3><p className="mt-1 text-sm text-muted-foreground">A phone line gives the same flow to families without a smartphone.</p></div>
        </div>
      </section>

      <section id="districts" className="bg-[oklch(0.255_0.03_135)] text-[oklch(0.97_0.012_85)]">
        <div className="mx-auto grid max-w-5xl gap-10 px-5 py-14 md:grid-cols-2">
          <div>
            <p className="mb-3 text-sm font-bold uppercase tracking-[0.16em] text-[#fbc79f]">For district health offices</p>
            <h2 className="text-3xl font-semibold tracking-tight">See every case the same day</h2>
            <p className="mt-3 text-[oklch(0.85_0.02_85)]">
              Snakebite became a notifiable disease in Maharashtra in August 2026. Every call logs the emergency type, district and time, with location rounded to about 5 km, on a live map with hotspot alerts and a CSV export for reporting.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Button asChild className="rounded-full bg-[oklch(0.97_0.012_85)] text-[oklch(0.255_0.03_135)] hover:bg-white">
                <a href="/district"><MapIcon />Open the district view</a>
              </Button>
            </div>
          </div>
          <div className="grid gap-3">
            <div className="rounded-3xl bg-white/10 p-5"><HeartHandshakeIcon className="mb-2 size-5" /><h3 className="font-semibold">ASHA mode</h3><p className="mt-1 text-sm text-[oklch(0.85_0.02_85)]">ASHA workers use the same line for a family; the case is tagged to their village.</p></div>
            <div className="rounded-3xl bg-white/10 p-5"><h3 className="font-semibold">Free for families. Licensed to districts.</h3><p className="mt-1 text-sm text-[oklch(0.85_0.02_85)]">A district pays for its hospital list and case log; CSR funds and sugar mills sponsor camps. A new state needs one language pack and one hospital list.</p></div>
          </div>
        </div>
      </section>

      <section id="safety" className="mx-auto max-w-5xl px-5 py-14">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-3xl border bg-card p-6">
            <ShieldCheckIcon className="mb-2 size-6 text-[var(--go)]" />
            <h2 className="text-2xl font-semibold">No AI writes medical advice</h2>
            <p className="mt-2 text-muted-foreground">Every line is fixed text from national guidance (NCDC, MoHFW, the National Snakebite Management Protocol, Indian Red Cross). Speech recognition turns voice into words; a simple matcher picks the checked script. Unknown questions go to 104, and silence twice opens the 108 card.</p>
          </div>
          <div className="rounded-3xl border bg-card p-6">
            <LockIcon className="mb-2 size-6 text-[var(--go)]" />
            <h2 className="text-2xl font-semibold">Private by default</h2>
            <p className="mt-2 text-muted-foreground">We store no audio and no words. Family numbers stay on the phone. The browser's speech service hears the voice to turn it into text, like any voice search. The case log keeps only type, district, language, time and a 5 km area.</p>
          </div>
        </div>
        <p className="mt-6 text-sm text-muted-foreground">First aid follows national guidelines. It does not replace a doctor. In any doubt, call 108.</p>
      </section>

      <footer className="border-t">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-sm text-muted-foreground">
          <span>Farm Emergency Line · Built for India Runs on Voice</span>
          <span className="flex gap-4">
            <a href="https://github.com/tanayvasishtha/farm-emergency-line" className="hover:text-foreground">Code</a>
            <a href="/district" className="hover:text-foreground">District view</a>
            <a href="/phone" className="hover:text-foreground">Phone line</a>
          </span>
        </div>
      </footer>
    </div>
  );
}
