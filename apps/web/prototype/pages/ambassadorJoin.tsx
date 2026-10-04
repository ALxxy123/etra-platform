import { Link } from 'react-router-dom'
import {
  BadgeCheck,
  Landmark,
  Link2,
  MousePointerClick,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserPlus,
} from 'lucide-react'
import { Container } from '../components/Container/Container'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { isEtraSessionAuthed, readEtraRole } from '../lib/cartStorage'
import { formatArNumber } from '../lib/formatAr'
import { useBackendResource } from '../lib/useBackendResource'
import { ProgramRules, TierLadder } from './ambassadorCenter'
import type { AmbassadorTier } from './ambassadorModel'
import './ambassador-center.css'
import './ambassador-join.css'

/**
 * صفحة برنامج سفراء إترا العامة.
 *
 * كل رقم فيها من الخادم (`GET /ambassador-program`): الشرائح والحدّ الأدنى
 * للصرف ومهلة الاسترداد إعدادات يغيّرها الأدمن، فلا رقم مكتوب هنا يفترق عن
 * الحساب الفعلي. والانضمام بطلب يراجعه الفريق من حساب مسجّل.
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
  { icon: <UserPlus size={22} aria-hidden />, title: 'قدّم طلبك', text: 'من حسابك في إترا، بنبذة عن جمهورك وأين ستشارك.' },
  { icon: <BadgeCheck size={22} aria-hidden />, title: 'نراجع ونقبل', text: 'يصلك إشعار بالقبول ومعه رابطك الخاص ولوحة السفير.' },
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
  const entry = ambassadorEntry(isEtraSessionAuthed(), readEtraRole())
  const open = program.status !== 'success' || program.data.open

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
            {open ? (
              <Link to={entry} className="landing-cta-pill">
                انضم كسفير الآن
              </Link>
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
              <p>أي صاحب حساب في إترا — طالباً أو مرشداً أو صانع محتوى — يقدّم طلبه ويراجعه الفريق. يبقى حسابك كما هو وتضاف إليه لوحة السفير.</p>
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
          {open ? (
            <div className="amb-join__cta amb-join__cta--end">
              <Link to={entry} className="landing-cta-pill">
                ابدأ طلب الانضمام
              </Link>
            </div>
          ) : null}
        </Container>
      </section>
    </div>
  )
}
