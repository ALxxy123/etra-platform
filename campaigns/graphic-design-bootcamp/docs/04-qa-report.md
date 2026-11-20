# ٤ — تقرير الجودة التقنية

مولَّد آليًا بـ `scripts/qa.py` من الملفات النهائية في `out/`.

| الملف | المقاس | الإطارات | المدة | Mbps | MB | LUFS | dBTP | QR | الفحوص |
|---|---|---|---|---|---|---|---|---|---|
| `ETRA-GraphicDesign_45s_16x9_no-vo.mp4` | 1920×1080 | 1350 | 45.00s | 11.7 | 65.9 | -14.0 | -1.3 | ✓ https://etra.sa/bootcamps/graphic-design-bootcamp | ✓ كلها |
| `ETRA-GraphicDesign_45s_1x1_no-vo.mp4` | 1080×1080 | 1350 | 45.00s | 6.6 | 37.2 | -14.0 | -1.3 | ✓ https://etra.sa/bootcamps/graphic-design-bootcamp | ✓ كلها |
| `ETRA-GraphicDesign_45s_9x16_no-vo.mp4` | 1080×1920 | 1350 | 45.00s | 11.1 | 62.5 | -14.0 | -1.3 | ✓ https://etra.sa/bootcamps/graphic-design-bootcamp | ✓ كلها |

الفحوص لكل ملف: H.264 High · المقاس الصحيح · 30fps ثابت · yuv420p · عدد الإطارات = المدة × 30 · لا إطارات سوداء (blackdetect ≥ 0.04s) · AAC 48kHz ستيريو · ‎−14 ±1 LUFS وTrue peak ≤ ‎−0.9 dBTP · QR في الإطار الأخير يُقرأ إلى الرابط.

## ملفات الصوت

| الملف | Hz | bit | قنوات | المدة | LUFS | dBTP |
|---|---|---|---|---|---|---|
| `ETRA-GraphicDesign_45s_mix_no-VO.wav` | 48000 | 24 | 2 | 45.0s | -14.0 | -1.2 |

**النتيجة:** كل البوابات التقنية ناجحة.
