import { useCallback, useEffect, useRef, useState } from 'react'
import { SOCKET_EVENTS } from '@etra/constants'
import { createAuthenticatedSocket } from '../../lib/socket'
import {
  BackendError,
  backendDelete,
  backendErrorMessage,
  backendGet,
  backendPost,
} from './backendClient'
import { readBackendAccessToken } from './cartStorage'
import {
  AMBASSADOR_CHAT_READ,
  dropConfirmed,
  lastSeq,
  mergeMessages,
  newClientMessageId,
  type ChatMessage,
  type PendingMessage,
} from './ambassadorChat'

export type ChatAmbassador = {
  userId: string
  fullName: string
  avatarUrl: string | null
  email: string
  code: string | null
  membership: 'ACTIVE' | 'SUSPENDED' | 'NONE'
}

/** ما يرافق صفحة الرسائل من حالة المحادثة — يختلف قليلاً بين المجموعة والخاص. */
export type ChatMeta = {
  title?: string
  rules?: string[]
  pinned?: ChatMessage[]
  unread?: number
  canSend?: boolean
  mutedUntil?: string | null
  muteReason?: string | null
  openReports?: number
  needsReply?: boolean
  resolvedAt?: string | null
  ambassador?: ChatAmbassador | null
  threadId?: string
}

type PageResponse = ChatMeta & {
  messages: ChatMessage[]
  hasMore: boolean
  lastSeq: number
  lastReadSeq: number
}

type Envelope = { scope: 'group' | 'direct'; threadId?: string; message: ChatMessage }

export type ChatConnection = 'connecting' | 'live' | 'reconnecting'

export type AmbassadorChat = ReturnType<typeof useAmbassadorChat>

/** فاصل المزامنة الاحتياطية: سريع والمقبس مقطوع، وبطيء للتأكّد وهو متصل. */
const POLL_OFFLINE_MS = 8_000
const POLL_LIVE_MS = 45_000

/**
 * محادثة سفراء واحدة (مجموعة أو خاص): تحميل، ترحيل للأقدم، بثّ لحظي، إرسال
 * متفائل قابل للإعادة، واستعادة ما فات بعد انقطاع.
 *
 * ### لماذا مزامنة احتياطية مع المقبس
 * المقبس قد ينقطع بلا إشعار (نوم الجهاز، تبديل الشبكة). فعند كل اتصال جديد،
 * وعند عودة التبويب، وعلى فاصل زمني: يُطلب «ما بعد آخر تسلسل عندي». الدمج
 * بالمعرّف، فما وصل بالبثّ وبالمزامنة معاً لا يتكرّر.
 */
export function useAmbassadorChat(options: {
  /** مثل `/ambassadors/chat/group` — `null` يوقف المحادثة. */
  basePath: string | null
  scope: 'group' | 'direct'
  /** صندوق الإدارة: أحداث هذه المحادثة وحدها. */
  threadId?: string
}) {
  const { basePath, scope, threadId } = options
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [errorStatus, setErrorStatus] = useState<number | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [pending, setPending] = useState<PendingMessage[]>([])
  const [meta, setMeta] = useState<ChatMeta>({})
  const [hasOlder, setHasOlder] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [lastReadSeq, setLastReadSeq] = useState(0)
  /** مؤشّر القراءة لحظة فتح المحادثة — موضع فاصل «رسائل جديدة» يثبت عليه. */
  const [openedReadSeq, setOpenedReadSeq] = useState(0)
  const [connection, setConnection] = useState<ChatConnection>('connecting')
  const [reloadKey, setReloadKey] = useState(0)

  const messagesRef = useRef<ChatMessage[]>([])
  const pendingRef = useRef<PendingMessage[]>([])
  pendingRef.current = pending
  const readRef = useRef(0)
  const pendingRead = useRef(0)
  const syncedThrough = useRef(0)
  const syncing = useRef(false)
  const alive = useRef(true)
  messagesRef.current = messages

  const accept = useCallback((incoming: ChatMessage[]) => {
    if (!incoming.length) return
    setMessages((current) => mergeMessages(current, incoming))
    setPending((current) => dropConfirmed(current, incoming))
  }, [])

  const applyMeta = useCallback((page: PageResponse) => {
    const { messages: _messages, hasMore: _hasMore, lastSeq: _lastSeq, lastReadSeq: read, ...rest } = page
    void _messages
    void _hasMore
    void _lastSeq
    setMeta(rest)
    if (read > readRef.current) {
      readRef.current = read
      setLastReadSeq(read)
    }
  }, [])

  const fail = useCallback((cause: unknown, fallback: string) => {
    setStatus('error')
    setError(backendErrorMessage(cause, fallback))
    setErrorStatus(cause instanceof BackendError ? cause.status : null)
  }, [])

  // ───────────── التحميل الأول ─────────────
  useEffect(() => {
    alive.current = true
    setMessages([])
    setPending([])
    setMeta({})
    setHasOlder(false)
    setError(null)
    setErrorStatus(null)
    readRef.current = 0
    pendingRead.current = 0
    syncedThrough.current = 0
    setLastReadSeq(0)
    setOpenedReadSeq(0)
    if (!basePath) {
      setStatus('ready')
      return () => {
        alive.current = false
      }
    }
    setStatus('loading')
    let cancelled = false
    backendGet<PageResponse>(`${basePath}/messages`)
      .then(async (latest) => {
        if (cancelled) return
        let page = latest
        const firstLoadedSeq = latest.messages[0]?.seq ?? 0
        if (latest.hasMore && latest.lastReadSeq > 0 && firstLoadedSeq > latest.lastReadSeq + 1) {
          const fromBookmark = await backendGet<PageResponse>(`${basePath}/messages?after=${latest.lastReadSeq}`)
            .catch(() => null)
          if (cancelled) return
          if (fromBookmark?.messages.length) page = fromBookmark
        }
        syncedThrough.current = lastSeq(page.messages)
        setMessages(page.messages)
        setHasOlder(latest.hasMore)
        setOpenedReadSeq(latest.lastReadSeq)
        applyMeta(page)
        setStatus('ready')
      })
      .catch((cause: unknown) => {
        if (!cancelled) fail(cause, 'تعذّر تحميل المحادثة')
      })
    return () => {
      cancelled = true
      alive.current = false
    }
  }, [applyMeta, basePath, fail, reloadKey])

  // ───────────── المزامنة: ما بعد آخر تسلسل ─────────────
  const sync = useCallback(async () => {
    if (!basePath || syncing.current || !alive.current) return
    syncing.current = true
    try {
      for (let guard = 0; guard < 20; guard++) {
        const after = syncedThrough.current
        const page = await backendGet<PageResponse>(`${basePath}/messages?after=${after}`)
        if (!alive.current) return
        syncedThrough.current = Math.max(syncedThrough.current, lastSeq(page.messages))
        accept(page.messages)
        applyMeta(page)
        messagesRef.current = mergeMessages(messagesRef.current, page.messages)
        if (!page.hasMore || !page.messages.length) break
      }
    } catch (cause) {
      // فقدان الصلاحية (إيقاف العضوية) أو إيقاف المحادثات يُغلق الشاشة برسالته؛
      // أعطال الشبكة العابرة تُترك للمحاولة التالية.
      if (cause instanceof BackendError && [401, 403, 404, 503].includes(cause.status)) {
        if (alive.current) fail(cause, 'لم تعد هذه المحادثة متاحة')
      }
    } finally {
      syncing.current = false
    }
  }, [accept, applyMeta, basePath, fail])

  // ───────────── البثّ اللحظي ─────────────
  useEffect(() => {
    if (!basePath || status !== 'ready') return
    const token = readBackendAccessToken()
    if (!token) return
    const { socket, stop } = createAuthenticatedSocket(token)
    const mine = (payload: Envelope) =>
      payload?.scope === scope && (!threadId || payload.threadId === threadId)
    const onMessage = (payload: Envelope) => {
      if (!mine(payload)) return
      accept([payload.message])
      const seq = payload.message.seq
      if (seq === syncedThrough.current + 1) syncedThrough.current = seq
      else if (seq > syncedThrough.current + 1) void sync()
    }
    const onState = () => void sync()
    const onConnect = () => {
      setConnection('live')
      // كل اتصال (الأول وما بعد الانقطاع) يبدأ باستعادة ما فات.
      void sync()
    }
    const onDisconnect = () => setConnection('reconnecting')
    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('connect_error', onDisconnect)
    socket.on(SOCKET_EVENTS.AMBASSADOR_CHAT_MESSAGE, onMessage)
    socket.on(SOCKET_EVENTS.AMBASSADOR_CHAT_UPDATED, onMessage)
    socket.on(SOCKET_EVENTS.AMBASSADOR_CHAT_STATE, onState)
    if (socket.connected) onConnect()
    return () => {
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('connect_error', onDisconnect)
      socket.off(SOCKET_EVENTS.AMBASSADOR_CHAT_MESSAGE, onMessage)
      socket.off(SOCKET_EVENTS.AMBASSADOR_CHAT_UPDATED, onMessage)
      socket.off(SOCKET_EVENTS.AMBASSADOR_CHAT_STATE, onState)
      stop()
    }
  }, [accept, basePath, scope, status, sync, threadId])

  const flushRead = useCallback(() => {
    const seq = pendingRead.current
    if (!basePath || !seq) return
    pendingRead.current = 0
    backendPost<{ unread?: number }>(`${basePath}/read`, { seq })
      .then(({ unread }) => {
        if (!alive.current) return
        if (typeof unread === 'number' && readRef.current === seq) {
          setMeta((current) => ({ ...current, unread }))
        }
        window.dispatchEvent(new Event(AMBASSADOR_CHAT_READ))
      })
      .catch(() => {
        if (alive.current) pendingRead.current = Math.max(pendingRead.current, seq)
      })
  }, [basePath])

  // ───────────── المزامنة الاحتياطية ─────────────
  useEffect(() => {
    if (!basePath || status !== 'ready') return
    const tick = () => {
      if (document.visibilityState !== 'visible') return
      void sync()
      flushRead()
    }
    const timer = window.setInterval(tick, connection === 'live' ? POLL_LIVE_MS : POLL_OFFLINE_MS)
    document.addEventListener('visibilitychange', tick)
    window.addEventListener('online', tick)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
      window.removeEventListener('online', tick)
    }
  }, [basePath, connection, flushRead, status, sync])

  // ───────────── الأقدم ─────────────
  const loadOlder = useCallback(async () => {
    const first = messagesRef.current[0]
    if (!basePath || !first || loadingOlder || !hasOlder) return
    setLoadingOlder(true)
    try {
      const page = await backendGet<PageResponse>(`${basePath}/messages?before=${first.seq}`)
      if (!alive.current) return
      accept(page.messages)
      setHasOlder(page.hasMore)
    } catch {
      // يبقى الزر ظاهراً ليُعاد الضغط.
    } finally {
      if (alive.current) setLoadingOlder(false)
    }
  }, [accept, basePath, hasOlder, loadingOlder])

  // ───────────── الإرسال ─────────────
  const post = useCallback(
    async (item: PendingMessage) => {
      if (!basePath) return
      try {
        const saved = await backendPost<ChatMessage>(`${basePath}/messages`, {
          body: item.body,
          clientMessageId: item.clientMessageId,
          ...(item.replyTo ? { replyToId: item.replyTo.id } : {}),
          ...(item.asOfficial ? { asOfficial: true } : {}),
        })
        if (!alive.current) return
        // تُعتبر مُرسلة بعد أن يؤكّد الخادم حفظها فقط.
        setMessages((current) => mergeMessages(current, [saved]))
        setPending((current) => current.filter((p) => p.clientMessageId !== item.clientMessageId))
        if (saved.seq === syncedThrough.current + 1) syncedThrough.current = saved.seq
        else if (saved.seq > syncedThrough.current + 1) void sync()
        if (saved.seq > readRef.current) {
          readRef.current = saved.seq
          setLastReadSeq(saved.seq)
        }
      } catch (cause) {
        if (!alive.current) return
        setPending((current) =>
          current.map((p) =>
            p.clientMessageId === item.clientMessageId
              ? { ...p, state: 'failed', error: backendErrorMessage(cause, 'تعذّر إرسال الرسالة — تحقق من اتصالك') }
              : p,
          ),
        )
      }
    },
    [basePath, sync],
  )

  const send = useCallback(
    (body: string, extra: { replyTo?: ChatMessage | null; asOfficial?: boolean } = {}) => {
      const text = body.trim()
      if (!text || !basePath) return
      const item: PendingMessage = {
        clientMessageId: newClientMessageId(),
        body: text,
        createdAt: new Date().toISOString(),
        replyTo: extra.replyTo
          ? {
              id: extra.replyTo.id,
              senderName: extra.replyTo.sender.name,
              excerpt: extra.replyTo.body.replace(/\s+/g, ' ').slice(0, 90),
            }
          : null,
        asOfficial: Boolean(extra.asOfficial),
        state: 'sending',
        error: null,
      }
      setPending((current) => [...current, item])
      void post(item)
    },
    [basePath, post],
  )

  /** إعادة المحاولة بالمفتاح نفسه: إن كانت الأولى حُفظت فعلاً تعود هي نفسها. */
  const retry = useCallback(
    (clientMessageId: string) => {
      const item = pendingRef.current.find((p) => p.clientMessageId === clientMessageId)
      if (!item || item.state !== 'failed') return
      const next: PendingMessage = { ...item, state: 'sending', error: null }
      setPending((current) =>
        current.map((p) => (p.clientMessageId === clientMessageId ? next : p)),
      )
      void post(next)
    },
    [post],
  )

  const discard = useCallback((clientMessageId: string) => {
    setPending((current) => current.filter((p) => p.clientMessageId !== clientMessageId))
  }, [])

  // ───────────── القراءة ─────────────
  const markRead = useCallback(
    (seq: number) => {
      if (!basePath || seq <= readRef.current) return
      readRef.current = seq
      setLastReadSeq(seq)
      setMeta((current) => ({ ...current, unread: 0 }))
      pendingRead.current = seq
      flushRead()
    },
    [basePath, flushRead],
  )

  /** حذف رسالتي — للسفير. المسؤول يُخفي بمسار الإشراف. */
  const removeOwn = useCallback(
    async (id: string) => {
      await backendDelete(`/ambassadors/chat/messages/${id}`)
      await sync()
      // التحديث يصل بالبثّ؛ وهذه نسخة فورية إن تأخّر.
      setMessages((current) =>
        current.map((m) =>
          m.id === id ? { ...m, state: 'DELETED', body: 'حُذفت هذه الرسالة', pinned: false } : m,
        ),
      )
    },
    [sync],
  )

  /** يعيد جلب رأس المحادثة (المثبّتات والحالة) بعد إجراء إشرافي. */
  const refresh = useCallback(async () => {
    if (!basePath) return
    try {
      const page = await backendGet<PageResponse>(`${basePath}/messages`)
      if (!alive.current) return
      accept(page.messages)
      applyMeta(page)
    } catch {
      // البثّ اللحظي يحمل التحديث نفسه.
    }
  }, [accept, applyMeta, basePath])

  return {
    status,
    error,
    errorStatus,
    messages,
    pending,
    meta,
    hasOlder,
    loadingOlder,
    lastReadSeq,
    openedReadSeq,
    connection,
    send,
    retry,
    discard,
    loadOlder,
    markRead,
    removeOwn,
    refresh,
    sync,
    reload: () => setReloadKey((key) => key + 1),
  }
}
