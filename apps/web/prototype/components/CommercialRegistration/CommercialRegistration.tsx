import { COMMERCIAL_REGISTRATION } from '@etra/constants'
import './CommercialRegistration.css'

/** الشعار الرسمي في `public/` بلا إعادة رسم — شعار جهة حكومية لا أصل من أصولنا. */
export const MINISTRY_OF_COMMERCE_LOGO_URL = '/ministry-of-commerce.svg'

/**
 * شارة السجل التجاري — بيان هوية المنشأة النظامي في تذييل المنصة.
 *
 * الرقم من `@etra/constants` لا نصّاً هنا، ويُعرض بأرقام لاتينية و`dir="ltr"`:
 * معرّف نظاميّ يُقتبس كما صدر، لا كمّية تُعرَّب أرقامها.
 *
 * لا رابط استعلام: لا نملك عنوان صفحة تحقّق رسمية موثوقة لهذا السجل، ورابطٌ
 * مخمَّن يقود الزائر إلى صفحة خطأ أسوأ من لا رابط.
 */
export function CommercialRegistration() {
  return (
    <div className="commercial-registration">
      {/*
        `alt` فارغ عمداً: الشعار زخرفة بجانب نصّ يقول المعنى نفسه، ووصفه
        لقارئ الشاشة يجعله يسمع «وزارة التجارة» مرّتين.
      */}
      <img
        className="commercial-registration__logo"
        src={MINISTRY_OF_COMMERCE_LOGO_URL}
        alt=""
        width={92}
        height={34}
        loading="lazy"
      />
      <span className="commercial-registration__text">
        <span className="commercial-registration__label">
          {COMMERCIAL_REGISTRATION.label}
        </span>
        <span className="commercial-registration__number" dir="ltr">
          {COMMERCIAL_REGISTRATION.number}
        </span>
      </span>
      <span className="visually-hidden">
        صادر عن {COMMERCIAL_REGISTRATION.authority}
      </span>
    </div>
  )
}
