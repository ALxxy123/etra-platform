# ٤ — تقرير الجودة التقنية

مولَّد آليًا بـ `scripts/qa.py` من الملفات النهائية في `out/`.

| الملف | المقاس | الإطارات | المدة | Mbps | MB | LUFS | dBTP | الفحوص |
|---|---|---|---|---|---|---|---|---|
| `ETRA-NetworkingBootcamp-v2_15s_16x9.mp4` | 1920×1080 | 900 | 15.00s | 120.0 | 225.1 | -14.2 | -2.0 | ✓ كلها |
| `ETRA-NetworkingBootcamp-v2_15s_16x9_no-vo.mp4` | 1920×1080 | 900 | 15.00s | 120.0 | 225.1 | -13.7 | -1.5 | ✓ كلها |
| `ETRA-NetworkingBootcamp-v2_15s_9x16.mp4` | 1080×1920 | 900 | 15.00s | 133.5 | 250.4 | -14.2 | -2.0 | ✓ كلها |
| `ETRA-NetworkingBootcamp-v2_15s_9x16_no-vo.mp4` | 1080×1920 | 900 | 15.00s | 133.5 | 250.4 | -13.7 | -1.5 | ✓ كلها |
| `ETRA-NetworkingBootcamp-v2_68s_16x9_4K.mp4` | 3840×2160 | 4080 | 68.00s | 234.8 | 1995.5 | -14.0 | -1.3 | ✓ كلها |
| `ETRA-NetworkingBootcamp-v2_68s_16x9_4K_no-vo.mp4` | 3840×2160 | 4080 | 68.00s | 234.8 | 1995.6 | -14.0 | -1.3 | ✓ كلها |
| `ETRA-NetworkingBootcamp-v2_68s_9x16.mp4` | 1080×1920 | 4080 | 68.00s | 170.5 | 1449.6 | -14.0 | -1.3 | ✓ كلها |
| `ETRA-NetworkingBootcamp-v2_68s_9x16_no-vo.mp4` | 1080×1920 | 4080 | 68.00s | 170.5 | 1449.6 | -14.0 | -1.3 | ✓ كلها |

الفحوص لكل ملف: H.264 High · المقاس الصحيح (4K = 3840×2160) · 60fps ثابت · yuv420p · عدد الإطارات = المدة × 60 · لا سواد غير مقصود (أي سواد أطول من 0.5ث؛ الانتقالات المصممة أقصر) · AAC 48kHz ستيريو · ‎−14 ±1 LUFS وTrue peak ≤ ‎−0.9 dBTP.

## ملفات الصوت

| الملف | Hz | bit | قنوات | المدة | LUFS | dBTP |
|---|---|---|---|---|---|---|
| `ETRA-NetworkingBootcamp-v2_15s_VO_only.wav` | 48000 | 24 | 2 | 15.0s | -15.7 | -3.1 |
| `ETRA-NetworkingBootcamp-v2_15s_mix_no-VO.wav` | 48000 | 24 | 2 | 15.0s | -13.6 | -1.5 |
| `ETRA-NetworkingBootcamp-v2_15s_mix_with-VO.wav` | 48000 | 24 | 2 | 15.0s | -14.2 | -2.0 |
| `ETRA-NetworkingBootcamp-v2_68s_VO_only.wav` | 48000 | 24 | 2 | 68.0s | -15.2 | -1.6 |
| `ETRA-NetworkingBootcamp-v2_68s_mix_no-VO.wav` | 48000 | 24 | 2 | 68.0s | -14.0 | -1.3 |
| `ETRA-NetworkingBootcamp-v2_68s_mix_with-VO.wav` | 48000 | 24 | 2 | 68.0s | -14.0 | -1.3 |

**النتيجة:** كل البوابات التقنية ناجحة.
