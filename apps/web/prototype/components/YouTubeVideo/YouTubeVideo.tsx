import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react'
import {
  YOUTUBE_EMBED_HOST,
  YT_STATE,
  formatPlayerTime,
  loadYouTubeApi,
  youtubePlayerVars,
  type YouTubePlayerInstance,
} from '../../lib/youtubePlayer'
import {
  FULLSCREEN_CHANGE_EVENTS,
  enterNativeFullscreen,
  exitNativeFullscreen,
  lockLandscapeOnTouch,
  nativeFullscreenElement,
  unlockOrientation,
} from '../../lib/elementFullscreen'
import './YouTubeVideo.css'

/**
 * - `native`: ملء الشاشة الحقيقي عبر Fullscreen API.
 * - `window`: الاحتياط حيث لا يُسمح به (آيفون، والمتصفّحات المدمجة في
 *   التطبيقات): المشغّل يغطّي نافذة المتصفّح كلّها.
 */
type FullscreenMode = 'off' | 'native' | 'window'

/** ساعة تشغيل تقرأها حاسبة زمن المشاهدة — شكل `HTMLVideoElement` نفسه. */
export type PlaybackClock = { paused: boolean; currentTime: number }
export type PlaybackSeek = { current: ((seconds: number) => void) | null }

export type YouTubeVideoProps = {
  /** معرّف الفيديو بعد الترشيح (`youtubeVideoId`). */
  videoId: string
  /** عنوان الدرس — يُقرأ للتقنيات المساعدة فقط، ولا يُعرض فوق الفيديو. */
  title: string
  /** يُحدَّث كل ربع ثانية ليقرأ منه عدّاد المشاهدة الوقت الحقيقي. */
  clockRef?: React.MutableRefObject<PlaybackClock | null>
  seekRef?: PlaybackSeek
}

/**
 * لماذا تعذّر التشغيل — لكلٍّ رسالته، لأن الحلّ عند طرفٍ مختلف:
 * - `blocked`: سكربت YouTube لم يُحمَّل (مانع إعلانات غالباً) ← عند الطالب.
 * - `unavailable`: الفيديو خاص أو محذوف أو ممنوع التضمين ← عند المرشد.
 *   كانت تُعرض رسالة مانع الإعلانات هنا أيضاً، فيعطّل الطالب إضافاته بلا
 *   فائدة والعيب في إعدادات الفيديو (`Y1EHRVPcg4U`، 2026-11-01).
 * - `playback`: خطأ تشغيل عابر ← إعادة المحاولة.
 */
export type YouTubeFailure = 'blocked' | 'unavailable' | 'playback'

/** رموز `onError` في YouTube IFrame API: 100 غير موجود/خاص، 101 و150 ممنوع التضمين. */
export function youtubeFailure(code: number): YouTubeFailure {
  return code === 100 || code === 101 || code === 150 ? 'unavailable' : 'playback'
}

const FAILURE_MESSAGES: Record<YouTubeFailure, string> = {
  blocked:
    'تعذّر تحميل مشغّل الفيديو. قد يكون مانع إعلانات أو إضافة في متصفّحك تحجبه — عطّلها لهذا الموقع ثم أعد تحميل الصفحة.',
  unavailable:
    'هذا الفيديو غير متاح للتشغيل داخل المنصة بسبب إعدادات الفيديو نفسه، لا بسبب جهازك. يُصلَح من جهة المرشد — وإن طال الأمر فراسل الدعم.',
  playback:
    'تعذّر تشغيل الفيديو الآن. أعد تحميل الصفحة، وإن تكرّر فراسل الدعم.',
}

const SEEK_STEP_SECONDS = 5
/**
 * كم يبقى ساتر الأعلى بعد بدء التشغيل.
 *
 * `controls=0` تُطفئ شريط YouTube، لكنّها **لا تمنع** ظهور عنوان الفيديو واسم
 * القناة وأيقونة الرابط في أعلى الإطار لحظة البدء وأثناء التوقّف (تحقّقنا منه
 * على المشغّل الحقيقي). ولأن ما داخل الإطار لا يطاله CSS عندنا، نستره بطبقة
 * فوقه في اللحظات التي يرسمه فيها YouTube وحدها — ثم تنزاح عن الفيديو.
 */
const CHROME_MASK_MS = 4000
const SPEEDS: number[] = [0.75, 1, 1.25, 1.5, 2]
/** بعد هذه المدّة بلا حركة مؤشّر يختفي الشريط أثناء التشغيل. */
const CHROME_IDLE_MS = 2600

/**
 * مشغّل درس YouTube بواجهة إترا.
 *
 * **لماذا لا نضع `<iframe>` ونمضي؟** لأن مشغّل YouTube الأصلي يعرض فوق الدرس
 * المدفوع اسم القناة وزرّ المشاركة و«Watch on YouTube»، وقائمة الزرّ الأيمن
 * فيها «نسخ رابط الفيديو». أي أن الرابط الأصلي يُسلَّم لكل من يفتح الدرس.
 *
 * فالمشغّل هنا يعمل بـ`controls=0` — بلا أيّ عنصر واجهة من YouTube — وفوقه
 * طبقةٌ شفّافة تلتقط كل نقرة قبل أن تصل إلى الإطار، فلا قائمة يمين ولا رابط
 * خارج. وكل تحكّم (تشغيل، تقديم، صوت، سرعة، ملء شاشة) يمرّ بأزرارنا.
 *
 * وملء الشاشة يُطلب على **غلافنا** لا على إطار YouTube: فيتمدّد المشغّل داخل
 * إترا بترويستها وسياستها الأمنية، بدل أن يقفز الطالب إلى youtube.com.
 */
export function YouTubeVideo({ videoId, title, clockRef, seekRef }: YouTubeVideoProps) {
  const wrapperRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const playerRef = useRef<YouTubePlayerInstance | null>(null)
  const idleTimerRef = useRef<number | undefined>(undefined)

  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading')
  const [failure, setFailure] = useState<YouTubeFailure>('playback')
  const [started, setStarted] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [ended, setEnded] = useState(false)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(0)
  const [muted, setMuted] = useState(false)
  const [volume, setVolume] = useState(100)
  const [speed, setSpeed] = useState(1)
  const [fullscreenMode, setFullscreenMode] = useState<FullscreenMode>('off')
  const isFullscreen = fullscreenMode !== 'off'
  const [chromeVisible, setChromeVisible] = useState(true)
  const [maskChrome, setMaskChrome] = useState(true)

  // ---- تركيب المشغّل ----
  useEffect(() => {
    let cancelled = false
    setPhase('loading')
    setStarted(false)
    setPlaying(false)
    setEnded(false)
    setCurrent(0)
    setDuration(0)

    void loadYouTubeApi()
      .then((api) => {
        if (cancelled || !stageRef.current) return
        /*
         * عنصرٌ نصنعه بأيدينا داخل الحاوية التي يملكها React: مُنشئ YouTube
         * **يستبدل** العنصر المُمرَّر بإطاره، ولو أعطيناه عنصر React لانهار
         * التفكيك لاحقاً بعقدةٍ اختفت من تحت React.
         */
        const host = document.createElement('div')
        stageRef.current.appendChild(host)

        playerRef.current = new api.Player(host, {
          videoId,
          host: YOUTUBE_EMBED_HOST,
          playerVars: youtubePlayerVars(),
          events: {
            onReady: (event) => {
              if (cancelled) return
              setDuration(event.target.getDuration())
              setVolume(Math.round(event.target.getVolume()))
              setMuted(event.target.isMuted())
              setPhase('ready')
            },
            onStateChange: (event) => {
              if (cancelled) return
              const state = event.data
              setPlaying(state === YT_STATE.PLAYING)
              if (state === YT_STATE.PLAYING) {
                setStarted(true)
                setEnded(false)
                setDuration(event.target.getDuration())
              }
              if (state === YT_STATE.ENDED) setEnded(true)
            },
            onError: (event) => {
              if (cancelled) return
              setFailure(youtubeFailure(event.data))
              setPhase('error')
            },
          },
        })
      })
      .catch(() => {
        if (cancelled) return
        setFailure('blocked')
        setPhase('error')
      })

    return () => {
      cancelled = true
      try {
        playerRef.current?.destroy()
      } catch {
        // المشغّل قد يكون فُكّك مع الإطار — لا شيء نصلحه هنا
      }
      playerRef.current = null
      if (stageRef.current) stageRef.current.innerHTML = ''
    }
  }, [videoId])

  // ---- قراءة الوقت ----
  useEffect(() => {
    if (phase !== 'ready') return
    const tick = window.setInterval(() => {
      const player = playerRef.current
      if (!player) return
      const time = player.getCurrentTime()
      if (Number.isFinite(time)) setCurrent(time)
      const total = player.getDuration()
      if (Number.isFinite(total) && total > 0) setDuration(total)
      if (clockRef) {
        clockRef.current = {
          paused: player.getPlayerState() !== YT_STATE.PLAYING,
          currentTime: Number.isFinite(time) ? time : 0,
        }
      }
    }, 250)
    return () => {
      window.clearInterval(tick)
      if (clockRef) clockRef.current = null
    }
  }, [phase, clockRef])

  // ---- ستر ما يرسمه YouTube رغم `controls=0` ----
  useEffect(() => {
    // متوقّفاً يرسم YouTube العنوان وأيقونة الرابط باستمرار، فيبقى الساتر.
    if (!playing) {
      setMaskChrome(true)
      return
    }
    const timer = window.setTimeout(() => setMaskChrome(false), CHROME_MASK_MS)
    return () => window.clearTimeout(timer)
  }, [playing])

  // ---- ملء الشاشة ----
  /*
   * زرّ ملء الشاشة ظاهر دائماً. كان يُخفى حيث لا تعمل Fullscreen API (آيفون،
   * والمتصفّح المدمج في تيليجرام وأمثاله) فيبقى الطالب أمام شرحٍ صغير بلا
   * طريقة لتكبيره — وإطار YouTube نفسه محجوب عن النقر عمداً فلا بديل منه.
   */
  useEffect(() => {
    const onChange = () => {
      if (nativeFullscreenElement() === wrapperRef.current) {
        setFullscreenMode('native')
        return
      }
      unlockOrientation()
      setFullscreenMode((mode) => (mode === 'native' ? 'off' : mode))
    }
    for (const type of FULLSCREEN_CHANGE_EVENTS) document.addEventListener(type, onChange)
    return () => {
      for (const type of FULLSCREEN_CHANGE_EVENTS) document.removeEventListener(type, onChange)
    }
  }, [])

  // ملء النافذة لا يملك زرّ خروج من المتصفّح، فـEsc يؤدّي دوره كما في الأصلي.
  useEffect(() => {
    if (fullscreenMode !== 'window') return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFullscreenMode('off')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fullscreenMode])

  const toggleFullscreen = useCallback(() => {
    const wrapper = wrapperRef.current
    if (!wrapper) return
    if (nativeFullscreenElement() === wrapper) {
      exitNativeFullscreen()
      return
    }
    if (fullscreenMode === 'window') {
      setFullscreenMode('off')
      return
    }
    // الطلب متزامن داخل النقرة (إيماءة المستخدم)، والاحتياط بعده لا يحتاجها.
    void enterNativeFullscreen(wrapper).then((entered) => {
      if (entered) lockLandscapeOnTouch()
      else setFullscreenMode('window')
    })
  }, [fullscreenMode])

  // ---- إظهار الشريط وإخفاؤه ----
  const wakeChrome = useCallback(() => {
    setChromeVisible(true)
    window.clearTimeout(idleTimerRef.current)
    idleTimerRef.current = window.setTimeout(() => {
      // لا يُخفى الشريط إلا والفيديو يعمل: المتوقّف يحتاج أزراره ظاهرة.
      if (playerRef.current?.getPlayerState() === YT_STATE.PLAYING) {
        setChromeVisible(false)
      }
    }, CHROME_IDLE_MS)
  }, [])

  useEffect(() => () => window.clearTimeout(idleTimerRef.current), [])

  // ---- أوامر التشغيل ----
  const togglePlay = useCallback(() => {
    const player = playerRef.current
    if (!player) return
    if (player.getPlayerState() === YT_STATE.PLAYING) player.pauseVideo()
    else player.playVideo()
    wakeChrome()
  }, [wakeChrome])

  const seekBy = useCallback(
    (delta: number) => {
      const player = playerRef.current
      if (!player) return
      const next = Math.min(
        Math.max(player.getCurrentTime() + delta, 0),
        player.getDuration() || Number.MAX_SAFE_INTEGER,
      )
      player.seekTo(next, true)
      setCurrent(next)
      wakeChrome()
    },
    [wakeChrome],
  )

  const seekTo = useCallback((seconds: number, commit: boolean) => {
    const player = playerRef.current
    if (!player) return
    setCurrent(seconds)
    player.seekTo(seconds, commit)
  }, [])

  useEffect(() => {
    if (!seekRef || phase !== 'ready') return
    seekRef.current = (seconds) => seekTo(seconds, true)
    return () => { seekRef.current = null }
  }, [phase, seekRef, seekTo])

  const toggleMute = useCallback(() => {
    const player = playerRef.current
    if (!player) return
    if (player.isMuted()) {
      player.unMute()
      setMuted(false)
      if (player.getVolume() === 0) {
        player.setVolume(60)
        setVolume(60)
      }
    } else {
      player.mute()
      setMuted(true)
    }
    wakeChrome()
  }, [wakeChrome])

  const changeVolume = useCallback((value: number) => {
    const player = playerRef.current
    if (!player) return
    player.setVolume(value)
    setVolume(value)
    if (value === 0) {
      player.mute()
      setMuted(true)
    } else if (player.isMuted()) {
      player.unMute()
      setMuted(false)
    }
  }, [])

  const cycleSpeed = useCallback(() => {
    const player = playerRef.current
    if (!player) return
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] ?? 1
    player.setPlaybackRate(next)
    setSpeed(next)
    wakeChrome()
  }, [speed, wakeChrome])

  const replay = useCallback(() => {
    const player = playerRef.current
    if (!player) return
    player.seekTo(0, true)
    player.playVideo()
    setEnded(false)
  }, [])

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      const keys = [' ', 'k', 'K', 'ArrowRight', 'ArrowLeft', 'f', 'F', 'm', 'M']
      if (!keys.includes(event.key)) return
      event.preventDefault()
      // العربية من اليمين لليسار، لكن أسهم الوسائط تتبع اتجاه الزمن لا النصّ.
      if (event.key === ' ' || event.key.toLowerCase() === 'k') togglePlay()
      else if (event.key === 'ArrowRight') seekBy(SEEK_STEP_SECONDS)
      else if (event.key === 'ArrowLeft') seekBy(-SEEK_STEP_SECONDS)
      else if (event.key.toLowerCase() === 'f') toggleFullscreen()
      else if (event.key.toLowerCase() === 'm') toggleMute()
    },
    [seekBy, toggleFullscreen, toggleMute, togglePlay],
  )

  if (phase === 'error') {
    return (
      <div className="yt-video yt-video--message" role="alert" data-failure={failure}>
        <p>{FAILURE_MESSAGES[failure]}</p>
      </div>
    )
  }

  const progressMax = duration > 0 ? duration : 0
  const progressPercent = progressMax > 0 ? (current / progressMax) * 100 : 0

  return (
    <div
      ref={wrapperRef}
      className={`yt-video${chromeVisible ? '' : ' yt-video--idle'}${
        fullscreenMode === 'window' ? ' yt-video--window-fullscreen' : ''
      }`}
      data-fullscreen={isFullscreen ? 'true' : 'false'}
      role="group"
      aria-label={`مشغّل الفيديو: ${title}`}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onMouseMove={wakeChrome}
      onMouseLeave={() => playing && setChromeVisible(false)}
    >
      <div className="yt-video__stage" ref={stageRef} aria-hidden="true" />

      {/*
       * الحاجز: يبتلع كل نقرة قبل أن تبلغ إطار YouTube. بدونه تفتح النقرة
       * اليمنى قائمة «نسخ رابط الفيديو»، وتفتح نهاية المقطع شبكة مقترحات
       * تحمل روابط خارج إترا.
       */}
      <button
        type="button"
        className="yt-video__shield"
        onClick={togglePlay}
        onDoubleClick={toggleFullscreen}
        onContextMenu={(event) => event.preventDefault()}
        tabIndex={-1}
        aria-hidden="true"
      />

      {/* ساتر أعلى الإطار: يحجب العنوان واسم القناة وأيقونة الرابط. */}
      {maskChrome ? (
        <div className="yt-video__chrome-mask" aria-hidden="true" />
      ) : null}

      {phase === 'loading' ? (
        <div className="yt-video__overlay" role="status">
          <span className="yt-video__spinner" aria-hidden="true" />
          <span>جارٍ تجهيز الفيديو…</span>
        </div>
      ) : null}

      {phase === 'ready' && (!started || ended) ? (
        <div
          className={`yt-video__overlay yt-video__overlay--action${
            ended ? ' yt-video__overlay--ended' : ''
          }`}
        >
          <button
            type="button"
            className="yt-video__big-play"
            onClick={ended ? replay : togglePlay}
            aria-label={ended ? 'إعادة التشغيل' : 'تشغيل الدرس'}
          >
            {ended ? <RotateCcw size={30} /> : <Play size={30} />}
          </button>
        </div>
      ) : null}

      {phase === 'ready' ? (
        <div className="yt-video__controls">
          <input
            className="yt-video__seek"
            type="range"
            min={0}
            max={progressMax || 1}
            step={0.1}
            value={Math.min(current, progressMax || 1)}
            disabled={progressMax === 0}
            onChange={(event) => seekTo(Number(event.target.value), false)}
            onPointerUp={() => seekTo(current, true)}
            onKeyUp={() => seekTo(current, true)}
            aria-label="موضع التشغيل"
            aria-valuetext={`${formatPlayerTime(current)} من ${formatPlayerTime(progressMax)}`}
            style={{ '--yt-progress': `${progressPercent}%` } as React.CSSProperties}
          />

          <div className="yt-video__buttons">
            <button
              type="button"
              className="yt-video__btn"
              onClick={togglePlay}
              aria-label={playing ? 'إيقاف مؤقّت' : 'تشغيل'}
            >
              {playing ? <Pause size={18} /> : <Play size={18} />}
            </button>

            <div className="yt-video__volume">
              <button
                type="button"
                className="yt-video__btn"
                onClick={toggleMute}
                aria-label={muted ? 'إلغاء الكتم' : 'كتم الصوت'}
              >
                {muted || volume === 0 ? (
                  <VolumeX size={18} />
                ) : (
                  <Volume2 size={18} />
                )}
              </button>
              <input
                className="yt-video__volume-slider"
                type="range"
                min={0}
                max={100}
                step={1}
                value={muted ? 0 : volume}
                onChange={(event) => changeVolume(Number(event.target.value))}
                aria-label="مستوى الصوت"
              />
            </div>

            <span className="yt-video__time" dir="ltr">
              {formatPlayerTime(current)} / {formatPlayerTime(progressMax)}
            </span>

            <button
              type="button"
              className="yt-video__btn yt-video__btn--text"
              onClick={cycleSpeed}
              aria-label={`سرعة التشغيل: ${speed}×`}
            >
              {speed}×
            </button>

            <button
              type="button"
              className="yt-video__btn"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}            >
              {isFullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
