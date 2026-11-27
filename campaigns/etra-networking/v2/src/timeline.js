/**
 * ETRA Networking Bootcamp v2 (3D) — master timeline (picture + sound). Same VO placement as v1; the
 * 15 s lab warp follows the v2 shot list.
 *
 * The approved voice takes (main2 / short2, Scribe-verified word for word) were
 * produced FIRST. Every visual beat is keyed to a word time from
 * docs/vo-main2-transcript.json / vo-short2-transcript.json:
 *   ad time of a word = vo.at + (word.start − line.from)
 * `from` = where the line was cut in the source take (scripts/vo_cut.py bounds).
 */
(function (root) {
  const T68 = {
    id: '68', duration: 68, bpm: 112, voPrefix: 'vo',
    segments: [
      { scene: 'hook', start: 0, end: 6.0 },
      { scene: 'reveal', start: 6.0, end: 12.6 },
      { scene: 'lab', start: 12.6, end: 27.8 },
      { scene: 'journey', start: 27.8, end: 41.3 },
      { scene: 'project', start: 41.3, end: 54.0 },
      { scene: 'cta', start: 54.0, end: 68 },
    ],
    vo: [
      { line: 1, at: 0.7, from: 0.06 },    // تخيّل… تتعلّم الشبكات، خارج حدود المحاكاة.
      { line: 2, at: 6.9, from: 5.14 },    // مع إترا… تجربة تعلّم الشبكات صارت مختلفة.
      { line: 3, at: 12.9, from: 9.14 },   // مختبرات عملية… على سيرفرات حقيقية، وأنظمة سيسكو الفعلية، وأوامر تنفّذها بنفسك… من داخل المنصة.
      { line: 4, at: 28.0, from: 17.62 },  // في معسكر أساسيات شبكات المؤسسات، تبدأ من الصفر…
      { line: 5, at: 32.5, from: 21.92 },  // وتتعلّم كيف تصمّم الشبكة،
      { line: 6, at: 35.1, from: 23.97 },  // وتقسّمها، وتوجّهها، وتحميها…
      { line: 7, at: 38.6, from: 27.06 },  // وتكتشف أعطالها وتعالجها.
      { line: 8, at: 41.6, from: 29.44 },  // خمسة أيام، وخمس عشرة ساعة تدريبية مباشرة…
      { line: 9, at: 45.8, from: 33.30 },  // من أول أمر تكتبه، إلى أول شبكة مؤسسة تبنيها.
      { line: 10, at: 50.3, from: 37.44 }, // ما تحتاج خبرة سابقة… ولا تحتاج تشتري أجهزة.
      { line: 11, at: 54.4, from: 40.96 }, // معسكر إترا لأساسيات شبكات المؤسسات.
      { line: 12, at: 58.4, from: 44.60 }, // لا تكتفِ بتعلّم الشبكات… ابدأ ببنائها.
      { line: 13, at: 62.5, from: 48.20 }, // سجّل الآن على إترا دوت إس إيه.
    ],
    music: {
      sections: [
        [0, 4.25, 'sim'], [4.25, 6.0, 'freeze'], [6.0, 12.6, 'reveal'], [12.6, 21.0, 'lab'], [21.0, 27.8, 'lab2'],
        [27.8, 32.4, 'journey0'], [32.4, 41.3, 'journey'], [41.3, 45.7, 'days'], [45.7, 54.0, 'build'],
        [54.0, 62.4, 'cta'], [62.4, 68, 'end'],
      ],
    },
  }

  // ---- 15 s cut on the short take (short2): the same scenes, re-timed with time-warps [local, choreo]
  const T15 = {
    id: '15', duration: 15, bpm: 112, voPrefix: 'short',
    segments: [
      { scene: 'hook', start: 0, end: 4.6, warp: [[0, 0.5], [3.4, 4.22], [4.6, 6.0]] },
      { scene: 'lab', start: 4.6, end: 9.9, short: true, warp: [[0, 0.4], [0.55, 1.6], [0.56, 1.95], [1.5, 3.4], [1.55, 6.8], [2.65, 7.85], [2.7, 9.6], [3.3, 10.2], [3.35, 11.2], [3.85, 11.9], [3.9, 12.62], [4.5, 13.55], [4.55, 14.3], [5.3, 15.1]] },
      { scene: 'cta', start: 9.9, end: 15, short: true },
    ],
    vo: [
      { line: 1, at: 0.3, from: 0.06 },    // تخيّل تتعلّم الشبكات… خارج حدود المحاكاة.
      { line: 2, at: 4.5, from: 4.54 },    // مختبرات إترا: سيرفرات حقيقية، وأوامر سيسكو تنفّذها بنفسك.
      { line: 3, at: 9.75, from: 9.86 },   // معسكر أساسيات شبكات المؤسسات…
      { line: 4, at: 12.3, from: 12.52 },  // سجّل الآن على إترا دوت إس إيه.
    ],
    music: { sections: [[0, 3.5, 'sim'], [3.5, 4.6, 'freeze'], [4.6, 9.9, 'lab'], [9.9, 12.3, 'cta'], [12.3, 15, 'end']] },
  }

  const api = { TIMELINES: { '68': T68, '15': T15 } }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.ETRA_TIMELINE = api
})(typeof window !== 'undefined' ? window : globalThis)
