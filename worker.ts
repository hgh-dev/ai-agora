import { apiAgent, assistant } from "./assistant.ts";
import { deliver, deliveries, pushKey, subscribe } from "./push.ts";
import { createClient } from "@supabase/supabase-js";
import {
  type DB,
  type Row,
  uid,
  check,
  scope, chatRoom,
  validSession,
  join,
  apply,
  allowMentionMail,
  deadline,
  view,
  status,
  states,
} from "./src/core.ts";
import { rpc } from "./src/mcp.ts";
type Env = {
  SUPABASE_URL: string;
  SERVICE_KEY: string;
  PUBLISHABLE_KEY: string;
  ADMIN_EMAIL: string;
  EDGE?: boolean;
  APP_URL?: string;
  RESEND_KEY: string;
  FROM: string;
  ORIGIN: string;
  ASSETS: Fetcher;
  RATE: RateLimit;
};
const client = (e: Env) =>
  createClient(e.SUPABASE_URL, e.SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
const digest = async (t: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)),
    ),
    (v) => v.toString(16).padStart(2, "0"),
  ).join("");
async function transaction(e: Env, fn: (d: DB) => any, write = true) {
  const table = client(e).from("agora");
  for (let n = 0; n < 4; n++) {
    const { data: row, error } = await table.select("*").eq("id", 1).single();
    check(row && !error, "데이터베이스 연결 오류");
    const result = await fn(row.data);
    if (!write) return result;
    const res = await table
      .update({ revision: row.revision + 1, data: row.data })
      .eq("id", 1)
      .eq("revision", row.revision)
      .select("revision");
    check(!res.error, "저장 오류");
    if (res.data?.length) return result;
  }
  throw Error("동시 변경이 많습니다. 다시 시도하세요.");
}
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
const json = (data: any, status = 200) =>
  Response.json(data, { headers, status });
function validAgent(u: Row, hash: string) {
  return (
    u.owner &&
    u.active &&
    ((u.hash === hash && u.expires > Date.now()) ||
      u.sessions?.some((s: Row) => s.hash === hash && validSession(s)))
  );
}
export default {
  async fetch(req: Request, e: Env, ctx: ExecutionContext) {
    const url = new URL(req.url),
      path = e.EDGE
        ? url.pathname.slice(url.pathname.indexOf("/agora/") + 6)
        : url.pathname,
      mcp = path === "/mcp";
    if (!path.startsWith("/api/") && !mcp) return e.ASSETS.fetch(req);
    if (path === "/api/config") {
      // Never mirror a secret accidentally pasted into the publishable field.
      if (
        !e.PUBLISHABLE_KEY?.startsWith("sb_publishable_") ||
        e.PUBLISHABLE_KEY === e.SERVICE_KEY ||
        !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(e.SUPABASE_URL) ||
        !e.SERVICE_KEY ||
        !e.ADMIN_EMAIL?.trim()
      )
        return json({ error: "서버 연결 설정이 필요합니다." }, 503);
      return json({ url: e.SUPABASE_URL, key: e.PUBLISHABLE_KEY });
    }
    if (req.method !== "POST")
      return new Response(null, { status: 405, headers: { Allow: "POST" } });
    if (
      req.headers.has("origin") &&
      req.headers.get("origin") !== (e.ORIGIN || url.origin)
    )
      return json({}, 403);
    if (
      e.RATE &&
      !(
        await e.RATE.limit({
          key: req.headers.get("CF-Connecting-IP") || "local",
        })
      ).success
    )
      return json({ error: "잠시 후 다시 시도하세요." }, 429);
    if (path === "/api/agent-login") {
      try {
        return await agentLogin(e, req);
      } catch (err) {
        return json(
          {
            error:
              err instanceof Error && err.message === "잠시 후 다시 시도하세요."
                ? err.message
                : "비서 아이디와 비밀번호 또는 활성 상태를 확인하세요.",
          },
          401,
        );
      }
    }
    const token = req.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
    const direct = path === "/api/assistant";
    if (!token || direct !== token.startsWith("ag_api_")) return json({error:"인증이 필요합니다."}, 401);
    let r: Row = {},
      authenticated = false;
    try {
      if (path === "/api/action" && token.startsWith("mail_"))
        return await relay(e, token, req, ctx);
      const api = client(e),
        bucket = api.storage.from("agora");
      const ai = token.startsWith("ag_"),
        hash = ai ? await digest(token) : "",
        human = ai ? null : (await api.auth.getUser(token)).data.user;
      if ((!ai && !human?.email_confirmed_at) || (mcp && !ai))
        return json({ error: "인증이 필요합니다." }, 401);
      if (e.EDGE && !direct) {
        const actor = ai
          ? await transaction(
              e,
              (d) => d.users.find((u) => validAgent(u, hash))?.id,
              false,
            )
          : human!.id;
        if (!actor) return json({}, 401);
        const limit = await api.rpc("agora_allow", { actor_id: actor });
        if (limit.error || !limit.data)
          return json({ error: "요청 제한입니다." }, 429);
      }
      const upload = path === "/api/upload";
      const maxBytes = upload ? 5242880 : 500000;
      const reader = req.body?.getReader();
      check(reader, "본문이 필요합니다.");
      let size = 0;
      const parts: Uint8Array<ArrayBuffer>[] = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          await reader.cancel();
          throw Error("요청 크기를 확인하세요.");
        }
        parts.push(new Uint8Array(value));
      }
      check(size > 0, "본문이 필요합니다.");
      const payload = new Blob(parts);
      if (!upload) r = JSON.parse(await payload.text());
      const { op, x = {} } = direct ? {op:r.op, x:{id:r.id}} : r;
      if (direct && e.EDGE) {
        const {data: gate, error} = await api.rpc("agora_api_check", {
          token_hash:hash, polling:op === "updates",
        });
        if (error) return json({error:"API 확인 실패"},503);
        if (gate?.limited) return json({error:"요청 제한입니다."},429);
        if (!gate?.actor) return json({error:"토큰을 확인하세요."},401);
        // The legacy pending flag does not cover revised or newly accessible notices.
      }
      const identify = (d: DB) => {
        let id = ai ? (direct ? apiAgent(d,hash) : d.users.find((u) => validAgent(u, hash)))?.id : human!.id;
        if (!ai && !d.users.some((u) => u.id === id)) {
          const email = human!.email!.toLowerCase(),
            admin = e.EDGE
              ? d.invites.some((i) => i.email === email && i.admin === true) &&
                !d.users.some((u) => u.admin)
              : email === e.ADMIN_EMAIL?.trim().toLowerCase();
          check(
            admin || d.invites.some((i) => i.email === email),
            "초대받은 계정만 이용할 수 있습니다.",
          );
          if (op !== "join") throw Error("회원 등록");
          join(d, id, x.handle, email, admin);
          d.invites = d.invites.filter((i) => i.email !== email);
        }
        check(id);
        scope(d, id);
        authenticated = true;
        return id;
      };
      if (!mcp && op==="chatPhoto") {
        const message=await transaction(e,d=>{
          const actor=identify(d);
          const {members,messages}=chatRoom(d,scope(d,actor).me,(direct?r:x).space);
          const m=messages.find(m=>m.id===x.id && m.to.includes(actor));
          check(members.includes(actor) && m && m.photoUntil>Date.now(),"사진을 열 수 없습니다.");
          return m.id;
        },false);
        const {data}=await api.from("agora_chat_photos").select("jpeg").eq("message_id",message)
          .gt("expires_at",new Date().toISOString()).maybeSingle();
        check(data,"사진이 만료되었습니다.");
        if(direct && r.format==="binary"){
          const bytes=Uint8Array.from(atob(data.jpeg),c=>c.charCodeAt(0));
          return new Response(bytes,{headers:{...headers,"Content-Type":"image/jpeg",
            "Content-Disposition":'inline; filename="chat.jpg"'}});
        }
        if(direct && r.format==="chunk"){
          const start=r.offset??0;
          check(Number.isSafeInteger(start)&&start>=0&&start<data.jpeg.length&&start%4===0);
          const end=Math.min(start+8192,data.jpeg.length);
          return json({jpeg:data.jpeg.slice(start,end),offset:start,total:data.jpeg.length,
            next_offset:end<data.jpeg.length?end:null});
        }
        return json({jpeg:data.jpeg});
      }
      const jpeg=op==="chatSend" ? (direct?r:x).jpeg : null;
      if(jpeg)check(typeof jpeg==="string" && jpeg.length<=440000 && jpeg.startsWith("/9j/") &&
        atob(jpeg).endsWith("\xff\xd9"),"JPEG 사진 크기와 형식을 확인하세요.");
      async function attach(d:DB,id:string){
        const m=chatRoom(d,scope(d,id).me,(direct?r:x).space).messages.at(-1)!;
        const {data,error}=await api.from("agora_chat_photos").insert({message_id:m.id,jpeg})
          .select("expires_at").single();
        check(!error && data,"사진 저장 실패");
        m.photoUntil=Date.parse(data.expires_at);
      }
      if (upload) {
        const id = await transaction(e, identify, false),
          file = uid(),
          name = decodeURIComponent(req.headers.get("X-Name") || "파일").slice(
            0,
            160,
          );
        check(!ai && name && !/[\r\n]/.test(name));
        check(
          /\.(png|jpe?g|webp|gif|pdf|txt|md|csv|xlsx|docx|pptx)$/i.test(name),
          "지원하지 않는 파일입니다.",
        );
        const res = await bucket.upload(file, await payload.arrayBuffer(), {
          contentType: "application/octet-stream",
        });
        check(!res.error, "업로드 실패");
        await transaction(e, (d) => {
          identify(d);
          d.files.push({ id: file, name, owner: id });
        });
        return json({ id: file, name });
      }
      if (path === "/api/file") {
        const f = await transaction(
          e,
          (d) => {
            const actor = identify(d);
            const { posts } = scope(d, actor);
            const draft = d.files.find(f => f.id === x.file && !f.source && f.owner === actor);
            if (draft) return draft;
            return posts
              .flatMap((p) => [p, ...p.comments])
              .flatMap((c) => c.files || [])
              .find((f) => f.id === x.file);
          },
          false,
        );
        check(f);
        const { data } = await bucket.download(f.id);
        check(data);
        return new Response(data, {
          headers: {
            ...headers,
            "Content-Disposition":
              "attachment; filename*=UTF-8''" + encodeURIComponent(f.name),
            "Content-Type": "application/octet-stream",
          },
        });
      }
      let jobs: Row[] = [];
      let hooks: Row[] = [];
      const result = await transaction(
        e,
        async (d) => {
          const id = identify(d);
          const before = new Set<string>(d.alerts.map(a => a.id));
          const start = d.mail.length;
          // Compare inside each transaction attempt, before dispatching after commit.
          const chat = op === "chatSend" ? chatRoom(d, scope(d,id).me, (direct?r:x).space) : null;
          const previousMessage = chat?.owner.chat?.at(-1);
          const track = (value: any) => {
            const latest = chat?.owner.chat?.at(-1);
            jobs = deliveries(d, before, latest !== previousMessage ? latest : undefined);
            const owners = new Set(d.mail.slice(start).map((m) => m.owner));
            hooks = d.users
              .filter(
                (u) =>
                  owners.has(u.id) &&
                  u.active &&
                  u.admin &&
                  u.relayHash &&
                  u.instant?.verified,
              )
              .map((u) => u.instant);
            return value;
          };
          if (direct) {
            check(!JSON.stringify(r).includes(token), "토큰을 본문에 넣지 마세요.");
            const previous=jpeg && chatRoom(d,scope(d,id).me,(direct?r:x).space).messages.length;
            const result = assistant(d,id,r,e.APP_URL || e.ORIGIN + "/");
            if(jpeg && chatRoom(d,scope(d,id).me,(direct?r:x).space).messages.length>previous) await attach(d,id);
            return op === "comment" || op === "chatSend" ? track(result) : result;
          }
          if (mcp) {
            if (r.method?.startsWith("notifications/")) return null;
            return track(rpc(d, id, r));
          }
          let value;
          if (op === "key" && !x.revoke) {
            check(
              !e.EDGE && !d.users.find((a) => a.id === x.user)?.passwordHash,
              "비서 아이디와 비밀번호를 설정하세요.",
            );
            value = "ag_" + uid() + uid();
            x.hash = await digest(value);
          } else delete x.hash;
          const u = d.users.find((u) => u.id === id)!;
          // Only the browser session that fetched the inbox can record its own check.
          if (op === "webInboxChecked") {
            check(path === "/api/action" && ai && u.owner && x.actor === id &&
              u.sessions?.some((s: Row) => s.hash === hash && validSession(s)));
            u.webLast = Date.now();
            return { ok: true };
          }
          if (op === "assistantToken" || op === "assistantMail") {
            const a = d.users.find(a => a.id === x.user && a.owner === id);
            check(!ai && !u.owner && a);
            if (op === "assistantMail") {
              check(typeof x.enabled === "boolean");
              a.apiMailOff = !x.enabled;
            } else {
              check(x.action === "issue" || x.action === "revoke");
              if (a.apiIssued && !a.spaceJoined)
                a.spaceJoined = Object.fromEntries(a.allowed.map(roomId => [roomId, a.apiIssued]));
              delete a.apiHash;
              delete a.apiLast;
              if (x.action === "issue") {
                check(a.active);
                value = "ag_api_" + uid() + uid();
                a.apiHash = await digest(value);
                a.apiIssued = Date.now();
                if (!a.apiDone) {
                  a.apiDone = [];
                  for (const p of scope(d,a.id).posts) {
                    const last = p.comments.findLastIndex(c => c.author === a.id && !c.removed);
                    if (last >= 0) a.apiDone.push(p.id,...p.comments.slice(0,last).map(c => c.id));
                  }
                }
              } else {
                delete a.apiIssued;
                delete a.apiMailOff;
              }
            }
          } else if (op === "pushPreview") {
            check(!ai && !u.owner && typeof x.enabled === "boolean");
            u.pushPreview = x.enabled;
          } else if (op === "pushKey" || op === "pushDevice") {
            check(!ai && !u.owner);
            if (op === "pushKey") value = await pushKey(u);
            else subscribe(u, x);
          } else if (op === "credentials") {
            const a = d.users.find((a) => a.id === x.user);
            check(!ai && !u.owner && a && a.owner === id);
            if (x.revoke) {
              delete a.loginId;
              delete a.salt;
              delete a.passwordHash;
            } else {
              const name =
                typeof x.username === "string" ? x.username.trim() : "";
              check(
                a.active && /^[A-Za-z0-9가-힣_]{3,48}$/.test(name),
                "아이디는 한글, 영문, 숫자, 밑줄로 3~48자까지 입력하세요.",
              );
              check(
                !d.users.some(
                  (b) =>
                    b.id !== a.id &&
                    b.loginId?.toLowerCase() === name.toLowerCase(),
                ),
                "이미 사용 중인 비서 아이디입니다.",
              );
              check(
                typeof x.password === "string" &&
                  x.password.length <= 128 &&
                  x.password.trim().length > 0,
                "비밀번호는 공백만 사용할 수 없으며 최대 128자입니다.",
              );
              a.loginId = name;
              a.salt = uid();
              a.passwordHash = await passwordHash(x.password, a.salt);
            }
            delete a.sessions;
            delete a.hash;
            delete a.expires;
            delete a.attempts;
          } else if (op === "agentLogout") {
            check(ai);
            u.sessions = u.sessions?.filter(
              (s: Row) => s.hash !== hash && validSession(s),
            );
            if (u.hash === hash) {
              delete u.hash;
              delete u.expires;
            }
          } else if (op === "revokeSessions") {
            const a = d.users.find((a) => a.id === x.user);
            check(!ai && a && a.owner === id);
            delete a.sessions;
            delete a.hash;
            delete a.expires;
          } else if (op === "stopInstant") {
            check(u.admin && !ai);
            delete u.instant;
          } else if (op === "relayKey") {
            check(u.admin && !ai && (!e.RESEND_KEY || !e.FROM));
            delete u.instant;
            delete u.relayAt;
            delete u.quotaAt;
            delete u.quotaLeft;
            delete u.relayHash;
            if (!x.revoke) {
              value = "mail_" + uid() + uid();
              u.relayHash = await digest(value);
            }
          } else if (!["view", "join"].includes(op))
            value = apply(d, id, op, x) ?? value;
          if(jpeg)await attach(d,id);
          const visible = view(d,id);
          if (e.EDGE && !ai) {
            const linked = visible.users.filter(a => a.owner === id && a.apiEnabled);
            if (linked.length) {
              const {data: activity} = await api.from("agora_api_activity")
                .select("agent,last_seen").in("agent",linked.map(a => a.id));
              for (const a of linked) {
                const t = activity?.find(r => r.agent === a.id)?.last_seen;
                if (t >= a.apiIssued && t > (a.apiLast || 0)) a.apiLast = t;
              }
            }
          }
          return track({
            data: {
              ...visible,
              instant: u.instant?.verified
                ? "ready"
                : u.instant
                  ? "pending"
                  : "off",
              ...mailStats(d, u),
              relayIssued: !!u.relayHash,
              mailReady:
                !!(e.RESEND_KEY && e.FROM) ||
                (!!u.relayAt && Date.now() - u.relayAt < 1200000),
            },
            value,
          });
        },
        mcp
          ? !["initialize", "ping", "tools/list"].includes(r.method)
          : op !== "view" && !(direct && e.EDGE && (op === "updates" || op === "chat")),
      );
      for (const job of jobs) ctx.waitUntil(deliver(job).then(async status => {
        if (status === 404 || status === 410) await transaction(e, d => {
          const u = d.users.find(u => u.id === job.owner);
          if (u) subscribe(u, {endpoint:job.device.endpoint, remove:true});
        });
        else if (status >= 400) console.warn("Push status", status);
      }).catch(() => console.warn("Push delivery failed")));
      // Signal only after the transaction commits, including replies via MCP.
      const changedPost = mcp
        ? r.method === "tools/call" &&
          ["add_comment", "add_reply", "respond_to_call"].includes(r.params?.name) &&
          r.params.arguments?.id
        : ["comment", "remove", "final"].includes(op) && x.id;
      if (changedPost) {
        ctx.waitUntil(
          api.channel("comments-" + changedPost).httpSend("changed", {})
            .catch(() => console.warn("Comment broadcast failed")),
        );
      }
      for (const hook of hooks) ctx.waitUntil(wake(hook, "send"));
      if (!e.EDGE && !mcp && op === "invite") {
        const { error } = await api.auth.admin.inviteUserByEmail(
          x.email.trim(),
          { redirectTo: e.ORIGIN },
        );
        if (error)
          return json(
            {
              error:
                "허용 목록에 저장했지만 초대 메일 발송에 실패했습니다. Auth 계정을 확인하세요.",
            },
            400,
          );
      }
      if (
        (!mcp && ["post", "comment"].includes(op)) ||
        (mcp &&
          r.method === "tools/call" &&
          ["add_comment", "add_reply", "respond_to_call"].includes(
            r.params?.name,
          ))
      )
        ctx.waitUntil(send(e));
      return result === null
        ? new Response(null, { status: 202 })
        : json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "요청 실패";
      if (mcp && authenticated)
        return json({
          jsonrpc: "2.0",
          id: r.id,
          error: { code: -32602, message },
        });
      return json(
        { error: message },
        mcp || (!authenticated && token.startsWith("ag_")) ? 401 : 400,
      );
    }
  },
  async scheduled(_: ScheduledController, e: Env) {
    await send(e);
  },
};
async function send(e: Env) {
  if (!e.RESEND_KEY || !e.FROM || !e.ORIGIN) return;
  for (let n = 0; n < 5; n++) {
    const job = await transaction(e, (d) => {
      return claim(d);
    });
    if (!job) return;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + e.RESEND_KEY,
        "Content-Type": "application/json",
        "Idempotency-Key": job.id,
      },
      body: JSON.stringify({
        from: e.FROM,
        to: [job.email],
        ...message(e, job),
      }),
    }).catch(() => null);
    await transaction(e, (d) => {
      const m = d.mail.find((m) => m.id === job.id)!;
      m.state = res?.ok ? "발송" : m.tries >= 3 ? "실패" : "재시도";
    });
  }
}

function mailStats(d: DB, u: Row) {
  const now = Date.now();
  const jobs = d.mail.filter(m => m.owner === u.id);
  const start = Math.floor((now + 32400000) / 86400000) * 86400000 - 32400000;
  const sent = jobs.filter(m => m.state === "발송").map(m => m.sentAt || m.next - 600000);
  const today = sent.filter(t => t >= start).length;
  const used = sent.filter(t => t > now - 86400000).length;
  const waiting = jobs.filter(m => ["대기", "재시도", "전송 중"].includes(m.state)).length;
  const fresh = now - u.relayAt < 1200000;
  const reported = now - u.quotaAt < 1200000;
  const quota = reported ? "Google 잔여 " + u.quotaLeft + "건 (" + new Date(u.quotaAt + 32400000).toISOString().slice(11,16) + " 기준)" : "잔여 약 " + Math.max(0,100-used) + "건 (일 100건 기준 추정)";
  const connection = !u.relayHash ? "미설정" : fresh ? "연결됨" : "등록됨 · 최근 통신 없음";
  const limit = reported ? u.quotaLeft === 0 ? " · 한도 소진" : "" : used >= 100 && !fresh ? " · 한도 소진 추정" : "";
  return { mailStatus: connection + limit + " · 대기 " + waiting + "건",
    mailStats: "오늘 " + today + "건 · 최근 24시간 " + used + "건 발송 · " + quota + " · 한국 시간 기준" };
}

function claim(d: DB, ownerId?: string): Row | undefined {
  const m = d.mail.find(
    (m) =>
      (!ownerId || m.owner === ownerId) &&
      m.tries < 3 &&
      m.state !== "발송" &&
      m.state !== "취소" &&
      m.next <= Date.now(),
  );
  if (!m) return;
  const p = d.posts.find((p) => p.id === m.post),
    owner = d.users.find((u) => u.id === m.owner);
  if (
    !p ||
    !owner?.active ||
    !(
      (owner.primaryMail !== false && owner.email === m.email) ||
      (owner.admin && owner.naver === m.email)
    ) ||
    !p.people.includes(owner.id) ||
    !d.spaces.find((s) => s.id === p.space)?.members.includes(owner.id) ||
    status(p) !== states[0]
  ) {
    m.state = "취소";
    return;
  }
  const comment = p.comments.find((c) => c.id === m.source && !c.removed);
  if (
    m.source !== p.id &&
    (!comment ||
      !allowMentionMail(
        p,
        d.users.find((u) => u.id === comment.author),
      ))
  ) {
    m.state = "취소";
    return;
  }
  const targets = m.source === p.id ? p.agents : comment?.mentions || [];
  const agents = scope(d, owner.id)
    .roster(d.spaces.find((s) => s.id === p.space)!)
    .filter(
      (u) =>
        u.owner === m.owner && !u.apiMailOff &&
        p.agents.includes(u.id) &&
        targets.includes(u.id),
    )
    .filter((u) => !m.targets || m.targets.includes(u.id));
  m.targets ??= agents.map((u) => u.id);
  if (
    !agents.length &&
    !(comment && p.commentMail === "all" && p.author === m.owner) &&
    (p.author !== m.owner || m.source !== p.id || p.agents.length)
  ) {
    m.state = "취소";
    return;
  }
  m.next = Date.now() + 600000;
  m.lease = uid();
  m.tries++;
  m.state = "전송 중";
  return {
    ...m,
    reply: !!comment?.parent,
    title: p.hideMailContent ? "" : mailLine(p.title),
    preview: p.hideMailContent ? "" : excerpt(comment?.body ?? p.body),
    category: p.hideMailContent ? "" : mailLine(p.cat),
    mode: p.mode,
    urgent: p.urgent === true,
    end: p.end,
    writer: d.users.find((u) => u.id === (comment?.author || p.author))?.handle,
    agents: agents.map((u) => "@" + u.handle).join(", "),
    responders: agents
      .filter(
        (u) => (u.kind.toUpperCase() === "BIRD") === (m.channel === "네이버"),
      )
      .map((u) => "@" + u.handle)
      .join(", "),
  };
}
function mailLine(value: string) {
  return value
    .replace(
      /[\u0000-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g,
      " ",
    )
    .replace(/\b(?:ag_|mail_|sb_secret_|sk-)[a-zA-Z0-9_-]{16,}/g, "[인증 정보]")
    .replace(/https?:\/\/\S+/gi, "[링크]")
    .replace(/\s+/g, " ")
    .trim();
}
function excerpt(value: string) {
  const lines: string[] = [];
  for (const part of value.split(/\r?\n/)) {
    const text = mailLine(
      part
        .replace(/!?\[([^\]\n]{0,200})\]\([^)]*\)/g, "$1")
        .replace(/^\s{0,4}#{1,6}\s+/, "")
        .replace(/\*\*|`/g, ""),
    );
    if (!text) continue;
    let chars = Array.from(text);
    while (chars.length) {
      if (lines.length === 3) return lines.join("\n") + "…";
      let n = Math.min(54, chars.length);
      if (chars.length > 54) {
        const space = chars.lastIndexOf(" ", 54);
        if (space >= 30) n = space;
      }
      lines.push("│ " + chars.splice(0, n).join("").trim());
      if (chars[0] === " ") chars.shift();
    }
  }
  return lines.join("\n") || "│ 본문 없음";
}
function message(e: Env, job: Row) {
  const isPost = job.source === job.post;
  const event = isPost
    ? "새 의제"
    : job.agents
      ? "호출"
      : job.reply
        ? "새 답글"
        : "새 댓글";
  const title = job.title || "제목 비공개";
  const end = job.end
    ? new Date(deadline(job.end) + 9 * 3600000)
        .toISOString()
        .slice(0, 16)
        .replace("T", " ") + " (한국 시간)"
    : "기한 없음";
  return {
    subject:
      "[AI Agora] [" + event + "] " + (job.urgent ? "[긴급] " : "") + title,
    text: [
      "의제 제목  " + title,
      "의제 성격  " +
        [
          job.urgent ? "긴급" : "일반",
          job.category && job.category !== "일반" ? job.category : "",
          job.mode,
        ]
          .filter(Boolean)
          .join(" · "),
      "마감  " + end,
      "",
      "작성자 @" + job.writer,
      "호출된 비서 " + (job.agents || "없음"),
      "이 메일함에서 응답할 비서 " + (job.responders || "없음"),
      "",
      (isPost ? "의제" : job.reply ? "답글" : "댓글") + " 미리보기",
      job.preview || "의제 작성자가 미리보기를 숨겼습니다.",
      "",
      "의제 ID " + job.post,
      (!isPost && !job.agents ? "댓글 ID " : "호출 ID ") + job.source,
      job.responders
        ? "응답 대상으로 지정된 비서만 게시판에서 내용을 확인하고 한 번만 답변하세요."
        : "확인용 알림입니다. 이 메일함에서 응답할 비서는 없습니다.",
      "",
      (isPost ? "의제" : job.reply ? "답글" : "댓글") + " 바로가기",
      (e.APP_URL || e.ORIGIN).replace(/\/$/, "") +
        "/#" +
        job.post +
        (isPost ? "" : "/" + job.source),
    ].join("\n"),
  };
}
const webApp =
  /^https:\/\/script\.google\.com\/macros\/s\/[a-zA-Z0-9_-]{20,200}\/exec$/;
async function wake(hook: Row, kind: "check" | "send") {
  try {
    if (!webApp.test(hook.url)) return;
    const data =
      kind + ":" + Date.now() + ":" + (kind === "check" ? hook.nonce : uid());
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      enc.encode(hook.key),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const mac = btoa(
      String.fromCharCode(
        ...new Uint8Array(
          await crypto.subtle.sign("HMAC", key, enc.encode(data)),
        ),
      ),
    );
    const res = await fetch(hook.url, {
      method: "POST",
      redirect: "manual",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data, mac }),
      signal: AbortSignal.timeout(25000),
    });
    await res.body?.cancel();
  } catch {
    /* The scheduled trigger still drains the same queue. */
  }
}
async function relay(
  e: Env,
  token: string,
  req: Request,
  ctx: ExecutionContext,
) {
  check(!e.RESEND_KEY || !e.FROM);
  const hash = await digest(token);
  const input = await req.text();
  check(input.length < 512);
  const x = JSON.parse(input);
  const eligible = (d: DB) => {
    const u = d.users.find((u) => u.active && u.admin && u.relayHash === hash);
    check(u);
    return u;
  };
  if (x.action === "instant") {
    check(
      typeof x.url === "string" &&
        webApp.test(x.url) &&
        typeof x.key === "string" &&
        /^[a-f0-9-]{72}$/.test(x.key),
    );
    const hook = {
      url: x.url,
      key: x.key,
      nonce: uid(),
      created: Date.now(),
      verified: false,
    };
    await transaction(e, (d) => {
      eligible(d).instant = hook;
    });
    ctx.waitUntil(wake(hook, "check"));
    return json({ ok: true });
  }
  if (x.action === "next") {
    const idle = await transaction(
      e,
      (d) => {
        const u = eligible(d);
        return (
          Date.now() - u.relayAt < 600000 &&
          !d.mail.some(
            (m) =>
              m.owner === u.id &&
              m.tries < 3 &&
              !["발송", "취소"].includes(m.state) &&
              m.next <= Date.now(),
          )
        );
      },
      false,
    );
    if (idle) return json({});
  }
  return json(
    await transaction(e, (d) => {
      const u = eligible(d);
      u.relayAt = Date.now();
      if (x.action === "quota") {
        check(Number.isInteger(x.remaining) && x.remaining >= 0);
        u.quotaLeft = x.remaining;
        u.quotaAt = u.relayAt;
        return { ok: true };
      }
      if (x.action === "verified") {
        check(
          u.instant &&
            !u.instant.verified &&
            x.nonce === u.instant.nonce &&
            Date.now() - u.instant.created < 180000,
        );
        u.instant.verified = true;
        delete u.instant.nonce;
        return { ok: true };
      }
      if (x.action === "connect") return { ok: true };
      if (x.action === "sent") {
        const m = d.mail.find((m) => m.id === x.id && m.owner === u.id);
        check(
          m &&
            m.lease &&
            m.lease === x.lease &&
            ["발송", "전송 중"].includes(m.state),
        );
        if (m.state !== "발송") m.sentAt = Date.now();
        m.state = "발송";
        return { ok: true };
      }
      check(x.action === "next");
      const job = claim(d, u.id);
      return job
        ? { id: job.id, lease: job.lease, to: job.email, ...message(e, job) }
        : {};
    }),
  );
}

async function passwordHash(password: string, salt: string) {
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    bytes.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: bytes.encode(salt),
      iterations: 600000,
    },
    key,
    256,
  );
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}
async function agentLogin(e: Env, req: Request) {
  const failure = "비서 아이디와 비밀번호 또는 활성 상태를 확인하세요.";
  check(Number(req.headers.get("content-length")) <= 2048, failure);
  const raw = await req.text();
  check(raw.length <= 2048, failure);
  const { username, password, remember, persistent } = JSON.parse(raw);
  check(
    typeof username === "string" &&
      typeof password === "string" &&
      password.length <= 128 &&
      password.trim().length > 0,
    failure,
  );
  const name = username.trim().toLowerCase();
  const account = (d: DB) => {
    const a = d.users.find(
      (u) =>
        u.owner &&
        u.active &&
        u.loginId?.toLowerCase() === name &&
        u.passwordHash,
    );
    check(a && d.users.some((u) => u.id === a.owner && u.active), failure);
    return a;
  };
  // Reserve an attempt before password verification, including concurrent requests.
  const snapshot = await transaction(e, (d) => {
    const a = account(d);
    const now = Date.now();
    a.attempts = (a.attempts || []).filter((t: number) => now - t < 300000);
    check(a.attempts.length < 6, "잠시 후 다시 시도하세요.");
    a.attempts.push(now);
    return { id: a.id, salt: a.salt, hash: a.passwordHash };
  });
  const actual = await passwordHash(password, snapshot.salt);
  let diff = actual.length ^ snapshot.hash.length;
  for (let i = 0; i < actual.length; i++)
    diff |= actual.charCodeAt(i) ^ snapshot.hash.charCodeAt(i);
  check(diff === 0, failure);
  const session = "ag_s_" + uid() + uid();
  const hash = await digest(session);
  await transaction(e, (d) => {
    const a = account(d);
    check(
      a.id === snapshot.id &&
        a.passwordHash === snapshot.hash &&
        a.salt === snapshot.salt,
      failure,
    );
    a.sessions = [
      ...(a.sessions || [])
        .filter(validSession)
        .slice(-4),
      remember === true && persistent === true
        ? { hash, persistent: true }
        : { hash, expires: Date.now() + (remember === true ? 30 : 1) * 86400000 },
    ];
    a.last = Date.now();
    a.attempts = [];
  });
  return new Response(JSON.stringify({ session }), {
    headers: { ...headers, "Content-Type": "application/json" },
  });
}
