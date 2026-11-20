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
      { scene: 'grow', start: 4, end: 10 },
      { scene: 'reveal', start: 10, end: 20 },
      { scene: 'skills', start: 20, end: 32 },
      { scene: 'journey', start: 32, end: 38 },
      { scene: 'cta', start: 38, end: 45 },
    ],
    vo: [
      { line: 1, at: 0.55 },
      { line: 2, at: 4.1 },
      { line: 3, at: 10.25 },
      { line: 4, at: 14.2 },
      { line: 5, at: 20.3 },
      { line: 6, at: 27.6 },
      { line: 7, at: 32.4 },
      { line: 8, at: 38.7 },
    ],
    sfx: [
      // hook
      ['tick', 0.1], ['click', 0.55], ['bloop', 0.74], ['pop', 2.62, 1.2], ['boing', 2.9], ['land', 3.32], ['ant', 3.68],
      // grow
      ['stretch', 4.95], ['snap', 5.36], ['pop', 6.35, 1], ['pop', 6.6, 1.12], ['pop', 6.85, 1.26], ['boing', 6.85], ['land', 7.35],
      ['whoosh_soft', 7.4], ['boing', 7.95], ['land', 8.5], ['ui', 8.2], ['pop', 8.35, 1.4], ['tick', 8.9], ['ding', 9.2],
      // reveal
      ['drop', 10.0], ['whoosh', 10.05], ['tick', 11.15], ['pop', 11.35, 1.3], ['boing', 11.6], ['land', 12.3], ['swish', 12.5], ['land', 13.0],
      ['whoosh', 14.0], ['chip', 14.25], ['chip', 14.85], ['chip', 15.95], ['bloop', 17.1], ['chip', 17.6], ['scribble', 17.55, 0.8],
      ['sad', 18.4], ['magic', 18.95],
      // skills
      ['tick', 20.35], ['boing', 20.25], ['land', 20.75], ['pops', 20.6, 4], ['zip', 21.0],
      ['tick', 21.95], ['boing', 22.0], ['land', 22.5], ['snap', 22.1], ['snap', 22.3], ['snap', 22.55], ['chip', 22.75],
      ['tick', 23.6], ['boing', 23.7], ['land', 24.2], ['pops', 23.75, 3], ['swish', 24.0],
      ['tick', 25.2], ['boing', 25.3], ['land', 25.8], ['click', 25.62], ['magic', 25.65], ['whoosh_soft', 25.75],
      ['whoosh', 26.9], ['tick', 27.35], ['pop', 27.3, 0.9], ['pop', 27.55, 1.05], ['pop', 27.75, 1.2], ['boing', 27.0], ['land', 27.7], ['shimmer', 29.6],
      // journey
      ['whip', 32.0], ['boing', 32.1], ['land', 32.55], ['check', 32.67], ['boing', 32.6], ['land', 33.05], ['check', 33.17],
      ['boing', 33.1], ['land', 33.55], ['check', 33.67], ['boing', 33.6], ['land', 34.05], ['check', 34.17], ['boing', 34.1], ['land', 34.55],
      ['cert', 35.0], ['ant', 36.95], ['whoosh_in', 37.0],
      // cta
      ['impact', 38.0], ['swish', 38.4], ['pop', 39.5, 1.3], ['chip', 39.6], ['tick', 39.95], ['pop', 40.2, 1.1], ['chip', 40.6],
      ['boing', 40.1], ['land', 40.7], ['boing', 40.85], ['click', 41.18], ['sting_final', 42.5], ['ui', 43.0],
    ],
    music: {
      sections: [
        [0, 4, 'hook'],
        [4, 10, 'build'],
        [10, 12, 'drop'],
        [12, 20, 'groove'],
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
