import { CalendarCheck, CircleUserRound, Database, LayoutDashboard, UserRoundSearch } from 'lucide-react'
import { SlideFrame } from '../../../components/presentation/SlideFrame'
import { SlideIllustration } from '../../../components/presentation/SlideIllustration'
import { SlideTitle } from '../../../components/presentation/SlidePrimitives'

export function Slide19UserFlow() {
  const nodes = ['الرئيسية', 'المستشارون', 'ملف المستشار', 'اختيار الموعد', 'تسجيل الدخول', 'تأكيد الحجز', 'حجوزاتي']

  return (
    <SlideFrame number={19} title="User Flow" className="user-flow-slide">
      <div className="journey-composition">
        <SlideTitle eyebrow="رحلة واحدة تحقق هدفًا">User Flow</SlideTitle>
        <p className="journey-composition__lead reveal reveal--2">مسار واحد متصل ينقل المستخدم من الاكتشاف إلى متابعة الحجز.</p>
        <div className="etra-layout-process journey-process">
          <ol className="journey-track">
            {nodes.map((label, index) => (
              <li className={`reveal reveal--${(index % 4) + 1}`} key={label}>
                <span>{String(index + 1).padStart(2, '0')}</span>
                <strong>{label}</strong>
              </li>
            ))}
          </ol>
          <SlideIllustration slide={19} className="journey-process__visual" />
        </div>
      </div>
    </SlideFrame>
  )
}

export function Slide20Pages() {
  const branches = [
    { parent: 'Home', children: ['Consultants', 'Consultant Details'] },
    { parent: 'Login / Register', children: ['Booking'] },
    { parent: 'Dashboard', children: ['My Bookings'] },
  ]

  return (
    <SlideFrame number={20} title="خريطة الصفحات" className="pages-slide">
      <div className="etra-layout-split pages-layout">
        <div className="pages-layout__copy">
          <SlideTitle eyebrow="المنتج كهيكل واضح">خريطة الصفحات</SlideTitle>
          <div className="site-map" dir="ltr">
            <div className="site-map__root reveal"><LayoutDashboard aria-hidden="true" /><span>MUSTASHARAK</span></div>
            <div className="site-map__branches">
              {branches.map((branch, index) => (
                <section className={`site-branch reveal reveal--${index + 2}`} key={branch.parent}>
                  <h2>{branch.parent}</h2>
                  <div>{branch.children.map((child) => <span key={child}>{child}</span>)}</div>
                </section>
              ))}
            </div>
          </div>
        </div>
        <SlideIllustration slide={20} className="pages-layout__visual" />
      </div>
    </SlideFrame>
  )
}

export function Slide21Data() {
  const entities = [
    { name: 'USER', icon: CircleUserRound, fields: ['Name', 'Email', 'Role'] },
    { name: 'BOOKING', icon: CalendarCheck, fields: ['User', 'Consultant', 'Date', 'Status'] },
    { name: 'CONSULTANT', icon: UserRoundSearch, fields: ['Specialty', 'Bio', 'Availability'] },
  ]
  const relationships = [
    { cardinality: '1 — ∞', label: 'مستخدم واحد يرتبط بعدة حجوزات' },
    { cardinality: '∞ — 1', label: 'عدة حجوزات ترتبط بمستشار واحد' },
  ]

  return (
    <SlideFrame number={21} title="بيانات المنتج الأساسية" className="data-slide">
      <div className="data-composition">
        <SlideTitle eyebrow="ثلاثة كيانات تكفي للبداية">بيانات المنتج الأساسية</SlideTitle>
        <div className="data-layout">
          <div className="entity-diagram" dir="ltr">
            {entities.map(({ name, icon: Icon, fields }, index) => (
              <div className="entity-unit" key={name}>
                <section className={`entity reveal reveal--${index + 2}`}>
                  <header><Icon aria-hidden="true" /><h2>{name}</h2></header>
                  <ul>{fields.map((field) => <li key={field}><code>{field}</code><b>{field === 'Status' ? 'enum' : 'string'}</b></li>)}</ul>
                </section>
                {relationships[index] ? (
                  <span className="entity-relation" aria-label={relationships[index].label}>
                    {relationships[index].cardinality}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
          <SlideIllustration slide={21} className="data-layout__visual" />
        </div>
        <p className="data-caption reveal reveal--5"><Database aria-hidden="true" />كل حجز يربط مستخدمًا بمستشار وموعد.</p>
      </div>
    </SlideFrame>
  )
}
