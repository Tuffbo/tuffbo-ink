/** Shows the warnings of Night Watch, also when no page of Tuffbo is open. */
self.addEventListener('push', (event) => {
  let notice = {}
  try {
    notice = event.data.json()
  } catch {
    // A browser may wake us without a text. It still wants to see a notification.
  }
  event.waitUntil(
    self.registration.showNotification('Tuffbo Night Watch', {
      body: notice.text || 'Something changed in your wallet. Open Night Watch to see it.',
      icon: '/icon-192.png',
      data: { path: notice.path },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const page = new URL(String(event.notification.data?.path ?? '/night-watch'), self.location.origin)
  const path = page.origin === self.location.origin ? page.pathname : '/night-watch'
  event.waitUntil(self.clients.openWindow(path))
})
