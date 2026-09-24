/**
 * رسائل تابي الرسمية على الموقع: `TabbyPromo` (صفحة المعسكر والسلّة) و`TabbyCard`
 * (الدفع، تحت خيار تابي حين يُختار).
 *
 * كل ما يُعرض — الأقساط، المدد، الرسوم، الأهلية بالمبلغ، ونوافذ «لمعرفة المزيد» —
 * يحسبه سكربت تابي ويرسمه. نحن نمرّر المبلغ النهائي الحالي فقط، ونعيد التهيئة
 * كلما تغيّر (كوبون، خصم طلابي، إجمالي السلّة).
 *
 * ### مضيف واحد لكل ودجت
 *
 * سكربت تابي يبني جذر React خاصاً به لكل عنصر يُسلَّم له (`WeakMap` بالعنصر)،
 * واستدعاء المُنشئ مرّة ثانية على العنصر نفسه **يحدّث** الجذر نفسه. أما عنصر
 * جديد لكل تهيئة فيترك الجذر القديم حيّاً بلا سبيل لتفكيكه (لا `destroy` في
 * واجهتهم)، ومعه ما يرسمه في `body`. فالمضيف عنصرٌ واحد ثابت الهويّة طوال عمر
 * الصفحة، يُنقل إلى حاوية المكوّن عند ظهوره ويُفصل عند اختفائه:
 * لا تكرار ولا تسرّب مهما تنقّل المستخدم أو تغيّر المبلغ.
 *
 * ولذلك يظهر من كل ودجت نسخة واحدة في الصفحة (وهذا واقع الصفحات: إعلان واحد
 * تحت السعر، وبطاقة واحدة تحت خيار تابي).
 *
 * ⚠️ المفتاح العام وحده — من `GET /payments/methods`.
 */

import type { TabbyPublicConfig } from './tabby'

export type TabbyWidgetKind = 'promo' | 'card'

type TabbyWidgetOptions = {
  selector: string
  currency: 'SAR'
  price: string
  lang: 'ar'
  publicKey: string
  merchantCode: string
  source?: 'product' | 'cart'
}

type TabbyWidgetConstructor = new (options: TabbyWidgetOptions) => unknown

declare global {
  interface Window {
    TabbyPromo?: TabbyWidgetConstructor
    TabbyCard?: TabbyWidgetConstructor
  }
}

const WIDGETS = {
  promo: {
    src: 'https://checkout.tabby.ai/tabby-promo.js',
    global: 'TabbyPromo',
    hostId: 'etra-tabby-promo',
  },
  card: {
    src: 'https://checkout.tabby.ai/tabby-card.js',
    global: 'TabbyCard',
    hostId: 'etra-tabby-card',
  },
} as const

const loading = new Map<TabbyWidgetKind, Promise<TabbyWidgetConstructor>>()

/**
 * يحمّل سكربت الودجت مرّة واحدة لكل صفحة. يفشل صراحةً بمهلة (مانع الإعلانات لا
 * يُطلق `onerror` دائماً)، والفشل يُنسى ليُعاد في الظهور التالي — والشراء لا
 * يتوقّف عليه: خيار تابي نفسه يبقى.
 */
export function loadTabbyWidget(
  kind: TabbyWidgetKind,
  timeoutMs = 12_000,
): Promise<TabbyWidgetConstructor> {
  const { src, global } = WIDGETS[kind]
  const ready = window[global]
  if (ready) return Promise.resolve(ready)
  const pending = loading.get(kind)
  if (pending) return pending

  const request = new Promise<TabbyWidgetConstructor>((resolve, reject) => {
    const script = document.createElement('script')
    const timer = window.setTimeout(() => fail('tabby_widget_timeout'), timeoutMs)

    function settle() {
      window.clearTimeout(timer)
      script.removeEventListener('load', onLoad)
      script.removeEventListener('error', onError)
    }
    function fail(reason: string) {
      settle()
      script.remove()
      loading.delete(kind)
      reject(new Error(reason))
    }
    function onLoad() {
      const loaded = window[global]
      if (!loaded) return fail('tabby_widget_missing_global')
      settle()
      resolve(loaded)
    }
    function onError() {
      fail('tabby_widget_blocked')
    }

    script.addEventListener('load', onLoad)
    script.addEventListener('error', onError)
    script.src = src
    script.async = true
    document.head.appendChild(script)
  })
  loading.set(kind, request)
  return request
}

const hosts = new Map<TabbyWidgetKind, HTMLDivElement>()

/** يضع مضيف الودجت الوحيد داخل الحاوية، ويعيد ما يفصله عنها. */
export function attachTabbyHost(kind: TabbyWidgetKind, container: HTMLElement): () => void {
  let host = hosts.get(kind)
  if (!host) {
    host = document.createElement('div')
    host.id = WIDGETS[kind].hostId
    hosts.set(kind, host)
  }
  container.appendChild(host)
  const attached = host
  return () => {
    if (attached.parentNode === container) container.removeChild(attached)
  }
}

/**
 * يهيّئ الودجت على المضيف — أو يحدّثه إن سبقت تهيئته. `price` بمنزلتين عشريتين
 * كما يطلبه توثيق تابي للريال.
 */
export function renderTabbyWidget(
  Widget: TabbyWidgetConstructor,
  kind: TabbyWidgetKind,
  config: TabbyPublicConfig,
  amount: number,
  source?: 'product' | 'cart',
): void {
  new Widget({
    selector: `#${WIDGETS[kind].hostId}`,
    currency: 'SAR',
    price: amount.toFixed(2),
    lang: 'ar',
    publicKey: config.publicKey,
    merchantCode: config.merchantCode,
    ...(source ? { source } : {}),
  })
}
