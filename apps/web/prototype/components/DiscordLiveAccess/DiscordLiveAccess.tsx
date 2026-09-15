import { MessagesSquare, Radio } from 'lucide-react'
import type { DiscordLive } from '../../lib/useDiscordLive'
import './DiscordLiveAccess.css'

/**
 * بطاقة «مجتمع المعسكر والبث المباشر» في صفحة المعسكر — تظهر للمعسكر
 * المفعّل عليه Discord وحده. زرّ واحد بحالتين: «ربط Discord» لمن لم يربط،
 * و«دخول البث المباشر» لمن ربط. لا معرّف ولا رابط Discord في الواجهة.
 */
export function DiscordLiveAccess({ discord }: { discord: DiscordLive }) {
  if (!discord.enabled) return null

  const { available, connected, busy, notice } = discord
  return (
    <section className="discord-live" aria-labelledby="discord-live-title">
      <span className="discord-live__icon" aria-hidden="true">
        {connected ? <Radio size={22} strokeWidth={2} /> : <MessagesSquare size={22} strokeWidth={2} />}
      </span>
      <div className="discord-live__copy">
        <h2 id="discord-live-title">مجتمع المعسكر والبث المباشر</h2>
        <p>
          {!available
            ? 'الدخول عبر Discord غير متاح مؤقتاً — أعد المحاولة لاحقاً.'
            : connected
              ? 'حسابك في Discord مربوط. ادخل قناة البث المباشر وتابع مجتمع المعسكر.'
              : 'اربط حساب Discord للوصول إلى مجتمع المعسكر والبث المباشر.'}
        </p>
        {notice ? (
          <p className={`discord-live__notice is-${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
            {notice.text}
          </p>
        ) : null}
      </div>
      <div className="discord-live__action">
        <button
          type="button"
          className={`etra-btn etra-btn--md ${connected ? 'etra-btn--primary' : 'etra-btn--discord'}`}
          disabled={!available || busy}
          aria-busy={busy}
          onClick={() => void discord.enter()}
        >
          {busy ? 'جارٍ التجهيز…' : connected ? 'دخول البث المباشر' : 'ربط Discord'}
        </button>
      </div>
    </section>
  )
}
