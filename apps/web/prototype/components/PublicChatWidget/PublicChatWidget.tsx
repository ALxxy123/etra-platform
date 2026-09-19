import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { CONTACT, CONTACT_PHONE_DISPLAY, WHATSAPP_URL, mailtoUrl } from '../../lib/contact'
import { SuggestionForm } from './SuggestionForm'
import './PublicChatWidget.css'

function IconChatFab() {
  return (
    <svg className="public-chat__fab-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
      <path
        d="M19 4H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3.2L14 22v-4H19a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Z"
        stroke="#fff"
        strokeWidth="1.65"
        strokeLinejoin="round"
        fill="rgba(255,255,255,0.14)"
      />
      <circle cx="9" cy="11" r="1.1" fill="#fff" />
      <circle cx="12" cy="11" r="1.1" fill="#fff" />
      <circle cx="15" cy="11" r="1.1" fill="#fff" />
    </svg>
  )
}

function IconLogoMark() {
  return (
    <svg className="public-chat__logo" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
      <defs>
        <linearGradient id="etra-public-chat-logo-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#a5b4fc" />
          <stop offset="50%" stopColor="#c4b5fd" />
          <stop offset="100%" stopColor="#f0abfc" />
        </linearGradient>
      </defs>
      <path
        fill="url(#etra-public-chat-logo-grad)"
        d="M8 22c2-8 10-14 18-12 2 6-1 14-8 18-4 2-8 2-10-6Zm6-4c2 1 5-1 6-4-3 0-5 2-6 4Z"
      />
    </svg>
  )
}

function IconNavHome({ active }: { active: boolean }) {
  return (
    <svg className="public-chat__nav-icon" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M4 10.5 12 4l8 6.5V20a1.5 1.5 0 0 1-1.5 1.5H15v-6H9v6H5.5A1.5 1.5 0 0 1 4 20V10.5Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
        fill={active ? 'rgba(82,52,183,0.12)' : 'none'}
      />
      <circle cx="12" cy="11" r="1.2" fill="currentColor" />
    </svg>
  )
}

function IconNavChannels({ active }: { active: boolean }) {
  return (
    <svg className="public-chat__nav-icon" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M5 6h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-4l-4 3v-3H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
        fill={active ? 'rgba(82,52,183,0.12)' : 'none'}
      />
    </svg>
  )
}

/**
 * سهم «تابع» — رسمٌ لا محرف.
 *
 * كان محرف U+2039 نصّاً، وهو من محارف يونيكود المنعكسة ثنائياً
 * (Bidi_Mirrored)، فيقلبه المتصفّح داخل لوحةٍ `direction: rtl` إلى نظيره
 * U+203A فيشير عكس وجهة الرابط — وهو ما كان يظهر في اللوحة فعلاً.
 */
function IconChevronForward() {
  return (
    <svg className="public-chat__card-chevron" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="m14 6-6 6 6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function IconWhatsApp() {
  return (
    <svg className="public-chat__card-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12.04 2C6.6 2 2.18 6.42 2.18 11.86c0 1.74.46 3.44 1.32 4.94L2.1 22l5.34-1.4a9.87 9.87 0 0 0 4.6 1.13h.01c5.43 0 9.85-4.42 9.85-9.86A9.8 9.8 0 0 0 12.04 2Zm5.77 14.06c-.24.68-1.42 1.32-1.95 1.36-.5.04-.98.22-3.3-.69-2.78-1.1-4.55-3.94-4.69-4.12-.14-.18-1.12-1.49-1.12-2.84s.71-2.01.96-2.29c.25-.27.55-.34.73-.34l.52.01c.17.01.4-.06.62.48l.85 2.06c.07.14.12.31.02.5-.1.18-.15.29-.29.45l-.44.51c-.14.14-.29.3-.12.59.17.28.74 1.22 1.59 1.98 1.09.97 2.01 1.27 2.3 1.41.28.14.45.12.61-.07l.88-1.02c.2-.24.37-.19.62-.1l1.77.84c.25.12.42.18.48.28.06.1.06.58-.18 1.26Z" />
    </svg>
  )
}

function IconMail() {
  return (
    <svg className="public-chat__card-icon" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="3" y="5" width="18" height="14" rx="2.5" stroke="currentColor" strokeWidth="1.8" />
      <path d="m4 8 7.4 4.8a1.1 1.1 0 0 0 1.2 0L20 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

/* حقول نموذج الاقتراح جزء من دورة التركيز — لولاها لقفز Tab فوق مربّع الكتابة. */
const FOCUSABLE =
  'a[href], button:not([disabled]), textarea, input:not([type="hidden"]), select, [tabindex]:not([tabindex="-1"])'

export function PublicChatWidget() {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'home' | 'channels'>('home')
  const titleId = useId()
  const panelId = useId()
  const panelRef = useRef<HTMLDivElement | null>(null)
  const fabRef = useRef<HTMLButtonElement | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)

  const close = useCallback(() => setOpen(false), [])

  /*
   * `aria-modal="true"` يَعِد قارئ الشاشة بأن ما خلف اللوحة خارج الحوار، فيلزم
   * أن يُصدَّق الوعد بحصر التركيز فعلاً — وإلا خرج مستخدم لوحة المفاتيح من
   * اللوحة إلى صفحةٍ يقول له القارئ إنها غير موجودة.
   */
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close()
        return
      }
      if (e.key !== 'Tab') return
      const panel = panelRef.current
      if (!panel) return
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE))
      const first = items[0]
      const last = items[items.length - 1]
      if (!first || !last) return
      const active = document.activeElement
      if (e.shiftKey && (active === first || !panel.contains(active))) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, close])

  /* النقر خارج اللوحة يغلقها — ما يتوقّعه المستخدم من كل ودجت دردشة. */
  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null
      if (!target) return
      if (panelRef.current?.contains(target)) return
      if (fabRef.current?.contains(target)) return
      close()
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [open, close])

  /* التركيز يدخل اللوحة عند الفتح ويعود إلى الزر عند الإغلاق. */
  const wasOpen = useRef(false)
  useEffect(() => {
    if (open) {
      wasOpen.current = true
      closeRef.current?.focus({ preventScroll: true })
    } else if (wasOpen.current) {
      wasOpen.current = false
      fabRef.current?.focus({ preventScroll: true })
    }
  }, [open])

  return (
    <div className="public-chat">
      <div className="public-chat__stack">
        {open ? (
          <div
            className="public-chat__panel"
            id={panelId}
            dir="rtl"
            lang="ar"
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
          >
            <div className="public-chat__header">
              <div className="public-chat__header-top">
                <IconLogoMark />
                <div className="public-chat__header-actions">
                  <span className="public-chat__avatar" aria-hidden>
                    أ
                  </span>
                  <span className="public-chat__avatar" aria-hidden>
                    ر
                  </span>
                  <button
                    type="button"
                    className="public-chat__close"
                    onClick={close}
                    ref={closeRef}
                    aria-label="إغلاق نافذة الدعم"
                  >
                    <span aria-hidden>×</span>
                  </button>
                </div>
              </div>
              <p id={titleId} className="public-chat__greeting">
                أهلاً بك في إترا
              </p>
              <p className="public-chat__greeting-sub">كيف نقدر نساعدك؟</p>
            </div>

            <div className="public-chat__body">
              {tab === 'home' ? (
                <>
                  <a
                    href={WHATSAPP_URL}
                    className="public-chat__card public-chat__card--row"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span className="public-chat__card-lead">
                      <IconWhatsApp />
                      <span>
                        <span className="public-chat__card-title">راسلنا على واتساب</span>
                        <span className="public-chat__card-hint">الأسرع للرد خلال ساعات العمل</span>
                      </span>
                    </span>
                    <IconChevronForward />
                  </a>

                  <a href={mailtoUrl()} className="public-chat__card public-chat__card--row">
                    <span className="public-chat__card-lead">
                      <IconMail />
                      <span>
                        <span className="public-chat__card-title">أرسل لنا رسالة</span>
                        <span className="public-chat__card-hint">{CONTACT.email}</span>
                      </span>
                    </span>
                    <IconChevronForward />
                  </a>

                  {/*
                    الاقتراح يُكتب هنا ويصل لوحة الأدمن مباشرة — لا `mailto:`
                    يفتح برنامج بريد قد لا يكون مضبوطاً على جهاز الزائر أصلاً،
                    فيسقط الاقتراح قبل أن يُكتب.
                  */}
                  <SuggestionForm />
                </>
              ) : (
                <>
                  {/*
                    لا خادم محادثات خلف هذه اللوحة، فلا نَعِد بصندوق وارد لا وجود
                    له. التبويب يعرض قنوات التواصل الفعلية ووقت الرد المعلن.
                  */}
                  <a
                    href={WHATSAPP_URL}
                    className="public-chat__card public-chat__card--row"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span className="public-chat__card-lead">
                      <IconWhatsApp />
                      <span>
                        <span className="public-chat__card-title">واتساب</span>
                        <span className="public-chat__card-hint" dir="ltr">
                          {CONTACT_PHONE_DISPLAY}
                        </span>
                      </span>
                    </span>
                    <IconChevronForward />
                  </a>

                  <a href={mailtoUrl()} className="public-chat__card public-chat__card--row">
                    <span className="public-chat__card-lead">
                      <IconMail />
                      <span>
                        <span className="public-chat__card-title">البريد الإلكتروني</span>
                        <span className="public-chat__card-hint">{CONTACT.email}</span>
                      </span>
                    </span>
                    <IconChevronForward />
                  </a>

                  <p className="public-chat__note">
                    نرد عادةً خلال يوم عمل واحد. للاستفسارات عن معسكرٍ محدّد، اذكر اسم المعسكر في رسالتك ليصلك الرد أسرع.
                  </p>
                </>
              )}
            </div>

            <nav className="public-chat__nav" aria-label="تبويبات نافذة الدعم">
              <button
                type="button"
                className={`public-chat__nav-btn${tab === 'home' ? ' public-chat__nav-btn--active' : ''}`.trim()}
                onClick={() => setTab('home')}
                aria-current={tab === 'home' ? 'true' : undefined}
              >
                <IconNavHome active={tab === 'home'} />
                الرئيسية
              </button>
              <button
                type="button"
                className={`public-chat__nav-btn${tab === 'channels' ? ' public-chat__nav-btn--active' : ''}`.trim()}
                onClick={() => setTab('channels')}
                aria-current={tab === 'channels' ? 'true' : undefined}
              >
                <IconNavChannels active={tab === 'channels'} />
                تواصل معنا
              </button>
            </nav>
          </div>
        ) : null}

        <button
          type="button"
          className="public-chat__fab"
          ref={fabRef}
          onClick={() => {
            setOpen((v) => {
              const next = !v
              if (next) setTab('home')
              return next
            })
          }}
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          aria-label={open ? 'إغلاق نافذة الدعم' : 'فتح نافذة الدعم'}
        >
          <IconChatFab />
        </button>
      </div>
    </div>
  )
}
