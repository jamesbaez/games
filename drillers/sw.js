// Service worker: only shows turn alerts (see js/push.js). It caches nothing, so updates arrive as before.
self.addEventListener('push', (e) => {
  const { title, body, code, url } = e.data.json();
  e.waitUntil(self.registration.showNotification(title, { body, icon: 'icon.png', data: { code, url } }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { code, url } = e.notification.data;
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find((c) => c.url.startsWith(self.registration.scope));
    if (!open) return self.clients.openWindow(url);
    open.postMessage({ open: code });
    return open.focus();
  })());
});
