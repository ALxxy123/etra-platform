import { useEffect, useRef, type MutableRefObject } from 'react'
import type { PlaybackClock, PlaybackSeek } from './YouTubeVideo/YouTubeVideo'

/** نفس ساعة YouTube والفيديو المباشر؛ فتح الإطار وحده لا يُحتسب مشاهدة. */
export function BunnyVideo({ url, title, clockRef, seekRef }: {
  url: string
  title: string
  clockRef: MutableRefObject<PlaybackClock | null>
  seekRef?: PlaybackSeek
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    const iframe = frame.current
    if (!iframe) return
    const origin = new URL(url).origin
    const clock: PlaybackClock = { paused: true, currentTime: 0 }
    clockRef.current = clock
    // Bunny implements the Player.js protocol. A local listener can be fully
    // removed on navigation; no external script or global player is needed.
    const events = ['ready', 'play', 'pause', 'ended', 'timeupdate', 'error']
    const listener = `etra-${crypto.randomUUID()}`
    const send = (method: string, value: string | number) => iframe.contentWindow?.postMessage(
      JSON.stringify({ context: 'player.js', version: '0.0.11', method, value, listener }), origin,
    )
    const subscribe = () => { for (const event of events) send('addEventListener', event) }
    const receive = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== iframe.contentWindow) return
      let data
      try { data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data } catch { return }
      if (!data || data.context !== 'player.js') return
      if (data.event === 'ready') {
        // Subscribe after readiness too, in case the initial messages arrived
        // before the iframe installed its receiver. Do not resubscribe ready.
        for (const name of events.slice(1)) send('addEventListener', name)
        if (seekRef) seekRef.current = (seconds) => send('setCurrentTime', seconds)
      } else if (data.listener !== listener) return
      if (data.event === 'play') clock.paused = false
      if (['pause', 'ended', 'error'].includes(data.event)) clock.paused = true
      if (data.event === 'timeupdate' && typeof data.value?.seconds === 'number' && Number.isFinite(data.value.seconds)) {
        clock.currentTime = data.value.seconds
      }
    }
    window.addEventListener('message', receive)
    iframe.addEventListener('load', subscribe)
    subscribe()
    return () => {
      window.removeEventListener('message', receive)
      iframe.removeEventListener('load', subscribe)
      for (const event of events) send('removeEventListener', event)
      if (clockRef.current === clock) clockRef.current = null
      if (seekRef) seekRef.current = null
    }
  }, [url, clockRef, seekRef])
  return <iframe ref={frame} className="learn-video-frame" src={url} title={title}
    allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowFullScreen />
}
