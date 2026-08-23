import {
  AtSign,
  Briefcase,
  Camera,
  Mail,
  MessageCircle,
  Music2,
  Send,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Logo } from '../../components/Logo/Logo'

const platformLinks = [
  { to: '/', label: 'الرئيسية' },
  { to: '/about', label: 'عن إترا' },
  { to: '/store/products', label: 'المتجر' },
  { to: '/bootcamps', label: 'المعسكرات' },
  { to: '/blog', label: 'المدونة' },
] as const

const learnerLinks = [
  { to: '/register', label: 'ابدأ الآن' },
  { to: '/store/products', label: 'المسارات' },
  { to: '/bootcamps', label: 'المعسكرات' },
  { to: '/mentor-join', label: 'انضم كمرشد' },
] as const

const socialLinks: { href: string; label: string; icon: ReactNode }[] = [
  {
    href: 'https://www.linkedin.com/company/etra',
    label: 'لينكدإن',
    icon: <Briefcase size={18} aria-hidden />,
  },
  {
    href: 'https://x.com/etra',
    label: 'إكس',
    icon: <AtSign size={18} aria-hidden />,
  },
  {
    href: 'https://www.instagram.com/etra',
    label: 'إنستغرام',
    icon: <Camera size={18} aria-hidden />,
  },
  {
    href: 'https://www.tiktok.com/@etra',
    label: 'تيك توك',
    icon: <Music2 size={18} aria-hidden />,
  },
  {
    href: 'https://t.me/etra',
    label: 'تيليجرام',
    icon: <Send size={18} aria-hidden />,
  },
  {
    href: 'https://wa.me/966551459985',
    label: 'واتساب',
    icon: <MessageCircle size={18} aria-hidden />,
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
          <a href="mailto:etrahub@gmail.com">
            <Mail size={18} aria-hidden />
            <span dir="ltr">etrahub@gmail.com</span>
          </a>
          <a
            href="https://wa.me/966551459985"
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
