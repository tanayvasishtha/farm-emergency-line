"""Speak every test phrase with two neural voices per language, then make a
clean, a moderate-noise and a loud-noise version of each (16 kHz mono WAV).

The noise is synthetic: brown noise plus a low engine hum, to stand in for wind
and a tractor or pump nearby. Output: eval/speech/clips/ (not committed).

pip install edge-tts; ffmpeg on PATH.  python eval/speech/make_clips.py
"""
import asyncio, json, subprocess
from pathlib import Path
import edge_tts

HERE = Path(__file__).parent
OUT = HERE / "clips"
OUT.mkdir(exist_ok=True)
cfg = json.loads((HERE / "phrases.json").read_text(encoding="utf-8"))

# Noise level relative to speech: moderate about 10 dB below, loud about 4 dB below.
NOISE = {"clean": None, "noise10": 0.18, "noise4": 0.36}


def run(cmd):
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


async def main():
    noise = OUT / "_noise.wav"
    if not noise.exists():
        run(["ffmpeg", "-y", "-f", "lavfi", "-i", "anoisesrc=color=brown:amplitude=0.9:duration=30:r=16000",
             "-f", "lavfi", "-i", "sine=frequency=95:duration=30:sample_rate=16000",
             "-f", "lavfi", "-i", "sine=frequency=190:duration=30:sample_rate=16000",
             "-filter_complex", "[0][1][2]amix=inputs=3:weights=1 0.6 0.3,volume=1.4", "-ac", "1", str(noise)])
    rows = []
    sem = asyncio.Semaphore(4)

    async def speak(text, voice, mp3):
        async with sem:
            for attempt in range(4):
                if mp3.exists() and mp3.stat().st_size > 0:
                    return
                try:
                    await edge_tts.Communicate(text, voice).save(str(mp3))
                except Exception:
                    await asyncio.sleep(2 + attempt * 2)

    jobs = []
    for eid, langs in cfg["phrases"].items():
        for lang, text in langs.items():
            for v, voice in enumerate(cfg["voices"][lang]):
                mp3 = OUT / f"{eid}_{lang}_{v}.mp3"
                jobs.append(speak(text, voice, mp3))
                rows.append((eid, lang, v, voice, text, mp3))
    await asyncio.gather(*jobs)

    manifest = []
    for eid, lang, v, voice, text, mp3 in rows:
        for cond, level in NOISE.items():
            wav = OUT / f"{eid}_{lang}_{v}_{cond}.wav"
            if not wav.exists():
                if level is None:
                    run(["ffmpeg", "-y", "-i", str(mp3), "-af", "adelay=300,apad=pad_dur=0.8", "-ar", "16000", "-ac", "1", str(wav)])
                else:
                    run(["ffmpeg", "-y", "-i", str(mp3), "-i", str(noise), "-filter_complex",
                         f"[0]adelay=300,apad=pad_dur=0.8,aresample=16000[s];[1]volume={level}[n];[s][n]amix=inputs=2:duration=first:normalize=0",
                         "-ar", "16000", "-ac", "1", str(wav)])
            manifest.append({"file": wav.name, "expect": eid, "lang": lang, "voice": voice, "condition": cond, "text": text})
    (OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    print(len(manifest), "clips")


asyncio.run(main())
