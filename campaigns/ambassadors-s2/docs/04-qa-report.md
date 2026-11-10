# ٤ — تقرير الجودة التقنية

مولَّد آليًا بـ `scripts/qa.py` من الملفات النهائية في `out/`.

| الملف | المقاس | الإطارات | المدة | Mbps | MB | LUFS | dBTP | QR | الفحوص |
|---|---|---|---|---|---|---|---|---|---|
| `ETRA-Ambassadors_15s_16x9.mp4` | 1920×1080 | 450 | 15.00s | 19.8 | 37.1 | -14.0 | -1.0 | ✓ https://etra.sa/ambassador-join | ✓ كلها |
| `ETRA-Ambassadors_15s_16x9_no-vo.mp4` | 1920×1080 | 450 | 15.00s | 19.8 | 37.1 | -14.0 | -1.2 | ✓ https://etra.sa/ambassador-join | ✓ كلها |
| `ETRA-Ambassadors_15s_9x16.mp4` | 1080×1920 | 450 | 15.00s | 18.8 | 35.3 | -14.0 | -1.0 | ✓ https://etra.sa/ambassador-join | ✓ كلها |
| `ETRA-Ambassadors_15s_9x16_no-vo.mp4` | 1080×1920 | 450 | 15.00s | 18.8 | 35.3 | -14.0 | -1.2 | ✓ https://etra.sa/ambassador-join | ✓ كلها |
| `ETRA-Ambassadors_45s_16x9.mp4` | 1920×1080 | 1350 | 45.00s | 10.9 | 61.1 | -14.0 | -0.9 | ✓ https://etra.sa/ambassador-join | ✓ كلها |
| `ETRA-Ambassadors_45s_16x9_no-vo.mp4` | 1920×1080 | 1350 | 45.00s | 10.9 | 61.1 | -13.9 | -0.9 | ✓ https://etra.sa/ambassador-join | ✓ كلها |
| `ETRA-Ambassadors_45s_9x16.mp4` | 1080×1920 | 1350 | 45.00s | 10.5 | 59.2 | -14.0 | -0.9 | ✓ https://etra.sa/ambassador-join | ✓ كلها |
| `ETRA-Ambassadors_45s_9x16_no-vo.mp4` | 1080×1920 | 1350 | 45.00s | 10.5 | 59.3 | -13.9 | -0.9 | ✓ https://etra.sa/ambassador-join | ✓ كلها |

الفحوص لكل ملف: H.264 High · المقاس الصحيح · 30fps ثابت · yuv420p · عدد الإطارات = المدة × 30 · لا إطارات سوداء (blackdetect ≥ 0.04s) · AAC 48kHz ستيريو · ‎−14 ±1 LUFS وTrue peak ≤ ‎−0.9 dBTP · QR في الإطار الأخير يُقرأ إلى الرابط.

## ملفات الصوت

| الملف | Hz | bit | قنوات | المدة | LUFS | dBTP |
|---|---|---|---|---|---|---|
| `ETRA-Ambassadors_15s_mix_no-VO.wav` | 48000 | 24 | 2 | 15.0s | -13.9 | -1.2 |
| `ETRA-Ambassadors_15s_mix_with-VO.wav` | 48000 | 24 | 2 | 15.0s | -14.0 | -1.0 |
| `ETRA-Ambassadors_45s_mix_no-VO.wav` | 48000 | 24 | 2 | 45.0s | -13.9 | -1.0 |
| `ETRA-Ambassadors_45s_mix_with-VO.wav` | 48000 | 24 | 2 | 45.0s | -14.0 | -1.0 |
| `ETRA-Ambassadors_VO_only_15s.wav` | 48000 | 24 | 2 | 15.0s | -15.6 | -3.4 |
| `ETRA-Ambassadors_VO_only_45s.wav` | 48000 | 24 | 2 | 45.0s | -16.1 | -3.4 |

**النتيجة:** كل البوابات التقنية ناجحة.
