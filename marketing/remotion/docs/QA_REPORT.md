# QA report — ETRA «FROM QUERY TO PREDICTION» (SQL → ML bootcamp ad)

Date: 2026-12-14 · Project: `marketing/remotion` · Composition: `ETRA-SQL-ML-PracticalJourney`

## 1. Facts — verified against the official bootcamp page

Source: `https://etra.sa/bootcamps/sql-from-database-to-machine-learning` (public API `GET /api/courses/bootcamps/sql-from-database-to-machine-learning`, read 2026-12-14).

| Fact on screen / in VO | Official value | Status |
|---|---|---|
| 20 – 24 ديسمبر | startsAt 2026-12-20T17:00Z · endsAt 2026-12-24T19:00Z (Sun–Thu, 20:00 Riyadh) | ✅ |
| 5 أيام · 10 ساعات · ساعتان يوميًا | durationMinutes 600; description: 5 days × 2 h | ✅ |
| مباشر عن بُعد | deliveryMode LIVE | ✅ |
| المستوى المتوسط | level INTERMEDIATE | ✅ |
| 95 ريال · بدلًا من 150 ريال | price 95 · compareAtPrice 150 | ✅ |
| «احجز مقعدك الآن» | enrollmentOpen true → CTA shown (switch: `facts.enrollmentOpen`) | ✅ |
| Calendar topics (day 1–5) | Official daily plan: قواعد البيانات والعلاقات · JOIN والتجميع · بناء الـ Dataset وتنظيفها · Feature Engineering (+ تطبيق مبسط على ML) · بناء النموذج وتقييمه + عرض المشروع | ✅ shortened labels, no added topics |
| Progressive project | «المشروع موزّع تدريجيًا» in official features | ✅ |

Not claimed anywhere: job guarantees, certificate wording, named libraries/algorithms (the model is labelled only “classification”), accuracy claims about real data.

⚠️ **Title wording**: the brief's end-card name «معسكر إترا من قاعدة البيانات إلى نموذج تعلم آلي: SQL بشكل عملي» differs slightly from the official page title «معسكر إترا | SQL التطبيقي: من قواعد البيانات إلى نماذج التعلم الآلي». The end card uses the brief's wording as requested; the 15 s cutdown VO says «معسكر SQL التطبيقي مع إترا» (official naming). Confirm which title marketing wants before paid distribution.

## 2. Data & model honesty

- 100% synthetic data (`scripts/build_dataset.py`, seed 20261220). No trainee/customer data used.
- The SQL on screen is the exact query executed against the synthetic SQLite DB; the 4 visible result rows, 975 total rows and 54 NULL cities are its real output.
- The model is a small regularised classifier trained on the synthetic dataset (780 train / 195 test). Shown results are the real test-set numbers: accuracy 67.2% vs baseline 49.7% (majority class), precision 64.9%, recall 75.5%. Deliberately modest; no inflated accuracy.
- The flow never implies SQL trains the model: SQL extracts → dataset is prepared → a separate model step trains/evaluates.
- On-screen label «بيانات اصطناعية · نتائج توضيحية» from 5 s to the end of the workspace; the prediction card carries «نتيجة توضيحية».
- No leakage: features use orders before 2026-10-01 only; target = ordered again in the following 30 days; scaling fitted on train only; customer 1001 shown in the prediction card is in the held-out test split.
- UI windows are ad mockups (generic `query.sql`, `dataset`, `model · training`), not presented as ETRA platform features.

## 3. Voiceover

- ElevenLabs, voice **“Lama - Youthful”** (`voice_id 2RafFuS0Cw1Tg2XUL2au`, found in the account's voice list, Saudi female), model **eleven_v4**.
- No previous project config with a stored Voice ID was found in the repo, so the ID was taken from the ElevenLabs account (not invented, not substituted).
- Pronunciation: written as «إس كيو إل» and «إِترا» in the TTS input. ElevenLabs Scribe transcripts of lines 2, 7 and the cutdown read back «إس كيو إل» and «إِترا» exactly. Caveat: Scribe also echoed the TTS style tags, so it appears aligned to the source text; **a human listen remains the final pronunciation check**.
- Timing changes (disclosed): line 6 was regenerated without the word «تدريبية» (VO says «عشر ساعات مباشرة»; the screen still says «ساعات تدريبية مباشرة»), and all lines carry a 3% pitch-preserving tempo (`atempo 1.03`) to land the film at 45.0 s. No unnatural speed-up.
- Final film: VO ends ≈ 44.06 s; end card fully built at ≈ 39.7 s and held untouched to 45.0 s (≈ 5.3 s complete hold).

## 4. Music, SFX, sonic signature

- Music: new ElevenLabs Music generation (`eleven_music_v2_5`), minimal electronic, instrumental (verified: Scribe transcript of the music was empty). Licensing follows the ElevenLabs plan terms of the generating account — confirm the plan covers paid ads.
- SFX: synthesised procedurally (no third-party samples), every event tied to a visible motion event (`timeline.json → sfx[].why`).
- Sonic signature: **no approved ETRA sonic signature was found in the repo**, so a new 3-note motif + soft pad was created (`audio/sfx/signature.wav`, frame 2652). Treat it as a proposal pending brand approval.
- Ducking: music sits ≈ 12 dB under the VO while speaking, recovers between lines.

## 5. Technical verification (measured on the final files)

| File | Size | Video | fps | Duration | Color | Audio | Loudness (I / TP) |
|---|---|---|---|---|---|---|---|
| ETRA_SQL-ML_Cutdown_15s_9x16.mp4 | 3.7 MB | h264 High 1080×1920 yuv420p | 60/1 | 15.00 s | bt709/bt709/bt709 | aac 48000 Hz 2ch | -14.0 LUFS / -1.3 dBTP |
| ETRA_SQL-ML_PracticalJourney_16x9_1920x1080.mp4 | 12.0 MB | h264 High 1920×1080 yuv420p | 60/1 | 45.00 s | bt709/bt709/bt709 | aac 48000 Hz 2ch | -14.0 LUFS / -1.4 dBTP |
| ETRA_SQL-ML_PracticalJourney_1x1_1080x1080.mp4 | 8.8 MB | h264 High 1080×1080 yuv420p | 60/1 | 45.00 s | bt709/bt709/bt709 | aac 48000 Hz 2ch | -14.0 LUFS / -1.4 dBTP |
| ETRA_SQL-ML_PracticalJourney_9x16_1080x1920.mp4 | 12.6 MB | h264 High 1080×1920 yuv420p | 60/1 | 45.00 s | bt709/bt709/bt709 | aac 48000 Hz 2ch | -14.0 LUFS / -1.4 dBTP |
| ETRA_SQL-ML_PracticalJourney_9x16_ArabicSubtitles.mp4 | 13.0 MB | h264 High 1080×1920 yuv420p | 60/1 | 45.00 s | bt709/bt709/bt709 | aac 48000 Hz 2ch | -14.0 LUFS / -1.4 dBTP |
| ETRA_SQL-ML_PracticalJourney_9x16_NoMusic.mp4 | 12.3 MB | h264 High 1080×1920 yuv420p | 60/1 | 45.00 s | bt709/bt709/bt709 | aac 48000 Hz 2ch | -14.0 LUFS / -1.5 dBTP |
| ETRA_SQL-ML_PracticalJourney_9x16_NoVO.mp4 | 12.6 MB | h264 High 1080×1920 yuv420p | 60/1 | 45.00 s | bt709/bt709/bt709 | aac 48000 Hz 2ch | -13.9 LUFS / -1.4 dBTP |

Measured with ffprobe and ffmpeg `ebur128` (`python3 -I scripts/verify_outputs.py`). Every file meets the spec: H.264 High, 60 fps, Rec.709 (primaries, transfer and matrix), AAC 48 kHz, -14 LUFS ±0.1, true peak ≤ -1.3 dBTP (target ≤ -1 dBTP).
Covers: PNG 1080×1920 and 1920×1080 (frame 1790). Ad frames: 5 × PNG 1080×1920 (frames 1060, 1440, 1760, 2240, 2690). VO master: WAV 48 kHz, 24-bit. SRT: UTF-8 with RLE/PDF marks for RTL.

## 6. Visual review

Reviewed on frames extracted from the rendered MP4s (not only from code): contact sheets at every scene transition for all three formats. Fixes made after review:
1. Stage enlarged for portrait (tables and code were too small on a phone).
2. Camera push-in on the SQL editor softened and edge-masked (it cut tables with a hard line under the label).
3. SQL editor height fixed (line 9 `GROUP BY` was clipped).
4. Split transition (≈ 4.5 s): CSV card now clears before the tables fill in (was a double image).
5. Scene 03 opened on ~2 s of near-empty frame → audience headline added on «المعسكر للمستوى المتوسط».
6. Calendar date overflowed its card in portrait → month moved under the date.
7. Square stage enlarged.

Second pass, on the first full set of rendered files:

8. Covers (vertical/horizontal) were missing the workspace: `<Freeze>` renders nothing inside a `<Still>` in this setup → replaced by a `<Sequence from={-1790}>` time-shift; re-rendered and re-checked (pipeline + 69% card visible).
9. 15 s cutdown held the 69% prediction for under a second → segment B now starts at frame 1672, so the card is fully built and readable (~2 s) before the end card.
10. Burned-in subtitle pill sat over the SQL focus lines in portrait → moved to y 1632 (below the stage).

Safe zones: portrait keeps the bottom ~300 px free of essential info (URL/CTA end above 1300 px); captions, logo and label stay inside 90 px side margins.
Exception (disclosed): in the **subtitled** vertical, the subtitle pill sits at y 1632–1728, i.e. inside the bottom ~10% that some platforms overlay with their own UI. The alternative (over the stage) hid the SQL lines. For Reels/TikTok placements, prefer the clean vertical + platform captions (`.srt`), and use the burned-in version where the UI overlay is small (Stories without CTA sticker, WhatsApp, in-feed).

## 7. Not done / limitations

- The previous ETRA launch ad could not be reviewed: it is not in this repository or any reachable source, so “visually different from the launch ad” was achieved by following the brief's style list (no geometric/3D/cinematic reveal), not by side-by-side comparison.
- Final mixes are delivered as AAC 320 kb/s inside the MP4s; uncompressed mixes are rebuilt by `npm run audio`.
- Video files are not committed to git (no Git LFS in the repo); they are reproducible with `npm run render:all`.
- Pronunciation and the overall VO performance have been checked by transcription only; a human listen is still needed before launch.
- Music licence for paid ads depends on the ElevenLabs plan of the generating account (to confirm).
- The sonic signature is a proposal (no approved ETRA signature found).
- Platform repo untouched: no change to `apps/` or production data, so no platform version bump / release note (AGENTS.md rule applies to platform releases).
- HawkScan (DAST) not applicable: offline render project, no running web app; Codeflash not run: the CLI is not installed/configured in this environment and the code is frame-render logic, not a hot path.
