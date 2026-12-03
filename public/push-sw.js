// Carnet de Voyage — Web Push Service Worker extension
// Imported automatically by Workbox sw.js via vite-plugin-pwa importScripts.

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { title: 'Carnet de Voyage', body: event.data.text() };
  }

  const title = payload.title || 'Carnet de Voyage';
  const body =
    payload.body || 'Vous avez reçu une nouvelle invitation de voyage.';
  const targetUrl = payload.url || './';
  const tag = payload.tag || 'carnet-de-voyage-invite';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: './pwa-192x192.png',
      badge: './pwa-192x192.png',
      tag,
      renotify: true,
      data: { url: targetUrl },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data && event.notification.data.url) || './';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url.includes('/carnet-de-voyage') && 'focus' in client) {
            if ('navigate' in client && targetUrl) {
              return client.navigate(targetUrl).then(() => client.focus());
            }
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
