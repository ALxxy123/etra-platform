/* Service worker: navigation fallback and opt-in alerts. No private responses are cached. */
self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || request.mode !== 'navigate' || url.origin !== self.location.origin ||
    url.pathname === '/api' || url.pathname.startsWith('/api/')) return
  event.respondWith(fetch(request).catch(() => new Response(
    '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>إترا — لا يوجد اتصال</title><main><h1>أنت غير متصل بالإنترنت</h1><p>أعد الاتصال بالإنترنت ثم جرّب فتح إترا مرة أخرى.</p><a href="/">حاول مجددًا</a></main></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
  )))
})

/* Only a same-origin path may be opened from a notification tap. */
function safePath(value) {
  if (typeof value !== 'string' || !value) return null
  try {
    const url = new URL(value, self.location.origin)
    return url.origin === self.location.origin ? url.pathname + url.search + url.hash : null
  } catch {
    return null
  }
}

function readPayload(event) {
  try {
    const value = event.data ? event.data.json() : null
    return value && typeof value === 'object' ? value : {}
  } catch {
    return {}
  }
}

self.addEventListener('push', (event) => {
  const payload = readPayload(event)
  const title = typeof payload.title === 'string' && payload.title ? payload.title : 'إشعار جديد من إترا'
  const body = typeof payload.body === 'string' && payload.body ? payload.body : 'افتح إترا للاطلاع على إشعارات حسابك.'
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: '/favicon-etra.png',
    badge: '/favicon-etra-48.png',
    tag: typeof payload.tag === 'string' && payload.tag ? payload.tag : 'etra-account-alert',
    renotify: true,
    lang: 'ar',
    dir: 'rtl',
    data: { url: safePath(payload.url) || '/student/notifications' },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const path = safePath(event.notification.data && event.notification.data.url) || '/student/notifications'
  const destination = new URL(path, self.location.origin).href
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const exact = windows.find((client) => client.url === destination)
    if (exact) return exact.focus()
    // An open Etra window is reused: navigate it rather than stacking new windows.
    const open = windows.find((client) => new URL(client.url).origin === self.location.origin)
    if (open && 'navigate' in open) {
      await open.focus()
      return open.navigate(destination).catch(() => self.clients.openWindow(destination))
    }
    return self.clients.openWindow(destination)
  })())
})
