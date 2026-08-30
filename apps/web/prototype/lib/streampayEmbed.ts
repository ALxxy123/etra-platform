/**
 * تحميل SDK الدفع المضمَّن من StreamPay.
 *
 * الدفع المضمَّن يُبقي العميل داخل إترا بدل تحويله لنطاق البوابة، **وبيانات
 * البطاقة تبقى داخل إطار تملكه البوابة** فلا تلمس خوادمنا ولا شيفرتنا. وهذا
 * ما يُبقينا في نطاق امتثال PCI الأخفّ (SAQ A) بدل SAQ D الذي يتطلّبه استقبال
 * البطاقة بأنفسنا.
 *
 * ⚠️ رابط الدفع يُنشأ في الخادم دائماً (`POST /payments/course`)، ولا يقترب
 * مفتاح StreamPay من المتصفّح.
 */

const SDK_URL = 'https://stream-embed.streampay.sa/sdk/embed.min.js';
const SDK_ELEMENT_ID = 'streampay-embed-sdk';

type StreamCheckoutOptions = {
  paymentLink: string;
  container: string | HTMLElement;
  minHeightPx?: number;
  maxHeightPx?: number;
};

type StreamGlobal = {
  Checkout: (options: StreamCheckoutOptions) => void;
};

declare global {
  interface Window {
    Stream?: StreamGlobal;
  }
}

/** يمنع تحميلين متوازيين حين تُفتح النافذة مرّتين بسرعة. */
let loading: Promise<StreamGlobal> | null = null;

/**
 * يحمّل السكربت مرّة واحدة ويعيد الكائن العام.
 *
 * **يفشل صراحةً ولا يعلّق:** مانع الإعلانات يحجب سكربتات الدفع كثيراً، و`onerror`
 * لا يُطلق في كل حالات الحجب — فبلا مهلة تبقى النافذة فارغة بلا تفسير. والفشل
 * هنا ليس نهاية الطريق: المستدعي يعرض رابط صفحة الدفع المستضافة بديلاً.
 */
export function loadStreamPaySdk(timeoutMs = 12_000): Promise<StreamGlobal> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('no_window'));
  }
  if (window.Stream) return Promise.resolve(window.Stream);
  if (loading) return loading;

  loading = new Promise<StreamGlobal>((resolve, reject) => {
    const existing = document.getElementById(SDK_ELEMENT_ID);
    const script =
      existing instanceof HTMLScriptElement
        ? existing
        : document.createElement('script');

    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('sdk_timeout'));
    }, timeoutMs);

    function cleanup() {
      window.clearTimeout(timer);
      script.removeEventListener('load', onLoad);
      script.removeEventListener('error', onError);
      // يُسمح بمحاولة جديدة بعد الفشل بدل حبس النافذة على رفضٍ محفوظ.
      loading = null;
    }

    function onLoad() {
      cleanup();
      if (window.Stream) resolve(window.Stream);
      else reject(new Error('sdk_missing_global'));
    }

    function onError() {
      cleanup();
      reject(new Error('sdk_blocked'));
    }

    script.addEventListener('load', onLoad);
    script.addEventListener('error', onError);

    if (!existing) {
      script.id = SDK_ELEMENT_ID;
      script.src = SDK_URL;
      script.async = true;
      document.head.appendChild(script);
    }
  });

  return loading;
}

/** يرسم صفحة الدفع داخل الحاوية المعطاة. */
export function mountStreamPayCheckout(
  sdk: StreamGlobal,
  options: StreamCheckoutOptions,
): void {
  sdk.Checkout(options);
}
