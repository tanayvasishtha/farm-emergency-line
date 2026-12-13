"""Pre-record every fixed line in the language packs as an MP3.

The first-aid text never changes at runtime, so it is recorded once with neural
voices and shipped with the app. Every phone then hears the same clear voice,
offline, with no API key. Lines that change per call are recorded in parts: one
clip per hospital, per distance and per emergency. Only the place name in the 108
line still uses the phone's own speech engine.

Usage (maintainers only, needs network once):
    pip install edge-tts
    python scripts/make_audio.py
Writes data/audio/<lang>/<id>.mp3 and data/audio/index.json.
"""

import asyncio
import csv
import hashlib
import json
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parent.parent
PACKS = ROOT / "data" / "packs"
OUT = ROOT / "data" / "audio"
VOICES = {"mr": "mr-IN-AarohiNeural", "hi": "hi-IN-SwaraNeural", "kn": "kn-IN-SapnaNeural", "en": "en-IN-NeerjaNeural"}
RATE = "-8%"  # slightly slower: the listener is panicking


def fill(template: str, **values: str) -> str:
    for key, value in values.items():
        template = template.replace("{" + key + "}", value)
    return template


# Distances as the app says them: each km up to 30, then every 5 (see spokenKm in flow.js).
DISTANCES = [*range(1, 31), *range(35, 121, 5)]


def part_lines(pack: dict, hospitals: list[str]) -> list[str]:
    """The pieces of the hospital and 108 lines. flow.js splits the same way."""
    say = pack["say"]
    name_part, km_part = say["hospitalLine"].split(", ", 1)
    call_part, place_part = say["card108"].split(". ", 1)
    lines = [fill(name_part, hospital=h) + "." for h in hospitals]
    lines += [fill(km_part, km=str(km)) for km in DISTANCES]
    lines += [fill(call_part, name=e["name"]) + "." for e in pack["emergencies"].values()]
    lines.append(fill(place_part, place=pack["ui"]["placeUnknown"]))
    return lines


def fixed_lines(pack: dict) -> list[str]:
    say = pack["say"]
    # Every prompt without a {placeholder}; templated ones are filled below.
    lines = [v for v in say.values() if "{" not in v]
    for answers in pack.get("faq", {}).values():
        lines += list(answers.values())
    for e in pack["emergencies"].values():
        lines += e["do_not"] + e["do_now"]
        lines.append(fill(say["confirm"], name=e["name"]))
        lines.append(fill(say["second"], name=e["name"]))
    return list(dict.fromkeys(lines))


def clip_id(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8")).hexdigest()[:12]


async def record(text: str, voice: str, path: Path, sem: asyncio.Semaphore) -> None:
    if path.exists() and path.stat().st_size > 0:
        return
    async with sem:
        for attempt in range(4):
            try:
                await edge_tts.Communicate(text, voice, rate=RATE).save(str(path))
                return
            except Exception:
                path.unlink(missing_ok=True)
                if attempt == 3:
                    raise
                await asyncio.sleep(2 * (attempt + 1))


async def main() -> None:
    index: dict[str, dict[str, str]] = {}
    sem = asyncio.Semaphore(4)
    jobs = []
    with (ROOT / "data" / "hospitals.csv").open(encoding="utf-8", newline="") as f:
        hospitals = list(csv.DictReader(f))
    for lang, voice in VOICES.items():
        pack = json.loads((PACKS / f"{lang}.json").read_text(encoding="utf-8"))
        folder = OUT / lang
        folder.mkdir(parents=True, exist_ok=True)
        index[lang] = {}
        names = [h.get(f"name_{lang}") or h["name"] for h in hospitals]
        for text in dict.fromkeys(fixed_lines(pack) + part_lines(pack, names)):
            name = f"{clip_id(text)}.mp3"
            index[lang][text] = f"/data/audio/{lang}/{name}"
            jobs.append(record(text, voice, folder / name, sem))
    await asyncio.gather(*jobs)
    # Drop clips whose text no longer exists in the packs.
    keep = {Path(url).name for lang in index.values() for url in lang.values()}
    for old in OUT.glob("*/*.mp3"):
        if old.parent.name == "ivr":  # phone-line menu prompts, made separately
            continue
        if old.name not in keep:
            old.unlink()
    (OUT / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{sum(len(v) for v in index.values())} clips in {OUT}")


if __name__ == "__main__":
    asyncio.run(main())
