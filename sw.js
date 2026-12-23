// Shows a notification from the car and opens its alert in the app.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let alert = {};
  try {
    alert = event.data.json();
  } catch { /* the iPhone needs a notification for every push, also for one that cannot be read */ }
  event.waitUntil(self.registration.showNotification(alert.title || 'Seal U', {
    body: alert.body || '',
    tag: alert.tag || alert.category || 'seal-u',
    icon: 'icons/icon-192.png',
    data: { url: typeof alert.url === 'string' ? alert.url : '' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url ?? '';
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (open) {
      open.postMessage({ alert: url });
      return open.focus();
    }
    return self.clients.openWindow(`./${url && `?alert=${encodeURIComponent(url)}`}`);
  })());
});
