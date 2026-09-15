import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { backendErrorMessage } from './backendClient'
import {
  discordApi,
  discordReturnNotice,
  isDiscordChannelUrl,
  openPendingTab,
  startDiscordConnect,
  withoutDiscordParam,
  type DiscordCourseStatus,
} from './discordIntegration'

export type DiscordNotice = { tone: 'success' | 'error' | 'info'; text: string }

const OPEN_FAILED = 'تعذّر فتح البث الآن. أعد المحاولة بعد قليل.'
const CONNECT_FAILED = 'تعذّر بدء ربط Discord الآن. أعد المحاولة بعد قليل.'

/**
 * حالة Discord لمعسكر واحد وأفعاله — تُقرأ مرّة في صفحة المعسكر وتُمرَّر إلى
 * بطاقة البث وأزرار دخول الجلسات، فلا يتكرّر الطلب لكل زرّ.
 *
 * بعد العودة من Discord بنجاح (`?discord=connected`) يُفتح البث مباشرة في
 * التبويب نفسه: الخادم منح الدور أثناء العودة، والطالب بدأ الربط من زرّ البث.
 */
export function useDiscordLive(courseId: string) {
  const location = useLocation()
  const navigate = useNavigate()
  const [status, setStatus] = useState<DiscordCourseStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<DiscordNotice | null>(null)
  /** الخادم قال «ليس عضواً في السيرفر» — زرّ الربط يعود ولو كان مربوطاً. */
  const [needsReconnect, setNeedsReconnect] = useState(false)
  const handledReturn = useRef(false)

  useEffect(() => {
    let cancelled = false
    discordApi
      .courseStatus(courseId)
      .then((value) => {
        if (!cancelled) setStatus(value)
      })
      .catch(() => {
        if (!cancelled) setStatus(null)
      })
    return () => {
      cancelled = true
    }
  }, [courseId])

  const openLive = useCallback(
    async (options: { sameTab?: boolean } = {}) => {
      // يُفتح التبويب داخل الضغطة نفسها وإلا حجبه المتصفح بعد انتظار الخادم.
      const tab = options.sameTab ? null : openPendingTab()
      setBusy(true)
      try {
        const result = await discordApi.liveAccess(courseId)
        if (result.status === 'READY' && isDiscordChannelUrl(result.url)) {
          setNeedsReconnect(false)
          if (tab) {
            tab.location.href = result.url
            setNotice({ tone: 'success', text: 'فُتحت قناة البث في Discord.' })
          } else {
            setNotice({ tone: 'success', text: 'جارٍ فتح قناة البث في Discord…' })
            window.location.assign(result.url)
          }
          return
        }
        tab?.close()
        if (result.status === 'CONNECT_REQUIRED') {
          setStatus((current) => (current ? { ...current, connected: false } : current))
          setNotice({ tone: 'info', text: 'اربط حساب Discord للوصول إلى مجتمع المعسكر والبث المباشر.' })
        } else if (result.status === 'RECONNECT_REQUIRED') {
          setNeedsReconnect(true)
          setNotice({ tone: 'info', text: 'حسابك ليس داخل سيرفر إترا الآن — أعد ربط Discord لننضمّك إليه.' })
        } else {
          setNotice({ tone: 'error', text: OPEN_FAILED })
        }
      } catch (error) {
        tab?.close()
        setNotice({ tone: 'error', text: backendErrorMessage(error, OPEN_FAILED) })
      } finally {
        setBusy(false)
      }
    },
    [courseId],
  )

  const connect = useCallback(async () => {
    setBusy(true)
    try {
      await startDiscordConnect(courseId)
    } catch (error) {
      setNotice({ tone: 'error', text: backendErrorMessage(error, CONNECT_FAILED) })
      setBusy(false)
    }
  }, [courseId])

  useEffect(() => {
    if (handledReturn.current) return
    const returned = discordReturnNotice(location.search)
    if (!returned) return
    handledReturn.current = true
    setNotice(returned.notice)
    navigate({ search: withoutDiscordParam(location.search), hash: location.hash }, { replace: true })
    if (returned.outcome === 'connected') {
      setStatus((current) => (current ? { ...current, connected: true } : current))
      void openLive({ sameTab: true })
    }
    if (returned.outcome === 'reconnect') setNeedsReconnect(true)
  }, [location.search, location.hash, navigate, openLive])

  const enabled = Boolean(status?.enabled)
  const connected = Boolean(status?.connected) && !needsReconnect
  return {
    enabled,
    available: Boolean(status?.available),
    connected,
    busy,
    notice,
    openLive,
    connect,
    /** زرّ واحد يفعل الصحيح: يربط أولاً إن لزم، وإلا يفتح البث. */
    enter: () => (connected ? openLive() : connect()),
  }
}

export type DiscordLive = ReturnType<typeof useDiscordLive>
