# ٤ — فحص الملفات المصدّرة (تقني)

مولَّد آليًا بـ`scripts/qa.py` من الملفات النهائية نفسها. المتوقع: 24.5ث، 1470 إطار، 60fps، H.264 ‏yuv420p ‏Rec.709، صوت 48kHz، ‎−14 LUFS ±1، وذروة حقيقية ≤ ‎−1 dBTP.

| الملف | المقاس | الإطارات | المدة | الألوان | المعدّل | LUFS | dBTP | النتيجة |
|---|---|---|---|---|---|---|---|---|
| `ETRA-Networking_16x9.mp4` | 1920×1080 | 1470 | 24.50s | bt709/bt709 | 3.6 Mb/s | -14.0 | -1.6 | ✓ |
| `ETRA-Networking_16x9_no-music.mp4` | 1920×1080 | 1470 | 24.50s | bt709/bt709 | 3.6 Mb/s | -14.0 | -1.4 | ✓ |
| `ETRA-Networking_16x9_no-voiceover.mp4` | 1920×1080 | 1470 | 24.50s | bt709/bt709 | 3.6 Mb/s | -14.2 | -1.2 | ✓ |
| `ETRA-Networking_16x9_subtitled-ar.mp4` | 1920×1080 | 1470 | 24.50s | bt709/bt709 | 3.3 Mb/s | -14.0 | -1.6 | ✓ |
| `ETRA-Networking_1x1.mp4` | 1080×1080 | 1470 | 24.50s | bt709/bt709 | 2.7 Mb/s | -14.0 | -1.6 | ✓ |
| `ETRA-Networking_1x1_no-music.mp4` | 1080×1080 | 1470 | 24.50s | bt709/bt709 | 2.7 Mb/s | -14.0 | -1.4 | ✓ |
| `ETRA-Networking_1x1_no-voiceover.mp4` | 1080×1080 | 1470 | 24.50s | bt709/bt709 | 2.7 Mb/s | -14.2 | -1.2 | ✓ |
| `ETRA-Networking_1x1_subtitled-ar.mp4` | 1080×1080 | 1470 | 24.50s | bt709/bt709 | 2.5 Mb/s | -14.0 | -1.6 | ✓ |
| `ETRA-Networking_9x16.mp4` | 1080×1920 | 1470 | 24.50s | bt709/bt709 | 3.8 Mb/s | -14.0 | -1.6 | ✓ |
| `ETRA-Networking_9x16_no-music.mp4` | 1080×1920 | 1470 | 24.50s | bt709/bt709 | 3.8 Mb/s | -14.0 | -1.4 | ✓ |
| `ETRA-Networking_9x16_no-voiceover.mp4` | 1080×1920 | 1470 | 24.50s | bt709/bt709 | 3.8 Mb/s | -14.2 | -1.2 | ✓ |
| `ETRA-Networking_9x16_subtitled-ar.mp4` | 1080×1920 | 1470 | 24.50s | bt709/bt709 | 3.5 Mb/s | -14.0 | -1.6 | ✓ |

| ملف الصوت | الصيغة | المدة | LUFS | dBTP | النتيجة |
|---|---|---|---|---|---|
| `audio/ETRA-Networking_mix_full.wav` | 48000 Hz · 24-bit | 24.50s | -14.0 | -1.5 | ✓ |
| `audio/ETRA-Networking_mix_no-music.wav` | 48000 Hz · 24-bit | 24.50s | -14.0 | -1.5 | ✓ |
| `audio/ETRA-Networking_mix_no-voiceover.wav` | 48000 Hz · 24-bit | 24.50s | -14.2 | -1.5 | ✓ |
| `audio/ETRA-Networking_voiceover-only.wav` | 48000 Hz · 24-bit | 24.50s | -14.0 | -1.5 | ✓ |

> ملف التعليق الصوتي المنفصل لا يُطبَّع على ‎−14 LUFS (فيه فراغات بين الجمل)، ويُفحص فيه الذروة فقط.

إطارات البداية والمنتصف والنهاية لكل مشهد، مستخرجة من الفيديو المصدّر: `docs/qa/frames-9x16.jpg` و`frames-16x9.jpg` و`frames-1x1.jpg`.

**النتيجة العامة:** كل الملفات اجتازت الفحص ✓
