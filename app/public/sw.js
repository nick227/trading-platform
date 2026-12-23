/* CadenceDesk service worker: shows server-sent alert pushes and opens Live on click. Nothing is cached. */
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch { data = { title: event.data ? event.data.text() : 'CadenceDesk alert' } }
  const title = data.title || 'CadenceDesk alert'
  const kind = data.kind || null
  let targetUrl = data.url || '/live'
  try {
    const parsed = new URL(targetUrl, self.location.origin)
    if (parsed.origin === self.location.origin && (kind === 'trigger' || kind === 'stop' || kind === 'goal') && !parsed.searchParams.has('focus')) {
      parsed.searchParams.set('focus', 'trade')
      targetUrl = parsed.href
    }
  } catch { /* keep fallback */ }
  const actionTitle = kind === 'trigger' ? 'Log fill' : (kind === 'stop' || kind === 'goal' ? 'Record exit' : 'Open in Live')
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    tag: data.tag || undefined,
    renotify: Boolean(data.tag),
    icon: '/favicon.png',
    badge: '/favicon.png',
    data: { url: targetUrl, kind },
    actions: [{ action: 'open', title: actionTitle }],
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL(event.notification.data?.url || '/live', self.location.origin)
  // Only ever navigate within this app.
  const href = target.origin === self.location.origin ? target.href : new URL('/live', self.location.origin).href
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const open = tabs.find((c) => new URL(c.url).origin === self.location.origin)
    if (open) {
      await open.focus()
      if ('navigate' in open) return open.navigate(href)
      return undefined
    }
    return self.clients.openWindow(href)
  })())
})
