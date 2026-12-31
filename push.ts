import { buildPushPayload } from "@block65/webcrypto-web-push";
import { check, scope, type DB, type Row } from "./src/core.ts";

export async function pushKey(u: Row) {
  if (!u.vapid) {
    const pair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"],
    ) as CryptoKeyPair;
    const bytes = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
    u.vapid = {
      publicKey: btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/, ""),
      privateKey: (await crypto.subtle.exportKey("jwk", pair.privateKey)).d,
    };
  }
  return u.vapid.publicKey;
}

export function subscribe(u: Row, x: Row) {
  const { endpoint, keys } = x;
  check(typeof endpoint === "string" && endpoint.length < 2048);
  const url = new URL(endpoint);
  check(url.protocol === "https:" && !url.username && !url.password && !url.port &&
    /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/.test(url.hostname),
    "지원하지 않는 푸시 서비스입니다.");
  const others = (u.devices || []).filter((s: Row) => s.endpoint !== endpoint);
  if (!x.remove) {
    check(u.vapid && typeof keys?.auth === "string" && typeof keys.p256dh === "string" &&
      /^[\w-]{22}$/.test(keys.auth) && /^[\w-]{87}$/.test(keys.p256dh));
    check(others.length < 10, "등록된 알림 기기가 너무 많습니다.");
    others.push({endpoint, keys:{auth:keys.auth,p256dh:keys.p256dh}, expirationTime:null});
  }
  u.devices = others;
}

export function deliveries(d: DB, before: Set<string>, message?: Row) {
  const recipients = new Set(d.alerts.filter(a => !a.read && !before.has(a.id)).map(a => a.to));
  if (message) for (const id of message.to) if (id !== message.author) recipients.add(id);
  return d.users.flatMap(u => {
    if (!u.active || u.owner || !u.devices?.length || !recipients.has(u.id)) return [];
    const {alerts,spaces,posts,user} = scope(d,u.id);
    const unread = alerts.filter(a => !a.read);
    const freshChat = message && message.author !== u.id && message.to.includes(u.id) &&
      spaces.some(s => s.private ? !message.space && s.owner===u.id : s.id===message.space);
    if (!freshChat && !unread.some(a => !before.has(a.id))) return [];
    let count = unread.length;
    for (const s of spaces) {
      const owner = d.users.find(person => person.id === s.owner);
      for (const m of owner?.chat || [])
        if (m.space === (s.private ? undefined : s.id) && m.to.includes(u.id) && !m.read.includes(u.id)) count++;
    }
    const alert = freshChat ? undefined : unread.find(a => !before.has(a.id));
    const post = posts.find(p => p.id === alert?.post);
    const comment = post?.comments?.find(c => c.id === alert?.source);
    const room = spaces.find(s => freshChat ? (s.private ? !message.space : s.id === message.space) : s.id === (post?.space || alert?.space));
    const clean = v => String(v || "").replace(/[\s\u202a-\u202e\u2066-\u2069]+/g," ").trim().slice(0,70);
    const name = clean(room?.name);
    const label = room?.private ? "개인공간" : name.endsWith("공동공간") ? name : name + " 공동공간";
    const kind = freshChat ? "chat" : post ? "board" : "invite";
    const text = freshChat ? label + (message.mentions?.includes(u.id) ? " 단톡방에서 나를 멘션했습니다." : " 단톡방에 새 메시지가 도착했습니다.")
      : !post ? label + "에 초대되었습니다."
      : alert?.type === "멘션" ? label + "에서 나를 멘션했습니다."
      : label + "에 " + (comment ? (comment.parent ? "새 답글" : "새 댓글") : alert?.type === "최종 결론" ? "최종 결론" : post.notice ? "새 공지글" : "새 게시글") + "이 등록되었습니다.";
    const detail = u.pushPreview === true ? [clean(user(freshChat ? message.author : alert?.from)?.name), clean(post?.title)].filter(Boolean).join(" · ") : "";
    const payload = {count,space:room?.id,kind,post:post?.id,comment:comment?.id,text,detail};
    return u.devices.map(device => ({device, count, payload, vapid:u.vapid, owner:u.id}));
  });
}

export async function deliver(job: Row) {
  const payload = await buildPushPayload(
    { data: JSON.stringify(job.payload), options:{ttl:600,urgency:"high"} },
    job.device, {...job.vapid, subject:"https://hgh-dev.github.io/ai-agora/"},
  );
  const response = await fetch(job.device.endpoint, {...payload, redirect:"error"});
  return response.status;
}
