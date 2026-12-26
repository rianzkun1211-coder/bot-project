/* Service worker Ruang Laura: menerima web push pesan proaktif. */

self.addEventListener("push", (event) => {
  let data = { title: "Laura", body: "Ada pesan baru dari Laura.", url: "/" };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch {
    // Pakai bawaan di atas
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/laura-icon-192.png",
      badge: "/laura-icon-192.png",
      data: { url: data.url || "/" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/";
  event.waitUntil(
    clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if ("focus" in client) return client.focus();
        }
        return clients.openWindow(url);
      })
  );
});
