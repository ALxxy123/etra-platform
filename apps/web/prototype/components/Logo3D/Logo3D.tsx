import { useId } from 'react'
import './Logo3D.css'

/**
 * شعار إترا مجسَّماً.
 *
 * العمق مبنيّ من **مسار الشعار نفسه** المنسوخ من `public/favicon.svg`، لا من
 * رسم أُعيد تخمينه — فيبقى المجسَّم مطابقاً للهوية حرفاً بحرف. وكونه متجهّهاً
 * يجعله حادّاً في كل مقاس ببضعة كيلوبايت، بلا صورة نقطية ولا مكتبة 3D.
 */
const MARK =
  'M25.946 44.938c-.664.845-2.021.375-2.021-.698V33.937a2.26 2.26 0 0 0-2.262-2.262H10.287c-.92 0-1.456-1.04-.92-1.788l7.48-10.471c1.07-1.497 0-3.578-1.842-3.578H1.237c-.92 0-1.456-1.04-.92-1.788L10.013.474c.214-.297.556-.474.92-.474h28.894c.92 0 1.456 1.04.92 1.788l-7.48 10.471c-1.07 1.498 0 3.579 1.842 3.579h11.377c.943 0 1.473 1.088.89 1.83L25.947 44.94z'

/**
 * عدد طبقات السُّمك. كل طبقة نسخة من المسار مزاحة قليلاً باتجاه إضاءة واحدة،
 * وتغمق كلّما ابتعدت — وتراكمها هو ما يصنع الجانب المجسَّم.
 *
 * ١٤ حدّ عمليّ: أقلّ منها تظهر الطبقات مدرَّجة، وأكثر منها يضخّم الوسم بلا
 * فرق تراه العين.
 */
const DEPTH_LAYERS = 14
const DEPTH_STEP = 0.34

export type Logo3DProps = {
  className?: string
}

export function Logo3D({ className = '' }: Logo3DProps) {
  /*
   * المعرّفات مولَّدة لا ثابتة: التدرّجات يُشار إليها بـ`url(#id)`، ولو
   * صُيّر المكوّن مرّتين في الصفحة لسرقت نسخة تعريف الأخرى وظهر الشعار بلا
   * ألوان. `useId` يضمن التفرّد مهما تكرّر.
   */
  const uid = useId().replace(/:/g, '')
  const face = `etra3d-face-${uid}`
  const edge = `etra3d-edge-${uid}`
  const sheen = `etra3d-sheen-${uid}`

  return (
    /*
     * `aria-hidden`: الشعار مُعلَن في الرأس بنصّ بديل، وإعلانه ثانيةً هنا
     * تكرار على قارئ الشاشة. وظيفته في الهيرو بصرية بحتة.
     */
    <div className={`etra-logo3d ${className}`.trim()} aria-hidden>
      <div className="etra-logo3d__glow" />
      <div className="etra-logo3d__stage">
        <svg
          className="etra-logo3d__svg"
          viewBox="-6 -6 60 58"
          role="presentation"
          focusable="false"
        >
          <defs>
            {/* ألوان الهوية كما هي في `favicon.svg` — غير مخترعة */}
            <linearGradient id={face} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#47bfff" />
              <stop offset="55%" stopColor="#863bff" />
              <stop offset="100%" stopColor="#7e14ff" />
            </linearGradient>

            {/*
              الجانب أغمق من الوجه ليُقرأ السُّمك حجماً لا خطاً — لكنه يبقى
              بنفسجيّاً من عائلة الهوية لا شبه أسود. جرّبت الأغمق
              (`#1e0b4d`) فبدا ظلّاً ملصوقاً بالشعار؛ وهذا يبدو **الخامة
              نفسها مضاءة من زاوية أخرى**، وهو ما يقنع العين بالتجسيم.
            */}
            <linearGradient id={edge} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#5b2bc9" />
              <stop offset="100%" stopColor="#2f1080" />
            </linearGradient>

            {/* لمعة علوية تُوحي بسطح مصقول */}
            <linearGradient id={sheen} x1="0" y1="0" x2="0.35" y2="1">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.55" />
              <stop offset="45%" stopColor="#ffffff" stopOpacity="0.08" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>
          </defs>

          <g className="etra-logo3d__depth">
            {Array.from({ length: DEPTH_LAYERS }, (_, index) => {
              const offset = (DEPTH_LAYERS - index) * DEPTH_STEP
              return (
                <path
                  key={index}
                  d={MARK}
                  fill={`url(#${edge})`}
                  transform={`translate(${offset} ${offset * 0.62})`}
                />
              )
            })}
          </g>

          <path d={MARK} fill={`url(#${face})`} />
          <path d={MARK} fill={`url(#${sheen})`} />
        </svg>
      </div>
      <div className="etra-logo3d__shadow" />
    </div>
  )
}
