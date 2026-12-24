self.addEventListener('install',()=>self.skipWaiting())
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('fetch',e=>{if(e.request.mode==='navigate')e.respondWith(fetch(e.request,{cache:'no-cache'}).catch(()=>new Response('<meta charset="utf-8">오프라인입니다. 네트워크에 연결한 후 다시 열어 주세요.',{headers:{'Content-Type':'text/html'}})))})
