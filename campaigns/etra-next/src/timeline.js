/**
 * ETRA — The Next Experience. Master timeline (picture + sound).
 *
 * The approved voice take (main2 / short1, Scribe-verified) was produced
 * FIRST; every visual beat below is keyed to a word time from
 * docs/vo-main2-transcript.json. `vo.at` = where each cut line starts.
 */
(function (root) {
  const T50 = {
    id: '50',
    duration: 50,
    bpm: 100,
    segments: [
      { scene: 'hook', start: 0, end: 4.5 },
      { scene: 'story', start: 4.5, end: 10 },
      { scene: 'gift', start: 10, end: 20.5 },
      { scene: 'morph', start: 20.5, end: 24 },
      { scene: 'install', start: 24, end: 36 },
      { scene: 'duo', start: 36, end: 42.5 },
      { scene: 'end', start: 42.5, end: 50 },
    ],
    vo: [
      { line: 1, at: 0.5 }, { line: 2, at: 4.9 }, { line: 3, at: 9.9 }, { line: 4, at: 20.6 }, { line: 5, at: 24.0 },
      { line: 6, at: 26.6 }, { line: 7, at: 36.2 }, { line: 8, at: 42.4 }, { line: 9, at: 45.6 },
    ],
    voPrefix: 'vo',
    sfx: [
      // hook — the box
      ['shimmer', 0.2], ['thud', 1.08], ['thud', 1.78], ['ant', 2.42], ['reveal', 2.76], ['cards', 2.9, 5], ['whoosh_in', 3.85], ['flash', 4.15],
      // story — the search
      ['boing', 4.55], ['land', 4.97], ['boing', 5.12], ['land', 5.48], ['nope', 5.42], ['boing', 5.95], ['land', 6.37],
      ['door', 6.3], ['ticket', 6.95], ['boing', 7.5], ['land', 7.95], ['catch', 7.92], ['whoosh_soft', 9.35],
      // gift — the real flow on etra.sa
      ['ui', 10.45], ['swish', 11.1], ['tap', 12.6], ['swish', 12.95], ['check', 13.78], ['type', 14.0, 0.9, 18], ['type', 14.95, 0.65, 12],
      ['tap', 15.82], ['success', 16.32], ['pop', 16.75], ['whoosh', 17.0], ['boing', 16.9], ['land', 17.4], ['notif', 18.36],
      ['boing', 19.15], ['land', 19.47], ['tap', 19.62], ['magic', 19.72], ['boing', 19.75], ['land', 20.2],
      // morph — card becomes phone
      ['whoosh_soft', 20.55], ['spin', 21.25, 4], ['sparkle', 22.62], ['riser', 22.6, 1.4],
      // install — the second feature
      ['impact_soft', 24.0], ['shine', 24.3], ['ui', 26.78], ['sheet', 27.92], ['tap', 28.55], ['sparkle', 28.86], ['spin', 29.9, 1],   // icon pop kept soft: it sits under «وادخل لعالم التعلّم»
      ['icon_land', 30.25], ['tap', 31.5], ['whoosh_soft', 31.76], ['ui', 32.4],
      // duo
      ['impact_soft', 36.0], ['pop', 36.32], ['chip', 36.72], ['chip', 37.22], ['boing', 36.55], ['land', 37.0], ['boing', 36.7], ['land', 37.15],
      ['whoosh_in', 41.55],
      // end
      ['impact', 42.5], ['swish', 42.62], ['pop', 43.3], ['pop', 44.6], ['boing', 44.6], ['land', 45.0], ['sting_final', 45.0], ['chip', 46.95], ['ui', 47.4],
    ],
    music: {
      sections: [
        [0, 2.8, 'intro'], [2.8, 4.5, 'burst'], [4.5, 10, 'story'], [10, 20.5, 'gift'],
        [20.5, 24, 'turn'], [24, 36, 'tech'], [36, 42.5, 'duo'], [42.5, 45, 'logo'], [45, 50, 'end'],
      ],
    },
  }
  // ---- 15 s cut: same scenes, re-timed onto the short take (short1) with time-warps
  const T15 = {
    id: '15', duration: 15, bpm: 100, voPrefix: 'short',
    segments: [
      { scene: 'hook', start: 0, end: 3.6, warp: [[0, 0], [3.0, 3.0], [3.6, 4.5]] },
      { scene: 'gift', start: 3.6, end: 6.0, warp: [[0, 1.6], [0.6, 2.6], [0.9, 3.3], [1.3, 6.6], [1.7, 7.6], [2.4, 9.9]] },
      { scene: 'morph', start: 6.0, end: 6.8, noText: true, warp: [[0, 1.4], [0.8, 3.0]] },
      { scene: 'install', start: 6.8, end: 9.8, warp: [[0, 2.9], [0.35, 4.5], [0.6, 4.95], [0.95, 6.25], [1.35, 7.45], [1.8, 8.4], [3.0, 9.4]] },
      { scene: 'duo', start: 9.8, end: 10.3, noText: true, warp: [[0, 5.5], [0.5, 6.5]] },
      { scene: 'end', start: 10.3, end: 15, warp: [[0, 0], [3.0, 3.0], [3.6, 4.5], [4.7, 5.6]] },
    ],
    vo: [{ line: 1, at: 0.4 }, { line: 2, at: 3.75 }, { line: 3, at: 10.3 }],
    music: { sections: [[0, 2.8, 'intro'], [2.8, 3.6, 'burst'], [3.6, 6.0, 'gift'], [6.0, 6.8, 'turn'], [6.8, 9.8, 'tech'], [9.8, 10.3, 'duo'], [10.3, 12.8, 'logo'], [12.8, 15, 'end']] },
  }
  // derive the 15 s cue sheet from the 50 s one: every cue that falls inside a re-used stretch of choreography
  const inv = (warp, c) => { for (let i = 1; i < warp.length; i++) { const [a0, b0] = warp[i - 1], [a1, b1] = warp[i]; if (c >= b0 && c <= b1) return a0 + (a1 - a0) * (c - b0) / (b1 - b0) } return null }
  T15.sfx = []
  for (const sg of T15.segments) {
    const src = T50.segments.find(x => x.scene === sg.scene)
    for (const cue of T50.sfx) {
      if (cue[1] < src.start || cue[1] >= src.end) continue
      const l = inv(sg.warp, cue[1] - src.start)
      if (l === null) continue
      if (sg.scene === 'gift' && ['type', 'check', 'boing', 'land', 'pop', 'success'].includes(cue[0])) continue   // keep the fast cut readable
      const c = cue.slice(); c[1] = +(sg.start + l).toFixed(3)
      if (c[0] === 'type') { c[2] = Math.min(c[2], 0.25); c[3] = Math.min(c[3], 5) }
      if (c[0] === 'spin') c[2] = 2
      T15.sfx.push(c)
    }
  }
  T15.sfx.push(['riser', 5.6, 1.2])

  const api = { TIMELINES: { '50': T50, '15': T15 } }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.ETRA_TIMELINE = api
})(typeof window !== 'undefined' ? window : globalThis)
