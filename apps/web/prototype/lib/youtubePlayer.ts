/**
 * تحميل YouTube IFrame Player API والتحقّق من روابط الفيديو.
 *
 * لماذا الواجهة البرمجية بدل `<iframe>` عاديّ؟ لأن مشغّل YouTube المضمَّن
 * بأدواته الأصلية يعرض — فوق درسٍ مدفوع — شريط العنوان واسم القناة وزرّ
 * «المشاركة» و«Watch on YouTube». أي أنه يسلّم كل زائر رابط الفيديو الأصلي
 * على نطاق YouTube، فيصير المحتوى المدفوع قابلاً للنشر بنقرة.
 *
 * الحلّ الوحيد الذي تتيحه YouTube رسمياً: `controls=0` (فيختفي كل عنصر واجهة
 * من المشغّل) ثم قيادته من صفحتنا عبر هذه الواجهة بأزرارٍ نملكها. وعليه يبقى
 * ملء الشاشة داخل إترا لأننا نطلبه على غلافنا نحن لا على إطار YouTube.
 */

/** حالات المشغّل كما تعرّفها YouTube. */
export const YT_STATE = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

export type YouTubePlayerInstance = {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  mute(): void;
  unMute(): void;
  isMuted(): boolean;
  setVolume(volume: number): void;
  getVolume(): number;
  getDuration(): number;
  getCurrentTime(): number;
  getPlayerState(): number;
  setPlaybackRate(rate: number): void;
  destroy(): void;
};

type PlayerEvent = { target: YouTubePlayerInstance; data: number };

type PlayerOptions = {
  videoId: string;
  host?: string;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?: (event: PlayerEvent) => void;
    onStateChange?: (event: PlayerEvent) => void;
    onError?: (event: PlayerEvent) => void;
  };
};

type YouTubeApi = {
  Player: new (
    element: HTMLElement | string,
    options: PlayerOptions,
  ) => YouTubePlayerInstance;
};

declare global {
  interface Window {
    YT?: YouTubeApi & { loaded?: number };
    onYouTubeIframeAPIReady?: () => void;
  }
}

const API_URL = 'https://www.youtube.com/iframe_api';
const API_ELEMENT_ID = 'youtube-iframe-api';

/**
 * نطاق التضمين المحسّن للخصوصية: لا يكتب YouTube كوكيز تتبّع للطالب قبل أن
 * يبدأ التشغيل. السكربت أعلاه يبقى على `www.youtube.com` لأن YouTube لا تنشره
 * على النطاق البديل — وهذا مسموح صراحةً في CSP (`security-headers.ts`).
 */
export const YOUTUBE_EMBED_HOST = 'https://www.youtube-nocookie.com';

/**
 * وسائط المشغّل. `controls: 0` هي بيت القصيد: بها يختفي شريط YouTube كلّه
 * ومعه زرّ «Watch on YouTube» ورابط المشاركة وشعار القناة.
 */
export function youtubePlayerVars(): Record<string, string | number> {
  return {
    controls: 0, // لا واجهة من YouTube إطلاقاً — أزرارنا وحدها
    rel: 0, // يحصر المقترحات بعد النهاية على القناة نفسها
    modestbranding: 1,
    iv_load_policy: 3, // بلا تعليقات توضيحية
    playsinline: 1, // لا يختطف iOS الفيديو إلى مشغّله الأصلي
    disablekb: 1, // اختصارات YouTube معطّلة؛ لدينا اختصاراتنا
    fs: 0, // ملء الشاشة يُطلب على غلافنا لا على إطار YouTube
    cc_load_policy: 0,
    origin: typeof window === 'undefined' ? '' : window.location.origin,
  };
}

/** يمنع تحميلين متوازيين حين يُركَّب مشغّلان في الصفحة نفسها. */
let loading: Promise<YouTubeApi> | null = null;

/**
 * يحمّل السكربت مرّة واحدة ويعيد الواجهة.
 *
 * **يفشل صراحةً ولا يعلّق:** موانع الإعلانات تحجب نطاق YouTube كثيراً، و`onerror`
 * لا يُطلق في كل حالات الحجب. بلا مهلة يبقى الطالب أمام مستطيل أسود بلا تفسير،
 * والمستدعي يحتاج الفشل ليعرض رسالة مفهومة.
 */
export function loadYouTubeApi(timeoutMs = 12_000): Promise<YouTubeApi> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('no_window'));
  }
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (loading) return loading;

  loading = new Promise<YouTubeApi>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('youtube_api_timeout'));
    }, timeoutMs);

    const previousReady = window.onYouTubeIframeAPIReady;

    function cleanup() {
      window.clearTimeout(timer);
      window.onYouTubeIframeAPIReady = previousReady;
      // يُسمح بمحاولة جديدة بعد الفشل بدل حبس الصفحة على رفضٍ محفوظ.
      loading = null;
    }

    window.onYouTubeIframeAPIReady = () => {
      previousReady?.();
      cleanup();
      if (window.YT?.Player) resolve(window.YT);
      else reject(new Error('youtube_api_missing'));
    };

    if (!document.getElementById(API_ELEMENT_ID)) {
      const script = document.createElement('script');
      script.id = API_ELEMENT_ID;
      script.src = API_URL;
      script.async = true;
      script.addEventListener('error', () => {
        cleanup();
        reject(new Error('youtube_api_blocked'));
      });
      document.head.appendChild(script);
    }
  });

  return loading;
}

/**
 * يستخرج معرّف الفيديو من رابط صفحة YouTube، أو `null` لغير ذلك.
 *
 * لا نقبل إلا نطاقات YouTube الدقيقة ومعرّفاً آمناً: `youtube.com.evil.example`
 * يُرفض، وروابط الملفات المباشرة (MP4 وغيرها) تعود بـ`null` لتمضي إلى المشغّل
 * الأصلي. المعرّف يُركَّب بعدها في `src` إطارٍ، فترشيحه حاجزُ حقنٍ لا تجميل.
 */
export function youtubeVideoId(value?: string | null): string | null {
  if (!value) return null;

  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    let videoId: string | null = null;

    if (host === 'youtu.be') {
      videoId = url.pathname.split('/').filter(Boolean)[0] ?? null;
    } else if (host === 'youtube.com' || host === 'm.youtube.com') {
      if (url.pathname === '/watch') {
        videoId = url.searchParams.get('v');
      } else {
        const [kind, id] = url.pathname.split('/').filter(Boolean);
        if (kind === 'embed' || kind === 'shorts' || kind === 'live') {
          videoId = id ?? null;
        }
      }
    }

    if (!videoId || !/^[A-Za-z0-9_-]{6,64}$/.test(videoId)) return null;
    return videoId;
  } catch {
    return null;
  }
}

/** `01:04:09` أو `04:09` — لا نطبع ساعةً صفريةً لفيديو دقائق. */
export function formatPlayerTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(secs)}`
    : `${minutes}:${pad(secs)}`;
}
