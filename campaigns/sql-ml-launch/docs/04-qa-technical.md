# ٤ — فحص الملفات المصدّرة (تقني)

مولَّد آليًا بـ`scripts/qa.py` من الملفات النهائية نفسها. المتوقع: 35.0ث، 2100 إطار، 60fps، H.264 ‏yuv420p ‏Rec.709، صوت 48kHz، ‎−14 LUFS ±1، وذروة حقيقية ≤ ‎−1 dBTP.

| الملف | المقاس | الإطارات | المدة | الألوان | المعدّل | LUFS | dBTP | النتيجة |
|---|---|---|---|---|---|---|---|---|
| `ETRA-SQL-ML-Launch_16x9.mp4` | 1920×1080 | 2100 | 35.00s | bt709/bt709 | 4.3 Mb/s | -14.0 | -1.1 | ✓ |
| `ETRA-SQL-ML-Launch_16x9_no-music.mp4` | 1920×1080 | 2100 | 35.00s | bt709/bt709 | 4.3 Mb/s | -14.0 | -1.3 | ✓ |
| `ETRA-SQL-ML-Launch_16x9_no-voiceover.mp4` | 1920×1080 | 2100 | 35.00s | bt709/bt709 | 4.3 Mb/s | -13.7 | -1.4 | ✓ |
| `ETRA-SQL-ML-Launch_16x9_subtitled-ar.mp4` | 1920×1080 | 2100 | 35.00s | bt709/bt709 | 3.9 Mb/s | -14.0 | -1.1 | ✓ |
| `ETRA-SQL-ML-Launch_1x1.mp4` | 1080×1080 | 2100 | 35.00s | bt709/bt709 | 3.3 Mb/s | -14.0 | -1.1 | ✓ |
| `ETRA-SQL-ML-Launch_1x1_no-music.mp4` | 1080×1080 | 2100 | 35.00s | bt709/bt709 | 3.3 Mb/s | -14.0 | -1.3 | ✓ |
| `ETRA-SQL-ML-Launch_1x1_no-voiceover.mp4` | 1080×1080 | 2100 | 35.00s | bt709/bt709 | 3.3 Mb/s | -13.7 | -1.4 | ✓ |
| `ETRA-SQL-ML-Launch_1x1_subtitled-ar.mp4` | 1080×1080 | 2100 | 35.00s | bt709/bt709 | 2.9 Mb/s | -14.0 | -1.1 | ✓ |
| `ETRA-SQL-ML-Launch_9x16.mp4` | 1080×1920 | 2100 | 35.00s | bt709/bt709 | 4.4 Mb/s | -14.0 | -1.1 | ✓ |
| `ETRA-SQL-ML-Launch_9x16_4K.mp4` | 2160×3840 | 2100 | 35.00s | bt709/bt709 | 8.2 Mb/s | -14.0 | -1.1 | ✓ |
| `ETRA-SQL-ML-Launch_9x16_no-music.mp4` | 1080×1920 | 2100 | 35.00s | bt709/bt709 | 4.4 Mb/s | -14.0 | -1.3 | ✓ |
| `ETRA-SQL-ML-Launch_9x16_no-voiceover.mp4` | 1080×1920 | 2100 | 35.00s | bt709/bt709 | 4.4 Mb/s | -13.7 | -1.4 | ✓ |
| `ETRA-SQL-ML-Launch_9x16_subtitled-ar.mp4` | 1080×1920 | 2100 | 35.00s | bt709/bt709 | 4.0 Mb/s | -14.0 | -1.1 | ✓ |
| `teaser/ETRA-SQL-ML-Launch_teaser_16x9.mp4` | 1920×1080 | 771 | 12.85s | bt709/bt709 | 2.4 Mb/s | -14.3 | -2.0 | ✓ |
| `teaser/ETRA-SQL-ML-Launch_teaser_1x1.mp4` | 1080×1080 | 771 | 12.85s | bt709/bt709 | 1.7 Mb/s | -14.3 | -2.0 | ✓ |
| `teaser/ETRA-SQL-ML-Launch_teaser_9x16.mp4` | 1080×1920 | 771 | 12.85s | bt709/bt709 | 2.4 Mb/s | -14.3 | -2.0 | ✓ |

| ملف الصوت | الصيغة | المدة | LUFS | dBTP | النتيجة |
|---|---|---|---|---|---|
| `audio/ETRA-SQL-ML-Launch_mix_full.wav` | 48000 Hz · 24-bit | 35.00s | -14.0 | -1.5 | ✓ |
| `audio/ETRA-SQL-ML-Launch_mix_no-music.wav` | 48000 Hz · 24-bit | 35.00s | -14.0 | -1.5 | ✓ |
| `audio/ETRA-SQL-ML-Launch_mix_no-voiceover.wav` | 48000 Hz · 24-bit | 35.00s | -13.7 | -1.5 | ✓ |
| `audio/ETRA-SQL-ML-Launch_voiceover-only.wav` | 48000 Hz · 24-bit | 35.00s | -14.0 | -1.5 | ✓ |

> كل ملفات الصوت، ومنها التعليق المنفصل، مطبَّعة بتمريرتين على ‎−14 LUFS وذروة ‎−1.5 dBTP.

إطارات البداية والمنتصف والنهاية لكل مشهد، مستخرجة من الفيديو المصدّر: `docs/qa/frames-9x16.jpg` و`frames-16x9.jpg` و`frames-1x1.jpg`.

**النتيجة العامة:** كل الملفات اجتازت الفحص ✓
