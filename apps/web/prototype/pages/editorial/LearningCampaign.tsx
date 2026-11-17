import { useEffect, useState } from 'react'
import { ArrowLeft, Bell, BookOpen, Gift, GraduationCap, Link2, MonitorDown, Play, Ticket, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { mailtoUrl } from '@etra/constants'
import { SaudiRiyalAmount } from '../../components/SaudiRiyalAmount/SaudiRiyalAmount'
import { useBackendUser } from '../../lib/backendClient'
import type { Bootcamp } from '../../lib/bootcamps'
import { bootcampPricing } from '../../lib/bootcampPricing'
import { seatCheckoutPath, useBootcampSeatSales } from '../../lib/bootcampSeatSales'
import { copyText } from '../../lib/clipboard'
import { useBackendResource } from '../../lib/useBackendResource'
import { GiftTicket, giftImage } from './LearningHighlights'

const emptyBootcamps: Bootcamp[] = []

function useCampaignTitle(title: string) {
  useEffect(() => {
    const previous = document.title
    document.title = title
    return () => { document.title = previous }
  }, [title])
}

const journey = [
  {
    icon: Play, phase: 'قبل التسجيل', title: 'خذ فكرة من درس حقيقي.',
    text: 'افتح المعاينة المجانية من منهج المعسكر عندما تتوفّر. وإذا أُغلق التسجيل، فعّل تنبيه قائمة الانتظار من صفحة المعسكر.',
    path: '/bootcamps', action: 'استكشف المعسكرات',
  },
  {
    icon: BookOpen, phase: 'أثناء التعلّم', title: 'ارجع إلى اللحظة التي تهمّك.',
    text: 'احفظ ملاحظة عند لحظة من الفيديو. اسأل مساعد التعلّم في الدروس المدعومة، وارجع إلى تسجيلات الجلسات التي أتاحها المرشد.',
    path: '/student/bootcamps', action: 'افتح معسكراتي', account: true,
  },
  {
    icon: GraduationCap, phase: 'بعد الإتمام', title: 'خلّ مشروعك يتكلم عنك.',
    text: 'شارك مشروعك في معرض الخريجين بعد اعتماده، وأضف شهادة إتمامك إلى LinkedIn برابط التحقق.',
    path: '/alumni-projects', action: 'شاهد مشاريع الخريجين',
  },
]

export function LearningExperiencePage() {
  useCampaignTitle('تجربة التعلّم في إترا')
  const user = useBackendUser()

  return (
    <div className="learning-campaign">
      <section className="campaign-experience-hero" aria-labelledby="experience-title">
        <div className="editorial-frame campaign-experience-hero__inner">
          <div>
            <h1 id="experience-title">تعلّم شيئًا اليوم.<br />واعرض ما بنيته غدًا.</h1>
            <p>جرّب درسًا، ارجع إلى ملاحظاتك، وشارك مشروعك مع من يهمّه شغلك. هذه رحلتك في إترا.</p>
            <a className="campaign-button" href="#learning-journey">استكشف رحلة التعلّم <ArrowLeft size={18} aria-hidden /></a>
          </div>
          <ol className="campaign-experience-map" aria-label="مراحل تجربة التعلّم">
            {journey.map(({ icon: Icon, phase }) => <li key={phase}><Icon size={23} strokeWidth={1.6} aria-hidden /> {phase}</li>)}
          </ol>
        </div>
      </section>

      <section className="editorial-frame campaign-section" id="learning-journey" aria-labelledby="journey-title">
        <h2 id="journey-title">من أول درس إلى أول مشروع</h2>
        <div className="campaign-journey">
          {journey.map(({ icon: Icon, phase, title, text, path, action, account }) => (
            <article key={phase}>
              <span><Icon size={20} strokeWidth={1.6} aria-hidden /> {phase}</span>
              <h3>{title}</h3>
              <p>{text}</p>
              {(!account || !user || user.role === 'STUDENT') ? (
                <Link className="campaign-inline-link" to={account && !user ? `/login?next=${encodeURIComponent(path)}` : path}>
                  {action} <ArrowLeft size={16} aria-hidden />
                </Link>
              ) : null}
              {path === '/alumni-projects' && user?.role === 'STUDENT' ? (
                <Link className="campaign-inline-link" to="/student/certificates">افتح شهاداتي <ArrowLeft size={16} aria-hidden /></Link>
              ) : null}
            </article>
          ))}
        </div>
      </section>

      <section className="editorial-frame campaign-section campaign-next" aria-label="تابع تعلّمك">
        <article>
          <MonitorDown aria-hidden size={25} />
          <h2>إترا على شاشتك الرئيسية</h2>
          <p>ثبّت تطبيق الويب وفعّل تنبيهات المتصفح حيث يدعمها جهازك.</p>
          <Link className="campaign-inline-link" to="/install-app">طريقة التثبيت <ArrowLeft size={16} aria-hidden /></Link>
        </article>
        <article>
          <Bell aria-hidden size={25} />
          <h2>تابع أيام تعلّمك</h2>
          <p>شاهد سلسلة تعلّمك، وشارك باسم مستعار في لوحة الصدارة إذا رغبت.</p>
          {(!user || user.role === 'STUDENT') ? (
            <Link className="campaign-inline-link" to={user ? '/student/learning-activity' : '/login?next=%2Fstudent%2Flearning-activity'}>
              افتح نشاط التعلّم <ArrowLeft size={16} aria-hidden />
            </Link>
          ) : null}
        </article>
      </section>
      <section className="editorial-frame campaign-section campaign-gift-callout" aria-label="هدايا إترا">
        <Gift size={29} strokeWidth={1.6} aria-hidden />
        <div><h2>عندك شخص تتمنّى يبدأ؟</h2><p>اختر له معسكرًا وأرسل له دعوة باسمه.</p></div>
        <Link className="campaign-button" to="/gifts">تعرّف على الإهداء <ArrowLeft size={18} aria-hidden /></Link>
      </section>
    </div>
  )
}

const giftSteps = [
  { icon: Ticket, title: 'اختر المعسكر', text: 'اطّلع على المنهج واختر البرنامج المناسب للمستفيد.' },
  { icon: Users, title: 'حدّد عدد المقاعد', text: 'أهدِ مقعدًا واحدًا أو اشترِ حتى ٢٠ مقعدًا بفاتورة واحدة.' },
  { icon: Link2, title: 'شارك الدعوة', text: 'بعد تأكيد الدفع، أنشئ رابطًا خاصًا لكل مستفيد. يستلمه ببريده الموثّق.' },
]

export function BootcampGiftsPage() {
  useCampaignTitle('إهداء مقاعد المعسكرات — إترا')
  const [team, setTeam] = useState(false)
  const [shareStatus, setShareStatus] = useState('')
  const user = useBackendUser()
  const sales = useBootcampSeatSales()
  const catalogue = useBackendResource<Bootcamp[]>({
    path: '/courses/bootcamps', initial: emptyBootcamps, auth: false,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل المعسكرات المتاحة.',
  })
  const camps = catalogue.data.flatMap((camp) => {
    const price = bootcampPricing(camp)
    if (!camp.enrollmentOpen || price.kind !== 'paid' || (team && camp.seatsLeft !== null && camp.seatsLeft < 2)) return []
    return [{ camp, price: price.price }]
  })
  const contact = mailtoUrl('استفسار عن إهداء مقاعد معسكرات إترا')
  const canBuy = sales.data.enabled === true && (!user || user.role === 'STUDENT')
  const checking = sales.status === 'loading' || (canBuy && catalogue.status === 'loading')
  const failed = sales.status === 'error' || (canBuy && catalogue.status === 'error')

  async function share() {
    const url = new URL('/gifts', window.location.origin).href
    setShareStatus(await copyText(url) ? 'تم نسخ رابط صفحة الإهداء.' : 'انسخ رابط الصفحة من شريط العنوان لمشاركته.')
  }

  return (
    <div className="learning-campaign">
      <section className="campaign-gift-hero" aria-labelledby="gift-title">
        <div className="editorial-frame campaign-gift-hero__inner">
          <div className="campaign-gift-hero__copy">
            <p className="campaign-eyebrow"><Gift size={19} strokeWidth={1.7} aria-hidden /> هدايا إترا للمعسكرات</p>
            <h1 id="gift-title">أهدِ شخصًا<br />فرصة يتعلّم فيها.</h1>
            <p>لشخص يبي يبدأ، أو لفريق يبي يتعلّم سوا. اختر لهم معسكرًا تقنيًا بالعربي.</p>
            <div className="campaign-actions">
              <a className="campaign-button" href="#gift-catalogue">شاهد خيارات الإهداء <ArrowLeft size={18} aria-hidden /></a>
              <button className="campaign-share" type="button" onClick={() => void share()}><Link2 size={17} aria-hidden /> انسخ رابط الصفحة</button>
            </div>
            <span className="campaign-share-status" role="status">{shareStatus}</span>
          </div>
          <div className="campaign-gift-hero__visual">
            <img src={giftImage} alt="بطاقة إهداء تحمل شعار إترا داخل علبة بنفسجية" width={1200} height={800} fetchPriority="high" decoding="async" />
            <GiftTicket team={team} />
          </div>
        </div>
      </section>

      <section className="editorial-frame campaign-section" id="gift-catalogue" aria-labelledby="gift-catalogue-title">
        <div className="campaign-catalogue-head">
          <h2 id="gift-catalogue-title">لمن تختار المعسكر؟</h2>
          <fieldset className="campaign-picker">
            <legend className="campaign-visually-hidden">نوع طلب المقاعد</legend>
            <label><input type="radio" name="gift-mode" checked={!team} onChange={() => setTeam(false)} /><span>مقعد هدية</span></label>
            <label><input type="radio" name="gift-mode" checked={team} onChange={() => setTeam(true)} /><span>مقاعد لفريق</span></label>
          </fieldset>
        </div>
        <p className="campaign-catalogue-note">{team ? 'اختر معسكرًا لفريقك. تقدر تضيف اسم الجهة إلى الفاتورة وتوزّع الدعوات بعد الدفع.' : 'اختر معسكرًا وأرسل دعوة خاصة بالبريد الموثّق للمستفيد.'}</p>
        {checking ? <p role="status">جارٍ التحقق من توفر المقاعد…</p> : failed ? (
          <div className="campaign-empty">
            <p role="status">تعذّر التحقق من إتاحة الشراء الآن.</p>
            <button className="campaign-secondary" type="button" onClick={() => { sales.retry(); catalogue.retry() }}>حاول مرة أخرى</button>
            <a className="campaign-inline-link" href={contact}>اسألنا عن الإهداء <ArrowLeft size={16} aria-hidden /></a>
          </div>
        ) : canBuy && camps.length > 0 ? (
          <ul className="campaign-catalogue">
            {camps.map(({ camp, price }) => (
              <li key={camp.course.id}>
                <div>
                  <h3><Link to={`/bootcamps/${encodeURIComponent(camp.course.slug)}`}>{camp.course.title}</Link></h3>
                  <span>{camp.course.deliveryMode === 'RECORDED' ? 'معسكر مسجّل' : 'معسكر مباشر'}</span>
                </div>
                <span className="campaign-price"><SaudiRiyalAmount amount={price} /> للمقعد</span>
                <Link className="campaign-button" aria-label={`${team ? 'اختر لفريقك' : 'أهدِ مقعدًا'} في ${camp.course.title}`}
                  to={seatCheckoutPath(camp.course.id, user?.role === 'STUDENT', team, sales.data.directGift)}>
                  {team ? 'اختر لفريقك' : 'أهدِ مقعدًا'} <ArrowLeft size={16} aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="campaign-empty">
            <p role="status">{sales.data.enabled !== true ? 'الشراء المباشر للمقاعد غير متاح حاليًا.'
              : !canBuy ? 'استخدم حساب طالب لشراء المقاعد.'
                : 'ما فيه معسكرات متاحة لهذا العدد حاليًا.'}</p>
            <a className="campaign-button" href={contact}>استفسر عن الإهداء <ArrowLeft size={16} aria-hidden /></a>
            <Link className="campaign-inline-link" to="/bootcamps">تصفّح المعسكرات <ArrowLeft size={16} aria-hidden /></Link>
          </div>
        )}
        {user?.role === 'STUDENT' ? <Link className="campaign-inline-link campaign-orders" to="/student/seat-orders">إدارة طلبات المقاعد <ArrowLeft size={16} aria-hidden /></Link> : null}
      </section>

      <section className="editorial-frame campaign-section" aria-labelledby="gift-how-title">
        <h2 id="gift-how-title">كيف توصل هديتك؟</h2>
        <ol className="campaign-steps">
          {giftSteps.map(({ icon: Icon, title, text }, index) => {
            const directDelivery = index === 2 && !team && sales.data.directGift
            return (
              <li key={title}>
                <Icon aria-hidden size={24} strokeWidth={1.6} />
                <h3>{directDelivery ? 'أرسل الهدية' : title}</h3>
                <p>{directDelivery ? 'أدخل البريد الموثّق واكتب كلمة للمستفيد. بعد تأكيد الدفع، تفعّل إترا المقعد في حسابه وتبلّغه بالبريد.' : text}</p>
              </li>
            )
          })}
        </ol>
      </section>
    </div>
  )
}
