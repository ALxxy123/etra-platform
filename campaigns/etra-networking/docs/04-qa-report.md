# ٤ — تقرير الجودة التقنية

مولَّد آليًا بـ `scripts/qa.py` من الملفات النهائية في `out/`.

| الملف | المقاس | الإطارات | المدة | Mbps | MB | LUFS | dBTP | الفحوص |
|---|---|---|---|---|---|---|---|---|
| `ETRA-NetworkingBootcamp_15s_16x9.mp4` | 1920×1080 | 900 | 15.00s | 81.7 | 153.2 | -14.2 | -2.6 | ✓ كلها |
| `ETRA-NetworkingBootcamp_15s_16x9_no-vo.mp4` | 1920×1080 | 900 | 15.00s | 81.7 | 153.2 | -13.9 | -0.5 | ✗ loudness |
| `ETRA-NetworkingBootcamp_15s_9x16.mp4` | 1080×1920 | 900 | 15.00s | 81.2 | 152.3 | -14.2 | -2.6 | ✓ كلها |
| `ETRA-NetworkingBootcamp_15s_9x16_no-vo.mp4` | 1080×1920 | 900 | 15.00s | 81.2 | 152.3 | -13.9 | -0.5 | ✗ loudness |
| `ETRA-NetworkingBootcamp_68s_16x9_4K.mp4` | 3840×2160 | 4080 | 68.00s | 112.3 | 954.6 | -14.0 | -1.0 | ✓ كلها |
| `ETRA-NetworkingBootcamp_68s_16x9_4K_no-vo.mp4` | 3840×2160 | 4080 | 68.00s | 112.3 | 954.7 | -14.0 | -0.6 | ✗ loudness |
| `ETRA-NetworkingBootcamp_68s_9x16.mp4` | 1080×1920 | 4080 | 68.00s | 82.1 | 697.9 | -14.0 | -1.0 | ✓ كلها |
| `ETRA-NetworkingBootcamp_68s_9x16_no-vo.mp4` | 1080×1920 | 4080 | 68.00s | 82.1 | 698.0 | -14.0 | -0.6 | ✗ loudness |

الفحوص لكل ملف: H.264 High · المقاس الصحيح (4K = 3840×2160) · 60fps ثابت · yuv420p · عدد الإطارات = المدة × 60 · لا سواد غير مقصود (أي سواد أطول من 0.5ث؛ الانتقالات المصممة أقصر) · AAC 48kHz ستيريو · ‎−14 ±1 LUFS وTrue peak ≤ ‎−0.9 dBTP.

## ملفات الصوت

| الملف | Hz | bit | قنوات | المدة | LUFS | dBTP |
|---|---|---|---|---|---|---|
| `ETRA-NetworkingBootcamp_15s_VO_only.wav` | 48000 | 24 | 2 | 15.0s | -15.7 | -3.1 |
| `ETRA-NetworkingBootcamp_15s_mix_no-VO.wav` | 48000 | 24 | 2 | 15.0s | -13.8 | -0.8 |
| `ETRA-NetworkingBootcamp_15s_mix_with-VO.wav` | 48000 | 24 | 2 | 15.0s | -14.2 | -2.5 |
| `ETRA-NetworkingBootcamp_68s_VO_only.wav` | 48000 | 24 | 2 | 68.0s | -15.2 | -1.6 |
| `ETRA-NetworkingBootcamp_68s_mix_no-VO.wav` | 48000 | 24 | 2 | 68.0s | -13.9 | -0.9 |
| `ETRA-NetworkingBootcamp_68s_mix_with-VO.wav` | 48000 | 24 | 2 | 68.0s | -14.0 | -1.0 |

**النتيجة:** فشل: ETRA-NetworkingBootcamp_15s_16x9_no-vo.mp4: loudness; ETRA-NetworkingBootcamp_15s_9x16_no-vo.mp4: loudness; ETRA-NetworkingBootcamp_68s_16x9_4K_no-vo.mp4: loudness; ETRA-NetworkingBootcamp_68s_9x16_no-vo.mp4: loudness
