/**
 * ETRA Ambassadors — master timelines.
 *
 * Single source of truth for picture AND sound. The renderer (index.html)
 * reads `segments`; scripts/audio.py reads `vo`, `sfx`, `music` through
 * work/timeline.json (exported by scripts/render.mjs). Change a time here and
 * both the motion and the mix move with it.
 *
 * `warp` (15s cut only) maps the cut's local seconds onto the 45s scene
 * choreography, so the short version reuses the same scenes without a
 * second set of animations.
 */
(function (root) {
  const VO_LINES = {
    1: { src: 'vo-1.wav', text: 'الفرصة أحيانًا… ما تحتاج إلا شخص يوصّلها.' },
    2: { src: 'vo-2.wav', text: 'شخص يعرف قيمتها… ويشاركها مع غيره.' },
    3: { src: 'vo-3.wav', text: 'ومن هنا… يجي برنامج سفراء إترا.' },
    4: { src: 'vo-4.wav', text: 'رابط خاص فيك لمعسكرات إترا، ولوحة تتابع فيها كل عملية… وعمولة شهرية تكبر كل ما كبر أثرك.' },
    5: { src: 'vo-5.wav', text: 'لأن دورك مو بس تنشر فرصة… ممكن تكون سبب في بداية شخص.' },
    6: { src: 'vo-6.wav', text: 'خلّ لك أثر. انضم الحين لسفراء إترا.' },
  }

  const T45 = {
    id: '45',
    duration: 45,
    bpm: 96, // one bar = 2.5 s, so every scene cut lands on a downbeat
    segments: [
      { scene: 'hook', start: 0, end: 5, exit: 'cards' },
      { scene: 'opportunity', start: 5, end: 12.5 },
      { scene: 'reveal', start: 12.5, end: 20, exit: 'dock' },
      { scene: 'value', start: 20, end: 30 },
      { scene: 'peak', start: 30, end: 37.5 },
      { scene: 'cta', start: 37.5, end: 45 },
    ],
    vo: [
      { line: 1, at: 0.9 },
      { line: 2, at: 6.4 },
      { line: 3, at: 13.6 },
      { line: 4, at: 20.8 },
      { line: 5, at: 31.6 },
      { line: 6, at: 38.4 },
    ],
    sfx: [
      ['ping', 0.25], ['whoosh_soft', 0.3], ['pulse', 1.3], ['glimmer', 1.4],
      ['deep_whoosh', 2.75], ['impact', 3.45],
      ['whoosh', 4.35], ['ticks', 5.05],
      ['riser', 11.2, 1.3], ['whoosh_in', 11.9], ['flare', 12.5], ['whoosh', 12.55],
      ['sting', 15.0], ['tick', 15.5], ['tick', 16.15],
      ['whoosh_soft', 19.2],
      ['card', 20.85], ['card', 23.2], ['card', 25.7], ['tick', 27.6],
      ['whoosh_rev', 29.15], ['pulse', 30.0], ['net', 30.3],
      ['riser', 35.0, 2.5], ['whoosh_in', 36.9],
      ['impact', 37.5], ['whoosh', 37.55],
      ['tick', 38.2], ['click', 39.9], ['type', 40.4, 0.9], ['ui', 40.9],
      ['sting_final', 42.5],
    ],
    music: {
      // [startSec, endSec, section]
      sections: [
        [0, 5, 'intro'],
        [5, 12.5, 'build'],
        [12.5, 15, 'lift'],
        [15, 30, 'groove'],
        [30, 37.5, 'peak'],
        [37.5, 42.5, 'outro'],
        [42.5, 45, 'end'],
      ],
    },
  }

  const T15 = {
    id: '15',
    duration: 15,
    bpm: 96,
    segments: [
      { scene: 'hook', start: 0, end: 5, exit: 'converge' },
      {
        scene: 'reveal', start: 5, end: 9.5, exit: 'converge',
        warp: [[0, 0], [0.9, 1.0], [1.5, 2.5], [2.4, 3.65], [3.5, 5.2], [3.75, 6.7], [4.5, 7.5]],
      },
      {
        scene: 'cta', start: 9.5, end: 15,
        warp: [[0, 0], [0.8, 0.9], [1.6, 2.4], [2.2, 3.4], [3.0, 5.0], [5.5, 7.5]],
      },
    ],
    vo: [
      { line: 1, at: 0.6 },
      { line: 3, at: 4.75 },
      { line: 6, at: 10.0 },
    ],
    sfx: [
      ['ping', 0.25], ['whoosh_soft', 0.3], ['pulse', 1.3], ['glimmer', 1.4],
      ['deep_whoosh', 2.75], ['impact', 3.45],
      ['whoosh_in', 4.45], ['flare', 5.0], ['whoosh', 5.05],
      ['sting', 6.5], ['tick', 7.4],
      ['riser', 8.6, 0.9], ['whoosh_in', 8.85],
      ['impact', 9.5], ['whoosh', 9.55],
      ['click', 11.1], ['type', 11.4, 0.6], ['ui', 11.6],
      ['sting_final', 12.5],
    ],
    music: {
      sections: [
        [0, 5, 'intro'],
        [5, 6.5, 'lift'],
        [6.5, 9.5, 'groove'],
        [9.5, 12.5, 'outro'],
        [12.5, 15, 'end'],
      ],
    },
  }

  const api = { VO_LINES, TIMELINES: { '45': T45, '15': T15 } }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.ETRA_TIMELINE = api
})(typeof window !== 'undefined' ? window : globalThis)
