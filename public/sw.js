// Pulse's service worker shows the alert's notification where the browser
// doesn't show it itself (specs/alerts.spec.md, "The notification"). The worker
// sends a declarative Web Push, which iOS 18.4 and later shows without running
// this. An older iOS and a desktop browser hand the same JSON here.
//
// It has no fetch handler, so it caches nothing and the page loads as it did.

self.addEventListener('push', (event) => {
  let message;
  try { message = event.data.json(); } catch { return; }
  const n = message && message.notification;
  if (!n || !n.title) return;
  event.waitUntil(self.registration.showNotification(n.title, {
    body: n.body, tag: n.tag, icon: 'icon-192.png', data: { navigate: n.navigate },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const to = event.notification.data && event.notification.data.navigate;
  if (to) event.waitUntil(self.clients.openWindow(to));
});
