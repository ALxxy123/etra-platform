import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  AlertCircle,
  ArrowDown,
  Check,
  ChevronDown,
  Clock,
  Copy,
  CornerUpRight,
  EyeOff,
  Megaphone,
  MoreVertical,
  Pin,
  RotateCcw,
  SendHorizontal,
  ShieldCheck,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react'
import { Avatar } from '../Avatar/Avatar'
import {
  MESSAGE_MAX_LENGTH,
  badgeCount,
  buildRows,
  dayLabel,
  firstUnreadSeq,
  fullTimestamp,
  lastSeq,
  linkify,
  textDirection,
  timeLabel,
  type ChatMessage,
  type PendingMessage,
} from '../../lib/ambassadorChat'
import { copyText } from '../../lib/clipboard'
import type { AmbassadorChat } from '../../lib/useAmbassadorChat'
import './AmbassadorChat.css'

export type ChatAction = {
  key: string
  label: string
  icon: ReactNode
  danger?: boolean
  onSelect: () => void
}

export type ChatPanelProps = {
  chat: AmbassadorChat
  heading: string
  subheading?: string
  /** أيقونة أو صورة رأس المحادثة. */
  leading?: ReactNode
  headerActions?: ReactNode
  emptyTitle: string
  emptyHint: string
  /** تنبيه فوق خانة الكتابة (تقييد، عضوية موقوفة…). */
  notice?: ReactNode
  /** سبب تعطيل الكتابة — يخفي خانة الكتابة ويعرضه مكانها. */
  lockedReason?: string | null
  /** للمسؤول في المجموعة: خيار الإرسال باسم «إترا | ETRA». */
  allowOfficial?: boolean
  /** إجراءات إضافية لكل رسالة (إبلاغ، إخفاء، تثبيت…). */
  messageActions?: (message: ChatMessage) => ChatAction[]
  /** يسمح للكاتب بحذف رسالته (السفير). */
  canDeleteOwn?: boolean
  placeholder?: string
}

const NEAR_BOTTOM_PX = 96
const NEAR_TOP_PX = 72

function revealComposerEnd(composer: HTMLTextAreaElement) {
  if (document.activeElement !== composer) return
  const viewport = window.visualViewport
  const bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight)
  if (composer.getBoundingClientRect().bottom > bottom - 12) {
    composer.scrollIntoView({ block: 'end', inline: 'nearest', behavior: 'instant' })
  }
}

/** نصّ الرسالة: روابط http/https تُنقر، وكل ما عداها نصّ مهرَّب. */
function MessageText({ text }: { text: string }) {
  const segments = useMemo(() => linkify(text), [text])
  return (
    <p className="amb-chat__text" dir={textDirection(text)}>
      {segments.map((segment, index) =>
        segment.type === 'link' ? (
          <a
            key={index}
            href={segment.href}
            target="_blank"
            rel="noopener noreferrer nofollow ugc"
            title={`يفتح ${segment.host} في نافذة جديدة`}
            dir="ltr"
          >
            {segment.value}
          </a>
        ) : (
          <span key={index}>{segment.value}</span>
        ),
      )}
    </p>
  )
}

function SenderAvatar({ message }: { message: ChatMessage }) {
  if (message.sender.kind === 'OFFICIAL') {
    return (
      <span className="amb-chat__mark amb-chat__mark--official" aria-hidden>
        <Megaphone size={16} />
      </span>
    )
  }
  if (message.sender.kind === 'ADMIN' && !message.sender.avatarUrl) {
    return (
      <span className="amb-chat__mark amb-chat__mark--staff" aria-hidden>
        <ShieldCheck size={16} />
      </span>
    )
  }
  return <Avatar name={message.sender.name} src={message.sender.avatarUrl ?? undefined} size="sm" />
}

export function ChatPanel({
  chat,
  heading,
  subheading,
  leading,
  headerActions,
  emptyTitle,
  emptyHint,
  notice,
  lockedReason,
  allowOfficial = false,
  messageActions,
  canDeleteOwn = false,
  placeholder = 'اكتب رسالتك…',
}: ChatPanelProps) {
  const inputId = useId()
  const identityHelpId = useId()
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const menuTrigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState('')
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null)
  const [asOfficial, setAsOfficial] = useState(false)
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [atBottom, setAtBottom] = useState(true)
  const [newBelow, setNewBelow] = useState(0)
  const [copied, setCopied] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const rows = useMemo(() => buildRows(chat.messages), [chat.messages])
  const last = lastSeq(chat.messages)
  const divider = useMemo(
    () => firstUnreadSeq(chat.messages, chat.openedReadSeq),
    [chat.messages, chat.openedReadSeq],
  )
  const pinned = chat.meta.pinned ?? []
  const ready = chat.status === 'ready'
  const length = [...draft].length
  const overLimit = length > MESSAGE_MAX_LENGTH

  useLayoutEffect(() => {
    const composer = input.current
    if (!replyTo || !composer) return
    const frame = requestAnimationFrame(() => revealComposerEnd(composer))
    return () => cancelAnimationFrame(frame)
  }, [replyTo])

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scroller.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
  }, [])

  // ───────────── الموضع عند الفتح: فاصل غير المقروء أو آخر رسالة ─────────────
  const positioned = useRef(false)
  const previousLast = useRef(0)
  useLayoutEffect(() => {
    if (!ready || positioned.current || !chat.messages.length) return
    positioned.current = true
    previousLast.current = last
    const el = scroller.current
    if (!el) return
    const mark = el.querySelector<HTMLElement>('[data-unread-divider]')
    if (mark) {
      el.scrollTop = Math.max(0, mark.offsetTop - 24)
      setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX)
    } else {
      el.scrollTop = el.scrollHeight
    }
  }, [chat.messages.length, last, ready])
  useEffect(() => {
    if (chat.status === 'loading') positioned.current = false
  }, [chat.status])

  // ───────────── الأقدم: يُحفظ موضع القراءة عند إضافة رسائل في الأعلى ─────────────
  const anchor = useRef<{ height: number; top: number } | null>(null)
  const firstId = chat.messages[0]?.id
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || !anchor.current) return
    el.scrollTop = anchor.current.top + (el.scrollHeight - anchor.current.height)
    anchor.current = null
  }, [firstId])

  const loadOlder = useCallback(() => {
    const el = scroller.current
    if (!el || chat.loadingOlder || !chat.hasOlder) return
    anchor.current = { height: el.scrollHeight, top: el.scrollTop }
    void chat.loadOlder()
  }, [chat])

  // ───────────── رسالة جديدة: انزل إن كنت في الأسفل أو كانت رسالتي ─────────────
  const pendingCount = chat.pending.length
  const previousPending = useRef(0)
  useEffect(() => {
    if (!positioned.current) {
      previousLast.current = last
      return
    }
    const grew = last > previousLast.current
    const newest = chat.messages[chat.messages.length - 1]
    if (grew) {
      if (atBottom || newest?.mine) {
        requestAnimationFrame(() => scrollToBottom(true))
      } else {
        const added = chat.messages.filter(
          (m) => m.seq > previousLast.current && !m.mine && m.state === 'VISIBLE',
        ).length
        if (added) setNewBelow((count) => count + added)
      }
    }
    previousLast.current = last
  }, [atBottom, chat.messages, last, scrollToBottom])
  useEffect(() => {
    if (pendingCount > previousPending.current) requestAnimationFrame(() => scrollToBottom(true))
    previousPending.current = pendingCount
  }, [pendingCount, scrollToBottom])

  useLayoutEffect(() => {
    const el = scroller.current
    if (!ready || !atBottom || !el) return
    let height = el.clientHeight
    const observer = new ResizeObserver(() => {
      if (height === el.clientHeight) return
      height = el.clientHeight
      scrollToBottom()
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [atBottom, ready, scrollToBottom])

  // ───────────── القراءة: حين يُرى آخر الرسائل والتبويب ظاهر ─────────────
  useEffect(() => {
    if (!ready || !atBottom || !last) return
    const mark = () => {
      const el = scroller.current
      if (el && document.visibilityState === 'visible' && el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX) {
        chat.markRead(last)
      }
    }
    mark()
    document.addEventListener('visibilitychange', mark)
    return () => document.removeEventListener('visibilitychange', mark)
  }, [atBottom, chat, last, ready])

  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX
    setAtBottom(bottom)
    if (bottom) setNewBelow(0)
    if (el.scrollTop < NEAR_TOP_PX) loadOlder()
  }

  // ───────────── قائمة الرسالة ─────────────
  useLayoutEffect(() => {
    const trigger = menuTrigger.current
    const panel = menu.current
    if (!menuFor || !trigger || !panel) return

    const viewport = window.visualViewport
    const margin = 8
    const gap = 4
    const place = () => {
      const anchor = trigger.getBoundingClientRect()
      const viewportTop = viewport?.offsetTop ?? 0
      const viewportLeft = viewport?.offsetLeft ?? 0
      const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight)
      const viewportRight = viewportLeft + (viewport?.width ?? window.innerWidth)
      const history = scroller.current?.getBoundingClientRect()
      if (history && (anchor.bottom <= Math.max(viewportTop, history.top) || anchor.top >= Math.min(viewportBottom, history.bottom))) {
        setMenuFor(null)
        return
      }
      const below = viewportBottom - anchor.bottom - gap - margin
      const above = anchor.top - viewportTop - gap - margin
      const openAbove = below < panel.scrollHeight + 2 && above > below
      panel.style.maxHeight = `${Math.max(0, openAbove ? above : below)}px`
      const alignRight = getComputedStyle(trigger).direction === 'rtl'
      const preferredLeft = alignRight ? anchor.right - panel.offsetWidth : anchor.left
      panel.style.left = `${Math.max(viewportLeft + margin, Math.min(preferredLeft, viewportRight - margin - panel.offsetWidth))}px`
      panel.style.top = `${openAbove ? anchor.top - gap - panel.offsetHeight : anchor.bottom + gap}px`
    }
    const outside = (event: PointerEvent) => {
      const path = event.composedPath()
      if (!path.includes(panel) && !path.includes(trigger)) setMenuFor(null)
    }
    const close = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setMenuFor(null)
      trigger.focus({ preventScroll: true })
    }

    panel.showPopover()
    place()
    panel.querySelector('button')?.focus({ preventScroll: true })
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', close)
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    viewport?.addEventListener('resize', place)
    viewport?.addEventListener('scroll', place)
    return () => {
      panel.hidePopover()
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', close)
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
      viewport?.removeEventListener('resize', place)
      viewport?.removeEventListener('scroll', place)
    }
  }, [menuFor])

  const actionsFor = (message: ChatMessage): ChatAction[] => {
    const list: ChatAction[] = []
    if (message.state === 'VISIBLE') {
      if (!lockedReason) {
        list.push({
          key: 'reply',
          label: 'رد',
          icon: <CornerUpRight size={15} aria-hidden />,
          onSelect: () => {
            setReplyTo(message)
            input.current?.focus()
          },
        })
      }
      list.push({
        key: 'copy',
        label: copied === message.id ? 'نُسخ النص' : 'نسخ النص',
        icon: <Copy size={15} aria-hidden />,
        onSelect: async () => {
          if (await copyText(message.body)) {
            setCopied(message.id)
            window.setTimeout(() => setCopied(null), 1800)
          }
        },
      })
    }
    if (messageActions) list.push(...messageActions(message))
    if (canDeleteOwn && message.mine && message.state !== 'DELETED') {
      list.push({
        key: 'delete',
        label: 'حذف رسالتي',
        icon: <Trash2 size={15} aria-hidden />,
        danger: true,
        onSelect: async () => {
          setBusyId(message.id)
          setActionError(null)
          try {
            await chat.removeOwn(message.id)
          } catch {
            setActionError('تعذّر حذف الرسالة — أعد المحاولة')
          } finally {
            setBusyId(null)
          }
        },
      })
    }
    return list
  }

  // ───────────── الإرسال ─────────────
  const submit = () => {
    const text = draft.trim()
    if (!text || overLimit || lockedReason) return
    chat.send(text, { replyTo, asOfficial: allowOfficial && asOfficial })
    setDraft('')
    setReplyTo(null)
    if (input.current) input.current.style.height = ''
    input.current?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter يرسل على الحاسوب، وعلى الجوال يبقى سطراً جديداً (زر الإرسال للإرسال).
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    if (window.matchMedia('(pointer: coarse)').matches) return
    event.preventDefault()
    submit()
  }

  const grow = (el: HTMLTextAreaElement) => {
    const previousHeight = el.offsetHeight
    el.style.height = ''
    el.style.height = `${Math.min(el.scrollHeight, 148)}px`
    if (el.offsetHeight > previousHeight) requestAnimationFrame(() => revealComposerEnd(el))
  }

  return (
    <section className="amb-chat" aria-label={heading}>
      <header className="amb-chat__head">
        <span className="amb-chat__lead">{leading}</span>
        <div className="amb-chat__title">
          <h2>{heading}</h2>
          {subheading ? <p>{subheading}</p> : null}
        </div>
        {ready ? (
          <span
            className={`amb-chat__conn amb-chat__conn--${chat.connection}`}
            role="status"
            title={
              chat.connection === 'live'
                ? 'الرسائل تصل لحظياً'
                : 'الاتصال اللحظي منقطع — تُحدَّث الرسائل تلقائياً كل ثوانٍ'
            }
          >
            {chat.connection === 'live' ? (
              <Wifi size={14} aria-hidden />
            ) : (
              <WifiOff size={14} aria-hidden />
            )}
            <span>{chat.connection === 'live' ? 'متصل' : 'يعيد الاتصال…'}</span>
          </span>
        ) : null}
        {headerActions ? <div className="amb-chat__head-actions">{headerActions}</div> : null}
      </header>

      {ready && pinned.length ? (
        <details className="amb-chat__pinned">
          <summary>
            <Pin size={14} aria-hidden />
            <span>
              {pinned.length === 1 ? 'رسالة مثبّتة' : `${pinned.length.toLocaleString('ar-SA')} رسائل مثبّتة`}
            </span>
            <em>{pinned[0]!.body.replace(/\s+/g, ' ').slice(0, 80)}</em>
            <ChevronDown size={16} aria-hidden />
          </summary>
          <ul>
            {pinned.map((message) => (
              <li key={message.id}>
                <strong>{message.sender.name}</strong>
                <MessageText text={message.body} />
                <small>{fullTimestamp(message.createdAt)}</small>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <div className="amb-chat__body">
        {chat.status === 'loading' ? (
          <div className="amb-chat__state" role="status" aria-busy="true">
            <span className="amb-chat__spinner" aria-hidden />
            <p>جارٍ تحميل المحادثة…</p>
          </div>
        ) : null}

        {chat.status === 'error' ? (
          <div className="amb-chat__state" role="alert">
            <AlertCircle size={28} aria-hidden />
            <strong>{chat.error ?? 'تعذّر تحميل المحادثة'}</strong>
            <button type="button" className="amb-chat__ghost" onClick={chat.reload}>
              <RotateCcw size={15} aria-hidden /> أعد المحاولة
            </button>
          </div>
        ) : null}

        {ready ? (
          <div
            className="amb-chat__scroll"
            ref={scroller}
            onScroll={onScroll}
            role="log"
            aria-live="polite"
            aria-relevant="additions"
            aria-label={`رسائل ${heading}`}
            tabIndex={0}
          >
            {chat.hasOlder ? (
              <div className="amb-chat__older">
                <button type="button" className="amb-chat__ghost" disabled={chat.loadingOlder} onClick={loadOlder}>
                  {chat.loadingOlder ? 'جارٍ التحميل…' : 'عرض رسائل أقدم'}
                </button>
              </div>
            ) : chat.messages.length ? (
              <p className="amb-chat__start">بداية المحادثة</p>
            ) : null}

            {!chat.messages.length && !chat.pending.length ? (
              <div className="amb-chat__empty">
                <span aria-hidden>{leading}</span>
                <strong>{emptyTitle}</strong>
                <p>{emptyHint}</p>
              </div>
            ) : null}

            {rows.map(({ message, newDay, head, tail }) => {
              const actions = actionsFor(message)
              const open = menuFor === message.id
              return (
                <div key={message.id} className="amb-chat__item">
                  {newDay ? (
                    <div className="amb-chat__day" role="separator">
                      <span>{dayLabel(message.createdAt)}</span>
                    </div>
                  ) : null}
                  {divider === message.seq ? (
                    <div className="amb-chat__unread" data-unread-divider role="separator">
                      <span>رسائل جديدة</span>
                    </div>
                  ) : null}
                  <article
                    className={[
                      'amb-chat__row',
                      message.mine ? 'is-mine' : 'is-theirs',
                      message.official ? 'is-official' : '',
                      message.state !== 'VISIBLE' ? 'is-muted' : '',
                      head ? 'is-head' : '',
                      busyId === message.id ? 'is-busy' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    data-seq={message.seq}
                    aria-label={`${message.mine ? 'أنت' : message.sender.name}، ${fullTimestamp(message.createdAt)}`}
                  >
                    {!message.mine ? (
                      <span className="amb-chat__avatar">{head ? <SenderAvatar message={message} /> : null}</span>
                    ) : null}
                    <div className="amb-chat__stack">
                      {head && !message.mine ? (
                        <span className="amb-chat__name">
                          {message.sender.name}
                          {message.official ? (
                            <span className="amb-chat__tag amb-chat__tag--official">إعلان رسمي</span>
                          ) : message.sender.kind === 'ADMIN' ? (
                            <span className="amb-chat__tag">الإدارة</span>
                          ) : null}
                        </span>
                      ) : null}
                      {head && message.mine && message.official ? (
                        <span className="amb-chat__name amb-chat__name--mine">
                          <span className="amb-chat__tag amb-chat__tag--official">أُرسلت باسم إترا | ETRA</span>
                        </span>
                      ) : null}
                      <div className="amb-chat__bubble-row">
                        <div className="amb-chat__bubble">
                          {message.pinned ? (
                            <span className="amb-chat__pin">
                              <Pin size={12} aria-hidden /> مثبّتة
                            </span>
                          ) : null}
                          {message.replyTo && message.state === 'VISIBLE' ? (
                            <blockquote className="amb-chat__quote">
                              <strong>{message.replyTo.senderName}</strong>
                              <span>{message.replyTo.excerpt}</span>
                            </blockquote>
                          ) : null}
                          {message.state === 'VISIBLE' ? (
                            <MessageText text={message.body} />
                          ) : (
                            <p className="amb-chat__text amb-chat__text--gone">
                              <EyeOff size={14} aria-hidden /> {message.body}
                            </p>
                          )}
                          {message.state === 'HIDDEN' && message.hiddenReason ? (
                            <small className="amb-chat__reason">سبب الإخفاء: {message.hiddenReason}</small>
                          ) : null}
                          {message.sender.actualName ? (
                            <small className="amb-chat__reason">كتبها: {message.sender.actualName}</small>
                          ) : null}
                        </div>
                        {actions.length ? (
                          <div className="amb-chat__menu">
                            <button
                              ref={open ? menuTrigger : undefined}
                              type="button"
                              className="amb-chat__more"
                              aria-label="خيارات الرسالة"
                              aria-haspopup="menu"
                              aria-expanded={open}
                              onClick={() => setMenuFor(open ? null : message.id)}
                            >
                              <MoreVertical size={16} aria-hidden />
                            </button>
                            {open ? (
                              <div
                                ref={menu}
                                className="amb-chat__popover"
                                popover="manual"
                                role="menu"
                                aria-label="خيارات الرسالة"
                                onKeyDown={(event) => {
                                  if (event.key === 'Tab') {
                                    menuTrigger.current?.focus({ preventScroll: true })
                                    setMenuFor(null)
                                    return
                                  }
                                  const items = Array.from(event.currentTarget.querySelectorAll('button'))
                                  const current = items.indexOf(event.target as HTMLButtonElement)
                                  const next = {
                                    ArrowDown: (current + 1) % items.length,
                                    ArrowUp: (current - 1 + items.length) % items.length,
                                    Home: 0,
                                    End: items.length - 1,
                                  }[event.key]
                                  if (next === undefined) return
                                  event.preventDefault()
                                  items[next]?.focus()
                                }}
                              >
                                {actions.map((action) => (
                                  <button
                                    key={action.key}
                                    type="button"
                                    role="menuitem"
                                    className={action.danger ? 'is-danger' : undefined}
                                    onClick={() => {
                                      menuTrigger.current?.focus({ preventScroll: true })
                                      setMenuFor(null)
                                      action.onSelect()
                                    }}
                                  >
                                    {action.icon}
                                    {action.label}
                                  </button>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                      {tail ? (
                        <time className="amb-chat__time" dateTime={message.createdAt} title={fullTimestamp(message.createdAt)}>
                          {timeLabel(message.createdAt)}
                          {message.mine ? (
                            <span className="amb-chat__sent" title="حُفظت وأُرسلت">
                              <Check size={13} aria-hidden />
                              <span className="amb-chat__sr">أُرسلت</span>
                            </span>
                          ) : null}
                        </time>
                      ) : null}
                    </div>
                  </article>
                </div>
              )
            })}

            {chat.pending.map((item) => (
              <PendingBubble
                key={item.clientMessageId}
                item={item}
                onRetry={() => chat.retry(item.clientMessageId)}
                onDiscard={() => chat.discard(item.clientMessageId)}
              />
            ))}
          </div>
        ) : null}

        {ready && newBelow > 0 && !atBottom ? (
          <button
            type="button"
            className="amb-chat__jump"
            onClick={() => {
              setNewBelow(0)
              scrollToBottom(true)
            }}
          >
            <ArrowDown size={16} aria-hidden />
            {newBelow === 1 ? 'رسالة جديدة' : `${badgeCount(newBelow)} رسائل جديدة`}
          </button>
        ) : null}
        {ready && newBelow === 0 && !atBottom && chat.messages.length > 6 ? (
          <button
            type="button"
            className="amb-chat__jump amb-chat__jump--icon"
            aria-label="الانتقال إلى أحدث الرسائل"
            onClick={() => scrollToBottom(true)}
          >
            <ArrowDown size={18} aria-hidden />
          </button>
        ) : null}
      </div>

      {ready ? (
        <footer className="amb-chat__foot">
          {actionError ? (
            <p className="amb-chat__error" role="alert">
              {actionError}
            </p>
          ) : null}
          {notice}
          {lockedReason ? (
            <p className="amb-chat__locked" role="status">
              {lockedReason}
            </p>
          ) : (
            <form
              className="amb-chat__composer"
              onSubmit={(event) => {
                event.preventDefault()
                submit()
              }}
            >
              {replyTo ? (
                <div className="amb-chat__replying">
                  <CornerUpRight size={15} aria-hidden />
                  <div>
                    <strong>رد على {replyTo.mine ? 'رسالتك' : replyTo.sender.name}</strong>
                    <span>{replyTo.body.replace(/\s+/g, ' ').slice(0, 90)}</span>
                  </div>
                  <button type="button" aria-label="إلغاء الرد" onClick={() => setReplyTo(null)}>
                    <X size={16} aria-hidden />
                  </button>
                </div>
              ) : null}
              {allowOfficial ? (
                <div className="amb-chat__identity" role="radiogroup" aria-label="هوية المرسل" aria-describedby={identityHelpId}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={!asOfficial}
                    className={!asOfficial ? 'is-on' : undefined}
                    onClick={() => setAsOfficial(false)}
                  >
                    <ShieldCheck size={14} aria-hidden /> بحسابي
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={asOfficial}
                    className={asOfficial ? 'is-on' : undefined}
                    onClick={() => setAsOfficial(true)}
                  >
                    <Megaphone size={14} aria-hidden /> باسم إترا | ETRA
                  </button>
                  <p id={identityHelpId} className="amb-chat__identity-help">
                    {asOfficial
                      ? 'يرى السفراء اسم إترا، ويُحفظ اسمك في سجل الإشراف.'
                      : 'يرى السفراء اسمك وصفة الإدارة.'}
                  </p>
                </div>
              ) : null}
              <div className="amb-chat__entry">
                <label className="amb-chat__sr" htmlFor={inputId}>
                  {placeholder}
                </label>
                <textarea
                  id={inputId}
                  ref={input}
                  rows={1}
                  dir="auto"
                  value={draft}
                  placeholder={placeholder}
                  aria-invalid={overLimit}
                  onChange={(event) => {
                    setDraft(event.target.value)
                    grow(event.target)
                  }}
                  onKeyDown={onKeyDown}
                />
                <button
                  type="submit"
                  className="amb-chat__send"
                  disabled={!draft.trim() || overLimit}
                  aria-label="إرسال"
                >
                  <SendHorizontal size={18} aria-hidden />
                </button>
              </div>
              {length > MESSAGE_MAX_LENGTH - 200 ? (
                <small className={`amb-chat__counter ${overLimit ? 'is-over' : ''}`.trim()} role="status">
                  {length.toLocaleString('ar-SA')} / {MESSAGE_MAX_LENGTH.toLocaleString('ar-SA')}
                </small>
              ) : null}
            </form>
          )}
        </footer>
      ) : null}
    </section>
  )
}

function PendingBubble({
  item,
  onRetry,
  onDiscard,
}: {
  item: PendingMessage
  onRetry: () => void
  onDiscard: () => void
}) {
  const failed = item.state === 'failed'
  return (
    <article
      className={`amb-chat__row is-mine is-head is-pending ${failed ? 'is-failed' : ''}`.trim()}
      aria-label={failed ? 'رسالة لم تُرسل' : 'رسالة قيد الإرسال'}
    >
      <div className="amb-chat__stack">
        <div className="amb-chat__bubble-row">
          <div className="amb-chat__bubble">
            {item.replyTo ? (
              <blockquote className="amb-chat__quote">
                <strong>{item.replyTo.senderName}</strong>
                <span>{item.replyTo.excerpt}</span>
              </blockquote>
            ) : null}
            <MessageText text={item.body} />
          </div>
        </div>
        {failed ? (
          <div className="amb-chat__failed" role="alert">
            <AlertCircle size={14} aria-hidden />
            <span>{item.error ?? 'لم تُرسل'}</span>
            <button type="button" onClick={onRetry}>
              <RotateCcw size={13} aria-hidden /> أعد الإرسال
            </button>
            <button type="button" onClick={onDiscard} aria-label="حذف الرسالة غير المرسلة">
              <Trash2 size={13} aria-hidden /> حذف
            </button>
          </div>
        ) : (
          <span className="amb-chat__time" role="status">
            <Clock size={12} aria-hidden /> جارٍ الإرسال…
          </span>
        )}
      </div>
    </article>
  )
}
