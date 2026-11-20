# ٤ — تقرير الجودة التقنية

مولَّد آليًا بـ `scripts/qa.py` من الملفات النهائية في `out/`.

| الملف | المقاس | الإطارات | المدة | Mbps | MB | LUFS | dBTP | QR | الفحوص |
|---|---|---|---|---|---|---|---|---|---|
| `ETRA-GraphicDesign_45s_16x9.mp4` | 1920×1080 | 1350 | 45.00s | 11.7 | 65.7 | -14.0 | -1.5 | ✓ https://etra.sa/bootcamps/graphic-design-bootcamp | ✓ كلها |
| `ETRA-GraphicDesign_45s_16x9_no-vo.mp4` | 1920×1080 | 1350 | 45.00s | 11.7 | 65.7 | -14.0 | -1.7 | ✓ https://etra.sa/bootcamps/graphic-design-bootcamp | ✓ كلها |
| `ETRA-GraphicDesign_45s_1x1.mp4` | 1080×1080 | 1350 | 45.00s | 6.6 | 37.1 | -14.0 | -1.5 | ✓ https://etra.sa/bootcamps/graphic-design-bootcamp | ✓ كلها |
| `ETRA-GraphicDesign_45s_1x1_no-vo.mp4` | 1080×1080 | 1350 | 45.00s | 6.6 | 37.1 | -14.0 | -1.7 | ✓ https://etra.sa/bootcamps/graphic-design-bootcamp | ✓ كلها |
| `ETRA-GraphicDesign_45s_9x16.mp4` | 1080×1920 | 1350 | 45.00s | 11.0 | 62.1 | -14.0 | -1.5 | ✓ https://etra.sa/bootcamps/graphic-design-bootcamp | ✓ كلها |
| `ETRA-GraphicDesign_45s_9x16_no-vo.mp4` | 1080×1920 | 1350 | 45.00s | 11.0 | 62.1 | -14.0 | -1.7 | ✓ https://etra.sa/bootcamps/graphic-design-bootcamp | ✓ كلها |

الفحوص لكل ملف: H.264 High · المقاس الصحيح · 30fps ثابت · yuv420p · عدد الإطارات = المدة × 30 · لا إطارات سوداء (blackdetect ≥ 0.04s) · AAC 48kHz ستيريو · ‎−14 ±1 LUFS وTrue peak ≤ ‎−0.9 dBTP · QR في الإطار الأخير يُقرأ إلى الرابط.

## ملفات الصوت

| الملف | Hz | bit | قنوات | المدة | LUFS | dBTP |
|---|---|---|---|---|---|---|
| `ETRA-GraphicDesign_45s_mix_no-VO.wav` | 48000 | 24 | 2 | 45.0s | -14.0 | -1.6 |
| `ETRA-GraphicDesign_45s_mix_with-VO.wav` | 48000 | 24 | 2 | 45.0s | -14.0 | -1.4 |
| `ETRA-GraphicDesign_VO_only_45s.wav` | 48000 | 24 | 2 | 45.0s | -15.6 | -1.3 |

**النتيجة:** كل البوابات التقنية ناجحة.
