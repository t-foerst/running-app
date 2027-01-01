// Wird vom Service Worker der PWA eingebunden. Nachrichten kommen von server/notify.ts.
self.addEventListener('push', (e) => {
  let d = {}
  try { d = e.data.json().data ?? {} } catch { /* leere Nachricht */ }
  e.waitUntil(self.registration.showNotification(d.title || 'Laufchallenge', {
    body: d.body, icon: '/icon-192.png', badge: '/badge.png', data: { path: d.path },
  }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const path = String(e.notification.data?.path ?? '')
  const url = new URL(path.startsWith('#/') ? '/' + path : '/', self.location.origin).href
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (all) => {
    const open = all.find((c) => new URL(c.url).origin === self.location.origin)
    if (!open) return self.clients.openWindow(url)
    await open.focus()
    open.postMessage({ path })
  }))
})
