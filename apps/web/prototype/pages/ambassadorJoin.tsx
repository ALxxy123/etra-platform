import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  BadgeCheck,
  CalendarClock,
  Landmark,
  Link2,
  MousePointerClick,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserPlus,
} from 'lucide-react'
import { ClosedNotice } from '../components/ClosedNotice/ClosedNotice'
import { Container } from '../components/Container/Container'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { backendGet, useBackendUser } from '../lib/backendClient'
import { isEtraSessionAuthed, readEtraRole } from '../lib/cartStorage'
import { formatArNumber } from '../lib/formatAr'
import { REGISTRATION_GATES, useRegistrationGate } from '../lib/publicSettings'
import { useBackendResource } from '../lib/useBackendResource'
import { AmbassadorApplicationForm } from './AmbassadorApplicationForm'
import { ProgramRules, TierLadder } from './ambassadorCenter'
import { riyadhDate, type AmbassadorTier } from './ambassadorModel'
import './ambassador-center.css'
import './ambassador-join.css'

/**
 * صفحة برنامج سفراء إترا العامة.
 *
 * كل رقم فيها من الخادم (`GET /ambassador-program`): الشرائح والحدّ الأدنى
 * للصرف ومهلة الاسترداد إعدادات يغيّرها الأدمن، فلا رقم مكتوب هنا يفترق عن
 * الحساب الفعلي.
 *
 * والانضمام بنموذج في الصفحة نفسها (`#ambassador-apply`) يراجعه الفريق: الزائر
 * يقدّم ببريده بلا حساب ويُنشأ حسابه عند القبول، وصاحب الحساب يقدّم منه. ويُغلق
 * النموذج ويُفتح من إعدادات المنصة (`registration.ambassadorOpen`) كنموذج
 * المرشدين تماماً — والخادم يرفض أي طلب والبوّابة مغلقة.
 */

type Program = {
  open: boolean
  tiers: AmbassadorTier[]
  minPayout: number
  refundWindowDays: number
}

const NO_PROGRAM: Program = { open: true, tiers: [], minPayout: 0, refundWindowDays: 0 }

/** وجهة زرّ الانضمام بحسب حال الزائر. */
export function ambassadorEntry(authed: boolean, role: string): string {
  if (!authed) return `/register?next=${encodeURIComponent('/student/ambassador')}`
  if (role === 'ambassador') return '/ambassador'
  if (role === 'mentor') return '/mentor/ambassador'
  if (role === 'admin') return '/admin/ambassadors'
  return '/student/ambassador'
}

const STEPS = [
  { icon: <UserPlus size={22} aria-hidden />, title: 'قدّم طلبك', text: 'نموذج قصير هنا عن جمهورك وقنواتك وخطتك — لا تحتاج حساباً مسبقاً.' },
  { icon: <BadgeCheck size={22} aria-hidden />, title: 'نراجع ونقبل', text: 'يصلك بريد القبول ومعه لوحة السفير ورابطك الخاص، ونُنشئ حسابك إن لم يكن لديك.' },
  { icon: <Link2 size={22} aria-hidden />, title: 'شارك رابطك', text: 'رابط عام أو رابط لمعسكر بعينه — بنقرة نسخ أو مشاركة.' },
  { icon: <Landmark size={22} aria-hidden />, title: 'استلم عمولتك', text: 'تُعتمد شهرياً وتطلب صرفها إلى حسابك البنكي.' },
]

const PERKS = [
  { icon: <TrendingUp size={20} aria-hidden />, title: 'عمولة تكبر معك', text: 'شرائح شهرية — كلما زادت العمليات عبر رابطك ارتفعت عمولة الشهر كله.' },
  { icon: <MousePointerClick size={20} aria-hidden />, title: 'لوحة شفافة', text: 'ترى كل عملية، وتقدّمك نحو الشريحة التالية، ورصيدك القابل للصرف لحظياً.' },
  { icon: <ShieldCheck size={20} aria-hidden />, title: 'بلا كلفة على من تدعوه', text: 'المشتري يدفع السعر نفسه — لا رسوم إضافية بسبب الرابط.' },
  { icon: <Sparkles size={20} aria-hidden />, title: 'برامج تستحق المشاركة', text: 'معسكرات تقنية عملية بمرشدين وشهادات إتمام — يسهل أن توصي بها بثقة.' },
]

export function AmbassadorJoinPage() {
  const program = useBackendResource<Program>({
    path: '/ambassador-program',
    initial: NO_PROGRAM,
    auth: false,
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل شروط البرنامج',
  })
  const gate = useRegistrationGate(REGISTRATION_GATES.ambassador)
  const open = !gate.loading && gate.open

  return (
    <div className="ambassador-public amb-join">
      <section className="amb-join__hero">
        <Container>
          <span className="ambassador-public__badge">برنامج سفراء إترا</span>
          <h1>شارك ما تؤمن به، واكسب مع كل متعلّم ينضم عبرك</h1>
          <p>
            رابط خاص بك لمعسكرات إترا، ولوحة تتابع فيها كل عملية، وعمولة شهرية بشرائح تكبر كلما كبر
            أثرك.
          </p>
          <div className="amb-join__cta">
            {gate.loading ? null : open ? (
              <a href="#ambassador-apply" className="landing-cta-pill">
                قدّم طلب الانضمام
              </a>
            ) : (
              <span className="amb-join__closed">استقبال الطلبات متوقف مؤقتاً</span>
            )}
            <a href="#tiers" className="amb-join__ghost">
              اطّلع على الشرائح
            </a>
          </div>
        </Container>
      </section>

      <section className="amb-join__section">
        <Container>
          <h2>كيف يعمل البرنامج؟</h2>
          <ol className="amb-join__steps">
            {STEPS.map((step, index) => (
              <li key={step.title}>
                <span className="amb-join__step-icon">{step.icon}</span>
                <small>الخطوة {formatArNumber(index + 1)}</small>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
        </Container>
      </section>

      <section className="amb-join__section amb-join__section--soft" id="tiers">
        <Container>
          <h2>شرائح العمولة الشهرية</h2>
          <p className="amb-join__lead">
            عدد عمليات الشراء المؤهَّلة عبر رابطك خلال الشهر يحدّد عمولة الشهر كاملة.
          </p>
          <DashboardResourceState state={program} emptyTitle="" onRetry={program.retry}>
            {(data) => (
              <>
                <TierLadder tiers={data.tiers} />
                <ProgramRules
                  tiers={data.tiers}
                  minPayout={data.minPayout}
                  refundDays={data.refundWindowDays}
                />
              </>
            )}
          </DashboardResourceState>
        </Container>
      </section>

      <section className="amb-join__section">
        <Container>
          <h2>لماذا تكون سفيراً لإترا؟</h2>
          <div className="amb-join__perks">
            {PERKS.map((perk) => (
              <article key={perk.title}>
                <span className="amb-join__step-icon">{perk.icon}</span>
                <h3>{perk.title}</h3>
                <p>{perk.text}</p>
              </article>
            ))}
          </div>
        </Container>
      </section>

      <section className="amb-join__section amb-join__section--soft">
        <Container>
          <h2>أسئلة شائعة</h2>
          <div className="ambassador-public-faq amb-join__faq">
            <details>
              <summary>من يستطيع الانضمام؟</summary>
              <p>كل من بلغ ١٨ عاماً وله جمهور أو مجتمع يهتم بالتقنية والتعلّم — طالباً أو موظفاً أو صانع محتوى. لا تحتاج حساباً لتقدّم: عند القبول نُنشئ حسابك ويصلك رابط تعيين كلمة المرور، وإن كان لك حساب تُضاف إليه لوحة السفير.</p>
            </details>
            <details>
              <summary>على أي أساس تُقبل الطلبات؟</summary>
              <p>نقرأ كل طلب: قنواتك وصلة جمهورك بالتعلّم التقني، ووضوح خطتك، والوقت الذي تستطيع منحه. لا يُشترط عدد متابعين كبير — مجتمع صغير متفاعل قد يكون أنسب من حساب ضخم.</p>
            </details>
            <details>
              <summary>ما العمليات التي تُحتسب؟</summary>
              <p>عمليات الشراء المدفوعة فعلاً بعد الخصم على المعسكرات المؤهَّلة للبرنامج. لا تُحتسب المستردّة أو الملغاة، ولا شراؤك لنفسك.</p>
            </details>
            <details>
              <summary>متى تُضاف العمولة إلى رصيدي؟</summary>
              <p>بعد نهاية الشهر وانقضاء مهلة الاسترداد، تُعتمد عمولة الشهر تلقائياً بحسب الشريحة التي بلغتها ويصلك إشعار.</p>
            </details>
            <details>
              <summary>كيف أستلم المبلغ؟</summary>
              <p>تضيف حسابك البنكي (آيبان سعودي) في لوحة السفير، وتطلب الصرف متى بلغ رصيدك الحدّ الأدنى، ويُحوَّل المبلغ ويصلك مرجع التحويل.</p>
            </details>
            <details>
              <summary>كم يبقى الرابط فعّالاً بعد أن يفتحه أحد؟</summary>
              <p>٣٠ يوماً من آخر زيارة عبر رابطك. وإن فتح المشتري رابط سفير آخر بعدك يُنسب الشراء للأحدث.</p>
            </details>
          </div>
        </Container>
      </section>

      <section className="amb-join__section" id="ambassador-apply">
        <Container style={{ maxWidth: 880 }}>
          <h2>نموذج طلب الانضمام</h2>
          {gate.loading ? null : gate.open ? (
            <>
              <p className="amb-join__lead">
                أربع خطوات قصيرة عن نفسك وجمهورك وخطتك. نقرأ كل طلب بعناية ويصلك القرار على بريدك.
              </p>
              <ApplySlot />
            </>
          ) : (
            <ClosedNotice
              title="أُغلق استقبال طلبات السفراء مؤقتاً"
              note={
                gate.note ||
                'نستقبل السفراء على دفعات لنمنح كل طلب قراءةً يستحقّها، وقد اكتملت الدفعة الحالية. سيُفتح الباب من جديد قريباً.'
              }
            />
          )}
        </Container>
      </section>
    </div>
  )
}

type MyStatus = {
  isAmbassador: boolean
  suspended: boolean
  application: { status: 'PENDING' | 'APPROVED' | 'REJECTED'; createdAt: string } | null
}

/**
 * ما يظهر مكان النموذج: الزائر يرى النموذج العام، وصاحب الحساب يُسأل الخادم
 * عن حاله أولاً — السفير يُوجَّه للوحته، وصاحب طلب معلّق يرى حالته، وغيرهما
 * يقدّم من حسابه.
 */
function ApplySlot() {
  const authed = isEtraSessionAuthed()
  const role = readEtraRole()
  const user = useBackendUser()
  const staff = role === 'admin' || role === 'finance'
  const [me, setMe] = useState<MyStatus | null | 'error'>(null)

  useEffect(() => {
    if (!authed || staff) return
    let cancelled = false
    backendGet<MyStatus>('/ambassadors/me')
      .then((value) => !cancelled && setMe(value))
      .catch(() => !cancelled && setMe('error'))
    return () => {
      cancelled = true
    }
  }, [authed, staff])

  if (!authed) return <AmbassadorApplicationForm mode="public" />
  if (staff) {
    return (
      <div className="amb-join__state">
        <p>أنت مسجّل دخولك بحساب فريق إترا، وحسابات الفريق لا تنضم كسفراء. الطلبات الواردة تُراجع من لوحة الإدارة.</p>
        {role === 'admin' ? (
          <Link to="/admin/ambassadors" className="landing-cta-pill">طلبات السفراء</Link>
        ) : null}
      </div>
    )
  }
  if (me === null) return null
  if (me !== 'error' && (me.isAmbassador || me.suspended)) {
    return (
      <div className="amb-join__state">
        <BadgeCheck size={28} aria-hidden />
        <p>{me.suspended ? 'حسابك في البرنامج موقوف مؤقتاً — التفاصيل في لوحة السفير.' : 'أنت سفير لإترا بالفعل — رابطك وعمولاتك في لوحتك.'}</p>
        <Link to={ambassadorEntry(true, role)} className="landing-cta-pill">لوحة السفير</Link>
      </div>
    )
  }
  if (me !== 'error' && me.application?.status === 'PENDING') {
    return (
      <div className="amb-join__state">
        <CalendarClock size={28} aria-hidden />
        <p>
          استلمنا طلبك في {riyadhDate(me.application.createdAt)} وهو قيد المراجعة. يصلك القرار على
          بريدك وفي إشعارات حسابك.
        </p>
      </div>
    )
  }
  return (
    <AmbassadorApplicationForm
      mode="account"
      defaults={{ fullName: user?.fullName, email: user?.email }}
    />
  )
}
