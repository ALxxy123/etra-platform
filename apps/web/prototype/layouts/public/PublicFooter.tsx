import {
  BRAND,
  CONTACT,
  SOCIAL_HUB_URL,
  WHATSAPP_URL,
  mailtoUrl,
} from '@etra/constants'
import { ArrowUpLeft, Mail, MessageCircle, Share2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CommercialRegistration } from '../../components/CommercialRegistration/CommercialRegistration'
import { Logo } from '../../components/Logo/Logo'
import { formatArNumber } from '../../lib/formatAr'
import { usePublicSettings, type PublicSettings } from '../../lib/publicSettings'

/** من `package.json` وقت البناء عبر `next.config.mjs` — غائبٌ في بيئة لم تُبنَ فلا يُصيَّر. */
const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION?.trim()

const platformLinks = [
  { to: '/', label: 'الرئيسية' },
  { to: '/about', label: 'عن إترا' },
  { to: '/store/products', label: 'المتجر' },
  { to: '/bootcamps', label: 'المعسكرات' },
  { to: '/gifts', label: 'إهداء المعسكرات' },
  { to: '/experience', label: 'تجربة التعلّم' },
  { to: '/alumni-projects', label: 'مشاريع الخريجين' },
  { to: '/install-app', label: 'ثبّت تطبيق إترا' },
  { to: '/blog', label: 'المدونة' },
] as const

// `/ambassador-join` كان مساراً بلا رابط واحد في المستودع كلّه: الصفحة تعمل
// ولا يبلغها زائر إلا بكتابة العنوان يدوياً، فقمع السفراء غير مرئي تماماً.
/*
 * `gate` — مفتاح البوّابة في إعدادات المنصة. الرابط بلا مفتاح ظاهرٌ دائماً،
 * وذو المفتاح يختفي حين يُغلق الأدمن بوّابته: التذييل قائمة تنقّل، ورابطٌ
 * ينزل بالزائر إلى لوحة اعتذار ليس تنقّلاً.
 */
type FooterLink = {
  to: string
  label: string
  gate?: keyof PublicSettings
}

const learnerLinks: readonly FooterLink[] = [
  { to: '/register', label: 'ابدأ الآن' },
  { to: '/store/products', label: 'المسارات' },
  {
    to: '/mentor-join',
    label: 'انضم كمرشد',
    gate: 'registration.mentorOpen',
  },
  { to: '/ambassador-join', label: 'انضم كسفير', gate: 'registration.ambassadorOpen' },
]

/*
 * وجهتهما داخلية لا نموذج Jotform مباشرة: رابط الفوتر تنقّلٌ لا التزام،
 * وقذف الزائر من التذييل إلى نموذج خارجي بلا سياق يقطع تصفّحه. المرساة
 * تُنزله على البطاقة نفسها في `/collaborate` — و`HashScroller` في `App.tsx`
 * يتولّى القفز، فالموجّه لا يعيد تحميل الصفحة ليتولّاه المتصفّح.
 */
const collaborationLinks: readonly FooterLink[] = [
  {
    to: '/collaborate#bootcamp-proposal',
    label: 'قدّم معسكرك',
    gate: 'registration.bootcampProposalOpen',
  },
  {
    to: '/collaborate#club-partnership',
    label: 'شراكات الأندية والجهات الطلابية',
    gate: 'registration.clubPartnershipOpen',
  },
  // «شركاء إترا» معرضٌ لا نموذج تقديم، فلا بوّابة له.
  { to: '/partners', label: 'شركاء إترا' },
]

/** قنوات تواصل حقيقية فقط — لا روابط وهمية لحسابات لم تُنشأ بعد. */
const socialLinks: { href: string; label: string; icon: ReactNode }[] = [
  {
    href: WHATSAPP_URL,
    label: 'واتساب',
    icon: <MessageCircle size={18} aria-hidden />,
  },
  {
    href: mailtoUrl(),
    label: 'البريد الإلكتروني',
    icon: <Mail size={18} aria-hidden />,
  },
]

export function PublicFooter() {
  const { settings, loading } = usePublicSettings()
  /*
   * أثناء الانتظار تبقى الروابط ظاهرة، خلافاً لصفحتَي النموذجين.
   * التذييل أسفل كل صفحة ونادراً ما يكون في مجال النظر لحظة التحميل، فإخفاء
   * الروابط ثم إعادتها كان سيُقفز ارتفاع التذييل بلا داعٍ — والزائر الذي
   * يضغط رابطاً مغلقاً يقرأ سبب الإغلاق في وجهته على أي حال.
   */
  const visible = (links: readonly FooterLink[]) =>
    links.filter(
      (link) => !link.gate || loading || (settings[link.gate] as boolean),
    )

  return (
    <footer className="editorial-footer">
      <div className="editorial-footer__inner">
        <div className="editorial-footer__brand">
          <Link to="/" aria-label="إترا — الرئيسية">
            <Logo height={28} />
          </Link>
          {/* لا نسخة من عنوان الرئيسية: تكرارها نصّاً جعل الفوتر مصدراً ثانياً
              للهوية يتخلّف عن الرئيسية عند كل تعديل. */}
          <p>{BRAND.summary}</p>
          {/* بيان المنشأة النظامي مكانه تحت الشعار: هوية من نحن، لا رابط تصفّح
              ولا صلة له بأعمدة الروابط. */}
          <CommercialRegistration />
        </div>

        <nav className="editorial-footer__column" aria-label="روابط المنصة">
          <h2>المنصة</h2>
          {platformLinks.map((link) => (
            <Link key={link.to} to={link.to}>
              {link.label}
            </Link>
          ))}
        </nav>

        <nav className="editorial-footer__column" aria-label="روابط المتعلّمين">
          <h2>للمتعلّمين</h2>
          {visible(learnerLinks).map((link) => (
            <Link key={link.to} to={link.to}>
              {link.label}
            </Link>
          ))}
        </nav>

        <nav className="editorial-footer__column" aria-label="روابط التعاون">
          <h2>تعاون معنا</h2>
          {visible(collaborationLinks).map((link) => (
            <Link key={link.to} to={link.to}>
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="editorial-footer__column editorial-footer__contact">
          <h2>تواصل معنا</h2>
          <a href={mailtoUrl()}>
            <Mail size={18} aria-hidden />
            <span dir="ltr">{CONTACT.email}</span>
          </a>
          <a
            href={WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MessageCircle size={18} aria-hidden />
            <span dir="ltr">{CONTACT.phoneDisplay}</span>
          </a>

          {/* زرّ لا أيقونة: صفّ الأيقونات أسفل الفوتر يفترض أن الزائر يعرف
              الرمز، وصفحة الحسابات لا رمز لها يُعرَف. فالنداء مكتوب صراحةً. */}
          <a
            className="editorial-footer__social-cta"
            href={SOCIAL_HUB_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Share2 size={17} aria-hidden />
            <span>تابعنا على حساباتنا</span>
            <ArrowUpLeft size={16} aria-hidden />
          </a>
        </div>
      </div>

      <div className="editorial-footer__meta">
        <ul
          className="editorial-footer__social"
          aria-label="وسائل التواصل الاجتماعي"
        >
          {socialLinks.map(({ href, label, icon }) => (
            <li key={label}>
              <a
                href={href}
                aria-label={label}
                target="_blank"
                rel="noopener noreferrer"
              >
                {icon}
              </a>
            </li>
          ))}
        </ul>

        <nav className="editorial-footer__legal" aria-label="الروابط القانونية">
          <Link to="/terms">الشروط والأحكام</Link>
          <Link to="/privacy">سياسة الخصوصية</Link>
          <Link to="/refund-policy">سياسة الاسترجاع</Link>
        </nav>

        {/* السنة محسوبة لا مكتوبة: كانت ٢٠٢٦ ثابتة هنا بينما تذييل البريد
            يحسبها، فيفترق الموضعان في أول يناير. */}
        <p>
          جميع الحقوق محفوظة لـ{BRAND.legalName}{' '}
          {formatArNumber(new Date().getFullYear())}
          {/*
            رقم الإصدار أُعيد بطلب صاحب المنصة: يرى به أيّ نسخة تخدم etra.sa
            الآن دون فتح `/api/health`. أرقام لاتينية كما يُكتب الإصدار عادةً،
            و`dir="ltr"` كي لا تنقلب نقاطه في سطر عربي.
          */}
          {APP_VERSION ? (
            <span className="editorial-footer__version">
              الإصدار <span dir="ltr">v{APP_VERSION}</span>
            </span>
          ) : null}
        </p>
      </div>
    </footer>
  )
}
