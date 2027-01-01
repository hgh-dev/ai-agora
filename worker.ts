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
  deadline,
  view,
} from "./src/core.ts";
import { rpc } from "./src/mcp.ts";
type Env = {
  SUPABASE_URL: string;
  SERVICE_KEY: string;
  PUBLISHABLE_KEY: string;
  ADMIN_EMAIL: string;
  EDGE?: boolean;
  APP_URL?: string;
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
    // Discard obsolete notification queues and credentials on legacy snapshots.
    if ("mail" in row.data) {
      delete row.data.mail;
      for (const u of row.data.users)
        for (const k of ["relayHash","relayAt","instant","quotaAt","quotaLeft","apiMailOff","notify","naver","primaryMail"]) delete u[k];
      for (const p of row.data.posts) {
        delete p.commentMail;
        delete p.hideMailContent;
      }
    }
    const result = await fn(row.data);
    if (!write) return result;
    const attached=new Set<string>();
    for(const post of row.data.posts)for(const item of [post,...post.comments])
      for(const file of item.files||[])if(!item.removed)attached.add(file.id);
    for(const user of row.data.users)for(const m of user.chat||[])if(m.pdf && m.pdf.until>Date.now())attached.add(m.pdf.id);
    row.data.files=row.data.files.filter((f:Row)=>!f.pdfParts || (f.source?attached.has(f.id):f.draftUntil>Date.now()));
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
        return json({error:"지원이 종료된 연결입니다."},410);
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
      const pdfUpload=upload && /\.pdf$/i.test(decodeURIComponent(req.headers.get("X-Name")||""));
      const maxBytes = pdfUpload ? 20*1024*1024 : upload ? 5242880 : 500000;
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
      if(!mcp && op==="pdfIndex" && !ai){
        const f=await transaction(e,d=>{
          const actor=identify(d);
          return d.files.find(f=>f.id===x.file && f.owner===actor && !f.source && f.pdfParts && f.draftUntil>Date.now());
        },false);
        check(f && Number.isInteger(x.start) && x.start>=1 && Array.isArray(x.pages) && x.pages.length && x.start+x.pages.length<=2001);
        const rows=x.pages.map((page:Row,i:number)=>{
          check(typeof page.text==="string" && (!page.jpeg || (typeof page.jpeg==="string" && /^\/9j\/[A-Za-z0-9+/=]+$/.test(page.jpeg))));
          return {file_id:f.id,part:x.start+i,payload:JSON.stringify({text:page.text,jpeg:page.jpeg,imageOptional:!!page.text && page.imageOptional===true})};
        });
        check(!(await api.from("agora_pdf_parts").insert(rows)).error,"PDF 페이지 저장 실패");
        if(x.last)await transaction(e,d=>{
          const actor=identify(d),file=d.files.find(a=>a.id===f.id && a.owner===actor && !a.source);
          check(file);
          file.pages=x.start+rows.length-1;
        });
        return json({ok:true});
      }
      if(!mcp && op==="pdfPage"){
        const input=direct?r:x;
        const f=await transaction(e,d=>{
          const actor=identify(d), {me,posts}=scope(d,actor);
          const file=d.files.find(a=>a.id===input.file && a.pdfParts && a.source);
          check(file);
          if(file.until){
            const {messages}=chatRoom(d,me,input.space);
            check(file.until>Date.now() && messages.some(m=>m.to.includes(actor)&&m.pdf?.id===file.id));
          }else{
            const visible=direct?assistant(d,actor,{op:"list",space:input.space},"").agendas:posts;
            const p=d.posts.find(p=>visible.some((a:Row)=>(direct?a.agenda:a.id)===p.id) &&
              [p,...p.comments].some(c=>!c.removed && c.files?.some((a:Row)=>a.id===file.id)));
            check(p && (!direct || !p.notice || p.id===file.source || p.agents.includes(actor)));
          }
          return file;
        },false);
        const page=input.page??1;
        check(Number.isInteger(page)&&page>0&&page<=f.pages);
        const {data}=await api.from("agora_pdf_parts").select("payload").eq("file_id",f.id).eq("part",page).maybeSingle();
        check(data,"PDF 페이지를 찾을 수 없습니다.");
        const {text,jpeg,imageOptional}=JSON.parse(data.payload);
        if(input.format==="binary"){
          check(jpeg,"페이지 이미지가 없습니다.");
          return new Response(Uint8Array.from(atob(jpeg),c=>c.charCodeAt(0)),{headers:{...headers,
            "Content-Type":"image/jpeg","Content-Disposition":'inline; filename="page.jpg"',"Cache-Control":"private, no-store"}});
        }
        return json({page,pages:f.pages,next_page:page<f.pages?page+1:null,text,has_image:!!jpeg,
          image_request:jpeg?{op:"pdfPage",file:f.id,space:input.space,page,format:"binary"}:undefined,
          jpeg:!imageOptional || input.format==="jpeg" || input.include_image===true ? jpeg : undefined});
      }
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
        if(pdfUpload){
          check(/\.pdf$/i.test(name) && (await payload.slice(0,5).text())==="%PDF-","PDF 형식을 확인하세요.");
          const pdfParts=Math.ceil(size/786432);
          for(let i=0;i<pdfParts;i+=3){
            const rows:Row[]=[];
            for(let j=i;j<Math.min(i+3,pdfParts);j++){
              const bytes=new Uint8Array(await payload.slice(j*786432,(j+1)*786432).arrayBuffer());
              let raw="";
              for(let k=0;k<bytes.length;k+=16384)raw+=String.fromCharCode(...bytes.subarray(k,k+16384));
              rows.push({file_id:file,part:-1-j,payload:btoa(raw)});
            }
            check(!(await api.from("agora_pdf_parts").insert(rows)).error,"PDF 저장 실패");
          }
          await transaction(e,d=>{check(identify(d)===id);d.files.push({id:file,name,owner:id,pdfParts,draftUntil:Date.now()+23*3600000})});
          return json({id:file,name,pdfParts});
        }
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
            if(x.space){
              const {messages}=chatRoom(d,scope(d,actor).me,x.space);
              const m=messages.find(m=>m.to.includes(actor)&&m.pdf?.id===x.file&&m.pdf.until>Date.now());
              return m?.pdf;
            }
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
        if(f.pdfParts){
          const chunks:Uint8Array<ArrayBuffer>[]=[];
          for(let i=0;i<f.pdfParts;i+=4){
            const n=Math.min(4,f.pdfParts-i);
            const {data}=await api.from("agora_pdf_parts").select("payload,part").eq("file_id",f.id).lte("part",-1-i).gte("part",-i-n).order("part",{ascending:false});
            check(data && data.length===n,"삭제되었거나 만료된 PDF입니다.");
            for(const row of data)chunks.push(Uint8Array.from(atob(row.payload),c=>c.charCodeAt(0)));
          }
          return new Response(new Blob(chunks),{headers:{...headers,"Content-Type":"application/pdf","Content-Disposition":"attachment"}});
        }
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
      const result = await transaction(
        e,
        async (d) => {
          const id = identify(d);
          const before = new Set<string>(d.alerts.map(a => a.id));
          // Compare inside each transaction attempt, before dispatching after commit.
          const chat = op === "chatSend" ? chatRoom(d, scope(d,id).me, (direct?r:x).space) : null;
          const previousMessage = chat?.owner.chat?.at(-1);
          const track = (value: any) => {
            const latest = chat?.owner.chat?.at(-1);
            jobs = deliveries(d, before, latest !== previousMessage ? latest : undefined);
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
          if (op === "assistantToken") {
            const a = d.users.find(a => a.id === x.user && a.owner === id);
            check(!ai && !u.owner && a);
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
          } else if (!["view", "join"].includes(op))
            value = apply(d, id, op, x) ?? value;
          if(jpeg)await attach(d,id);
          const visible = view(d,id);
          if (e.EDGE && !ai) {
            const linked = visible.users.filter(a => a.owner && a.apiEnabled);
            if (linked.length) {
              const {data: activity} = await api.from("agora_api_activity")
                .select("agent,last_seen").in("agent",linked.map(a => a.id));
              for (const a of linked) {
                const t = activity?.find(r => r.agent === a.id)?.last_seen;
                const issued = d.users.find(u=>u.id===a.id)?.apiIssued;
                if (issued != null && t >= issued && t > (a.apiLast || 0)) a.apiLast = t;
              }
            }
          }
          return track({
            data: {
              ...visible,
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
          ["add_comment", "add_reply"].includes(r.params?.name) &&
          r.params.arguments?.id
        : ["comment", "remove", "final"].includes(op) && x.id;
      if (changedPost) {
        ctx.waitUntil(
          api.channel("comments-" + changedPost).httpSend("changed", {})
            .catch(() => console.warn("Comment broadcast failed")),
        );
      }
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
};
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
