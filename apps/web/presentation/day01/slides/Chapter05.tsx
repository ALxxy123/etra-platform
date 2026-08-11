import {
  CalendarCheck,
  CircleUserRound,
  Database,
  FileCheck2,
  House,
  LayoutDashboard,
  List,
  LogIn,
  Search,
  UserRoundSearch,
} from 'lucide-react'
import { SlideFrame } from '../../../components/presentation/SlideFrame'
import { SlideTitle } from '../../../components/presentation/SlidePrimitives'

export function Slide19UserFlow() {
  const nodes = [
    { ar: 'الرئيسية', icon: House },
    { ar: 'المستشارون', icon: Search },
    { ar: 'ملف المستشار', icon: UserRoundSearch },
    { ar: 'اختيار الموعد', icon: CalendarCheck },
    { ar: 'تسجيل الدخول', icon: LogIn },
    { ar: 'تأكيد الحجز', icon: FileCheck2 },
    { ar: 'حجوزاتي', icon: List },
  ]

  return (
    <SlideFrame number={19} title="User Flow" tone="dark" className="user-flow-slide">
      <SlideTitle eyebrow="رحلة واحدة تحقق هدفًا" inverted>User Flow</SlideTitle>
      <p className="flow-subtitle">رحلة المستخدم لتحقيق هدف.</p>
      <div className="flow-track" dir="rtl">
        {nodes.map(({ ar, icon: Icon }, index) => (
          <section className={`flow-node reveal reveal--${(index % 5) + 1}`} key={ar}>
            <span>{String(index + 1).padStart(2, '0')}</span>
            <Icon aria-hidden="true" />
            <strong>{ar}</strong>
          </section>
        ))}
      </div>
      <div className="flow-line" aria-hidden="true"><span /></div>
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
      <SlideTitle eyebrow="المنتج كهيكل واضح">خريطة الصفحات</SlideTitle>
      <div className="site-map">
        <div className="site-map__root reveal"><LayoutDashboard aria-hidden="true" /><span>MUSTASHARAK</span></div>
        <div className="site-map__trunk" aria-hidden="true" />
        <div className="site-map__branches" dir="ltr">
          {branches.map((branch, index) => (
            <section className={`site-branch reveal reveal--${index + 2}`} key={branch.parent}>
              <h2>{branch.parent}</h2>
              <i aria-hidden="true" />
              <div>{branch.children.map((child) => <span key={child}>{child}</span>)}</div>
            </section>
          ))}
        </div>
      </div>
    </SlideFrame>
  )
}

export function Slide21Data() {
  const entities = [
    { name: 'USER', icon: CircleUserRound, fields: ['Name', 'Email', 'Role'] },
    { name: 'CONSULTANT', icon: UserRoundSearch, fields: ['Specialty', 'Bio', 'Availability'] },
    { name: 'BOOKING', icon: CalendarCheck, fields: ['User', 'Consultant', 'Date', 'Status'] },
  ]

  return (
    <SlideFrame number={21} title="بيانات المنتج الأساسية" className="data-slide">
      <SlideTitle eyebrow="ثلاثة كيانات تكفي للبداية">بيانات المنتج الأساسية</SlideTitle>
      <div className="entity-diagram" dir="ltr">
        {entities.map(({ name, icon: Icon, fields }, index) => (
          <section className={`entity entity--${index + 1} reveal reveal--${index + 2}`} key={name}>
            <header><Icon aria-hidden="true" /><h2>{name}</h2></header>
            <ul>{fields.map((field) => <li key={field}><span>{field}</span><b>{field === 'Status' ? 'enum' : 'string'}</b></li>)}</ul>
          </section>
        ))}
        <div className="entity-link entity-link--one" aria-hidden="true">1 — ∞</div>
        <div className="entity-link entity-link--two" aria-hidden="true">1 — ∞</div>
      </div>
      <div className="data-caption reveal reveal--5"><Database aria-hidden="true" />كل حجز يربط مستخدمًا بمستشار وموعد.</div>
    </SlideFrame>
  )
}
