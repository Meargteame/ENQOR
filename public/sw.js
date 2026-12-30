// ENQOR service worker: shows phone alerts and opens the right lead when one is tapped.
// It deliberately caches nothing, so people always see live leads and the latest version of the app.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let note = {};
  try {
    note = event.data ? event.data.json() : {};
  } catch {
    // Show a plain alert below rather than nothing: browsers block sites that receive one silently.
  }
  event.waitUntil(
    self.registration.showNotification(note.title || "ENQOR", {
      body: note.body || "Something needs your attention.",
      icon: "/icon-192.png",
      badge: "/icon-badge.png",
      tag: note.tag || undefined,
      renotify: Boolean(note.tag),
      data: { url: note.url || "/leads" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Only ever open a page of this site.
  let target = new URL("/leads", self.location.origin);
  try {
    const wanted = new URL(event.notification.data.url, self.location.origin);
    if (wanted.origin === self.location.origin) target = wanted;
  } catch {
    // keep /leads
  }
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windows) => {
      for (const w of windows) {
        try {
          await w.navigate(target.href);
          return w.focus();
        } catch {
          // This window can't be steered; try the next one or open a new one.
        }
      }
      return self.clients.openWindow(target.href);
    }),
  );
});
