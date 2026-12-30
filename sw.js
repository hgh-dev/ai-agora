self.addEventListener('install',()=>self.skipWaiting())
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('fetch',e=>{if(e.request.mode==='navigate')e.respondWith(fetch(e.request,{cache:'no-cache'}).catch(()=>new Response('<meta charset="utf-8">오프라인입니다. 네트워크에 연결한 후 다시 열어 주세요.',{headers:{'Content-Type':'text/html'}})))})

self.addEventListener("push", event => {
  event.waitUntil((async () => {
    const count = event.data?.json()?.count;
    if (!Number.isSafeInteger(count) || count < 1) return;
    const tasks = [self.registration.showNotification("AI Agora", {
      body: "읽지 않은 알림이 " + count + "개 있습니다.",
      icon: new URL("192.png", self.registration.scope).href,
      badge: new URL("notification.png", self.registration.scope).href,
      tag: "agora-unread",
      renotify: true,
      silent: false,
      vibrate: [180, 100, 180],
    })];
    if (self.navigator.setAppBadge) tasks.push(self.navigator.setAppBadge(count));
    const windows = await self.clients.matchAll({type:"window"});
    for (const win of windows) win.postMessage("agora-refresh");
    await Promise.allSettled(tasks);
  })());
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type:"window"});
    const win = windows.find(w => w.url.startsWith(self.registration.scope));
    if (win) {
      await win.focus();
      win.postMessage("agora-refresh");
    } else await self.clients.openWindow(self.registration.scope);
  })());
});
