import { useEffect, useId, useRef, type PointerEvent } from 'react'
import './Logo3D.css'

/**
 * كلمة «ETRA» مجسَّمة.
 *
 * المسار **مُتتبَّع من `public/logo-email.png` نفسه** (قناة الشفافية ⇒ مربّعات
 * ماسيرة ⇒ تبسيط دوغلاس-بويكر)، لا مرسوم يدوياً — فحروفه مطابقة للهوية حرفاً
 * بحرف. وقارنتُ الناتج بالأصل صورةً قبل اعتماده.
 *
 * ولماذا متجهّه أصلاً: الشعار لدينا PNG فقط، ومدّه في الهيرو يُظهر تدرّج
 * الحوافّ. المتجهّه حادّ في كل مقاس، و1.4KB بدل 73KB تُحمَّل.
 */
export const MARK =
  'M780.17 28.00L781.83 28.67L783.83 32.67L882.83 238.00L882.00 238.83L849.33 238.50L841.17 223.00L841.17 221.67L838.50 217.33L831.83 202.00L827.50 193.33L825.67 191.17L736.33 191.17L733.50 194.67L726.83 209.67L724.17 213.67L724.17 215.00L717.50 229.33L716.17 230.67L714.83 234.67L712.33 238.50L678.83 238.33L692.17 209.00L699.83 194.67L700.17 192.67L716.33 160.17L809.67 160.17L810.83 159.00L790.83 116.00L784.17 103.33L764.83 60.67L780.17 28.33ZM27.17 30.33L142.33 30.17L143.83 31.00L143.83 61.33L61.00 61.83L28.33 32.83L26.83 31.33L27.00 30.50ZM454.50 30.33L522.33 30.50L533.67 32.17L549.00 37.17L554.33 39.83L563.33 46.17L573.83 58.00L577.83 65.67L580.50 73.67L581.83 80.00L581.83 89.33L547.67 89.83L546.50 88.67L545.17 79.67L542.50 73.67L538.00 68.83L532.67 65.83L522.33 63.17L488.33 62.50L454.67 32.17L453.83 31.33L454.33 30.50ZM223.50 30.67L277.00 30.50L277.83 31.67L277.50 61.33L223.67 61.83L223.33 30.83ZM279.50 30.67L367.67 30.50L368.17 31.33L367.67 61.83L313.67 61.83L279.50 31.00ZM26.50 84.67L61.33 118.83L137.00 118.83L137.83 119.67L137.83 149.33L136.67 150.17L61.67 150.17L60.50 151.33L60.50 206.33L62.00 207.50L117.33 207.50L121.83 211.67L145.50 238.33L26.17 238.33L26.33 84.83ZM452.83 88.67L454.00 88.83L488.00 122.83L512.33 122.83L521.67 121.50L618.17 238.33L572.33 238.50L505.83 151.00L503.33 148.83L489.67 148.83L487.83 150.00L487.50 238.33L453.33 238.50L452.83 89.00ZM278.17 94.33L279.67 94.17L311.00 122.50L313.50 125.67L312.83 238.33L279.00 238.50L278.17 94.67Z'

/** عرض الشعار الأصلي — الإطار يُشتقّ منه ومن مقدار العمق. */
const MARK_WIDTH = 910

/**
 * تعديل هندسيّ مقصود على الشعار: **E يرتفع، وقمّة A تنزل لتستوي**.
 *
 * قِسْتُ الأصل قبل التعديل: E عند 30.17 · T عند 30.50 · R عند 30.33 · A عند
 * 28.00. فتجاوز A فوق البقيّة 2.5 وحدة فقط — نحو **بكسل واحد** بالمقاس
 * المعروض، أي أنه لم يكن مرتفعاً فعلاً؛ قمّته **مدبّبة** بين قممٍ مسطَّحة
 * فتُقرأ أعلى، وتلك الـ2.5 وحدة «overshoot» طباعيّة مقصودة لهذا السبب.
 *
 * ⚠️ هذا يجعل المعروض **غير مطابق** لـ`logo-email.png` حرفياً — قرار تصميميّ
 * مطلوب، لا انحراف عن الهوية سهواً.
 */
const E_LIFT = 12
const A_APEX_DROP = 2.4
/** الرؤوس دون هذا الحدّ هي رأس المثلّث وحده (ثلاثة رؤوس). */
const A_APEX_MAX_Y = 30.4
/** حدود التعرّف على الحرفين **بالموضع** لا بترتيب المسارات: الترتيب يتبدّل لو أُعيد التتبّع. */
const E_MAX_X = 200
const A_MIN_X = 650

/**
 * تُطبَّق مرّة واحدة عند تحميل الوحدة، لا عند كل تصيير.
 *
 * ولماذا تُشتقّ بدل خبْزها في نصّ المسار: النصّ 1480 محرفاً، ولن يرى فيه قارئ
 * لاحق أن E أُزيح ١٢؛ ولو أُعيد تتبّع الشعار يوماً لضاع التعديل صامتاً. هنا
 * يبقى `MARK` تتبّعاً خاماً قابلاً للمقارنة بالـPNG، والقرار مقروءاً بثابت.
 */
export function adjustMark(d: string): string {
  return d
    .split('M')
    .filter(Boolean)
    .map((subpath) => {
      const points = subpath
        .replace(/Z$/, '')
        .split('L')
        .map((pair) => pair.split(' ').map(Number))
      const xs = points.map(([x]) => x ?? 0)
      const minX = Math.min(...xs)
      const maxX = Math.max(...xs)

      const moved = points.map(([x = 0, y = 0]) => {
        // حرف E كاملاً يرتفع — قاعدته تنكسر عن السطر عمداً
        if (maxX < E_MAX_X) return [x, y - E_LIFT]
        // في A يُخفض رأس المثلّث وحده؛ ولو أُزيح الحرف كلّه لنزل قاعه تحت السطر
        if (minX > A_MIN_X && y < A_APEX_MAX_Y) return [x, y + A_APEX_DROP]
        return [x, y]
      })

      return `M${moved.map(([x = 0, y = 0]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}Z`
    })
    .join('')
}

const ADJUSTED_MARK = adjustMark(MARK)

/**
 * طبقات السُّمك. ٣٠ لا ١٤: بخطوة أكبر تظهر الحوافّ المائلة مدرَّجة كالسلّم —
 * رأيتُها في المعاينة الأولى. والتكلفة صفر تقريباً لأن كل طبقة `use` تشير إلى
 * المسار المعرَّف مرّة واحدة في `defs`، لا نسخة منه: المحاولة الأولى كرّرت
 * المسار في كل طبقة فبلغ الوسم 123KB — أثقل من الصورة التي استُبدل بها.
 */
const DEPTH_LAYERS = 30
const DEPTH_STEP = 1.35
/** ميل اتجاه الإضاءة: العمق يمتدّ يميناً وأسفل. */
const DEPTH_SLOPE = 0.62

/**
 * نطاقات تدرّج العمق.
 *
 * كانت الطبقات الثلاثون **بالتعبئة نفسها**، فيُقرأ الجانب لوحاً مسطَّحاً بلا
 * انحدار نحو الظلّ — وهو أكثر ما يفضح أنها نسخ مكدَّسة لا مجسَّم مُصيَّر.
 *
 * ولمَ نطاقات لا لونٌ لكل طبقة: ثلاثون تدرّجاً تزن نحو 4.8KB، والعشرة 1.6KB،
 * وفرقُ السطوع بين نطاقين متجاورين ~4.5% — لا تراه العين.
 *
 * والطبقات **معتمة** لا شفّافة: البكسل العميق تغطّيه طبقات كثيرة متراكبة، فلو
 * كانت شفّافة لتراكمت حتى تُعتم وانهار الانحدار. والأقرب تُرسم أخيراً، فيحكم
 * لونَ كل بكسل أقربُ طبقة تغطّيه.
 */
const DEPTH_BANDS = 10
const EDGE_NEAR_TOP = '#2b1470'
const EDGE_NEAR_BOTTOM = '#5b2bc9'
const EDGE_FAR_TOP = '#180b3e'
const EDGE_FAR_BOTTOM = '#32186f'

/** حافّة مضيئة جهة الضوء وظلّ تلامس مقابلها — كلاهما شريط بعرض ثلاث وحدات. */
const RIM_WIDTH = 3
const RIM_OPACITY = 0.35
const AO_WIDTH = 3
const AO_OPACITY = 0.38
const AO_COLOR = '#1a0940'

/** الانعكاس الأرضي: يثبّت المجسَّم على سطح بدل أن يطفو بلا مرجع. */
const REFLECTION_OPACITY = 0.22
const REFLECTION_DEPTH = 50
/** أقصى ميلان يتبع المؤشّر، درجةً. */
const TILT_MAX = 7

const DEPTH_X = DEPTH_LAYERS * DEPTH_STEP
const DEPTH_Y = DEPTH_X * DEPTH_SLOPE
/**
 * الشعار الأصلي `0 0 910 268` بحشوٍ ذاتيّ ~27 من كل جهة. والعمق يزيح يميناً
 * وأسفل فيُمدّ الإطار بمقداره تماماً، ثم يُزاد أسفلَه مدى الانعكاس.
 */
const VIEW_WIDTH = MARK_WIDTH + DEPTH_X

/**
 * أدنى نقطة **حبرٍ** فعلية، لا ارتفاع صندوق الشعار (268) — ففي الصندوق
 * حشوٌ أسفل الحروف بنحو ٢٩ وحدة.
 *
 * والفرق ليس تجميلياً: خطّ المرآة يجب أن يمرّ بأسفل المجسَّم بالضبط. حسبتُه
 * أوّل مرّة من ارتفاع الصندوق فوقع الخطّ تحت الحبر بنحو ٣٠ وحدة،
 * فبدأ الانعكاس أسفل الإطار كلّه ولم يظهر منه شيء إطلاقاً.
 */
const MARK_BOTTOM = Math.max(
  ...ADJUSTED_MARK.split('M')
    .filter(Boolean)
    .flatMap((subpath) =>
      subpath
        .replace(/Z$/, '')
        .split('L')
        .map((pair) => Number(pair.split(' ')[1])),
    ),
)
const MIRROR_Y = MARK_BOTTOM + DEPTH_Y + 3
const VIEW_HEIGHT = MIRROR_Y + REFLECTION_DEPTH

/** هندسة الانعكاس مُصدَّرة ليحرسها اختبار: العطب السابق كان صامتاً تماماً. */
export const REFLECTION_GEOMETRY = {
  /** أدنى نقطة حبر في المجسَّم كلّه (الوجه زائد العمق). */
  objectBottom: MARK_BOTTOM + DEPTH_Y,
  mirrorY: MIRROR_Y,
  /** أعلى نقطة في الصورة المنعكسة. */
  reflectionTop: 2 * MIRROR_Y - (MARK_BOTTOM + DEPTH_Y),
  viewHeight: VIEW_HEIGHT,
}

function mixHex(from: string, to: string, ratio: number): string {
  const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const a = channels(from)
  const b = channels(to)
  return `#${a
    .map((value = 0, i) =>
      Math.round(value + ((b[i] ?? 0) - value) * ratio)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

/** لونا نطاقٍ من نطاقات العمق. النطاق ٠ الأقرب، و`DEPTH_BANDS - 1` الأبعد. */
export function depthBandFill(band: number): { top: string; bottom: string } {
  const ratio = band / (DEPTH_BANDS - 1)
  return {
    top: mixHex(EDGE_NEAR_TOP, EDGE_FAR_TOP, ratio),
    bottom: mixHex(EDGE_NEAR_BOTTOM, EDGE_FAR_BOTTOM, ratio),
  }
}

/** النطاق الذي تقع فيه طبقةٌ ما — ٠ للأقرب. */
export function depthBandOf(layerIndex: number): number {
  const farness = (DEPTH_LAYERS - layerIndex) / DEPTH_LAYERS
  return Math.min(DEPTH_BANDS - 1, Math.floor(farness * DEPTH_BANDS))
}

export type Logo3DProps = {
  className?: string
}

export function Logo3D({ className = '' }: Logo3DProps) {
  /*
   * معرّفات مولَّدة لا ثابتة: التدرّجات والمسار يُشار إليها بـ`#id`، ولو صُيّر
   * المكوّن مرّتين لسرقت نسخة تعريف الأخرى وظهر الشعار بلا ألوان.
   */
  const uid = useId().replace(/:/g, '')
  const mark = `etra3d-mark-${uid}`
  const face = `etra3d-face-${uid}`
  const sheen = `etra3d-sheen-${uid}`
  const rimMask = `etra3d-rim-${uid}`
  const aoMask = `etra3d-ao-${uid}`
  const faceMask = `etra3d-facemask-${uid}`
  const sweepPaint = `etra3d-sweep-${uid}`
  const reflectMask = `etra3d-reflect-${uid}`
  const reflectFade = `etra3d-reflectfade-${uid}`
  const bandId = (band: number) => `etra3d-band-${band}-${uid}`

  const root = useRef<HTMLDivElement>(null)
  /*
   * الإمالة تُعطَّل بحارسٍ في JS لا بالـCSS وحده: الـCSS يلغي الانتقال لكنه لا
   * يمنع كتابة المتغيّرات، فيبقى المجسَّم يقفز مع كل حركة فأرة رغم طلب السكون.
   */
  const tiltAllowed = useRef(false)

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => {
      tiltAllowed.current = !query.matches
      if (query.matches) {
        root.current?.style.removeProperty('--etra-tilt-x')
        root.current?.style.removeProperty('--etra-tilt-y')
      }
    }
    sync()
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [])

  const handleMove = (event: PointerEvent<HTMLDivElement>) => {
    const node = root.current
    if (!tiltAllowed.current || !node) return
    const box = node.getBoundingClientRect()
    const offsetX = (event.clientX - box.left) / box.width - 0.5
    const offsetY = (event.clientY - box.top) / box.height - 0.5
    node.style.setProperty('--etra-tilt-y', `${(offsetX * TILT_MAX * 2).toFixed(2)}deg`)
    node.style.setProperty('--etra-tilt-x', `${(-offsetY * TILT_MAX * 2).toFixed(2)}deg`)
  }

  const handleLeave = () => {
    root.current?.style.setProperty('--etra-tilt-x', '0deg')
    root.current?.style.setProperty('--etra-tilt-y', '0deg')
  }

  const depth = Array.from({ length: DEPTH_LAYERS }, (_, index) => {
    const offset = (DEPTH_LAYERS - index) * DEPTH_STEP
    return (
      <use
        key={index}
        href={`#${mark}`}
        fill={`url(#${bandId(depthBandOf(index))})`}
        x={offset.toFixed(2)}
        y={(offset * DEPTH_SLOPE).toFixed(2)}
      />
    )
  })

  return (
    /*
     * `aria-hidden`: الاسم مُعلَن في الرأس بنصّ بديل، وإعلانه ثانيةً تكرار
     * على قارئ الشاشة. وظيفته هنا بصرية بحتة.
     */
    <div
      ref={root}
      className={`etra-logo3d ${className}`.trim()}
      aria-hidden
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
    >
      <div className="etra-logo3d__glow" />
      <div className="etra-logo3d__stage">
        <svg
          className="etra-logo3d__svg"
          viewBox={`0 0 ${VIEW_WIDTH.toFixed(1)} ${VIEW_HEIGHT.toFixed(1)}`}
          role="presentation"
          focusable="false"
        >
          <defs>
            <path id={mark} fillRule="evenodd" d={ADJUSTED_MARK} />

            {/*
              تدرّج الشعار نفسه، مقيساً من بكسلات `logo-email.png` لا مقدَّراً
              بالعين: **رأسيّ** من `#4932b0` أعلى إلى `#a060c5` أسفل.
              (وفي الأصل لون واحد `#2400a4` بألفا متدرّجة؛ هذه قيمه بعد
              التسطيح على الورق — أي ما يراه الناظر فعلاً.)
            */}
            <linearGradient id={face} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#4932b0" />
              <stop offset="50%" stopColor="#7847c1" />
              <stop offset="100%" stopColor="#a060c5" />
            </linearGradient>

            {/*
              نطاقات العمق: كلٌّ رأسيّ التدرّج ليبقى أغمق من الوجه عند كل
              ارتفاع — فالوجه فاتح أسفل وغامق أعلى، ولو ثبّتنا لون الجانب
              لانقلب أفتح من الوجه في الأعلى وانهار الإحساس بالسُّمك.
            */}
            {Array.from({ length: DEPTH_BANDS }, (_, band) => {
              const { top, bottom } = depthBandFill(band)
              return (
                <linearGradient key={band} id={bandId(band)} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={top} />
                  <stop offset="100%" stopColor={bottom} />
                </linearGradient>
              )
            })}

            {/*
              لمعة خفيفة من أعلى اليسار — جهة الضوء التي يقتضيها اتجاه العمق.
              خافتة عمداً كي لا تُبيّض قمّة الشعار الغامقة، وخُفِّضت أكثر بعد
              إضافة الحافّة المضيئة كي لا يتراكم البياض عليها.
            */}
            <linearGradient id={sheen} x1="0" y1="0" x2="0.3" y2="1">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.22" />
              <stop offset="42%" stopColor="#ffffff" stopOpacity="0.04" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>

            {/* اللمعة المارّة: شريط مائل ضيّق يُزاح أفقياً بـCSS */}
            <linearGradient id={sweepPaint} x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
              <stop offset="50%" stopColor="#ffffff" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>

            <linearGradient
              id={reflectFade}
              gradientUnits="userSpaceOnUse"
              x1="0"
              y1={MIRROR_Y}
              x2="0"
              y2={MIRROR_Y + REFLECTION_DEPTH}
            >
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="100%" stopColor="#000000" />
            </linearGradient>

            {/*
              الحافّة والظلّ شريطان من **فرق نسختين** من المسار: الأبيض كامل
              الشكل، والأسود الشكل مزاحاً — فيبقى الفرق شريطاً على حافّة واحدة.
              و`maskUnits` صريحة لأن الافتراضي نسبةٌ من صندوق العنصر فيقصّ.
            */}
            <mask
              id={rimMask}
              maskUnits="userSpaceOnUse"
              x="0"
              y="0"
              width={VIEW_WIDTH}
              height={VIEW_HEIGHT}
            >
              <use href={`#${mark}`} fill="#ffffff" />
              <use
                href={`#${mark}`}
                fill="#000000"
                x={RIM_WIDTH}
                y={(RIM_WIDTH * DEPTH_SLOPE).toFixed(2)}
              />
            </mask>

            <mask
              id={aoMask}
              maskUnits="userSpaceOnUse"
              x="0"
              y="0"
              width={VIEW_WIDTH}
              height={VIEW_HEIGHT}
            >
              <use href={`#${mark}`} fill="#ffffff" />
              <use
                href={`#${mark}`}
                fill="#000000"
                x={-AO_WIDTH}
                y={(-AO_WIDTH * DEPTH_SLOPE).toFixed(2)}
              />
            </mask>

            <mask
              id={faceMask}
              maskUnits="userSpaceOnUse"
              x="0"
              y="0"
              width={VIEW_WIDTH}
              height={VIEW_HEIGHT}
            >
              <use href={`#${mark}`} fill="#ffffff" />
            </mask>

            <mask
              id={reflectMask}
              maskUnits="userSpaceOnUse"
              x="0"
              y="0"
              width={VIEW_WIDTH}
              height={VIEW_HEIGHT}
            >
              <rect
                x="0"
                y={MIRROR_Y}
                width={VIEW_WIDTH}
                height={REFLECTION_DEPTH}
                fill={`url(#${reflectFade})`}
              />
            </mask>
          </defs>

          {/*
            الانعكاس أوّلاً فيقع خلف المجسَّم وتحته. ويعكس **العمق والوجه
            معاً** لا الوجه وحده: المرآة تضع الانعكاس على بُعد الجسم نفسه من
            الخطّ، فلو عكسنا الوجه وحده (وقاعه أعلى من قاع العمق بـ٢٥ وحدة)
            لبدأ الانعكاس بعيداً عن الخطّ وانفصل عن الحروف بفجوة.
          */}
          <g mask={`url(#${reflectMask})`}>
            <g
              transform={`translate(0 ${(MIRROR_Y * 2).toFixed(1)}) scale(1 -1)`}
              opacity={REFLECTION_OPACITY}
            >
              <g>{depth}</g>
              <use href={`#${mark}`} fill={`url(#${face})`} />
            </g>
          </g>

          <g className="etra-logo3d__depth">{depth}</g>
          <use href={`#${mark}`} fill={`url(#${face})`} />
          {/* ظلّ التلامس يفصل الوجه عن العمق، ثم الحافّة المضيئة جهة الضوء */}
          <use href={`#${mark}`} fill={AO_COLOR} fillOpacity={AO_OPACITY} mask={`url(#${aoMask})`} />
          <use href={`#${mark}`} fill={`url(#${sheen})`} />
          <use
            href={`#${mark}`}
            fill="#ffffff"
            fillOpacity={RIM_OPACITY}
            mask={`url(#${rimMask})`}
          />

          {/* اللمعة تعبر الوجه وحده، لا العمق */}
          <g mask={`url(#${faceMask})`}>
            <rect
              className="etra-logo3d__sweep"
              x={-VIEW_WIDTH / 3}
              y="0"
              width={VIEW_WIDTH / 3}
              height={VIEW_HEIGHT}
              fill={`url(#${sweepPaint})`}
            />
          </g>
        </svg>
      </div>
      <div className="etra-logo3d__shadow" />
    </div>
  )
}
