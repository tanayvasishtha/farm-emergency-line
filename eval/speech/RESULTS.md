# End-to-end speech test

**First run, before any fixes: 272/288 (94%)** (Marathi 97%, Hindi 100%, Kannada 86%; noise made no difference).
The 13 Kannada misses showed four real gaps: words written joined together ("ಚೇಳುಕುಟುಕಿದೆ"), Kannada case endings longer than the matcher allowed ("ಬೆಂಕಿಯಲ್ಲಿ"), a different spelling of stroke ("ಪಾಶ್ವವಾಯು"), and "ಉಸಿರಾಡಲು" not covered by "ಉಸಿರು". After fixing those, on the same clips (so this second number is optimistic):

Run: raw-2026-12-10.json. 288 clips: 16 situations (15 emergencies + general illness) x 3 languages x 2 neural voices (one male, one female) x 3 sound conditions.
Each clip went through Google Chrome's own speech recognition (the engine the app uses), then the app's matcher. A clip counts as correct only if the matched emergency is the one the sentence described.

Limits: the voices are synthetic, not villagers; the noise is synthetic wind and engine hum. Real speakers are measured separately on /test.

| Condition | Marathi | Hindi | Kannada | All |
|---|---|---|---|---|
| Clean | 31/32 (97%) | 32/32 (100%) | 32/32 (100%) | **95/96 (99%)** |
| Farm noise, moderate (about 10 dB below speech) | 31/32 (97%) | 32/32 (100%) | 32/32 (100%) | **95/96 (99%)** |
| Farm noise, loud (about 4 dB below speech) | 31/32 (97%) | 32/32 (100%) | 32/32 (100%) | **95/96 (99%)** |
| **All** | 93/96 (97%) | 96/96 (100%) | 96/96 (100%) | **285/288 (99%)** |

## Misses (3)

| Lang | Condition | Expected | Got | Chrome heard |
|---|---|---|---|---|
| mr | clean | burn | none | (nothing) |
| mr | noise10 | burn | none | (nothing) |
| mr | noise4 | burn | none | (nothing) |
