self.addEventListener('install',()=>self.skipWaiting())
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('fetch',e=>{if(e.request.mode==='navigate')e.respondWith(fetch(e.request,{cache:'no-cache'}).catch(()=>new Response('<meta charset="utf-8">오프라인입니다. 네트워크에 연결한 후 다시 열어 주세요.',{headers:{'Content-Type':'text/html'}})))})

self.addEventListener("push", event => {
  event.waitUntil((async () => {
    const {count,space,kind,post,comment,text,detail} = event.data?.json() || {};
    const valid = id => typeof id === "string" && /^[\w-]+$/.test(id);
    const path = kind === "chat" && valid(space) ? "push/chat/"+space :
      valid(post) ? post+(valid(comment)?"/"+comment:"") : "push/inbox";
    if (!Number.isSafeInteger(count) || count < 1) return;
    const tasks = [self.registration.showNotification("AI Agora", {
      data: {path},
      body: text ? [text,detail].filter(Boolean).join("\n") : "읽지 않은 알림이 " + count + "개 있습니다.",
      icon: new URL("192.png", self.registration.scope).href,
      badge: new URL("notification.png", self.registration.scope).href,
      tag: valid(space) ? "agora-unread:"+space+":"+kind : "agora-unread",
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
    const path = event.notification.data?.path || "push/inbox";
    if (win) {
      await win.focus();
      win.postMessage({type:"agora-open",path});
    } else await self.clients.openWindow(self.registration.scope+"#"+path);
  })());
});
