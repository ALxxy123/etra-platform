/**
 * ETRA Graphic Design Bootcamp — master timeline (picture + sound).
 *
 * 120 BPM: one beat = 0.5 s, one bar = 2 s. The hero (a living dot) lands on
 * beats, so its hops, the pops and the kick share one grid.
 *
 * VO `at` values are placed from the approved take's word timings
 * (docs/02-voiceover-script.md). `words` lists the on-screen sync points
 * relative to each line start, so visuals key off the voice, not guesses.
 */
(function (root) {
  const VO_LINES = {
    1: 'كل تصميم شدّ عينك… بدأ بنقطة.',
    2: 'نقطة… صارت خط. والخط صار شكل. والشكل… صار فكرة تنشاف.',
    3: 'وهنا يجي معسكر إترا للتصميم الجرافيكي.',
    4: 'خمسة أيام مباشرة… تبدأ فيها من الصفر، حتى لو عمرك ما رسمت.',
    5: 'تصمم إنفوجرافيك، وإعلانات رسمية، ومحتوى سوشال ميديا… بكانفا والذكاء الاصطناعي.',
    6: 'وتطلع بملف أعمال جاهز… تعرضه بثقة.',
    7: 'مع متابعة وتقييم يومي… وشهادة في النهاية.',
    8: 'فكرتك تستاهل تنشاف. سجّل الحين.',
  }

  const T45 = {
    id: '45',
    duration: 45,
    bpm: 120,
    segments: [
      { scene: 'hook', start: 0, end: 4 },
      // grow & reveal are time-warped onto the approved take: [voice-local s, choreography-local s]
      { scene: 'grow', start: 4, end: 11, warp: [[0, 0], [1.45, 1.0], [3.05, 2.15], [4.4, 3.45], [4.95, 3.55], [5.35, 3.85], [5.85, 4.35], [7.0, 6.0]] },
      { scene: 'reveal', start: 11, end: 20, warp: [[0, 0], [2.6, 2.6], [3.6, 4.25], [4.0, 4.85], [5.05, 5.95], [6.7, 7.55], [8.35, 8.95], [9.0, 10.0]] },
      { scene: 'skills', start: 20, end: 32 },
      { scene: 'journey', start: 32, end: 38 },
      { scene: 'cta', start: 38, end: 45 },
    ],
    vo: [
      { line: 1, at: 0.3 },
      { line: 2, at: 3.79 },
      { line: 3, at: 11.04 },
      { line: 4, at: 14.43 },
      { line: 5, at: 20.25 },
      { line: 6, at: 27.55 },
      { line: 7, at: 32.84 },
      { line: 8, at: 38.9 },
    ],
    sfx: [
      // hook
      ['tick', 0.10], ['click', 0.55], ['bloop', 0.74], ['pop', 2.62, 1.2], ['boing', 2.90], ['land', 3.32], ['ant', 3.68],
      // grow
      ['stretch', 5.38], ['snap', 5.95], ['pop', 7.26, 1], ['pop', 7.52, 1.12], ['pop', 7.78, 1.26], ['boing', 7.78], ['land', 8.30],
      ['whoosh_soft', 8.35], ['boing', 9.45], ['land', 9.95], ['ui', 9.70], ['pop', 9.85, 1.4], ['tick', 10.23], ['ding', 10.44],
      // reveal
      ['drop', 11.00], ['whoosh', 11.05], ['tick', 12.15], ['pop', 12.35, 1.3], ['boing', 12.60], ['land', 13.30], ['swish', 13.50], ['land', 13.84],
      ['whoosh', 14.45], ['chip', 14.60], ['chip', 15.00], ['chip', 16.05], ['bloop', 17.24], ['chip', 17.76], ['scribble', 17.70, 0.8],
      ['sad', 18.70], ['magic', 19.35],
      // skills
      ['tick', 20.35], ['boing', 20.25], ['land', 20.75], ['pops', 20.60, 4], ['zip', 21.00],
      ['tick', 21.95], ['boing', 22.00], ['land', 22.50], ['snap', 22.10], ['snap', 22.30], ['snap', 22.55], ['chip', 22.75],
      ['tick', 23.60], ['boing', 23.70], ['land', 24.20], ['pops', 23.75, 3], ['swish', 24.00],
      ['tick', 25.20], ['boing', 25.30], ['land', 25.80], ['click', 25.62], ['magic', 25.65], ['whoosh_soft', 25.75],
      ['whoosh', 26.90], ['tick', 27.35], ['pop', 27.30, 0.9], ['pop', 27.55, 1.05], ['pop', 27.75, 1.2], ['boing', 27.00], ['land', 27.70], ['shimmer', 29.60],
      // journey
      ['whip', 32.00], ['boing', 32.10], ['land', 32.55], ['check', 32.67], ['boing', 32.60], ['land', 33.05], ['check', 33.17],
      ['boing', 33.10], ['land', 33.55], ['check', 33.67], ['boing', 33.60], ['land', 34.05], ['check', 34.17], ['boing', 34.10], ['land', 34.55],
      ['cert', 35.00], ['ant', 36.95], ['whoosh_in', 37.00],
      // cta
      ['impact', 38.00], ['swish', 38.40], ['pop', 39.50, 1.3], ['chip', 39.60], ['tick', 39.95], ['pop', 40.20, 1.1], ['chip', 40.60],
      ['boing', 40.10], ['land', 40.70], ['boing', 40.85], ['click', 41.18], ['sting_final', 42.50], ['ui', 43.00],
    ],
    music: {
      sections: [
        [0, 4, 'hook'],
        [4, 11, 'build'],
        [11, 12.5, 'drop'],
        [12.5, 20, 'groove'],
        [20, 32, 'groove2'],
        [32, 38, 'lift'],
        [38, 43, 'outro'],
        [43, 45, 'end'],
      ],
    },
  }

  const api = { VO_LINES, TIMELINES: { '45': T45 } }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.ETRA_TIMELINE = api
})(typeof window !== 'undefined' ? window : globalThis)
