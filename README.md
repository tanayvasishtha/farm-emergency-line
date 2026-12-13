# Farm Emergency Line

Say what happened, hear what to do. A family member in rural Maharashtra says one sentence in Marathi, Hindi or Kannada ("saap chavla", "isne spray ki dawai pi li", "papa ke seene mein dard hai", "ಹಾವು ಕಚ್ಚಿದೆ"). Within seconds the app works out which emergency it is and speaks back what not to do, what to do now, the nearest government hospital that can treat it, and a ready line to read out to 108.

It covers 15 emergencies: snakebite, scorpion sting, pesticide poisoning, dog bite, heat stroke, chest pain, stroke, heavy bleeding, burns, broken bones, drowning, electric shock, fits, choking or breathing trouble, and labour. Anything else it hears (fever, headache, vomiting) gets a general health triage: the danger signs that mean 108, otherwise the PHC or the free 104 doctor helpline. Only silence twice in a row sends the person straight to 108.

Built for the Scaler x Wispr Flow "India Runs on Voice" hackathon. Theme: Healthcare access. State: Maharashtra.

Live: https://farm-emergency-line.onrender.com (Chrome, allow the mic; add `?at=17.45,73.40` to try it as if near Chiplun)

Demo video: https://youtu.be/FuI7I5Y7Hdk (the caller in the demo is a synthetic Marathi and Hindi voice fed into Chrome's own speech recognition; everything after that is the live app)

[![The Marathi start screen: a voice orb to press and speak, and tap buttons for snake, scorpion, pesticide, dog bite, heat, chest pain, bleeding, burns, broken bones and fever](docs/hero.png)](https://farm-emergency-line.onrender.com)

## The problem

Maharashtra recorded 38,491 snakebite cases and 282 deaths in 2024-25, and made snakebite a notifiable disease in August 2026 (Free Press Journal, 18 Aug 2026). India loses about 58,000 people a year to snakebite (Million Death Study, eLife 2020). In the first minutes families often do the wrong thing: a tight tourniquet, cutting the wound, a faith healer, then a hospital with no anti-venom. Pesticide poisoning during spraying, scorpion stings, dog bites and heat stroke follow the same pattern. The person holding the phone is panicking, often can't read well, and has their hands on the patient. Typing is the wrong input.

## How it works

1. **Listen.** Browser speech recognition (`mr-IN`, `hi-IN`, `kn-IN`) with up to 3 alternatives per phrase. A text box accepts typed text or Wispr Flow dictation as the same input. Optional server engines: set `WISPR_API_KEY` (Wispr Flow's Voice Interface API) and/or `SARVAM_API_KEY` (Sarvam Saaras v4, fallback), and the server forwards a short 16 kHz clip with the emergency words as context (`listen.js`). The app uses them when the browser has no recognition (Firefox, some iPhones), when Chrome's engine is unreachable, and for the second try after a first try that was not understood. Without a key nothing changes. Audio is never stored; with a key set it goes to that provider for transcription, as Chrome's own recognition goes to Google.
2. **Match** (`web/src/lib/matcher.js`). Normalises script and spelling (nukta, anusvara, punctuation), then looks for words that name an emergency (saap, vinchu, aushadh, kutra, oon) across all language packs at once, so mixed Marathi-Hindi-English works. Words that only describe ("chavla", "padla") count only when they point to one emergency. Small spelling slips are tolerated. Two emergencies in one sentence are ordered by danger (pesticide, snake, heat, scorpion, dog).
3. **Confirm.** One short question ("साप चावला, बरोबर?"). Silence counts as yes, because speed matters more.
4. **Speak fixed guidance.** Every fixed line is pre-recorded with neural Marathi, Hindi and Kannada voices (`scripts/make_audio.py`, 450 clips in `data/audio`), so every phone hears the same clear voice, offline. The hospital and 108 lines are recorded in parts too (each hospital, each distance, each emergency: 840 clips in all), so only the place name falls back to the phone's own voice. English (added for visitors and mixed-language families) uses the phone's own English voice. "Do not" first, then "do now", from `data/packs/<lang>.json`. The text is fixed and taken from national guidelines (sources in `data/emergencies.json`). No AI writes medical advice.
5. **Hospital.** GPS plus `data/hospitals.csv`: the nearest government hospital, named in the caller's language ("उपजिल्हा रुग्णालय चिपळूण"), with the right capability (anti-venom for snakebite, ICU for pesticide, rabies vaccine for dog bite). Labelled "call to confirm".
6. **108 card.** The emergency and the location, read aloud, with a call button, and a button that sends the same text plus a map pin to family on WhatsApp (in a village the first help is often a relative with a bike). No GPS: it asks for the village or town name.
7. **Follow-up questions by voice.** After the 108 card the person can keep asking: "पाणी देऊ का?", "haldi laga dein?", "किती वेळ धरू?", "पैसे लागतील का?". Eight topics (water, home remedies, healer, ice, tablets, cost, how long, moving the patient) have fixed answers per emergency in all three languages, also recorded. Anything else gets "call 104 for a doctor".
8. **Screen.** Each instruction line carries a picture (✂️ don't cut, 🪢 don't tie, 💧 water, 🏥 hospital, 🚑 108) so people who can't read still follow it. React with Vercel's AI Elements (shadcn/ui): an animated voice orb (Persona) that follows listening and speaking, a conversation feed, quick-tap phrases for people who would rather tap than speak. The orb loads after the page, and a plain CSS orb stands in when offline.
9. **Log.** `POST /api/log` stores only the emergency type, district, language and time. `/district` shows the counts for a district health office.

Failure paths: two empty listens go straight to the 108 card. Speech that names no known emergency gets one clarifying question, then the general health triage.

## Product around the line

- **Family setup (30 seconds).** Save up to two family numbers on the phone. The 108 card then shows "WhatsApp Aai" and a call button for each, with the emergency, place and a map pin already written. A "send to your parents" link lets a younger relative set it up on an elder's phone. Numbers never leave the phone.
- **ASHA mode.** An ASHA worker turns it on once with her name and village; cases she logs are tagged to that village for the district view.
- **District view** (`/district`). Map of cases (location rounded to about 5 km), hotspot alerts (3 or more of the same emergency in a district in 7 days), cases logged by ASHA workers, and a CSV export for notifiable-disease reporting. A clearly labelled sample week shows the full view when the free host's log is empty.
- **Phone line for basic phones** (`/voice/*`, simulator at `/phone`). The same flow as a phone call: press 1, 2 or 3 for Marathi, Hindi or Kannada, say what happened, hear the same recorded steps, ask one question. The server answers in Twilio's call markup (TwiML), so pointing a Twilio number's voice webhook at `https://<host>/voice/incoming` makes it live; no keys are stored here.
- **Product page** (`/about`): how it works, for district health offices, safety and privacy.
- **Answer time** on screen: seconds from understanding the emergency to the first first-aid step.

## Results

`node eval/run.mjs` runs every phrase through the same matcher the app uses.

| Set | Phrases | Correct |
|---|---|---|
| Seed set written by us (`eval/phrases.json`): all 15 emergencies and the general triage, Marathi, Hindi, Kannada and English, mixed language, two emergencies in one sentence, accidents, swallowed kerosene, an unseen bite in the field, fainting, and sentences that must not match (including Nagpur, Sapna, head/heat, daya/dawa, saanp/saans, bhaula, which earlier versions got wrong) | 135 | 135 (100%) |
| Follow-up questions (`eval/questions.json`): eight topics, three languages, romanised text, 2 that must not match | 26 | 26 (100%) |
| **Spoken, end to end** (`eval/speech/`): 16 situations x Marathi, Hindi, Kannada x 2 neural voices x clean / moderate / loud farm noise, through Chrome's own speech recognition then the matcher. Details in [eval/speech/RESULTS.md](eval/speech/RESULTS.md) | 288 clips (48 sentences) | First run 272 (94%); noise made no difference. After fixing 4 Kannada gaps the run exposed: 285 (99%) |
| Real speakers (collected on `/test`) | _pending_ | _pending_ |

The seed set is self-written, so 100% only shows the rules do what we meant. The real-speaker set is the number that counts, and it will replace this line.

## Run it

```bash
docker compose up --build
```

Open http://localhost:3000 in Chrome (speech recognition needs Chrome or Edge, or an optional `WISPR_API_KEY` / `SARVAM_API_KEY` for other browsers). No keys, no `.env` needed.

Without Docker (Node 20+):

```bash
cd web && npm ci && npm run build && cd ..
node server.js
```

Pages: `/` the line, `/district` the case log, `/eval` record real phrases and check the matcher.

## Adding a language or an emergency

- New language: copy `data/packs/mr.json`, translate, add words to `data/keywords.json`, add the code to `LANGS` in `web/src/lib/flow.js`.
- New emergency: add its words to `data/keywords.json`, its lines to each pack, and its hospital need to `data/emergencies.json` (see `scripts/add_emergencies.py`), then run `python scripts/make_audio.py`.
- New district: add rows to `data/hospitals.csv`.

## Limits, said plainly

- **Medical text is not yet reviewed by a doctor.** It follows NCDC and MoHFW guidance, but every pack shows a "not reviewed" note until a clinician signs it off. Kannada was written by us and needs a native reviewer.
- **The hospital list is a seed.** 65 government hospitals: 60 across 29 of Maharashtra's 36 districts, and 5 around Bengaluru. 46 were matched to their OpenStreetMap record for location; the first 19 have approximate coordinates. Anti-venom and ICU flags are assumed from facility type and not yet checked, which is why every hospital says "call to confirm". Phone numbers are blank until verified.
- **Voices.** Everything is recorded except the place name in the 108 line, which uses the phone's installed voice: without a Marathi voice it is read by the Hindi voice, and without a Kannada voice it is shown as text only.
- **Offline.** The app shell, packs and hospital list are cached, so the guidance works with no signal. Chrome's speech recognition itself needs a connection on most phones, so offline input falls back to typing.

- **Case log on the free live link.** Render's free plan has no persistent disk, so `/district` starts empty after each deploy or sleep. Docker Compose keeps it in a volume.
- **Location for demos.** Outside the seeded districts the app does not name a far-away hospital; it says to ask 108. Add `?at=17.45,73.40` to the URL to try it as if standing near Chiplun.

## Data and licences

Code: MIT. Recorded clips were generated with Microsoft Edge neural voices (Aarohi, Swara, Sapna) through the open-source `edge-tts` tool. Hospital names are public facility names. Pain figures as cited above. Map place names, when online, from OpenStreetMap Nominatim (ODbL).
