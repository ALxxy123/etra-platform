import { Mail, MessageCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Logo } from '../../components/Logo/Logo'
import { CONTACT_EMAIL, WHATSAPP_URL, mailtoUrl } from '../../lib/contact'

const platformLinks = [
  { to: '/', label: 'الرئيسية' },
  { to: '/about', label: 'عن إترا' },
  { to: '/store/products', label: 'المتجر' },
  { to: '/bootcamps', label: 'المعسكرات' },
  { to: '/blog', label: 'المدونة' },
] as const

const learnerLinks = [
  { to: '/register', label: 'ابدأ الآن' },
  { to: '/pricing', label: 'العضويات والأسعار' },
  { to: '/store/products', label: 'المسارات' },
  { to: '/mentor-join', label: 'انضم كمرشد' },
] as const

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
  return (
    <footer className="editorial-footer">
      <div className="editorial-footer__inner">
        <div className="editorial-footer__brand">
          <Link to="/" aria-label="إترا — الرئيسية">
            <Logo height={28} />
          </Link>
          <p>تعلّم التقنية بمسار واضح، وابنِ منتجًا حقيقيًا.</p>
        </div>

        <nav className="editorial-footer__column" aria-label="روابط المنصة">
          <h2>المنصة</h2>
          {platformLinks.map((link) => (
            <Link key={link.to} to={link.to}>
              {link.label}
            </Link>
          ))}
        </nav>

        <nav className="editorial-footer__column" aria-label="روابط المتعلمين">
          <h2>للمتعلمين</h2>
          {learnerLinks.map((link) => (
            <Link key={link.to} to={link.to}>
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="editorial-footer__column editorial-footer__contact">
          <h2>تواصل معنا</h2>
          <a href={mailtoUrl()}>
            <Mail size={18} aria-hidden />
            <span dir="ltr">{CONTACT_EMAIL}</span>
          </a>
          <a
            href={WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MessageCircle size={18} aria-hidden />
            <span dir="ltr">+966 55 145 9985</span>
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
        </nav>

        <p>جميع الحقوق محفوظة لمنصة إترا التعليمية ٢٠٢٦</p>
      </div>
    </footer>
  )
}
