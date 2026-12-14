# ETRA — FROM QUERY TO PREDICTION · campaign video project

إعلان موشن جرافيك لمعسكر إترا «SQL التطبيقي: من قواعد البيانات إلى نماذج التعلم الآلي» (20–24 ديسمبر 2026).
Remotion + React + TypeScript project. **Standalone**: not part of the platform build (outside `pnpm-workspace.yaml`), touches no platform code or production data.

## Quick start

```bash
cd marketing/remotion
npm ci                 # Node 20+, ffmpeg and python3 + numpy on PATH
npm run studio         # open Remotion Studio to preview / edit
npm run render:all     # render every deliverable into output/sql-ml-practical/
```

`npm run render:all` = `bash scripts/render_all.sh` (≈ 20 min on 4 cores). `bash scripts/render_all.sh quick` renders only the vertical master + its audio variants.

## Compositions

| ID | Size | Use |
|---|---|---|
| `ETRA-SQL-ML-PracticalJourney` | 1080×1920 · 60 fps · 45 s | primary (Reels / TikTok / Shorts / Stories) |
| `ETRA-SQL-ML-PracticalJourney-Landscape` | 1920×1080 | YouTube / X / web — independent layout, not a crop |
| `ETRA-SQL-ML-PracticalJourney-Square` | 1080×1080 | feed — independent layout |
| `ETRA-SQL-ML-PracticalJourney-Cutdown15` | 1080×1920 · 15 s | short cutdown, own VO line |
| `…-Cover-Vertical` / `…-Cover-Horizontal` | stills | covers / thumbnails |

Props (all video compositions): `subtitles: boolean` (burned-in Arabic subtitles), `audio: 'none' | 'full' | 'noMusic' | 'noVO'` (Studio preview; final files are rendered muted and muxed so video is encoded once per format).

## Where to edit

| What | File |
|---|---|
| Facts (dates, price, level, CTA on/off), copy, brand tokens | `src/campaigns/sql-ml-practical/config/campaign.ts` — **the only place facts live** |
| Timing: scenes, VO placement, every SFX event | `src/campaigns/sql-ml-practical/config/timeline.json` (shared by video + audio) |
| Motion beats synced to VO phrases | `src/campaigns/sql-ml-practical/animations/beats.ts` |
| Subtitle cues (burned-in + SRT) | `src/campaigns/sql-ml-practical/config/subtitles.ts` |
| Per-format regions (caption / stage / safe zones) | `src/shared/motion/layout.ts` |
| Workspace film S1→P4 (tables → SQL → dataset → model → prediction) | `scenes/PracticalDataWorkspace.tsx` |
| Captions · schedule · end card | `scenes/Captions.tsx` · `scenes/TrainingSchedule.tsx` · `scenes/CampaignEndCard.tsx` |
| UI system (panels, tables, SQL highlighter, connectors) | `components/ui.tsx` |

If registration closes, set `facts.enrollmentOpen = false`: the «احجز مقعدك الآن» button disappears from every format.

## Data (synthetic, reproducible)

`npm run data` → `scripts/build_dataset.py` (seed 20261220) creates 1,200 synthetic customers / 2,988 orders in SQLite, **executes the exact SQL shown on screen**, builds the dataset (NULL city → 'Unknown', `avg_order`, `days_since_last`, target `returned_30d` with no leakage: features before 2026-10-01, target from the 30 days after), trains a small regularised classifier (numpy) with an 80/20 split and writes `data/pipeline.json`. Every number on screen (975 rows, 54 NULL, 67.2% vs 49.7% baseline, weights, 69%) comes from that file. Labelled on screen as «بيانات اصطناعية · نتائج توضيحية».

## Audio

`npm run audio` → `scripts/build_audio.py`: synthesises the UI SFX + proposed ETRA sonic signature (numpy, deterministic), places the VO, ducks the music under the VO and writes the mixes to `public/audio/mix/` normalised to **-14 LUFS integrated, ≤ -1 dBTP** (two-pass ffmpeg `loudnorm`, verified with `ebur128`; the script fails if a mix is out of spec).

Sources kept in git: `public/audio/voiceover/` (ElevenLabs, voice “Lama - Youthful”, `voice_id 2RafFuS0Cw1Tg2XUL2au`, model `eleven_v4`; raw MP3 + processed 48 kHz WAV) and `public/audio/music/raw_music_v1.mp3` (ElevenLabs Music `eleven_music_v2_5`, instrumental). Generated files (`mix/`, `sfx/`, `music_main.wav`) are rebuilt by `npm run audio`.

To regenerate voice or music use the ElevenLabs account (MCP connector or API). **Never hard-code keys**: the scripts here need none; if you add an API step read the key from an environment variable (e.g. `ELEVENLABS_API_KEY`) and keep it out of git.

## Review frames

`node scripts/frames.mjs <outDir> <compositionId>:<frame>,<frame>` renders stills (bundles once). `SCALE=1` for full resolution.

## Outputs (`output/sql-ml-practical/`, git-ignored)

- `ETRA_SQL-ML_PracticalJourney_9x16_1080x1920.mp4` (primary) · `_16x9_1920x1080.mp4` · `_1x1_1080x1080.mp4`
- `…_9x16_NoMusic.mp4` · `…_9x16_NoVO.mp4` · `…_9x16_ArabicSubtitles.mp4`
- `ETRA_SQL-ML_Cutdown_15s_9x16.mp4`
- `ETRA_SQL-ML_PracticalJourney_ar.srt` · `ETRA_SQL-ML_Cutdown_15s_ar.srt`
- `ETRA_SQL-ML_VoiceOver_48k.wav` · covers (PNG) · `ad-frames/` (5 PNG)

See `docs/QA_REPORT.md` for verification results and known limitations.
