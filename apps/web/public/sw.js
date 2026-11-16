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

self.addEventListener('push', (event) => {
  event.waitUntil(self.registration.showNotification('إشعار جديد من إترا', {
    body: 'افتح إترا للاطلاع على إشعارات حسابك.',
    icon: '/favicon-etra.png',
    badge: '/icon-maskable-512.png',
    tag: 'etra-account-alert',
    lang: 'ar',
    dir: 'rtl',
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const destination = new URL('/student/notifications', self.location.origin).href
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const current = windows.find((client) => client.url === destination)
    if (current) return current.focus()
    return self.clients.openWindow(destination)
  })())
})
