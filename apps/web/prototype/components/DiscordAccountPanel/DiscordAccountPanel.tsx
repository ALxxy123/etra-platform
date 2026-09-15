import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { backendErrorMessage } from '../../lib/backendClient'
import {
  discordApi,
  discordReturnNotice,
  startDiscordConnect,
  withoutDiscordParam,
  type DiscordAccountView,
} from '../../lib/discordIntegration'
import type { DiscordNotice } from '../../lib/useDiscordLive'
import './DiscordAccountPanel.css'

/**
 * حساب Discord في صفحة الملف الشخصي: غير مربوط ← «ربط Discord»، ومربوط ←
 * الاسم والصورة و«متصل» مع إعادة المزامنة وإلغاء الربط.
 *
 * إلغاء الربط يمرّ بتأكيد: الخادم ينزع أدوار المعسكرات من الحساب قبل فصله،
 * فيفقد الطالب رؤية قنوات معسكراته حتى يربط من جديد.
 */
export function DiscordAccountPanel() {
  const location = useLocation()
  const navigate = useNavigate()
  const [view, setView] = useState<DiscordAccountView | null>(null)
  const [busy, setBusy] = useState<'connect' | 'resync' | 'unlink' | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [notice, setNotice] = useState<DiscordNotice | null>(null)
  /** الحساب مربوط لكنه خارج سيرفر إترا: إضافته تحتاج تفويضاً جديداً من الطالب. */
  const [needsReconnect, setNeedsReconnect] = useState(false)
  const handledReturn = useRef(false)

  const load = () =>
    discordApi
      .account()
      .then(setView)
      .catch(() => setView(null))

  useEffect(() => {
    void load()
  }, [])

  useEffect(() => {
    if (handledReturn.current) return
    const returned = discordReturnNotice(location.search)
    if (!returned) return
    handledReturn.current = true
    setNotice(returned.notice)
    setNeedsReconnect(returned.outcome === "reconnect")
    navigate({ search: withoutDiscordParam(location.search), hash: location.hash }, { replace: true })
  }, [location.search, location.hash, navigate])

  if (!view || (!view.available && !view.connected)) return null

  async function connect() {
    setBusy('connect')
    try {
      await startDiscordConnect()
    } catch (error) {
      setNotice({ tone: 'error', text: backendErrorMessage(error, 'تعذّر بدء ربط Discord الآن.') })
      setBusy(null)
    }
  }

  async function resync() {
    setBusy('resync')
    try {
      const result = await discordApi.resync()
      setNeedsReconnect(result.status !== "SYNCED")
      setNotice(
        result.status === 'SYNCED'
          ? { tone: 'success', text: 'تمت مزامنة وصولك إلى مجتمعات معسكراتك.' }
          : { tone: 'info', text: 'حسابك ليس داخل سيرفر إترا الآن — اضغط «إعادة الربط» لننضمّك إليه.' },
      )
    } catch (error) {
      setNotice({ tone: 'error', text: backendErrorMessage(error, 'تعذّرت المزامنة الآن.') })
    } finally {
      setBusy(null)
    }
  }

  async function unlink() {
    setBusy('unlink')
    try {
      await discordApi.unlink()
      setConfirming(false)
      setNeedsReconnect(false)
      setNotice({ tone: 'success', text: 'أُلغي ربط حساب Discord.' })
      await load()
    } catch (error) {
      setNotice({ tone: 'error', text: backendErrorMessage(error, 'تعذّر إلغاء الربط الآن.') })
    } finally {
      setBusy(null)
    }
  }

  const account = view.account
  return (
    <article className="student-panel discord-account" aria-labelledby="discord-account-title">
      <h2 className="student-panel__title" id="discord-account-title">Discord</h2>
      {account ? (
        <div className="discord-account__identity">
          {account.avatarUrl ? (
            <img src={account.avatarUrl} alt="" width={44} height={44} loading="lazy" />
          ) : (
            <span className="discord-account__avatar" aria-hidden="true">
              {account.displayName.slice(0, 1).toUpperCase()}
            </span>
          )}
          <div>
            <strong dir="auto">{account.displayName}</strong>
            <span dir="ltr">@{account.username}</span>
          </div>
          <span className="discord-account__status">متصل</span>
        </div>
      ) : (
        <p className="discord-account__empty">لم يتم ربط حساب Discord</p>
      )}

      {notice ? (
        <p className={`discord-account__notice is-${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
          {notice.text}
        </p>
      ) : null}

      {confirming ? (
        <div className="discord-account__confirm" role="group" aria-label="تأكيد إلغاء الربط">
          <p>ستُزال أدوار معسكراتك من هذا الحساب ولن ترى قنواتها حتى تربط من جديد. متابعة؟</p>
          <div className="discord-account__actions">
            <button type="button" className="etra-btn etra-btn--danger etra-btn--sm" disabled={busy !== null} onClick={() => void unlink()}>
              {busy === 'unlink' ? 'جارٍ الإلغاء…' : 'نعم، ألغِ الربط'}
            </button>
            <button type="button" className="etra-btn etra-btn--ghost etra-btn--sm" disabled={busy !== null} onClick={() => setConfirming(false)}>
              تراجع
            </button>
          </div>
        </div>
      ) : (
        <div className="discord-account__actions">
          {account ? (
            <>
              {needsReconnect ? (
                <button type="button" className="etra-btn etra-btn--discord etra-btn--sm" disabled={busy !== null || !view.available} onClick={() => void connect()}>
                  {busy === 'connect' ? 'جارٍ التحويل…' : 'إعادة الربط'}
                </button>
              ) : null}
              <button type="button" className="etra-btn etra-btn--secondary etra-btn--sm" disabled={busy !== null || !view.available} onClick={() => void resync()}>
                {busy === 'resync' ? 'جارٍ المزامنة…' : 'إعادة المزامنة'}
              </button>
              <button type="button" className="etra-btn etra-btn--ghost etra-btn--sm" disabled={busy !== null} onClick={() => setConfirming(true)}>
                إلغاء الربط
              </button>
            </>
          ) : (
            <button type="button" className="etra-btn etra-btn--discord etra-btn--sm" disabled={busy !== null} onClick={() => void connect()}>
              {busy === 'connect' ? 'جارٍ التحويل…' : 'ربط Discord'}
            </button>
          )}
        </div>
      )}
    </article>
  )
}
