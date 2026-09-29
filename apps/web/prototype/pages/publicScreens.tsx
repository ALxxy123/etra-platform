import { PartnerStrip, usePartnerShowcase } from '../components/PartnerStrip/PartnerStrip'
import { type FormEvent, useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  Award,
  CheckCircle2,
  GraduationCap,
  HardDrive,
  Lightbulb,
  Mail,
  MailCheck,
  MessagesSquare,
  Rocket,
  Tent,
  Wrench,
  RadioTower,
} from 'lucide-react'
import { BRAND, PILLARS } from '@etra/constants'
import { ACADEMIC_EMAIL_MESSAGE, isAcademicEmail } from '@etra/validators'

/** أيقونة كل ركيزة. النصّ مصدره `@etra/constants`، والأيقونة شأن العرض وحده. */
const PILLAR_ICONS = {
  bootcamp: Tent,
  workshop: Wrench,
  mentoring: Lightbulb,
  bit: HardDrive,
  community: Award,
} as const
import { Button } from '../components/Button/Button'
import { Card } from '../components/Card/Card'
import { Container } from '../components/Container/Container'
import { EmbeddedCheckout } from '../components/EmbeddedCheckout/EmbeddedCheckout'
import { prefersHostedCheckout } from '../lib/streampayEmbed'
import { Logo } from '../components/Logo/Logo'
import { SaudiRiyalAmount } from '../components/SaudiRiyalAmount/SaudiRiyalAmount'
import { StudentDiscountNotice } from '../components/StudentDiscountNotice/StudentDiscountNotice'
import { InputField } from '../components/InputField/InputField'
import {
  PaymentMethodPicker,
  type CheckoutMethod,
} from '../components/PaymentMethodPicker/PaymentMethodPicker'
import { TabbyPromo } from '../components/TabbyPromo/TabbyPromo'
import { ClosedNotice } from '../components/ClosedNotice/ClosedNotice'
import {
  REGISTRATION_GATES,
  useRegistrationGate,
} from '../lib/publicSettings'
import { trustLine } from '../fixtures/common'
import { mailtoUrl } from '../lib/contact'
import { AnalyticsEvent, track } from '../../lib/analytics'
import {
  dashboardPathForRole,
  isEtraSessionAuthed,
  readCart,
  removeFromCart,
  roleFromBackend,
  saveBackendSession,
  subscribeCart,
  type EtraCartItem,
} from '../lib/cartStorage'
import {
  isOtpChallenge,
  loginToBackend,
  refreshSessionFromCookie,
  registerInBackend,
  requestPasswordResetInBackend,
  resetPasswordInBackend,
  startGoogleLogin,
  type BackendSession,
  type OtpChallenge,
} from '../lib/backendData'
import { OtpForm } from '../components/OtpForm/OtpForm'
import { EnrollmentContext } from '../components/EnrollmentContext/EnrollmentContext'
import { authPath, bootcampSlugFromReturnPath, clearAuthIntent, readAuthIntent, safeReturnPath, saveAuthIntent } from '../lib/enrollmentIntent'
import { BackendError, backendErrorMessage, backendPost } from '../lib/backendClient'
import {
  discountLines,
  isFullyCovered,
  pendingAmount,
  type CheckoutQuote,
} from '../lib/checkoutQuote'
import { MentorApplicationForm } from './MentorApplicationForm'
import './landing-shaguf.css'
import './register-page.css'
import './cart-page.css'
import './about-page.css'
import './blog-page.css'

/*
 * حُذفت هنا `PortalPlaceholderPage` وصفحتا «بوابة المبدعين» و«بوابة استشارات
 * المشاريع»: مساران عامّان لا يرتبط بهما رابط واحد من الهيدر ولا الفوتر ولا
 * القوائم، ونصّهما نفسه يعترف بأنه مؤقّت («هذه صفحة تمهيدية… سيتم ربطه لاحقًا»).
 * إعادة صياغة صفحة تعلن عن نفسها أنها غير جاهزة لا تجعلها احترافية.
 *
 * إن عادت البوابتان فلتَعُدْ بمحتوى فعلي، مع مدخل في `DISALLOWED` بـ`seo.service`
 * إن كانتا مجرّد تحويل لموقع خارجي.
 */

/**
 * انضمام السفير ما زال يمرّ ببريد إترا: لا يوجد نظام طلبات للسفراء بعد
 * (بخلاف المرشد الذي صار له نموذج ومسار وجدول). والموضوع يسبق البريد ليصل
 * مصنَّفاً.
 */
const AMBASSADOR_SUBJECT = 'طلب انضمام كسفير'

/**
 * ⚠️ **لا وعد مالي في هذه الصفحة.**
 *
 * `recordReferral` في `payments.service.ts` لا يُستدعى إلا في فرع `SUBSCRIPTION`،
 * وشراء الاشتراك مرفوض بـForbidden في `payments.controller.ts`. أي أن لا مسار
 * يصرف للسفير شيئاً اليوم. ذكر عمولة أو أرباح هنا وعدٌ لا يستطيع النظام الوفاء
 * به، ويخالف قاعدة `PRODUCT.md`: كل ادّعاء عام له مصدر حقيقي.
 *
 * **شرط إعادة الوعد:** ربط الإحالة بالشراء المباشر (`ONE_TIME`) في
 * `payments.service.ts::markPaid`. عندها تُراجَع هذه الصفحة.
 */
const ambassadorPerks = [
  {
    title: 'روابط إحالة خاصة',
    text: 'رابط باسمك تشارك به برامج إترا مع من حولك.',
  },
  {
    title: 'متابعة الأداء',
    text: 'تتبّع النقرات والتسجيلات القادمة من روابطك في لوحة السفير.',
  },
  {
    title: 'محتوى جاهز للنشر',
    text: 'رسائل مختصرة وأفكار نشر تعينك على تعريف المتعلّمين بالبرامج.',
  },
  {
    title: 'قناة تواصل مباشرة',
    text: 'صلة مباشرة بفريق إترا لاقتراح ما يناسب جمهورك من البرامج.',
  },
]

const ambassadorJourney = [
  {
    title: 'راسلنا بنبذة عنك',
    icon: <Mail size={20} strokeWidth={1.8} aria-hidden />,
  },
  {
    title: 'نتفق على التفاصيل',
    icon: <MessagesSquare size={20} strokeWidth={1.8} aria-hidden />,
  },
  {
    title: 'نفعّل حسابك كسفير',
    icon: <Rocket size={20} strokeWidth={1.8} aria-hidden />,
  },
]

const ambassadorTestimonials: Array<{ name: string; text: string }> = []

const ambassadorFaqs = [
  {
    q: 'ما هي مهامي كسفير؟',
    a: 'مشاركة روابط إترا، وتعريف المتعلّمين بالبرامج المناسبة لهم، ومتابعة نتائج روابطك من لوحة السفير.',
  },
  {
    q: 'كيف أنضم كسفير؟',
    a: 'راسلنا على بريد إترا بنبذة عنك وطريقتك في الوصول للمتعلّمين، ونتواصل معك عند فتح باب التسجيل.',
  },
  {
    q: 'هل البرنامج مفتوح الآن؟',
    a: 'البرنامج قيد التفعيل. نستقبل طلبات الاهتمام حالياً، ونعلن شروط المشاركة والعوائد قبل تشغيله رسمياً.',
  },
  {
    q: 'أين أجد الروابط الخاصة بي؟',
    a: 'بعد تفعيل حسابك كسفير وتسجيل دخولك، تظهر لك روابط الإحالة داخل لوحة السفير.',
  },
  {
    q: 'هل تؤثّر مشاركتي على سعر المتعلّم؟',
    a: 'لا. رابط الإحالة لا يغيّر سعر البرنامج على المتعلّم ولا مستحقّات المرشد.',
  },
]

const mentorPerks = [
  {
    title: 'عمل مرن وعن بُعد',
    text: 'تقدّم جلساتك ومحتواك في الأوقات التي تختارها، من أي مكان.',
  },
  {
    title: 'دروس مباشرة ومسجّلة',
    text: 'تجمع بين الجلسة المباشرة والدرس المسجّل في البرنامج الواحد.',
  },
  {
    title: 'متابعة المستحقّات',
    text: 'تعرض لوحة المرشد مستحقّاتك وتفاصيل جلساتك أولاً بأول.',
  },
  {
    title: 'أدوات تقييم',
    text: 'اختبارات وواجبات وملاحظات مراجعة توجّه المتعلّم خطوة بخطوة.',
  },
]

/**
 * ما يقدّمه المرشد فعلاً في إترا. حُذف منها «تجميعات» و«مواد جامعية»
 * و«قدرات وتحصيلي»: مفاهيم اختبارات مدرسية وجامعية لا تخصّ منصّة تقنية،
 * ولا يوجد في المنصّة ما يقابلها.
 *
 * وما بقي مبنيّ على قدرات موجودة فعلاً: محرّر المحتوى (دروس مسجّلة)، والجلسات
 * المباشرة، والمعسكرات، ومنشئ الاختبارات، والواجبات بمراجعتها، ومحرّر الأكواد.
 */
const mentorTools = [
  'دروس مسجّلة',
  'جلسات مباشرة',
  'معسكرات تقنية',
  'اختبارات قصيرة',
  'واجبات ومراجعتها',
  'تمارين في محرّر الأكواد',
  'مشاريع تطبيقية',
  'إرشاد فردي',
]

const mentorJourney = [
  {
    title: 'عبّئ نموذج الطلب',
    text: 'اذكر مجالك وخبرتك ونبذة عمّا تريد تقديمه في إترا.',
  },
  {
    title: 'نراجع طلبك',
    text: 'يصل الطلب لفريق إترا مباشرة، ونتواصل معك إن احتجنا تفاصيل.',
  },
  {
    title: 'نُنشئ حسابك كمرشد',
    text: 'عند القبول يصلك رابط لتعيين كلمة مرورك، فتدخل لوحة المرشد.',
  },
]

const mentorFaqs = [
  { q: 'ما هي منصة إترا؟', a: BRAND.summary },
  {
    q: 'كيف أنضم كمرشد في إترا؟',
    a: 'عبّئ نموذج الطلب في هذه الصفحة. يصل الطلب لفريق إترا، وعند القبول نُنشئ حسابك ويصلك رابط لتعيين كلمة المرور.',
  },
  {
    q: 'هل أسجّل حساباً بنفسي كمرشد؟',
    a: 'لا. حساب المرشد يُنشأ بعد قبول طلبك، ثم تدخل به. والتسجيل العام في المنصة للمتعلّمين.',
  },
  {
    q: 'ما المجالات التي تقبلونها؟',
    a: 'مجالات إترا التقنية: البرمجة، والشبكات، وتصميم UI/UX، وتحليل البيانات، والذكاء الاصطناعي، والأمن السيبراني.',
  },
  {
    q: 'كيف يمكنني الحصول على المحتوى التعليمي؟',
    a: 'بعد تفعيل حسابك كمرشد، تستطيع إدارة المحتوى والجلسات من لوحة المرشد الخاصة بك.',
  },
  {
    q: 'ما الدخل المتوقّع عند انضمامي كمرشد؟',
    a: 'يعتمد على عدد المتعلّمين والجلسات والمحتوى المقدَّم، وتظهر تفاصيل مستحقّاتك داخل لوحة المرشد.',
  },
  {
    q: 'هل يوجد راتب شهري للمرشد؟',
    a: 'لا. النموذج قائم على حصة من إيراد ما تقدّمه من معسكرات وورش وجلسات، لا على راتب ثابت.',
  },
]

export function AmbassadorJoinPage() {
  return (
    <div className="ambassador-public">
      <section className="ambassador-public-hero">
        <Container>
          <div className="ambassador-public-hero__content">
            <span className="ambassador-public__badge">
              برنامج سفراء إترا · قيد التفعيل
            </span>
            <h1>عرّف مجتمعك التقني ببرامج إترا</h1>
            <p>
              نستقبل اليوم طلبات الاهتمام بالانضمام إلى سفراء إترا. سجّل اهتمامك
              لنتواصل معك بشروط المشاركة عند تشغيل البرنامج رسمياً.
            </p>
            <a
              href={mailtoUrl(AMBASSADOR_SUBJECT)}
              className="landing-cta-pill"
            >
              سجّل اهتمامك بالانضمام
            </a>
          </div>
          <div className="ambassador-public-float ambassador-public-float--a">
            روابط خاصة
          </div>
          <div className="ambassador-public-float ambassador-public-float--b">
            متابعة الأداء
          </div>
          <div className="ambassador-public-float ambassador-public-float--c">
            محتوى جاهز
          </div>
          <div className="ambassador-public-float ambassador-public-float--d">
            تعريف بالبرامج
          </div>
        </Container>
      </section>

      <section className="ambassador-public-section">
        <Container>
          <h2>لماذا تنضم كسفير في إترا؟</h2>
          <div className="ambassador-public-perks">
            {ambassadorPerks.map((perk) => (
              <article key={perk.title} className="ambassador-public-card">
                <h3>{perk.title}</h3>
                <p>{perk.text}</p>
              </article>
            ))}
          </div>
        </Container>
      </section>

      <section className="ambassador-public-visual">
        <Container>
          {/* تسميات لا أرقام: كانت اللقطة تعلن «٠ تحويل» و«٠ ريال أرباح الشهر»،
              أي أنها تعرض على الزائر صفراً وتَعِده بعائد لا يصرفه النظام. */}
          <div className="ambassador-public-phone" aria-hidden>
            <div className="ambassador-public-phone__screen">
              <span>لوحة السفير</span>
              <strong>روابطك ونتائجها</strong>
              <p>نقرات وتسجيلات في مكان واحد</p>
            </div>
          </div>
          <div className="ambassador-public-feature ambassador-public-feature--right">
            <p>التعريف بالروابط</p>
            <p>وصول للمتعلّمين</p>
            <p>محتوى جاهز للنشر</p>
          </div>
          <div className="ambassador-public-feature ambassador-public-feature--left">
            <p>لوحة سفير</p>
            <p>قوالب تسويقية</p>
            <p>تقارير أداء</p>
          </div>
        </Container>
      </section>

      <section className="ambassador-public-journey">
        <Container>
          <h2>خطوات الانضمام</h2>
          <div className="ambassador-public-journey__grid">
            {ambassadorJourney.map((step) => (
              <article key={step.title}>
                <span>{step.icon}</span>
                <h3>{step.title}</h3>
              </article>
            ))}
          </div>
          <a href={mailtoUrl(AMBASSADOR_SUBJECT)} className="landing-cta-pill">
            سجّل اهتمامك بالانضمام
          </a>
        </Container>
      </section>

      <section className="ambassador-public-section ambassador-public-section--soft">
        <Container>
          <h2>آراء سفراء إترا</h2>
          <div className="ambassador-public-testimonials">
            {ambassadorTestimonials.length ? (
              ambassadorTestimonials.map((item) => (
                <article key={item.name}>
                  <strong>{item.name}</strong>

                  <p>{item.text}</p>
                </article>
              ))
            ) : (
              <article>
                <strong>لا توجد آراء منشورة حالياً</strong>
                <p>تظهر التجارب هنا بعد إضافتها من الباكند.</p>
              </article>
            )}
          </div>
        </Container>
      </section>

      <section className="ambassador-public-section">
        <Container>
          <h2>الأسئلة الشائعة</h2>
          <div className="ambassador-public-faq">
            {ambassadorFaqs.map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </Container>
      </section>
    </div>
  )
}

/**
 * نموذج طلب الانضمام كمرشد.
 *
 * زائر بلا حساب يملؤه — فالمرشد لا يسجّل نفسه في إترا: التسجيل العام يُنشئ
 * طالباً دائماً، وحساب المرشد يُنشأ عند قبول طلبه فيدخل ولا يسجّل.
 * والمجالات تُقرأ من `@etra/validators` فتبقى قائمة واحدة مع الباكند.
 *
 * ## حين تُغلق البوّابة من لوحة الأدمن
 *
 * تبقى الصفحة بكامل شرحها — ما يقدّمه المرشد، والأدوات، وخطوات الانضمام —
 * ويُستبدل النموذج وحده بلوحة «مغلق»، وتختفي أزرار «قدّم طلب الانضمام» التي
 * تنزل إليه. عرضُ زرٍّ ينزل بالزائر إلى لوحة اعتذار أسوأ من ألّا يظهر.
 *
 * وإخفاء النموذج تحسينُ تجربة لا حراسة: الحارس الحقيقي في
 * `MentorApplicationsService.apply` يردّ أي طلب بـ403 مهما بلغه المتقدّم.
 */
export function MentorJoinPage() {
  const { open, loading, note } = useRegistrationGate(REGISTRATION_GATES.mentor)
  // أثناء الانتظار تُعامَل البوّابة كمغلقة في تصيير الأزرار، ويُترك مكان
  // النموذج فارغاً — فلا يومض النموذج ولا الزرّ ثم يُسحب.
  const showApplyCta = !loading && open

  return (
    <div className="ambassador-public mentor-public">
      <section className="ambassador-public-hero mentor-public-hero">
        <Container>
          <div className="ambassador-public-hero__content">
            <span className="ambassador-public__badge">برنامج مرشدي إترا</span>
            <h1>قدّم خبرتك التقنية لمن يبدأ الطريق</h1>
            <p>
              يقدّم مرشدو إترا دروساً مسجّلة وجلسات مباشرة ومعسكرات، بجدولة
              يختارونها، ولوحة تجمع محتواهم وطلابهم ومستحقّاتهم.
            </p>
            {showApplyCta ? (
              <a href="#mentor-apply" className="landing-cta-pill">
                قدّم طلب الانضمام
              </a>
            ) : null}
          </div>
          <div className="ambassador-public-float ambassador-public-float--a">
            عمل مرن
          </div>
          <div className="ambassador-public-float ambassador-public-float--b">
            دروس مباشرة
          </div>
          <div className="ambassador-public-float ambassador-public-float--c">
            متابعة أرباحك
          </div>
          <div className="ambassador-public-float ambassador-public-float--d">
            أدوات تفاعلية
          </div>
        </Container>
      </section>

      <section className="ambassador-public-visual mentor-public-visual">
        <Container>
          <div className="mentor-public-screen" aria-hidden>
            <div className="mentor-public-screen__bar" />
            <div className="mentor-public-screen__body">
              <div>
                <strong>الإحصائيات</strong>
                <span>تظهر من حسابك</span>
              </div>
              <div>
                <strong>الإشعارات</strong>
                <span>٠ طلب جديد</span>
              </div>
              <div>
                <strong>المحتوى</strong>
                <span>دروس واختبارات</span>
              </div>
            </div>
          </div>
          <div className="ambassador-public-feature ambassador-public-feature--right">
            <p>دروس مباشرة</p>
            <p>دروس مسجّلة</p>
            <p>أسئلة واختبارات</p>
          </div>
          <div className="ambassador-public-feature ambassador-public-feature--left">
            <p>عمل مرن</p>
            <p>متابعة أرباحك</p>
            <p>أدوات تفاعلية</p>
          </div>
        </Container>
      </section>

      <section className="ambassador-public-section">
        <Container>
          <h2>تجربة تعليم ذكية لطلابك</h2>
          <p className="mentor-public-lead">
            نوفر لك أدوات تساعدك في الشرح، المتابعة، وقياس تقدّم المتعلّمين بطرق
            عملية.
          </p>
          <div className="ambassador-public-perks">
            {mentorPerks.map((perk) => (
              <article key={perk.title} className="ambassador-public-card">
                <h3>{perk.title}</h3>
                <p>{perk.text}</p>
              </article>
            ))}
          </div>
        </Container>
      </section>

      <section className="mentor-public-tools">
        <Container>
          <h2>ماذا يمكنك تقديمه في إترا؟</h2>
          <div className="mentor-public-tools__grid">
            {mentorTools.map((tool) => (
              <article key={tool}>
                <span aria-hidden>✦</span>
                <strong>{tool}</strong>
              </article>
            ))}
          </div>
        </Container>
      </section>

      <section className="ambassador-public-journey mentor-public-journey">
        <Container>
          <h2>خطوات الانضمام كمرشد</h2>
          <div className="mentor-public-journey__grid">
            {mentorJourney.map((step, index) => (
              <article key={step.title}>
                <span>{index + 1}</span>
                <div>
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                </div>
              </article>
            ))}
          </div>
          {showApplyCta ? (
            <a href="#mentor-apply" className="landing-cta-pill">
              قدّم طلب الانضمام
            </a>
          ) : null}
        </Container>
      </section>

      <section id="mentor-apply" className="ambassador-public-section">
        <Container style={{ maxWidth: 760 }}>
          <h2>نموذج طلب الانضمام</h2>
          {loading ? null : open ? (
            <>
              <p className="etra-small" style={{ marginBlock: '8px 20px' }}>
                يصل طلبك إلى فريق إترا مباشرة. وعند القبول نُنشئ حسابك ويصلك
                رابط لتعيين كلمة المرور.
              </p>
              <MentorApplicationForm />
            </>
          ) : (
            <div style={{ marginBlockStart: 16 }}>
              <ClosedNotice
                title="أُغلق استقبال طلبات الانضمام مؤقتاً"
                note={
                  note ||
                  'نراجع الطلبات الواردة دفعةً دفعة لنمنح كل متقدّم قراءةً يستحقّها، وقد اكتملت الدفعة الحالية. سيُفتح الباب من جديد بعد الفراغ منها.'
                }
              />
            </div>
          )}
        </Container>
      </section>

      {/*
        حُذف قسم «مرشدو إترا» من هذه الصفحة: مصدره `mentorTestimonials` كان
        مصفوفةً فارغة لا يملؤها شيء، فلم يعرض إلا بطاقة «لا توجد آراء منشورة
        حالياً» تشرح للزائر حالة الباكند. ووجوه المرشدين معروضة في قسمها على
        الرئيسية، ودعوة الانضمام قائمة قبله في «خطوات الانضمام كمرشد».
      */}

      <section className="ambassador-public-section">
        <Container>
          <h2>الأسئلة الشائعة</h2>
          <div className="ambassador-public-faq">
            {mentorFaqs.map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </Container>
      </section>
    </div>
  )
}

export function AboutPage() {
  const partners = usePartnerShowcase()
  return (
    <div className="about-page">
      <section className="about-page__hero" aria-labelledby="about-hero-title">
        <Container>
          <div className="about-page__hero-inner">
            <p className="about-page__badge">{BRAND.descriptor}</p>
            <h1 id="about-hero-title" className="about-page__title">
              عن إترا
            </h1>
            {/* التعريف من `@etra/constants`: كانت هذه الفقرة أحد تسعة تعريفات
                متضاربة لإترا في المنصة. */}
            <p className="about-page__lead">{BRAND.summary}</p>
          </div>
        </Container>
      </section>

      {/*
        أُزيل شريط «دورة منشورة / مقال منشور»: منصّة تعلن رقماً من خانة واحدة
        في صفحة التعريف بها تُضعف نفسها بأرقامها. تُعاد حين تصير الأرقام
        حجّةً لا اعتذاراً.
      */}

      {/* المعرّف يطابق العنوان: كان `learning-experience` على قسم «من نحن»،
          وهو ما جعل مدخل «تجربة التعلّم» في الشريط يقفز إلى محتوى «عن إترا». */}
      <section
        id="about-who-we-are"
        className="about-page__section about-page__section--surface"
      >
        <Container>
          <h2 className="about-page__h2">من نحن</h2>
          {/* المساحة هي ما تبنيه إترا؛ المهارة يبنيها المتعلّم. الصياغة
              السابقة («نبني له») كانت تنسب البناء للمنصة، وهو ما لا يحدث
              ولا يُراد. */}
          <div className="about-page__manifesto">
            <p className="about-page__manifesto-opener">
              بدأنا فكرةً بين شباب… واليوم نبني مساحةً لجيلٍ كامل.
            </p>
            <p className="about-page__manifesto-body">
              في إترا نؤمن أن التقنية لا تُتعلَّم بالمشاهدة، بل بالتجربة والبناء
              ومشاركة الطريق مع الآخرين.
            </p>
            <p className="about-page__manifesto-body">
              لذلك صنعنا مساحةً تجمع التعلّم والمعسكرات والخبرات والمجتمع التقني
              السعودي في مكانٍ واحد.
            </p>
            {/*
              العلم صورةٌ متجهة لا رمزاً تعبيرياً: ويندوز لا يملك محارف أعلام
              (Regional Indicator)، فرمز علم السعودية يظهر عنده حرفين «SA» في
              مربّع — أي علمٌ مكسور لدى أكثر زوّار المنصة. والمتجه يبقى حادّاً
              في كل شاشة وموحَّد الشكل في كل نظام.
            */}
            <p className="about-page__manifesto-sign">
              إترا — منّا، وللقادم منّا.{" "}
              <img
                className="saudi-flag"
                src="/illustrations/national-day-flag.svg"
                alt=""
                width={28}
                height={19}
                decoding="async"
              />
            </p>
          </div>
          <div className="about-page__split about-grid">
            <div>
              <p className="about-page__prose">
                يختار المتعلّم في إترا ما يناسب وقته ومستواه: معسكر مسجّل يتقدّم
                فيه بوتيرته، أو معسكر مباشر ضمن دفعة محدودة، أو ورشة مركّزة، أو
                جلسة إرشاد فردية. وتجمع لوحة واحدة تقدّمه وواجباته وجلساته
                وشهاداته.
              </p>
              <p className="about-page__prose">
                الغاية أن يخرج المتعلّم بعمل يمكن عرضه في سيرته الذاتية وفي
                مقابلة العمل، لا بشهادة نظرية وحدها. ولذلك تُراجَع المشاريع
                والواجبات مراجعة فعلية من مرشد ممارس.
              </p>
              <p className="about-page__prose">
                واجهة المنصة عربية بالكامل، وتصميمها قريب من احتياجات المتعلّمين
                والمرشدين في المملكة والمنطقة.
              </p>
              <div className="about-page__trust" role="note">
                {trustLine}: لا نعرض رقماً ولا تجربة ما لم تصدر عن الباكند.
              </div>
            </div>
            <div className="about-page__visual-card" aria-hidden>
              <span className="about-page__visual-icons">
                <GraduationCap size={30} strokeWidth={1.5} />
                <RadioTower size={30} strokeWidth={1.5} />
              </span>
              <p className="about-page__visual-caption">
                تعلّم · إرشاد · مشاريع · مجتمع
              </p>
            </div>
          </div>
        </Container>
      </section>

      <section className="about-page__section">
        <Container>
          <h2 className="about-page__h2">ماذا نقدّم؟</h2>
          <p className="about-page__sub">
            خمس ركائز في مستوى واحد، تدخل من أيّها شئت.
          </p>
          {/* الركائز من `@etra/constants` بترتيبها الثابت: كانت مكتوبة يدوياً
              هنا وناقصة، فبدت الشهادات خارج ما تقدّمه المنصة. */}
          <div className="about-page__pillars">
            {PILLARS.map((pillar) => {
              const Icon = PILLAR_ICONS[pillar.key]
              return (
                <Link
                  key={pillar.key}
                  to={pillar.to}
                  className="about-page__pillar"
                >
                  <div className="about-page__pillar-icon" aria-hidden>
                    <Icon size={24} strokeWidth={1.6} />
                  </div>
                  <h3 className="about-page__pillar-title">{pillar.title}</h3>
                  <p className="about-page__pillar-desc">{pillar.blurb}</p>
                </Link>
              )
            })}
          </div>
        </Container>
      </section>

      <section className="about-page__section about-page__section--surface">
        <Container>
          <h2 className="about-page__h2">الرسالة والرؤية والقيم</h2>
          <p className="about-page__sub">
            إطار عملنا: ما نقصده، وكيف نعمل يومياً.
          </p>
          <div className="about-page__mvc">
            <article className="about-page__mvc-card">
              <span className="about-page__mvc-label">الرسالة</span>
              <h3 className="about-page__mvc-title">
                تعلّم تقني يصل إلى العمل
              </h3>
              <p className="about-page__mvc-body">
                أن نمنح كل متعلّم عربي طريقاً واضحاً من أساسيات المجال إلى تطبيق
                حقيقي، بإشراف مرشدين يعرفون ما يطلبه سوق العمل اليوم.
              </p>
            </article>
            <article className="about-page__mvc-card">
              <span className="about-page__mvc-label">الرؤية</span>
              <h3 className="about-page__mvc-title">
                مرجع التعلّم التقني بالعربية
              </h3>
              <p className="about-page__mvc-body">
                أن تكون إترا الخيار الموثوق لمن يدخل التقنية أو يطوّر مساره
                فيها، بجودة المحتوى، ووضوح التجربة، ومجتمع متعلّمين نشط.
              </p>
            </article>
            <article className="about-page__mvc-card">
              <span className="about-page__mvc-label">القيم</span>
              <h3 className="about-page__mvc-title">وضوح، احترام، ومخرجات</h3>
              <ul className="about-page__list">
                <li>الوضوح في تفاصيل البرنامج وتوقّعاته قبل الشراء وبعده.</li>
                <li>احترام وقت المتعلّم والمرشد، وجدولة مرنة حيث ينطبق.</li>
                <li>
                  التركيز على مخرجات قابلة للعرض: مشاريع، وتقييم، وشهادات عند
                  توفّرها.
                </li>
                <li>الشراكة مع مؤسسات تدعم التعلّم والتوظيف.</li>
              </ul>
            </article>
          </div>
        </Container>
      </section>

      <section
        className="landing-partners"
        aria-labelledby="about-partners-heading"
      >
        <Container>
          <h2 id="about-partners-heading" className="landing-partners__title">
            شركاء النجاح
          </h2>
          <p className="landing-partners__lead">
            نفخر بالتعاون مع شركائنا الداعمين لمنصة إترا.
          </p>
          {/* الشعارات من سجلّ الشركاء مع الثابتين — المصدر نفسه لشريط الرئيسية. */}
          <PartnerStrip partners={partners} />
        </Container>
      </section>

      <section className="about-page__section">
        <Container>
          <div className="about-page__cta">
            <h2 className="about-page__cta-title">ابدأ مع إترا</h2>
            <p className="about-page__cta-lead">
              أنشئ حساباً، واختر البرنامج المناسب لك، وتابع تقدّمك من لوحة
              واحدة.
            </p>
            <div className="about-page__cta-row">
              <Link to="/register" className="landing-cta-pill">
                إنشاء حساب
              </Link>
              <Link
                to="/store/products"
                className="landing-cta-pill landing-cta-pill--ghost"
                style={{ borderColor: 'rgba(255,255,255,0.65)', color: '#fff' }}
              >
                تصفّح المتجر
              </Link>
            </div>
          </div>
        </Container>
      </section>
    </div>
  )
}

function CartEmptyIllustration() {
  return (
    <svg
      className="cart-page__svg"
      viewBox="0 0 260 240"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden
    >
      <path
        d="M48 52c28-18 72-22 108-8s62 44 68 82"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray="5 8"
        opacity={0.55}
      />
      <path
        d="M188 38c-16 12-24 32-20 52"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeDasharray="4 7"
        opacity={0.45}
      />
      <path d="M72 44l6 10-12 4z" fill="currentColor" opacity={0.35} />
      <path d="M198 58l-8 8 10 6z" fill="currentColor" opacity={0.28} />
      <g transform="translate(58 88)">
        <path
          d="M12 8h108l-14 76H26L12 8z"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinejoin="round"
          fill="none"
        />
        <path
          d="M12 8L4 0H0"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M34 118h64"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <circle
          cx="48"
          cy="132"
          r="10"
          stroke="currentColor"
          strokeWidth="2.5"
          fill="none"
        />
        <circle
          cx="108"
          cy="132"
          r="10"
          stroke="currentColor"
          strokeWidth="2.5"
          fill="none"
        />
      </g>
    </svg>
  )
}

/**
 * ⚠️ لا يوجد `CouponPreview` بعد اليوم، ولا حساب للإجمالي في هذا الملف.
 *
 * كان الملخّص يطرح `سعر الكتالوج − خصم الكوبون` محلياً. وخصم الطالب الجامعي
 * يُحسب على الخادم بنسبة لا تعرفها الواجهة، فصار الطرح المحلّي يعرض سعراً
 * أعلى مما يُحاسَب به فعلاً. الأرقام كلّها الآن من `POST /payments/quote`.
 */

/**
 * ردّ إنشاء الدفعة.
 *
 * `payment.status` هو ما يميّز الشراء المسوّى محلياً (كوبون ١٠٠٪) عن الذي
 * يحتاج بوابة — لا شكل الرابط.
 */
export type CheckoutResponse = {
  payment: { id: string; status: string }
  paymentUrl: string
}

export type CheckoutSession = { paymentId: string; paymentUrl: string }

function CartCheckoutView({ items }: { items: EtraCartItem[] }) {
  const [couponOn, setCouponOn] = useState(true)
  const [couponCode, setCouponCode] = useState('')
  // تسعيرتان: `baseQuote` بلا كوبون (تُطلب مرّة عند فتح السلّة) و`quote`
  // المعروضة. فصلهما يجعل مسح رمز الكوبون رجوعاً فورياً للسعر بلا كوبون،
  // بلا نداء شبكة عند كل ضغطة مفتاح.
  const [baseQuote, setBaseQuote] = useState<CheckoutQuote | null>(null)
  const [quote, setQuote] = useState<CheckoutQuote | null>(null)
  const [appliedCode, setAppliedCode] = useState<string | null>(null)
  const [couponError, setCouponError] = useState<string | null>(null)
  const [checkoutError, setCheckoutError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'coupon' | 'checkout' | null>(null)
  const [checkoutSession, setCheckoutSession] =
    useState<CheckoutSession | null>(null)
  const [method, setMethod] = useState<CheckoutMethod>('card')
  const [phone, setPhone] = useState('')
  const [tabbyReady, setTabbyReady] = useState(false)
  const [tabbyDeclined, setTabbyDeclined] = useState<string | null>(null)
  // رفضٌ عند الإنشاء يخصّ ذلك المبلغ: تغيّره (كوبون، معسكر آخر) يعيد الفحص.
  const [declinedFor, setDeclinedFor] = useState<string | null>(null)

  // الدفع يُنشأ لدورة واحدة في الـAPI، فالسلّة تُشترى دورةً دورة بدءاً بالأولى.
  const current = items[0]
  const cartTotal = items.reduce((s, i) => s + Math.max(0, i.priceSar), 0)
  const catalogPrice = pendingAmount(current?.priceSar ?? 0)

  // سعر القائمة والإجمالي كلاهما من الخادم متى وصلت التسعيرة. وقبل وصولها
  // يُعرض سعر الكتالوج كاملاً بلا خصم مُخمَّن.
  const listPrice = quote?.listPrice ?? catalogPrice
  const amountDue = quote?.total ?? catalogPrice
  const lines = discountLines(quote)
  const declineKey = `${current?.id ?? ''}|${amountDue}`

  /**
   * التسعيرة تُطلب عند فتح السلّة وعند تغيّر الدورة.
   *
   * بدون هذا النداء لا تعرف الواجهة بخصم الطالب إطلاقاً — فهو لا يحتاج كوبوناً
   * ليُطبَّق، وكان الملخّص سيعرض السعر الكامل ثم يُخصم من العميل أقلّ منه.
   */
  useEffect(() => {
    setCouponError(null)
    setQuote(null)
    setBaseQuote(null)
    setAppliedCode(null)
    if (!current) return

    let cancelled = false
    backendPost<CheckoutQuote>('/payments/quote', { courseId: current.id })
      .then((result) => {
        if (cancelled) return
        setBaseQuote(result)
        setQuote(result)
      })
      .catch(() => {
        // فشل التسعيرة لا يمنع الشراء: يُعرض سعر الكتالوج ويُحسب المستحق على
        // الخادم عند الدفع. وإظهار خطأ هنا يُقلق العميل بلا سبب يخصّه.
        if (!cancelled) setQuote(null)
      })
    return () => {
      cancelled = true
    }
  }, [current?.id])

  async function applyCoupon() {
    const code = couponCode.trim()
    if (!code || !current) return
    setBusy('coupon')
    setCouponError(null)
    try {
      // نفس مسار التسعيرة مع الكوبون — فما يُعرض بعد تطبيقه محسوب بنفس
      // الترتيب الذي سيُحاسَب به تماماً.
      const result = await backendPost<CheckoutQuote>('/payments/quote', {
        courseId: current.id,
        couponCode: code,
      })
      setQuote(result)
      setAppliedCode(code)
    } catch (error) {
      // الكوبون مرفوض: نرجع للسعر بلا كوبون لا نُبقي خصماً لم يُقبل.
      setQuote(baseQuote)
      setAppliedCode(null)
      setCouponError(backendErrorMessage(error, 'تعذّر التحقق من الكوبون.'))
    } finally {
      setBusy(null)
    }
  }

  async function checkout() {
    if (!current) return
    setBusy('checkout')
    setCheckoutError(null)
    try {
      const code = couponOn ? couponCode.trim() : ''
      track(AnalyticsEvent.CHECKOUT_STARTED, {
        kind: 'course',
        courseId: current.id,
      })
      const tabby = method === 'tabby'
      const result = await backendPost<CheckoutResponse>('/payments/course', {
        courseId: current.id,
        ...(code ? { couponCode: code } : {}),
        // البطاقة تُرسل كما كانت حرفياً — `method` لتابي وحده.
        ...(tabby ? { method, ...(phone.trim() ? { phone: phone.trim() } : {}) } : {}),
      })

      /*
       * الشراء المجاني بالكوبون يُسوّى في الخادم ويعيد رابط **صفحة النتيجة
       * عندنا** لا رابط بوابة — فلا شيء يُضمَّن، ويُتوجَّه إليه مباشرة.
       * والتمييز بالحالة لا بشكل الرابط: `PAID` تعني أن التسوية تمّت أصلاً.
       */
      if (result.payment.status === 'PAID') {
        removeFromCart(current.id)
        window.location.href = result.paymentUrl
        return
      }

      /*
       * تابي في النافذة نفسها (شرط قائمتهم) لا في إطار. السلّة تبقى كما هي:
       * تُفرَّغ في صفحة النتيجة بعد تأكيد الدفع فقط، فمن يلغي يعود إليها.
       *
       * وكذلك البطاقة على أجهزة Apple: Apple Pay لا يعمل داخل الإطار لأن
       * `etra.sa` غير مسجّل لدى تاجر البوابة (`prefersHostedCheckout`).
       */
      if (tabby || prefersHostedCheckout()) {
        window.location.assign(result.paymentUrl)
        return
      }

      // الدفع داخل إترا: العميل لا يغادر الموقع، وبطاقته لا تمرّ بخوادمنا.
      setCheckoutSession({
        paymentId: result.payment.id,
        paymentUrl: result.paymentUrl,
      })
      setBusy(null)
    } catch (error) {
      // رفض تابي (٤٢٢) نتيجة لا عطل: يُعطَّل الخيار برسالته المعتمدة.
      if (method === 'tabby' && error instanceof BackendError && error.status === 422) {
        setTabbyDeclined(error.message)
        setDeclinedFor(declineKey)
        setBusy(null)
        return
      }
      setCheckoutError(
        backendErrorMessage(error, 'تعذّر بدء عملية الدفع. حاول مجدداً.'),
      )
      setBusy(null)
    }
  }

  return (
    <div className="checkout-page">
      <div className="checkout-page__ribbon" aria-hidden />
      <Container>
        <h1 className="checkout-page__title">إتمام الشراء</h1>
        <div className="checkout-page__grid">
          <aside>
            <div className="checkout-card">
              <h2 className="checkout-card__title">ملخص الطلب</h2>
              {items.length > 1 ? (
                <p className="checkout-summary__muted">
                  الدفع يتم لكل معسكر على حدة. ستُشترى «{current?.title}» الآن،
                  ويبقى {items.length - 1} في سلتك.
                </p>
              ) : null}
              <div className="checkout-summary__row">
                <span>سعر المعسكر</span>
                <SaudiRiyalAmount amount={listPrice} fractionDigits={2} />
              </div>
              {lines.map((line) => (
                <div className="checkout-summary__row" key={line.key}>
                  <span>{line.label}</span>
                  <span>
                    −
                    <SaudiRiyalAmount amount={line.amount} fractionDigits={2} />
                  </span>
                </div>
              ))}
              <div className="checkout-summary__row checkout-summary__row--total">
                <span>الإجمالي المستحق الآن</span>
                <SaudiRiyalAmount amount={amountDue} fractionDigits={2} />
              </div>
              {/* يتبع الإجمالي نفسه: الكوبون وخصم الطالب يغيّران القسط. */}
              <TabbyPromo amount={amountDue} source="cart" />
              <p className="checkout-summary__muted">
                <strong>مدة الوصول: شهران تقويميان</strong> لكل معسكر. يظهر
                تاريخ الانتهاء الدقيق في «معسكراتي» فور تفعيل التسجيل.
              </p>
              {items.length > 1 ? (
                <p className="checkout-summary__muted">
                  إجمالي السلة{' '}
                  <SaudiRiyalAmount amount={cartTotal} fractionDigits={2} />
                </p>
              ) : null}

              {/*
                الخصم يُشهَر لمن لم ينله بعد.
                `alreadyVerified` تُشتقّ من التسعيرة نفسها لا من حالة محفوظة:
                وجود سطر «خصم الطالب» يعني أنه مطبَّق فعلاً، فتكرار الدعوة
                عليه ضجيج. ولا دعوة حين يكون المستحقّ صفراً أصلاً.
              */}
              {amountDue > 0 ? (
                <StudentDiscountNotice
                  alreadyVerified={(quote?.studentDiscount ?? 0) > 0}
                  subject="هذا المعسكر"
                  className="checkout-summary__student-notice"
                />
              ) : null}
            </div>

            <div className="checkout-card">
              <h2 className="checkout-card__title">طريقة الدفع</h2>
              {current ? (
                <PaymentMethodPicker
                  courseId={current.id}
                  amount={amountDue}
                  couponCode={appliedCode ?? undefined}
                  value={method}
                  onChange={(next) => {
                    setMethod(next)
                    setCheckoutError(null)
                  }}
                  phone={phone}
                  onPhoneChange={setPhone}
                  onTabbyReadyChange={setTabbyReady}
                  declinedMessage={
                    declinedFor === declineKey ? tabbyDeclined : null
                  }
                  cardLabel={
                    <>
                      بطاقة بنكية / ائتمانية
                      <span className="checkout-pay__logos" aria-hidden>
                        <span>VISA</span>
                        <span>·</span>
                        <span>Mada</span>
                        <span>·</span>
                        <span>MC</span>
                      </span>
                    </>
                  }
                />
              ) : null}
              <button
                type="button"
                className="checkout-pay__submit"
                onClick={checkout}
                disabled={
                  busy !== null ||
                  !current ||
                  (method === 'tabby' && !tabbyReady)
                }
              >
                {busy === 'checkout'
                  ? 'جارٍ التحويل للدفع...'
                  : isFullyCovered(quote)
                    ? 'إتمام الطلب مجاناً'
                    : 'إكمال الطلب'}
              </button>
              {checkoutError ? (
                <p className="checkout-summary__muted" role="alert">
                  {checkoutError}
                </p>
              ) : null}
            </div>

            <div className="checkout-card">
              <div className="checkout-coupon__head">
                <span
                  className="checkout-coupon__label"
                  id="coupon-toggle-label"
                >
                  إضافة كوبون
                </span>
                <button
                  type="button"
                  role="switch"
                  className="checkout-coupon__toggle"
                  aria-labelledby="coupon-toggle-label"
                  aria-checked={couponOn}
                  onClick={() => setCouponOn((v) => !v)}
                >
                  <span className="checkout-coupon__knob" />
                </button>
              </div>
              {couponOn ? (
                <>
                  <div className="checkout-coupon__row">
                    <input
                      className="checkout-coupon__input"
                      placeholder="رمز الخصم"
                      value={couponCode}
                      onChange={(e) => {
                        setCouponCode(e.target.value)
                        // تعديل الرمز يُلغي الكوبون المطبَّق فوراً — بلا نداء
                        // شبكة، لأن السعر بلا كوبون محفوظ في `baseQuote`.
                        setQuote(baseQuote)
                        setAppliedCode(null)
                        setCouponError(null)
                      }}
                      aria-label="رمز الخصم"
                      dir="ltr"
                    />
                    <button
                      type="button"
                      className="checkout-coupon__activate"
                      onClick={applyCoupon}
                      disabled={busy !== null || couponCode.trim().length < 3}
                    >
                      {busy === 'coupon' ? '...' : 'تفعيل'}
                    </button>
                  </div>
                  {couponError ? (
                    <p className="checkout-summary__muted" role="alert">
                      {couponError}
                    </p>
                  ) : null}
                  {appliedCode && quote ? (
                    <p className="checkout-summary__muted">
                      طُبّق الكوبون <span dir="ltr">{appliedCode}</span> — وفّرت{' '}
                      <SaudiRiyalAmount
                        amount={quote.couponDiscount}
                        fractionDigits={2}
                      />
                      {isFullyCovered(quote) ? ' (المعسكر مجاني بالكامل)' : ''}
                    </p>
                  ) : null}
                </>
              ) : null}
            </div>
          </aside>

          <div>
            {items.map((item) => {
              const g = item.gradient ?? 'a'
              const label = item.domain ?? item.title
              return (
                <article key={item.id} className="checkout-line">
                  <button
                    type="button"
                    className="checkout-line__remove"
                    aria-label={`إزالة ${item.title}`}
                    onClick={() => removeFromCart(item.id)}
                  >
                    ×
                  </button>
                  <div className="checkout-line__thumb">
                    <div
                      className={`landing-shaghuf-card__visual landing-shaghuf-card__visual--${g}`}
                    >
                      <span className="landing-shaghuf-card__visual-title">
                        {label}
                      </span>
                    </div>
                  </div>
                  <div className="checkout-line__body">
                    <h3 className="checkout-line__title">{item.title}</h3>
                    {item.domain ? (
                      <div className="checkout-line__meta">
                        <div className="checkout-line__meta-row">
                          <span aria-hidden>
                            <GraduationCap size={14} strokeWidth={1.8} />
                          </span>
                          <span>{item.domain}</span>
                        </div>
                      </div>
                    ) : null}
                  </div>
                  <div className="checkout-line__price">
                    <SaudiRiyalAmount
                      amount={item.priceSar}
                      fractionDigits={2}
                    />
                  </div>
                </article>
              )
            })}
          </div>
        </div>
      </Container>

      {checkoutSession ? (
        <EmbeddedCheckout
          open
          paymentId={checkoutSession.paymentId}
          paymentUrl={checkoutSession.paymentUrl}
          onClose={() => setCheckoutSession(null)}
          // صفحة النتيجة تتحقّق من الخادم مجدداً — لا نمنح وصولاً من الواجهة.
          onPaid={() => {
            /*
             * إفراغ السلّة هنا لا عند فتح البوابة.
             *
             * كان `removeFromCart` يُنادى فور إنشاء الدفعة، فمن يغلق نافذة
             * الدفع أو يتردّد يعود إلى سلّة فارغة — فقد ما اختاره ولم يشترِ.
             * الآن لا يُحذف العنصر إلا بعد تأكيد الدفع فعلاً.
             */
            if (current) removeFromCart(current.id)
            window.location.href = `/payment/callback?paymentId=${encodeURIComponent(
              checkoutSession.paymentId,
            )}&status=paid`
          }}
        />
      ) : null}
    </div>
  )
}

export function CartPage() {
  const [ready, setReady] = useState(false)
  const [authed, setAuthed] = useState(false)
  const [items, setItems] = useState<EtraCartItem[]>([])

  useEffect(() => {
    const sync = () => {
      setAuthed(isEtraSessionAuthed())
      setItems(readCart())
      setReady(true)
    }
    sync()
    return subscribeCart(sync)
  }, [])

  if (!ready) {
    return <div className="cart-page cart-page--loading" aria-busy="true" />
  }

  if (!authed) {
    return (
      <div className="cart-page">
        <div className="cart-page__visual">
          <div className="cart-page__glow" />
          <CartEmptyIllustration />
        </div>
        <p className="cart-page__message">لم تقم بإضافة أي منتجات</p>
        <p className="cart-page__hint cart-page__hint--flush">
          سجّل الدخول لعرض سلتك وإتمام الدفع.
        </p>
        <div className="cart-page__actions">
          <Link to="/login" className="cart-page__btn cart-page__btn--primary">
            تسجيل الدخول
          </Link>
          <Link
            to="/store/products"
            className="cart-page__btn cart-page__btn--ghost"
          >
            تصفّح المتجر
          </Link>
        </div>
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <div className="cart-page">
        <div className="cart-page__visual">
          <div className="cart-page__glow" />
          <CartEmptyIllustration />
        </div>
        <p className="cart-page__message">لم تقم بإضافة أي منتجات</p>
        <div className="cart-page__actions">
          <Link
            to="/store/products"
            className="cart-page__btn cart-page__btn--primary"
          >
            تصفّح المتجر
          </Link>
        </div>
      </div>
    )
  }

  return <CartCheckoutView items={items} />
}

function RegisterGoogleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  )
}

function IconEye({ open }: { open: boolean }) {
  if (open) {
    return (
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden
      >
        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
        <line x1="1" y1="1" x2="23" y2="23" />
      </svg>
    )
  }
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden
    >
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

export function RegisterPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [showPassword, setShowPassword] = useState(false)
  const [emailError, setEmailError] = useState('')
  const [formError, setFormError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [otpChallenge, setOtpChallenge] = useState<OtpChallenge | null>(null)
  const nextPath = safeReturnPath(searchParams.get('next'))

  const googleLogin = () => {
    saveAuthIntent(nextPath)
    startGoogleLogin()
  }

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (isSubmitting) return
    const fd = new FormData(e.currentTarget)
    const fullName = String(fd.get('name') ?? '').trim()
    const email = String(fd.get('email') ?? '').trim()
    const password = String(fd.get('password') ?? '')
    const phone = String(fd.get('phone') ?? '').trim()
    if (!email) {
      setEmailError('البريد الإلكتروني مطلوب')
      return
    }
    // نفس حكم الخادم على العميل: يوقفه قبل رحلة الشبكة، والخادم يبقى الحَكَم
    if (isAcademicEmail(email)) {
      setEmailError(ACADEMIC_EMAIL_MESSAGE)
      return
    }
    if (!fullName || !password) {
      setFormError('الاسم وكلمة المرور مطلوبة')
      return
    }
    setEmailError('')
    const as = searchParams.get('as')
    const role =
      as === 'mentor'
        ? 'MENTOR'
        : as === 'ambassador'
          ? 'AMBASSADOR'
          : 'STUDENT'
    setFormError('')
    setIsSubmitting(true)
    try {
      // الحساب يُنشأ معلّقاً ويصل رمز تأكيد — لا جلسة قبل إثبات ملكية البريد
      setOtpChallenge(
        await registerInBackend({
          fullName,
          email,
          password,
          phone: phone || undefined,
          role,
        }),
      )
      // يُسجَّل عند إنشاء الحساب لا عند تأكيد الرمز: القمع يقيس نيّة التسجيل،
      // وتأكيد البريد خطوة تالية لها معدّل تسرّب مستقل يُقاس وحده.
      track(AnalyticsEvent.SIGNUP, { role })
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : 'تعذر إنشاء الحساب. تأكد من البيانات أو جرّب بريداً آخر.',
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  if (otpChallenge) {
    return (
      <div className="register-page">
        <div className="register-page__card">
          <h1 className="register-page__title">تأكيد بريدك</h1>
          <EnrollmentContext nextPath={nextPath} />
          <OtpForm
            email={otpChallenge.email}
            purpose={otpChallenge.purpose}
            emailSent={otpChallenge.emailSent}
            onVerified={(session) => {
              saveBackendSession(session)
              clearAuthIntent()
              if (
                nextPath &&
                nextPath.startsWith('/') &&
                !nextPath.startsWith('//')
              ) {
                navigate(nextPath)
              } else {
                navigate(
                  dashboardPathForRole(roleFromBackend(session.user.role)),
                )
              }
            }}
            onBack={() => setOtpChallenge(null)}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="register-page">
      <div className="register-page__card">
        <h1 className="register-page__title">تسجيل حساب جديد</h1>
        <EnrollmentContext nextPath={nextPath} />
        <form className="register-page__form" onSubmit={onSubmit}>
          <InputField
            id="register-name"
            name="name"
            label="الاسم"
            autoComplete="name"
            required
            placeholder=""
          />
          <div className="register-page__field">
            <label className="etra-field__label" htmlFor="register-phone">
              رقم الجوال (اختياري)
            </label>
            <div className="register-page__phone-row">
              <select
                className="register-page__phone-cc"
                name="countryCode"
                defaultValue="+966"
                aria-label="رمز الدولة"
              >
                <option value="+966">+966 — السعودية</option>
              </select>
              <input
                id="register-phone"
                name="phone"
                className="etra-input register-page__phone-input"
                type="tel"
                inputMode="numeric"
                placeholder="51 234 5678"
                autoComplete="tel-national"
              />
            </div>
          </div>
          <InputField
            id="register-email"
            name="email"
            label="البريد الإلكتروني"
            type="email"
            autoComplete="email"
            required
            error={emailError || undefined}
            /*
             * التلميح دائم لا يظهر عند الخطأ فقط: الفخّ يقع لحظة **الكتابة**،
             * ومن قرأ هنا أن الجامعي يُوثَّق لاحقاً لا يصل إلى المنع أصلاً.
             */
            hint="استخدم بريدك الشخصي. بريدك الجامعي تُوثّقه لاحقاً من صفحة الخصم الطلابي لتحصل على الخصم."
            /* على الخروج من الحقل لا على كل حرف: «me@ksu.edu» أثناء الكتابة
               نطاقٌ أكاديمي تامّ، فالفحص الحيّ كان يومض خطأً قبل أن يُنهي. */
            onBlur={(event) => {
              if (isAcademicEmail(event.target.value)) {
                setEmailError(ACADEMIC_EMAIL_MESSAGE)
              }
            }}
            onChange={() => {
              if (emailError) setEmailError('')
            }}
          />
          <div className="register-page__field">
            <label className="etra-field__label" htmlFor="register-password">
              كلمة المرور
            </label>
            <div className="register-page__pw-wrap">
              <input
                id="register-password"
                name="password"
                className="etra-input register-page__pw-input"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={8}
                aria-describedby="register-password-hint"
              />
              <button
                type="button"
                className="register-page__pw-toggle"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={
                  showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'
                }
              >
                <IconEye open={showPassword} />
              </button>
            </div>
            <p id="register-password-hint" className="auth-field-hint">٨ أحرف على الأقل، تتضمن حرفاً كبيراً وحرفاً صغيراً ورقماً.</p>
          </div>
          <label className="register-page__terms">
            <input type="checkbox" name="terms" required />
            <span>
              أوافق على <Link to="/terms">الشروط والأحكام</Link> و
              <Link to="/privacy">سياسة الخصوصية</Link>
            </span>
          </label>
          <button type="submit" className="register-page__submit" disabled={isSubmitting}>
            {isSubmitting ? 'جارٍ التسجيل...' : 'إنشاء الحساب'}
          </button>
          {formError ? (
            <p className="register-page__error" role="alert">{formError}</p>
          ) : null}
        </form>
        <div className="register-page__divider" role="separator">
          <span>أو</span>
        </div>
        <button
          type="button"
          className="register-page__google"
          onClick={googleLogin}
          disabled={isSubmitting}
        >
          <RegisterGoogleMark />
          استخدام Google
        </button>
        <p className="register-page__login-hint">
          لديك حساب؟ <Link to={authPath('/login', nextPath)}>تسجيل دخول</Link>
        </p>
      </div>
    </div>
  )
}

export function LoginPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const asMentor = searchParams.get('as') === 'mentor'
  const asAmbassador = searchParams.get('as') === 'ambassador'
  const googleResult = searchParams.get('google')
  const [googleNextPath] = useState(() => readAuthIntent())
  const nextPath = safeReturnPath(searchParams.get('next')) ?? (googleResult ? googleNextPath : null)
  const enrollmentContext = Boolean(bootcampSlugFromReturnPath(nextPath))
  const googleLogin = () => {
    saveAuthIntent(nextPath)
    startGoogleLogin()
  }
  const [showPassword, setShowPassword] = useState(false)
  const [emailError, setEmailError] = useState('')
  const [formError, setFormError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [otpChallenge, setOtpChallenge] = useState<OtpChallenge | null>(null)

  /**
   * العودة من قوقل: الخادم وضع كوكي التجديد فقط، فنستبدله برمز وصول ونحفظ
   * الجلسة ثم ندخل اللوحة. لا شيء حسّاس مرّ عبر العنوان.
   */
  useEffect(() => {
    if (googleResult === 'disabled') {
      setFormError('الدخول عبر قوقل غير مفعّل بعد. استخدم بريدك وكلمة المرور.')
      return
    }
    if (googleResult === 'error') {
      setFormError('تعذّر الدخول عبر قوقل. جرّب مرة أخرى أو استخدم بريدك.')
      return
    }
    // حساب قوقل جامعي: قاعدة لا عطل. الرسالة تدلّ على المخرج، و«أعد المحاولة»
    // كانت ستُعيده بنفس الحساب الجامعي إلى نفس المنع.
    if (googleResult === 'university') {
      setFormError(ACADEMIC_EMAIL_MESSAGE)
      return
    }
    // التحقق بخطوتين مفعّل: قوقل أثبت الهوية لكن الجلسة لم تُصدر بعد
    if (googleResult === 'otp') {
      const email = searchParams.get('email')
      if (!email) {
        setFormError('تعذّر إكمال الدخول عبر قوقل. أعد المحاولة.')
        return
      }
      setOtpChallenge({
        requiresOtp: true,
        purpose: 'LOGIN',
        email,
        emailSent: searchParams.get('sent') !== '0',
      })
      return
    }
    if (googleResult !== 'ok') return

    let cancelled = false
    setIsSubmitting(true)
    refreshSessionFromCookie()
      .then((session) => {
        if (cancelled) return
        saveBackendSession(session)
        clearAuthIntent()
        navigate(nextPath ?? dashboardPathForRole(roleFromBackend(session.user.role)), {
          replace: true,
        })
      })
      .catch(() => {
        if (!cancelled)
          setFormError('انتهت جلسة قوقل قبل إكمالها. أعد المحاولة.')
      })
      .finally(() => {
        if (!cancelled) setIsSubmitting(false)
      })

    return () => {
      cancelled = true
    }
  }, [googleResult, navigate, searchParams, nextPath])

  /** ينهي الدخول: يحفظ الجلسة ويوجّه حسب الدور أو المسار المطلوب. */
  const completeLogin = (session: BackendSession) => {
    saveBackendSession(session)
    clearAuthIntent()
    const role = roleFromBackend(session.user.role)
    if (nextPath && nextPath.startsWith('/') && !nextPath.startsWith('//')) {
      navigate(nextPath)
    } else {
      navigate(dashboardPathForRole(role))
    }
  }

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (isSubmitting) return
    const fd = new FormData(e.currentTarget)
    const email = String(fd.get('email') ?? '').trim()
    const password = String(fd.get('password') ?? '')
    if (!email) {
      setEmailError('البريد الإلكتروني مطلوب')
      return
    }
    setEmailError('')
    setFormError('')
    setIsSubmitting(true)
    try {
      const result = await loginToBackend({ email, password })
      // الدخول بخطوتين مفعّل، أو الحساب لم يُفعَّل بعد ⇒ شاشة الرمز
      if (isOtpChallenge(result)) {
        setOtpChallenge(result)
      } else {
        completeLogin(result)
      }
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : 'تعذر تسجيل الدخول. تحقق من البريد وكلمة المرور.',
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const loginTitle = asAmbassador
    ? 'تسجيل الدخول كسفير'
    : asMentor
      ? 'تسجيل الدخول كمرشد'
      : 'تسجيل الدخول كمتعلم'

  if (otpChallenge) {
    return (
      <div
        className={`login-page${asMentor ? ' login-page--mentor' : ''}`.trim()}
      >
        <div className="login-page__card login-page__card--solo">
          <div className="login-page__form-col">
            <h1 className="login-page__title">
              {otpChallenge.purpose === 'REGISTER'
                ? 'تأكيد بريدك'
                : 'رمز تسجيل الدخول'}
            </h1>
            <EnrollmentContext nextPath={nextPath} />
            <OtpForm
              email={otpChallenge.email}
              purpose={otpChallenge.purpose}
              emailSent={otpChallenge.emailSent}
              onVerified={completeLogin}
              onBack={() => setOtpChallenge(null)}
            />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      className={`login-page${asMentor ? ' login-page--mentor' : ''}`.trim()}
    >
      <div
        className={`login-page__card${asMentor ? '' : ' login-page__card--split'}`.trim()}
      >
        <div className="login-page__form-col">
          {!asMentor ? (
            <span className="login-page__kicker">مرحباً بعودتك</span>
          ) : null}
          <h1 className="login-page__title">{loginTitle}</h1>
          <EnrollmentContext nextPath={nextPath} />
          {!enrollmentContext && <p className="login-page__role-switch">
            {asMentor ? (
              <>
                لست مرشد؟ <Link to="/login">أدخل كمتعلم</Link>
              </>
            ) : asAmbassador ? (
              <>
                تريد الدخول كمتعلم؟ <Link to="/login">دخول كمتعلم</Link>
              </>
            ) : (
              <>
                لست متعلماً؟ <Link to="/login?as=ambassador">أدخل كسفير</Link>
                <span aria-hidden> أو </span>
                <Link to="/login?as=mentor">كمرشد</Link>
              </>
            )}
          </p>}
          <form className="login-page__form" onSubmit={onSubmit}>
            <InputField
              id="login-email"
              name="email"
              label="البريد الإلكتروني"
              type="email"
              autoComplete="email"
              required
              error={emailError || undefined}
              onChange={() => {
                if (emailError) setEmailError('')
              }}
            />
            <div className="register-page__field">
              <label className="etra-field__label" htmlFor="login-password">
                كلمة المرور
              </label>
              <div className="login-page__pw-wrap">
                <input
                  id="login-password"
                  name="password"
                  className="etra-input login-page__pw-input"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="login-page__pw-toggle"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={
                    showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'
                  }
                >
                  <IconEye open={showPassword} />
                </button>
              </div>
            </div>
            {/* حُذف مربّع «تذكرني»: الحقل `remember` لم يُقرأ في أي موضع —
                لا في `onSubmit` هنا ولا في الباكند — فكان يَعِد المستخدم
                بسلوك لا يقع. مدّة الجلسة يحكمها `AUTH.REFRESH_TOKEN_TTL`
                وحده. يعود المربّع حين يقبل الباكند مدّة اختيارية. */}
            <div className="login-page__options">
              <Link to={authPath('/reset-password', nextPath)} className="login-page__forgot">
                نسيت كلمة المرور؟
              </Link>
            </div>
            <button type="submit" className="login-page__submit" disabled={isSubmitting}>
              {isSubmitting ? 'جارٍ الدخول...' : 'تسجيل الدخول'}
            </button>
            {formError ? (
              <p className="register-page__error" role="alert">{formError}</p>
            ) : null}
          </form>
          {!asMentor ? (
            <>
              <div className="login-page__divider" role="separator">
                <span>أو</span>
              </div>
              <button
                type="button"
                className="login-page__google"
                onClick={googleLogin}
                disabled={isSubmitting}
              >
                <RegisterGoogleMark />
                استخدام Google
              </button>
            </>
          ) : null}
          {/*
            المرشد يُوجَّه إلى نموذج الطلب لا إلى التسجيل: التسجيل العام يُنشئ
            طالباً دائماً مهما أُرسل من دور، فكان «انضم كمرشد» يحوّل المتقدّم
            إلى طالب بصمت ولا يصله ردّ. حساب المرشد يُنشأ عند قبول طلبه.
          */}
          <p className="login-page__signup-hint">
            {asMentor ? (
              <>
                ليس لديك حساب؟{' '}
                <Link to="/mentor-join#mentor-apply">
                  قدّم طلب انضمام كمرشد
                </Link>
              </>
            ) : (
              <>
                ليس لديك حساب؟{' '}
                <Link
                  to={
                    nextPath &&
                    nextPath.startsWith('/') &&
                    !nextPath.startsWith('//')
                      ? `/register?next=${encodeURIComponent(nextPath)}`
                      : '/register'
                  }
                >
                  إنشاء حساب
                </Link>
              </>
            )}
          </p>
        </div>
        {asMentor ? (
          <div className="login-page__mentor-visual" aria-hidden>
            <div className="login-page__mentor-board">
              <div className="login-page__mentor-glow" />
              <div className="login-page__mentor-node login-page__mentor-node--top">
                <span>جلسة مباشرة</span>
              </div>
              <div className="login-page__mentor-center">
                <span className="login-page__mentor-kicker">منطقة المرشد</span>
                <strong>وجّه المتعلّمين باحتراف</strong>
                <small>
                  تابع الجلسات، الملاحظات، وخطوات التطور من مكان واحد.
                </small>
              </div>
              <div className="login-page__mentor-node login-page__mentor-node--right">
                <span>خطة واضحة</span>
              </div>
              <div className="login-page__mentor-node login-page__mentor-node--left">
                <span>متابعة التقدّم</span>
              </div>
              <div className="login-page__mentor-node login-page__mentor-node--bottom">
                <span>مخرجات عملية</span>
              </div>
            </div>
          </div>
        ) : (
          <aside className="login-page__brand" aria-label="عن إترا">
            <div
              className="login-page__brand-orb login-page__brand-orb--a"
              aria-hidden
            />
            <div
              className="login-page__brand-orb login-page__brand-orb--b"
              aria-hidden
            />
            <span className="login-page__brand-eyebrow">{BRAND.nameAr}</span>
            <p className="login-page__brand-title">
              ستّ ركائز
              <br />
              لتعلّم <span>التقنية</span>
            </p>
            <ul className="login-page__brand-points">
              <li>
                <span className="login-page__brand-check" aria-hidden>
                  ✓
                </span>
                معسكرات وورش بمشاريع تطبيقية
              </li>
              <li>
                <span className="login-page__brand-check" aria-hidden>
                  ✓
                </span>
                مرشد يرافقك خطوة بخطوة
              </li>
              <li>
                <span className="login-page__brand-check" aria-hidden>
                  ✓
                </span>
                شهادات ومجتمع يدعم تقدّمك
              </li>
            </ul>
            <div className="login-page__brand-rule" aria-hidden />
            {/*
              أُزيل رقم الإصدار.
              معلومة داخلية لا تعني الزائر، ووجودها في صفحة الدخول يُشعر
              بمنتج قيد التجربة لا بمنصّة قائمة.
            */}
            <p className="login-page__brand-quote">{BRAND.descriptor}</p>
          </aside>
        )}
      </div>
    </div>
  )
}

/**
 * استعادة كلمة المرور — مسارَان حسب وجود الرمز في العنوان:
 * بلا رمز: نموذج البريد لإرسال رابط الاستعادة.
 * برمز (?token=...): تعيين كلمة المرور الجديدة مباشرة.
 */
export function ResetPasswordPage() {
  const [searchParams] = useSearchParams()
  const token = searchParams.get('token') ?? ''
  return token ? (
    <ResetPasswordConfirm token={token} />
  ) : (
    <ResetPasswordRequest />
  )
}

function ResetPasswordRequest() {
  const [searchParams] = useSearchParams()
  const nextPath = safeReturnPath(searchParams.get('next'))
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setFormError(null)
    try {
      const slug = bootcampSlugFromReturnPath(nextPath)
      const emailNext = slug && /^[a-zA-Z0-9\u0600-\u06ff_-]+$/.test(slug) ? `/bootcamps/${slug}` : undefined
      await requestPasswordResetInBackend(email.trim(), emailNext)
      setSent(true)
    } catch (error) {
      setFormError(
        backendErrorMessage(error, 'تعذّر إرسال رابط الاستعادة. حاول مجدداً.'),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <Container style={{ paddingBlock: 48, maxWidth: 440 }}>
      <Card>
        <div style={{ textAlign: 'center' }}>
          <div style={{ display: 'inline-block' }}>
            <Logo height={36} />
          </div>
        </div>
        {sent ? (
          <>
            <p
              style={{
                display: 'flex',
                justifyContent: 'center',
                marginTop: 24,
                color: 'var(--color-primary)',
              }}
            >
              <MailCheck size={48} strokeWidth={1.6} aria-hidden />
            </p>
            <h3 className="etra-h3" style={{ textAlign: 'center' }}>
              تحقق من بريدك
            </h3>
            <p
              className="etra-small"
              style={{ marginTop: 8, textAlign: 'center' }}
            >
              إن كان البريد مسجّلاً لدينا فستصلك رسالة فيها رابط إعادة تعيين
              كلمة المرور.
            </p>
            <Button
              to={authPath('/login', nextPath)}
              variant="primary"
              block
              style={{ marginTop: 16 }}
            >
              العودة لتسجيل الدخول
            </Button>
          </>
        ) : (
          <form onSubmit={submit}>
            <h3 className="etra-h3" style={{ marginTop: 24 }}>
              أدخل بريدك الإلكتروني
            </h3>
            <p className="etra-small" style={{ marginTop: 8 }}>
              سنرسل لك رابط إعادة تعيين كلمة المرور
            </p>
            <InputField
              label="البريد"
              type="email"
              style={{ marginTop: 16 }}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            {formError ? (
              <p
                className="register-page__error"
                role="alert"
                style={{ marginTop: 12 }}
              >
                {formError}
              </p>
            ) : null}
            <Button
              type="submit"
              variant="primary"
              block
              style={{ marginTop: 16 }}
              disabled={busy || !email.trim()}
            >
              {busy ? 'جارٍ الإرسال...' : 'إرسال رابط الاسترداد'}
            </Button>
            <p
              className="etra-small"
              style={{ marginTop: 16, textAlign: 'center' }}
            >
              تذكرت كلمة المرور؟ <Link to={authPath('/login', nextPath)}>تسجيل الدخول</Link>
            </p>
          </form>
        )}
      </Card>
    </Container>
  )
}

/** مطابقة قواعد الخادم: 8+ أحرف، حرف كبير وصغير ورقم. */
function validateNewPassword(password: string): string | null {
  if (password.length < 8) return 'كلمة المرور يجب أن تكون 8 أحرف على الأقل'
  if (!/[A-Z]/.test(password)) return 'يجب أن تحتوي على حرف كبير'
  if (!/[a-z]/.test(password)) return 'يجب أن تحتوي على حرف صغير'
  if (!/[0-9]/.test(password)) return 'يجب أن تحتوي على رقم'
  return null
}

function ResetPasswordConfirm({ token }: { token: string }) {
  const [searchParams] = useSearchParams()
  const nextPath = safeReturnPath(searchParams.get('next'))
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const invalid = validateNewPassword(password)
    if (invalid) {
      setFormError(invalid)
      return
    }
    if (password !== confirm) {
      setFormError('كلمتا المرور غير متطابقتين')
      return
    }
    setBusy(true)
    setFormError(null)
    try {
      await resetPasswordInBackend({ token, password })
      setDone(true)
    } catch (error) {
      setFormError(
        backendErrorMessage(
          error,
          'تعذّر تغيير كلمة المرور. الرمز قد يكون منتهياً.',
        ),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <Container style={{ paddingBlock: 48, maxWidth: 440 }}>
      <Card>
        <div style={{ textAlign: 'center' }}>
          <div style={{ display: 'inline-block' }}>
            <Logo height={36} />
          </div>
        </div>
        {done ? (
          <>
            <p
              style={{
                display: 'flex',
                justifyContent: 'center',
                marginTop: 24,
                color: 'var(--color-success)',
              }}
            >
              <CheckCircle2 size={48} strokeWidth={1.6} aria-hidden />
            </p>
            <h3 className="etra-h3" style={{ textAlign: 'center' }}>
              تم تغيير كلمة المرور بنجاح
            </h3>
            <Button
              to={authPath('/login', nextPath)}
              variant="primary"
              block
              style={{ marginTop: 16 }}
            >
              تسجيل الدخول
            </Button>
          </>
        ) : (
          <form onSubmit={submit}>
            <h3 className="etra-h3" style={{ marginTop: 24 }}>
              كلمة المرور الجديدة
            </h3>
            <InputField
              label="كلمة المرور"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <InputField
              label="تأكيد كلمة المرور"
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
            />
            {formError ? (
              <p
                className="register-page__error"
                role="alert"
                style={{ marginTop: 12 }}
              >
                {formError}
              </p>
            ) : null}
            <Button
              type="submit"
              variant="primary"
              block
              style={{ marginTop: 16 }}
              disabled={busy}
            >
              {busy ? 'جارٍ التحديث...' : 'تحديث كلمة المرور'}
            </Button>
          </form>
        )}
      </Card>
    </Container>
  )
}
