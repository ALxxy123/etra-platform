import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react'
import type Hls from 'hls.js'
import {
  Captions,
  Gauge,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Settings2,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { API_URL } from '../../lib/backendClient'
import { observeNativeWatch } from '../../lib/lessonWatch'
import { formatPlayerTime } from '../../lib/youtubePlayer'
import {
  FULLSCREEN_CHANGE_EVENTS,
  enterNativeFullscreen,
  exitNativeFullscreen,
  lockLandscapeOnTouch,
  nativeFullscreenElement,
  unlockOrientation,
} from '../../lib/elementFullscreen'
import type { PlaybackClock, PlaybackSeek } from '../YouTubeVideo/YouTubeVideo'
import './EtraVideoPlayer.css'

/** ما يعيده الخادم لجلسة مشاهدة (`POST /lesson-videos/playback-session`). */
export type PlaybackSession = {
  format: 'hls' | 'mp4'
  /** HLS: مسارٌ نسبي إلى جذر الـAPI؛ MP4: رابط موقّع كامل */
  src: string
  poster: string | null
  durationSeconds: number
  width: number | null
  height: number | null
  renditions: string[]
  subtitles: { language: string; label: string; src: string }[]
  expiresAt: string
}

export type EtraVideoPlayerProps = {
  /** يُنادى عند التركيب وكلّما انتهت الجلسة — كل نداء جلسة جديدة. */
  loadSession: () => Promise<PlaybackSession>
  title: string
  /** يتيح قراءة موضع الفيديو للملاحظات والعلامات. */
  clockRef?: MutableRefObject<PlaybackClock | null>
  seekRef?: PlaybackSeek
  onWatch?: (seconds: number) => void
  /** مفتاح حفظ موضع المشاهدة (معرّف الدرس) — بلا مفتاح لا استكمال. */
  resumeKey?: string
}

type Phase = 'loading' | 'ready' | 'error'
type Fullscreen = 'off' | 'native' | 'window'
type Level = { index: number; height: number; bitrate: number }
type Menu = 'speed' | 'quality' | null

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]
const SEEK_STEP = 10
const IDLE_MS = 2600
const RESUME_PREFIX = 'etra:video-pos:'
const MIN_RESUME_SECONDS = 5

export function sessionSource(session: PlaybackSession): string {
  return session.format === 'hls' ? `${API_URL}${session.src}` : session.src
}

function readResume(key: string | undefined): number {
  if (!key) return 0
  try {
    const value = Number(localStorage.getItem(RESUME_PREFIX + key))
    return Number.isFinite(value) && value > 0 ? value : 0
  } catch {
    return 0
  }
}

function writeResume(key: string | undefined, seconds: number | null) {
  if (!key) return
  try {
    if (seconds === null) localStorage.removeItem(RESUME_PREFIX + key)
    else localStorage.setItem(RESUME_PREFIX + key, String(Math.floor(seconds)))
  } catch {
    /* راحةٌ لا ضمان */
  }
}

function qualityLabel(level: Level | undefined): string {
  return level ? `${level.height}p` : ''
}

/**
 * مشغّل مقاطع إترا على CranL — HLS متكيّف، أو MP4 خاص في وضع التشغيل المباشر.
 *
 * - **hls.js** حيث يدعم المتصفّح Media Source (يتيح اختيار الجودة)، و**HLS
 *   الأصلي** في سفاري الآيفون. يُحمَّل hls.js عند الحاجة فقط.
 * - **لا تحميل قبل التشغيل**: `autoStartLoad: false` — فتح الدرس لا يستهلك
 *   باقة الطالب حتى يضغط تشغيل. الصورة المصغّرة والمدة تأتيان من الجلسة.
 * - **انتهاء الجلسة** (روابط الأجزاء مؤقتة): أوّل 403 يطلب جلسة جديدة ويكمل من
 *   الموضع نفسه، فلا يشعر الطالب بشيء.
 * - **الاستكمال**: موضع المشاهدة يُحفظ محلياً ويُعرض «استكملنا من…» مع زرّ البداية.
 */
export function EtraVideoPlayer({ loadSession, title, clockRef, seekRef, onWatch, resumeKey }: EtraVideoPlayerProps) {
  const wrapperRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const hlsRef = useRef<Hls | null>(null)
  const loadedRef = useRef(false)
  const startPositionRef = useRef(0)
  const nativeSeekCleanup = useRef<(() => void) | null>(null)
  const sessionRequest = useRef(0)
  const generation = useRef(0)
  const refreshing = useRef(false)
  const refreshes = useRef(0)
  const recoveries = useRef(0)
  const idleTimer = useRef<number | undefined>(undefined)
  const loadSessionRef = useRef(loadSession)
  loadSessionRef.current = loadSession

  const [phase, setPhase] = useState<Phase>('loading')
  const [error, setError] = useState('')
  const [session, setSession] = useState<PlaybackSession | null>(null)
  const [playing, setPlaying] = useState(false)
  const [started, setStarted] = useState(false)
  const [ended, setEnded] = useState(false)
  const [buffering, setBuffering] = useState(false)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(0)
  const [buffered, setBuffered] = useState(0)
  const [volume, setVolume] = useState(1)
  const [muted, setMuted] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [levels, setLevels] = useState<Level[]>([])
  const [level, setLevel] = useState(-1)
  const [autoLevel, setAutoLevel] = useState<number | null>(null)
  const [menu, setMenu] = useState<Menu>(null)
  const [captions, setCaptions] = useState(false)
  const [showRemaining, setShowRemaining] = useState(false)
  const [fullscreen, setFullscreen] = useState<Fullscreen>('off')
  const [chrome, setChrome] = useState(true)
  const [resumedFrom, setResumedFrom] = useState<number | null>(null)
  const pipSupported =
    typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && document.pictureInPictureEnabled

  // ---- ربط الجلسة بالعنصر ----
  const attach = useCallback(async (next: PlaybackSession, startAt: number, autoplay: boolean) => {
    const video = videoRef.current
    if (!video) return
    const mine = ++generation.current
    hlsRef.current?.destroy()
    hlsRef.current = null
    nativeSeekCleanup.current?.()
    nativeSeekCleanup.current = null
    loadedRef.current = false
    startPositionRef.current = startAt
    setLevels([])
    setLevel(-1)
    const source = sessionSource(next)
    const attachNative = () => {
      const seek = () => {
        if (mine !== generation.current) return
        if (startAt > 0) video.currentTime = Math.min(startAt, Number.isFinite(video.duration) ? video.duration : startAt)
        video.removeEventListener('loadedmetadata', seek)
      }
      if (startAt > 0) {
        video.addEventListener('loadedmetadata', seek)
        nativeSeekCleanup.current = () => video.removeEventListener('loadedmetadata', seek)
      }
      video.src = source
      if (autoplay) void video.play().catch(() => undefined)
    }

    if (next.format === 'hls') {
      const native = video.canPlayType('application/vnd.apple.mpegurl') !== ''
      // Safari's ManagedMediaSource devices have reliable native HLS. They can
      // play even when the optional hls.js chunk is unavailable.
      if (native && ('ManagedMediaSource' in window || !('MediaSource' in window))) {
        attachNative()
        setPhase('ready')
        return
      }
      const HlsClass = await import('hls.js').then((module) => module.default).catch((error: unknown) => {
        if (!native) throw error
        return null
      })
      if (mine !== generation.current) return
      if (HlsClass?.isSupported()) {
        const hls = new HlsClass({
          autoStartLoad: false,
          startPosition: startAt > 0 ? startAt : -1,
          capLevelToPlayerSize: true,
          maxBufferLength: 30,
          backBufferLength: 60,
        })
        hlsRef.current = hls
        hls.on(HlsClass.Events.MANIFEST_PARSED, (_event, data) => {
          if (mine !== generation.current) return
          setLevels(
            data.levels
              .map((l, index) => ({ index, height: l.height, bitrate: l.bitrate }))
              .sort((a, b) => b.height - a.height),
          )
          if (autoplay) {
            hls.startLoad(startAt > 0 ? startAt : -1)
            loadedRef.current = true
            void video.play().catch(() => undefined)
          }
        })
        hls.on(HlsClass.Events.LEVEL_SWITCHED, (_event, data) => {
          if (mine === generation.current) setAutoLevel(data.level)
        })
        hls.on(HlsClass.Events.ERROR, (_event, data) => {
          if (mine !== generation.current) return
          const status = (data.response as { code?: number } | undefined)?.code
          /*
           * 403 من الحاوية = توقيعٌ انتهت مهلته — حتى لو لم يعدّه hls.js قاتلاً.
           * إعادة الرابط نفسه لن تنجح، والانتقال لجودة أخرى يصطدم بالجدار نفسه:
           * جلسة جديدة فوراً من الموضع نفسه.
           */
          if (data.type === HlsClass.ErrorTypes.NETWORK_ERROR && status === 403) {
            void refresh()
            return
          }
          if (!data.fatal) return
          if (data.type === HlsClass.ErrorTypes.NETWORK_ERROR && status === 404) {
            void refresh()
          } else if (data.type === HlsClass.ErrorTypes.NETWORK_ERROR && recoveries.current < 3) {
            recoveries.current += 1
            hls.startLoad()
          } else if (data.type === HlsClass.ErrorTypes.MEDIA_ERROR && recoveries.current < 2) {
            recoveries.current += 1
            if (recoveries.current === 2) hls.swapAudioCodec()
            hls.recoverMediaError()
          } else {
            fail('تعذّر تشغيل المقطع. تحقّق من اتصالك ثم أعد المحاولة.')
          }
        })
        hls.loadSource(source)
        hls.attachMedia(video)
      } else if (native) {
        attachNative()
      } else {
        fail('متصفّحك لا يدعم تشغيل هذا المقطع. حدّثه أو جرّب متصفّحاً آخر.')
        return
      }
    } else {
      attachNative()
    }
    setPhase('ready')
    // `fail` و`refresh` تقرآن المراجع لا الحالة، فلا تحتاجان إعادة إنشاء.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const fail = useCallback((message: string) => {
    videoRef.current?.pause()
    hlsRef.current?.stopLoad()
    setError(message)
    setPhase('error')
  }, [])

  /** جلسة جديدة بالموضع نفسه — بعد انتهاء صلاحية الروابط. مرة واحدة في كل مرة. */
  const refresh = useCallback(async () => {
    if (refreshing.current) return
    // جلسات متتالية بلا تشغيلٍ بينها = عطلٌ لا انتهاء مهلة (حاوية بلا CORS مثلاً).
    if (++refreshes.current > 3) {
      fail('تعذّر تحميل المقطع من التخزين. أعد تحميل الصفحة، وإن تكرّر فراسل الدعم.')
      return
    }
    refreshing.current = true
    const request = ++sessionRequest.current
    const video = videoRef.current
    const at = video?.currentTime ?? 0
    const wasPlaying = Boolean(video && !video.paused)
    try {
      const next = await loadSessionRef.current()
      if (request !== sessionRequest.current || !videoRef.current) return
      setSession(next)
      await attach(next, at, wasPlaying)
    } catch {
      if (request !== sessionRequest.current) return
      fail('انتهت جلسة المشاهدة ولم نتمكّن من تجديدها. أعد تحميل الصفحة.')
    } finally {
      refreshing.current = false
    }
  }, [attach, fail])

  useEffect(() => {
    let cancelled = false
    setPhase('loading')
    const start = readResume(resumeKey)
    loadSessionRef
      .current()
      .then(async (next) => {
        if (cancelled) return
        setSession(next)
        setDuration(next.durationSeconds)
        const resumeAt =
          start > MIN_RESUME_SECONDS && start < next.durationSeconds - 10 ? start : 0
        if (resumeAt) setResumedFrom(resumeAt)
        await attach(next, resumeAt, false)
      })
      .catch((err: unknown) => {
        if (!cancelled) fail(err instanceof Error && err.message ? err.message : 'تعذّر تجهيز المقطع.')
      })
    return () => {
      cancelled = true
      sessionRequest.current += 1
      generation.current += 1
      nativeSeekCleanup.current?.()
      hlsRef.current?.destroy()
      hlsRef.current = null
    }
  }, [attach, fail, resumeKey])

  // ---- أحداث العنصر ----
  useEffect(() => {
    const video = videoRef.current
    if (video && onWatch) return observeNativeWatch(video, onWatch)
  }, [onWatch])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    if (clockRef) clockRef.current = video
    let lastSaved = 0
    const onTime = () => {
      setCurrent(video.currentTime)
      if (video.buffered.length) setBuffered(video.buffered.end(video.buffered.length - 1))
      if (Math.abs(video.currentTime - lastSaved) >= 5) {
        lastSaved = video.currentTime
        writeResume(resumeKey, video.currentTime)
      }
    }
    const onPlay = () => {
      setPlaying(true)
      setStarted(true)
      setEnded(false)
    }
    const onPause = () => {
      setPlaying(false)
      writeResume(resumeKey, video.currentTime)
    }
    const onEnded = () => {
      setPlaying(false)
      setEnded(true)
      writeResume(resumeKey, null)
    }
    const onWaiting = () => setBuffering(true)
    const onPlaying = () => {
      setBuffering(false)
      recoveries.current = 0
      refreshes.current = 0
    }
    const onMeta = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) setDuration(video.duration)
    }
    const onVolume = () => {
      setVolume(video.volume)
      setMuted(video.muted)
    }
    const onRate = () => setSpeed(video.playbackRate)
    const onError = () => {
      // HLS بأخطائه في hls.js؛ هنا MP4 والمشغّل الأصلي: أوّل خطأ يجدّد الجلسة.
      if (hlsRef.current) return
      void refresh()
    }
    const events: [string, () => void][] = [
      ['timeupdate', onTime],
      ['progress', onTime],
      ['play', onPlay],
      ['pause', onPause],
      ['ended', onEnded],
      ['waiting', onWaiting],
      ['playing', onPlaying],
      ['canplay', onPlaying],
      ['loadedmetadata', onMeta],
      ['durationchange', onMeta],
      ['volumechange', onVolume],
      ['ratechange', onRate],
      ['error', onError],
    ]
    for (const [type, handler] of events) video.addEventListener(type, handler)
    return () => {
      for (const [type, handler] of events) video.removeEventListener(type, handler)
      if (clockRef && clockRef.current === video) clockRef.current = null
    }
  }, [clockRef, refresh, resumeKey])

  // ---- ملء الشاشة (كما في مشغّل YouTube: الغلاف لا العنصر) ----
  useEffect(() => {
    const onChange = () => {
      if (nativeFullscreenElement() === wrapperRef.current) {
        setFullscreen('native')
        return
      }
      unlockOrientation()
      setFullscreen((mode) => (mode === 'native' ? 'off' : mode))
    }
    for (const type of FULLSCREEN_CHANGE_EVENTS) document.addEventListener(type, onChange)
    return () => {
      for (const type of FULLSCREEN_CHANGE_EVENTS) document.removeEventListener(type, onChange)
    }
  }, [])

  useEffect(() => {
    if (fullscreen !== 'window') return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFullscreen('off')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fullscreen])

  const toggleFullscreen = useCallback(() => {
    const wrapper = wrapperRef.current
    if (!wrapper) return
    if (nativeFullscreenElement() === wrapper) {
      exitNativeFullscreen()
      return
    }
    if (fullscreen === 'window') {
      setFullscreen('off')
      return
    }
    void enterNativeFullscreen(wrapper).then((entered) => {
      if (entered) lockLandscapeOnTouch()
      else setFullscreen('window')
    })
  }, [fullscreen])

  // ---- الشريط ----
  const wake = useCallback(() => {
    setChrome(true)
    window.clearTimeout(idleTimer.current)
    idleTimer.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) setChrome(false)
    }, IDLE_MS)
  }, [])
  useEffect(() => () => window.clearTimeout(idleTimer.current), [])

  useEffect(() => {
    if (resumedFrom === null) return
    const timer = window.setTimeout(() => setResumedFrom(null), 7000)
    return () => window.clearTimeout(timer)
  }, [resumedFrom])

  // ---- الأوامر ----
  const togglePlay = useCallback(() => {
    const video = videoRef.current
    if (!video || phase !== 'ready') return
    if (video.paused || video.ended) {
      const hls = hlsRef.current
      if (hls && !loadedRef.current) {
        hls.startLoad(video.currentTime > 0 ? video.currentTime : startPositionRef.current || -1)
        loadedRef.current = true
      }
      void video.play().catch(() => undefined)
    } else video.pause()
    setMenu(null)
    wake()
  }, [phase, wake])

  const seekTo = useCallback((seconds: number) => {
    const video = videoRef.current
    if (!video) return
    const total = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : duration
    const next = Math.max(0, Math.min(seconds, total || seconds))
    startPositionRef.current = next
    if (hlsRef.current && !loadedRef.current) {
      hlsRef.current.startLoad(next)
      loadedRef.current = true
    }
    video.currentTime = next
    setCurrent(next)
  }, [duration])

  useEffect(() => {
    if (!seekRef || phase !== 'ready') return
    seekRef.current = seekTo
    return () => { seekRef.current = null }
  }, [phase, seekRef, seekTo])

  const seekBy = useCallback((delta: number) => {
    seekTo((videoRef.current?.currentTime ?? 0) + delta)
    wake()
  }, [seekTo, wake])

  const setRate = useCallback((rate: number) => {
    if (videoRef.current) videoRef.current.playbackRate = rate
    setSpeed(rate)
    setMenu(null)
  }, [])

  const chooseLevel = useCallback((index: number) => {
    if (hlsRef.current) hlsRef.current.currentLevel = index
    setLevel(index)
    setMenu(null)
  }, [])

  const toggleMute = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    video.muted = !video.muted
    if (!video.muted && video.volume === 0) video.volume = 0.6
    wake()
  }, [wake])

  const changeVolume = useCallback((value: number) => {
    const video = videoRef.current
    if (!video) return
    video.volume = value
    video.muted = value === 0
  }, [])

  const toggleCaptions = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    const next = !captions
    for (const track of Array.from(video.textTracks)) {
      track.mode = next && track === video.textTracks[0] ? 'showing' : 'disabled'
      // الحافة السفلى تحت شريط التحكّم: يُرفع كل سطر ترجمة فوقه. الملف يُحمَّل
      // بعد التفعيل، فيُعاد الرفع مع كل تغيّر في الأسطر النشطة أيضاً.
      const lift = () => {
        for (const cue of Array.from(track.cues ?? [])) {
          if ('line' in cue) (cue as VTTCue).line = -4
        }
      }
      lift()
      track.oncuechange = lift
    }
    setCaptions(next)
  }, [captions])

  const togglePip = useCallback(async () => {
    const video = videoRef.current
    if (!video) return
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture()
      else await video.requestPictureInPicture()
    } catch {
      /* المتصفّح رفض (لم يبدأ التشغيل بعد مثلاً) */
    }
  }, [])

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement
      if (target.matches('input, textarea, select, [contenteditable="true"]') || event.altKey || event.ctrlKey || event.metaKey) return
      const choices = target.closest('[role="menu"]')
      if (choices && ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
        event.preventDefault()
        const items = Array.from(choices.querySelectorAll<HTMLButtonElement>('button'))
        const index = items.indexOf(target as HTMLButtonElement)
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
        items[next]?.focus()
        return
      }
      // Space/Enter on a focused button must activate that button rather than
      // accidentally toggling playback while choosing quality or captions.
      if (target.closest('button') && (event.key === ' ' || event.key === 'Enter')) return
      if (event.key === 'Escape') { setMenu(null); return }
      const key = event.key.toLowerCase()
      const video = videoRef.current
      // أسهم الوسائط تتبع اتجاه الزمن لا اتجاه النصّ العربي.
      const handled: Record<string, () => void> = {
        ' ': togglePlay,
        k: togglePlay,
        j: () => seekBy(-SEEK_STEP),
        l: () => seekBy(SEEK_STEP),
        arrowleft: () => seekBy(-SEEK_STEP),
        arrowright: () => seekBy(SEEK_STEP),
        arrowup: () => video && changeVolume(Math.min(1, video.volume + 0.1)),
        arrowdown: () => video && changeVolume(Math.max(0, video.volume - 0.1)),
        m: toggleMute,
        f: toggleFullscreen,
        c: toggleCaptions,
        home: () => seekTo(0),
        end: () => seekTo(duration),
      }
      const action = handled[key]
      if (!action) return
      event.preventDefault()
      action()
    },
    [changeVolume, duration, seekBy, seekTo, toggleCaptions, toggleFullscreen, toggleMute, togglePlay],
  )

  const total = duration > 0 ? duration : session?.durationSeconds ?? 0
  const percent = total > 0 ? (current / total) * 100 : 0
  const bufferedPercent = total > 0 ? Math.min(100, (buffered / total) * 100) : 0
  const portrait = Boolean(session?.width && session?.height && session.height > session.width)
  const aspect = session?.width && session?.height ? `${session.width} / ${session.height}` : '16 / 9'
  const autoLabel = autoLevel !== null ? qualityLabel(levels.find((l) => l.index === autoLevel)) : ''

  return (
    <div
      ref={wrapperRef}
      className={[
        'etra-player',
        chrome || !playing ? '' : 'etra-player--idle',
        fullscreen === 'window' ? 'etra-player--window' : '',
        portrait ? 'etra-player--portrait' : '',
      ].filter(Boolean).join(' ')}
      style={{ aspectRatio: aspect }}
      data-fullscreen={fullscreen !== 'off' ? 'true' : 'false'}
      role="group"
      aria-label={`مشغّل الفيديو: ${title}`}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onMouseMove={wake}
      onTouchStart={wake}
      onFocusCapture={wake}
    >
      <video
        ref={videoRef}
        className="etra-player__video"
        poster={session?.poster ?? undefined}
        preload="metadata"
        playsInline
        crossOrigin="anonymous"
        controlsList="nodownload noremoteplayback"
        disablePictureInPicture={!pipSupported}
        onClick={togglePlay}
        onDoubleClick={toggleFullscreen}
        onContextMenu={(event) => event.preventDefault()}
        aria-label={title}
      >
        {session?.subtitles.map((track) => (
          <track key={track.language} kind="subtitles" src={track.src} srcLang={track.language} label={track.label} />
        ))}
      </video>

      {phase === 'error' ? (
        <div className="etra-player__overlay etra-player__overlay--action etra-player--message" role="alert">
          <p>{error}</p>
          <button type="button" className="etra-btn etra-btn--ghost etra-btn--sm" onClick={() => {
            recoveries.current = 0
            refreshes.current = 0
            setPhase('loading')
            void refresh()
          }}>إعادة المحاولة</button>
        </div>
      ) : null}

      {phase === 'loading' || (buffering && playing) ? (
        <div className="etra-player__overlay" role="status">
          <span className="etra-player__spinner" aria-hidden="true" />
          <span className="etra-player__sr">{phase === 'loading' ? 'جارٍ تجهيز المقطع…' : 'جارٍ التحميل…'}</span>
        </div>
      ) : null}

      {phase === 'ready' && (!started || ended) ? (
        <div className="etra-player__overlay etra-player__overlay--action">
          <button
            type="button"
            className="etra-player__big-play"
            onClick={() => {
              if (ended) seekTo(0)
              togglePlay()
            }}
            aria-label={ended ? 'إعادة التشغيل' : 'تشغيل الدرس'}
          >
            {ended ? <RotateCcw size={30} /> : <Play size={30} />}
          </button>
          {resumedFrom !== null && !started ? (
            <p className="etra-player__resume">
              نكمل من {formatPlayerTime(resumedFrom)} ·{' '}
              <button
                type="button"
                onClick={() => {
                  seekTo(0)
                  setResumedFrom(null)
                }}
              >
                من البداية
              </button>
            </p>
          ) : null}
        </div>
      ) : null}

      {phase === 'ready' ? (
        <div className="etra-player__controls" onClick={(event) => event.stopPropagation()}>
          <div className="etra-player__track" dir="ltr">
            <div className="etra-player__buffered" style={{ width: `${bufferedPercent}%` }} />
            <input
              className="etra-player__seek"
              type="range"
              min={0}
              max={total || 1}
              step={0.1}
              value={Math.min(current, total || 1)}
              disabled={!total}
              onChange={(event) => seekTo(Number(event.target.value))}
              aria-label="موضع التشغيل"
              aria-valuetext={`${formatPlayerTime(current)} من ${formatPlayerTime(total)}`}
              style={{ '--etra-progress': `${percent}%` } as React.CSSProperties}
            />
          </div>

          <div className="etra-player__buttons">
            <button type="button" className="etra-player__btn" onClick={togglePlay} aria-label={playing ? 'إيقاف مؤقّت' : 'تشغيل'}>
              {playing ? <Pause size={18} /> : <Play size={18} />}
            </button>
            <button type="button" className="etra-player__btn etra-player__btn--seek" onClick={() => seekBy(-SEEK_STEP)} aria-label="رجوع ١٠ ثوانٍ">
              <RotateCcw size={17} />
            </button>
            <button type="button" className="etra-player__btn etra-player__btn--seek" onClick={() => seekBy(SEEK_STEP)} aria-label="تقديم ١٠ ثوانٍ">
              <RotateCw size={17} />
            </button>

            <div className="etra-player__volume">
              <button type="button" className="etra-player__btn" onClick={toggleMute} aria-label={muted ? 'إلغاء الكتم' : 'كتم الصوت'}>
                {muted || volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>
              <input
                className="etra-player__volume-slider"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                onChange={(event) => changeVolume(Number(event.target.value))}
                aria-label="مستوى الصوت"
              />
            </div>

            <button
              type="button"
              className="etra-player__time"
              dir="ltr"
              onClick={() => setShowRemaining((value) => !value)}
              aria-label={showRemaining ? 'عرض الوقت المنقضي' : 'عرض الوقت المتبقي'}
            >
              {showRemaining ? `-${formatPlayerTime(Math.max(0, total - current))}` : formatPlayerTime(current)} /{' '}
              {formatPlayerTime(total)}
            </button>

            <div className="etra-player__menu-anchor">
              <button
                type="button"
                className="etra-player__btn etra-player__btn--text"
                onClick={() => setMenu(menu === 'speed' ? null : 'speed')}
                aria-haspopup="menu"
                aria-expanded={menu === 'speed'}
                aria-label={`سرعة التشغيل: ${speed}×`}
              >
                <Gauge size={16} aria-hidden="true" className="etra-player__speed-icon" /> {speed}×
              </button>
              {menu === 'speed' ? (
                <div className="etra-player__menu" role="menu" aria-label="سرعة التشغيل">
                  {SPEEDS.map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      role="menuitemradio"
                      aria-checked={rate === speed}
                      onClick={() => setRate(rate)}
                    >
                      {rate === 1 ? 'عادية' : `${rate}×`}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            {levels.length > 1 ? (
              <div className="etra-player__menu-anchor">
                <button
                  type="button"
                  className="etra-player__btn etra-player__btn--text"
                  onClick={() => setMenu(menu === 'quality' ? null : 'quality')}
                  aria-haspopup="menu"
                  aria-expanded={menu === 'quality'}
                  aria-label="جودة الفيديو"
                >
                  <Settings2 size={16} aria-hidden="true" />
                  <span className="etra-player__quality-text">
                    {level === -1 ? `تلقائي${autoLabel ? ` ${autoLabel}` : ''}` : qualityLabel(levels.find((l) => l.index === level))}
                  </span>
                </button>
                {menu === 'quality' ? (
                  <div className="etra-player__menu" role="menu" aria-label="جودة الفيديو">
                    <button type="button" role="menuitemradio" aria-checked={level === -1} onClick={() => chooseLevel(-1)}>
                      تلقائي (حسب سرعة الاتصال)
                    </button>
                    {levels.map((l) => (
                      <button
                        key={l.index}
                        type="button"
                        role="menuitemradio"
                        aria-checked={level === l.index}
                        onClick={() => chooseLevel(l.index)}
                      >
                        {l.height}p
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {session?.subtitles.length ? (
              <button
                type="button"
                className={`etra-player__btn${captions ? ' etra-player__btn--on' : ''}`}
                onClick={toggleCaptions}
                aria-pressed={captions}
                aria-label="الترجمة"
              >
                <Captions size={18} />
              </button>
            ) : null}

            {pipSupported ? (
              <button type="button" className="etra-player__btn etra-player__btn--pip" onClick={() => void togglePip()} aria-label="صورة داخل صورة">
                <PictureInPicture2 size={18} />
              </button>
            ) : null}

            <button
              type="button"
              className="etra-player__btn"
              onClick={toggleFullscreen}
              aria-label={fullscreen !== 'off' ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
            >
              {fullscreen !== 'off' ? <Minimize size={18} /> : <Maximize size={18} />}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
