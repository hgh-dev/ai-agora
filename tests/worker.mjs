import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import worker from "../worker.ts";
import { empty } from "../src/core.ts";
test("PostgreSQL 마이그레이션, 직접 접근 차단, JSON 복원", async () => {
  const pg = new PGlite();
  try {
    await pg.exec(
      "create role anon;create role authenticated;create role service_role;create schema storage; create table storage.buckets(id text,name text,public boolean,file_size_limit bigint);",
    );
    await pg.exec(readFileSync("supabase/001.sql", "utf8"));
    await pg.exec("set role authenticated");
    await assert.rejects(pg.query("select data from public.agora"));
    await pg.exec(
      "reset role;update agora set data=jsonb_set(data,'{users}','[{\"name\":\"광호\"}]')",
    );
    const snap = (await pg.query("select data from agora")).rows[0].data;
    await pg.exec("truncate agora");
    await pg.query("insert into agora(id,data) values (1,$1::jsonb)", [
      JSON.stringify(snap),
    ]);
    assert.deepEqual(
      (await pg.query("select data from agora")).rows[0].data,
      snap,
    );
  } finally {
    await pg.close();
  }
});
test("Worker 인증, 비서 토큰 폐기, 첨부파일 및 발송 차단", async (t) => {
  const signals = [];
  const messages = [];
  let state = { revision: 0, data: empty() },
    sent = 0;
  const env = {
    ADMIN_EMAIL: "owner@example.org",
    ORIGIN: "https://example.org",
    SERVICE_KEY: "local-test",
    SUPABASE_URL: "https://local.supabase.co",
    FROM: "test@example.org",
    RESEND_KEY: "mock",
  };
  const pushes = [];
  const commentSignals = [];
  t.mock.method(globalThis, "fetch", async (url, opt) => {
    const req = new Request(url, opt);
    const path = new URL(req.url).pathname;
    if (path === "/push-test") {
      pushes.push(req);
      return new Response(null, {status:201});
    }
    if (path.includes("/events/changed")) {
      commentSignals.push([path, await req.json()]);
      return new Response(null, {status:202});
    }
    if (path === "/auth/v1/user")
      return Response.json({
        id: "owner",
        email: env.ADMIN_EMAIL,
        email_confirmed_at: "2025-01-01",
      });
    if (path === "/rest/v1/agora") {
      if (req.method === "GET") return Response.json(state);
      state = await req.json();
      return Response.json([{ revision: state.revision }]);
    }
    if (path.startsWith("/macros/s/")) {
      signals.push(await req.json());
      throw Error("offline");
    }
    if (path === "/emails") {
      sent++;
      messages.push(await req.clone().json());
      assert.ok(!(await req.text()).includes("비공개제목"));
      return Response.json({}, { status: sent === 1 ? 500 : 200 });
    }
    throw Error("unknown path " + path);
  });
  const pending = [];
  async function call(op, x = {}, token = "mock", path = "/api/action") {
    const payload = JSON.stringify(path === "/mcp" ? x : { op, x });
    const res = await worker.fetch(
      new Request("https://example.org" + path, {
        method: "POST",
        headers: {
          "Content-Length": String(Buffer.byteLength(payload)),
          Authorization: "Bearer " + token,
        },
        body: payload,
      }),
      env,
      { waitUntil: (p) => pending.push(p) },
    );
    await Promise.all(pending);
    return [res.status, await res.json()];
  }
  assert.equal((await call("view", {}, ""))[0], 401);
  const [status, { data }] = await call("join", { handle: "광호" });
  assert.equal(status, 200);
  const space = data.spaces[0].id;
  const agent = (
    await call("agent", {
      name: "Dots",
      kind: "dots",
      role: "기획",
      active: true,
      allowed: [space],
    })
  )[1].value;
  const key = (await call("key", { user: agent }))[1].value;
  assert.ok(key.startsWith("ag_"));
  const x = {
    title: "비공개제목",
    hideMailContent: true,
    body: "내용",
    people: [],
    agents: [agent],
    cat: "일반",
    status: "논의 중",
    mode: "공동 조사",
    limit: 4,
    space,
  };
  const id = (await call("post", x))[1].value;
  assert.equal(sent,0);
  assert.equal(
    (await call("file", { file: "unknown" }, key, "/api/file"))[0],
    400,
  );
  const endpoint = "https://fcm.googleapis.com/push-test";
  const pub = (await call("pushKey"))[1].value;
  assert.equal(pub.length,87);
  const pushDevice = {endpoint,keys:{auth:Buffer.alloc(16).toString("base64url"),p256dh:pub}};
  assert.equal((await call("pushKey",{},key))[0],400);
  assert.equal((await call("pushDevice",{...pushDevice,endpoint:"https://example.org/push-test"}))[0],400);
  assert.equal((await call("pushDevice",pushDevice))[0],200);
  assert.equal((await call("pushDevice",pushDevice))[0],200);
  assert.doesNotMatch(JSON.stringify((await call("view"))[1]), /privateKey|push-test/);
  const r = {
    id: 2,
    jsonrpc: "2.0",
    method: "tools/call",
    params: {
      name: "add_comment",
      arguments: { id, key: "once", body: "hello" },
    },
  };
  assert.equal(
    (await call("", r, key, "/mcp"))[1].result.content[0].text,
    '{"ok":true}',
  );
  assert.equal(state.data.posts[0].comments[0].author, agent);
  assert.equal(pushes.length,1);
  assert.equal(pushes[0].headers.get("content-encoding"),"aes128gcm");
  assert.equal((await call("pushDevice",{endpoint,remove:true}))[0],200);
  assert.equal(sent,0);
  await call("profile", {
    name: "광호",
  });
  const bird = (
    await call("agent", {
      name: "Bird",
      kind: "bird",
      role: "조사",
      active: true,
      allowed: [space],
    })
  )[1].value;
  const birdKey = (await call("key", { user: bird }))[1].value;
  const post = (
    await call("post", {
      ...x,
      agents: [agent, bird],
      hideMailContent: false,
      urgent: true,
      title: "제주 여행 일정",
      body: "**첫 줄**\n둘째 줄\n셋째 줄\n넷째 줄",
      end: "2099-04-03T15:30",
    })
  )[1].value;
  await call("comment", {
    id: post,
    key: "question",
    body: "@광호_BIRD 조사해 주세요",
  });
  assert.deepEqual(commentSignals.at(-1), ["/realtime/v1/api/broadcast/comments-" + post + "/events/changed", {}]);
  const source = state.data.posts[0].comments[0].id;
  const reply = {
    ...r,
    params: {
      name: "respond_to_call",
      arguments: { id: post, source, body: "@광호_DOTS 조사 결과" },
    },
  };
  assert.ok((await call("", reply, key, "/mcp"))[1].error);
  assert.equal((await call("relayKey", {}, key))[0], 400);
  assert.equal((await call("relayKey"))[0],400);
  assert.equal((await call("assistantMail",{user:agent,enabled:true}))[0],400);
  assert.equal((await call("view",{},"mail_retired"))[0],410);
  assert.equal(sent,0);
  assert.equal(worker.scheduled,undefined);
  const credentials = {
    user: agent,
    username: "Gwangho_DOTS",
    password: "example-test-password",
  };
  const login = async (password = credentials.password, remember = false) => {
    const res = await worker.fetch(
      new Request("https://example.org/api/agent-login", {
        method: "POST",
        body: JSON.stringify({ username: "gwangho_dots", password, remember, persistent: remember }),
      }),
      env,
      {},
    );
    return res.json();
  };
  assert.equal((await call("credentials", credentials, birdKey))[0], 400);
  state.data.users.push({ id: "foreign", owner: "another", active: true });
  assert.equal(
    (await call("credentials", { ...credentials, user: "foreign" }))[0],
    400,
  );
  state.data.users.pop();
  assert.equal(
    (await call("credentials", { ...credentials, password: "   " }))[0],
    400,
  );
  const saved = await call("credentials", credentials);
  assert.equal(saved[0], 200);
  assert.ok(!JSON.stringify(saved).includes("passwordHash"));
  assert.ok(!JSON.stringify(state).includes(credentials.password));
  assert.equal(
    (await call("credentials", { ...credentials, user: bird }))[0],
    400,
  );
  assert.ok((await login("wrong-password")).error);
  const first = (await login(credentials.password, true)).session;
  const savedAgent = state.data.users.find((u) => u.id === agent);
  assert.equal(savedAgent.sessions[0].persistent, true);
  assert.equal(savedAgent.sessions[0].expires, undefined);
  assert.equal(JSON.stringify(state).includes(first), false);
  const other = (await login()).session;
  assert.equal((await call("view", {}, first))[0], 200);
  const activity = async () => (await call("view"))[1].data.users.find(u=>u.id===agent).webLast;
  assert.equal(await activity(), undefined);
  assert.equal((await call("webInboxChecked", {actor:agent}))[0],400);
  assert.equal((await call("webInboxChecked", {actor:bird}, first))[0],400);
  assert.equal(await activity(), undefined);
  const beforeBell=Date.now();
  assert.equal((await call("webInboxChecked",{actor:agent,webLast:1},first))[0],200);
  const checked=await activity();
  assert.ok(checked>=beforeBell);
  await call("view",{},first);
  assert.equal(await activity(),checked);
  assert.equal((await call("agentLogout", {}, other))[0], 200);
  assert.equal((await call("webInboxChecked",{actor:agent},other))[0],401);
  assert.equal((await call("view", {}, other))[0], 401);
  assert.ok(first);
  assert.equal((await call("view", {}, first))[1].data.me.id, agent);
  assert.equal((await call("view", {}, key))[0], 401);
  await call("credentials", {
    ...credentials,
    password: "가",
  });
  assert.equal((await call("view", {}, first))[0], 401);
  assert.ok((await login()).error);
  const second = (await login("가")).session;
  assert.ok(second);
  await call("agentLogout", {}, second);
  assert.equal((await call("view", {}, second))[0], 401);
  const device = (await login("가", true)).session;
  assert.equal((await call("revokeSessions", { user: agent }))[0], 200);
  assert.equal((await call("view", {}, device))[0], 401);
  for (let i = 0; i < 6; i++) await login("too-short");
  for (let i = 0; i < 6; i++) await login("wrong-example-password");
  assert.match((await login("가")).error, /잠시/);
  await call("credentials", { user: agent, revoke: true });
  assert.ok((await login("가")).error);
  await call("key", { user: agent, revoke: true });
  assert.equal((await call("", r, key, "/mcp"))[0], 401);
});
import { archive } from "../scripts/archive.mjs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
test("백업 도구로 첨부 바이트 및 게시물 복원, 재발송 차단", async () => {
  const dir = await mkdtemp(tmpdir() + "/agora-"),
    file = dir + "/data.backup";
  const id = crypto.randomUUID(),
    store = new Map([[id, Buffer.from("첨부")]]);
  let data = {
    ...empty(),
    files: [{ id }],
    posts: [{ title: "여행" }],
    mail: [{ state: "대기" }],
    users: [{ hash: "mock" }],
  };
  const table = {
    select() {
      return this;
    },
    eq() {
      return this;
    },
    single() {
      return { data: { data, revision: 0 } };
    },
    update(row) {
      data = row.data;
      return this;
    },
  };
  const api = {
    from: () => table,
    storage: {
      from: () => ({
        download: (key) => ({ data: new Blob([store.get(key)]) }),
        upload: (key, v) => {
          store.set(key, v);
          return {};
        },
      }),
    },
  };
  try {
    await archive(api, "save", file);
    await assert.rejects(archive(api, "restore-empty", file));
    store.clear();
    data = empty();
    await archive(api, "restore-empty", file);
    assert.equal(data.posts[0].title, "여행");
    assert.equal(store.get(id).toString(), "첨부");
    assert.ok(!("mail" in data));
    assert.equal(data.users[0].hash, undefined);
  } finally {
    await rm(file, { force: true });
    await import("node:fs/promises").then((m) => m.rmdir(dir));
  }
});
test("운영 설정 확인과 서버 키 노출 방지", async () => {
  const url = "https://ai-agora.example.org/api/config";
  const config = {
    SUPABASE_URL: "https://example.supabase.co",
    PUBLISHABLE_KEY: "sb_publishable_test",
    SERVICE_KEY: "sb_secret_test",
    ADMIN_EMAIL: "example@example.org",
  };
  for (const key of ["", config.SERVICE_KEY, "private"]) {
    const r = await worker.fetch(
      new Request(url),
      { ...config, PUBLISHABLE_KEY: key },
      {},
    );
    assert.equal(r.status, 503);
    assert.ok(!(await r.text()).includes(config.SERVICE_KEY));
  }
  const ok = await worker.fetch(new Request(url), config, {});
  assert.deepEqual(await ok.json(), {
    url: config.SUPABASE_URL,
    key: config.PUBLISHABLE_KEY,
  });
  const denied = await worker.fetch(
    new Request("https://ai-agora.example.org/api/action", {
      method: "POST",
      headers: { Origin: "https://other.example.org" },
    }),
    config,
    {},
  );
  assert.equal(denied.status, 403);
  const same = await worker.fetch(
    new Request("https://ai-agora.example.org/api/action", {
      method: "POST",
      headers: { Origin: "https://ai-agora.example.org" },
    }),
    config,
    {},
  );
  assert.equal(same.status, 401);
});
test("초대 제한과 요청 제한 SQL", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      'create schema auth;create table auth.users(email text);create role anon;create role authenticated;create role service_role bypassrls;create table public.agora(id int,data jsonb);insert into public.agora values(1,\'{"invites":[{"email":"owner@example.org"}]}\');',
    );
    await db.exec(readFileSync("supabase/002.sql", "utf8"));
    await db.exec(readFileSync("supabase/003.sql", "utf8"));
    await assert.rejects(
      db.exec("insert into auth.users values('other@example.org')"),
    );
    await db.exec(
      "insert into auth.users values('owner@example.org');set role service_role",
    );
    const r = await db.query(
      "select public.agora_allow('00000000-0000-0000-0000-000000000001') ok from generate_series(1,121)",
    );
    assert.equal(r.rows[119].ok, true);
    assert.equal(r.rows[120].ok, false);
    await db.exec("reset role; grant select on public.agora to service_role");
    const agent="00000000-0000-0000-0000-000000000002";
    for (const pending of [true,false]) {
      const doc={users:[{id:"u",active:true},{id:agent,active:true,owner:"u",apiHash:"mock",allowed:["s"],apiDone:["p",pending?"old":"c"]}],
        posts:[{id:"p",agents:[agent],space:"s",status:"논의 중",comments:[{id:"c",author:"u"}]}]};
      await db.query("update public.agora set data=$1::jsonb",[JSON.stringify(doc)]);
      await db.exec("set role service_role");
      const out=await db.query("select public.agora_api_check('mock',true) ok, public.agora_api_check('invalid',true) bad");
      assert.equal(out.rows[0].ok.pending,pending);
      assert.equal(out.rows[0].bad,null);
      await db.exec("reset role");
    }
    await db.exec("set role authenticated");
    await assert.rejects(db.query("select public.agora_api_check('mock',true)"));
  } finally {
    await db.close();
  }
});
test("Edge 가입, 권한 확인, 빈 게시판", async (t) => {
  let state = { data: empty(), revision: 1 };
  state.data.invites.push({ email: "owner@example.org", admin: true });
  const env = {
    EDGE: true,
    ORIGIN: "https://hgh-dev.github.io",
    SUPABASE_URL: "https://example.supabase.co",
    SERVICE_KEY: "mock",
  };
  let email = "other@example.org";
  t.mock.method(globalThis, "fetch", async (url, opt) => {
    const req = new Request(url, opt),
      path = new URL(req.url).pathname;
    if (path === "/auth/v1/user")
      return Response.json({
        id: "owner",
        email,
        email_confirmed_at: "2025-01-01",
      });
    if (path === "/rest/v1/rpc/agora_allow") return Response.json(true);
    if (path === "/rest/v1/agora") {
      if (req.method === "GET") return Response.json(state);
      state = await req.json();
      return Response.json([{ revision: state.revision }]);
    }
    throw Error(path);
  });
  async function call(op) {
    const body = JSON.stringify({ op, x: { handle: "owner" } });
    const r = await worker.fetch(
      new Request("https://example.supabase.co/functions/v1/agora/api/action", {
        method: "POST",
        body,
        headers: {
          Authorization: "Bearer mock",
          Origin: env.ORIGIN,
          "Content-Length": String(body.length),
        },
      }),
      env,
      {},
    );
    return r.json();
  }
  assert.match((await call("join")).error, /초대/);
  email = "owner@example.org";
  assert.equal((await call("view")).error, "회원 등록");
  assert.equal((await call("join")).data.me.admin, true);
  assert.equal((await call("view")).data.posts.length, 0);
  assert.equal(state.data.invites.length, 0);
});

import vm from "node:vm";
test("비서 API 범위, 새 소식, 답글 중복 방지, 메일 및 폐기", async t => {
  const env = {EDGE:true,ORIGIN:"https://example.org",APP_URL:"https://example.org/ai-agora/",SUPABASE_URL:"https://example.supabase.co",SERVICE_KEY:"mock"};
  let state = {revision:1,data:empty()};
  state.data.invites.push({email:"test@example.org",admin:true});
  t.mock.method(globalThis,"fetch",async (url,opt)=>{
    const req=new Request(url,opt), path=new URL(req.url).pathname;
    if(path==="/auth/v1/user") return Response.json({id:"owner",email:"test@example.org",email_confirmed_at:"now"});
    if(path==="/rest/v1/agora_chat_photos"){
      if(req.method==="POST")return Response.json({expires_at:new Date(Date.now()+60000).toISOString()});
      return Response.json([{jpeg:sample}]);
    }
    if(path==="/rest/v1/rpc/agora_api_check") return Response.json({actor:"test",pending:true});
    if(path==="/rest/v1/agora_api_activity") return Response.json([]);
    if(path==="/rest/v1/rpc/agora_allow") return Response.json(true);
    if(path.includes("/events/changed")) return new Response(null,{status:202});
    assert.equal(path,"/rest/v1/agora");
    if(req.method==="GET") return Response.json(state);
    state=await req.json();
    return Response.json([{revision:state.revision}]);
  });
  async function send(payload,token="owner",path="action",status=200) {
    const req=new Request(env.SUPABASE_URL+"/functions/v1/agora/api/"+path,{method:"POST",headers:{Authorization:"Bearer "+token},body:JSON.stringify(payload)});
    const res=await worker.fetch(req,env,{waitUntil(){}});
    if(res.headers.get("content-type")==="image/jpeg")return Buffer.from(await res.arrayBuffer()).toString("base64");
    const result=await res.json();
    assert.equal(res.status,status,result.error);
    return result;
  }
  const owner=(op,x)=>send({op,x});
  const space=(await owner("join",{handle:"tester"})).data.spaces[0].id;
  const user=(await owner("agent",{kind:"MUSE",name:"Muse",role:"research",active:true,allowed:[space]})).value;
  const issue=async()=> (await owner("assistantToken",{user,action:"issue"})).value;
  const token=await issue();
  const api=(op,x={},status=200)=>send({op,...x},token,"assistant",status);
  assert.ok(token.startsWith("ag_api_"));
  assert.ok(!JSON.stringify(state).includes(token));
  await send({op:"view"},token,"action",401);
  await api("delete",{},400);
  assert.deepEqual(await api("updates"),{has_updates:false});
  const sample=Buffer.concat([Buffer.from([255,216,255]),Buffer.alloc(10000),Buffer.from([255,217])]).toString("base64");
  await owner("chatSend",{body:"",jpeg:sample});
  const photo=(await api("chat")).messages[0];
  assert.ok(photo.has_photo);
  assert.equal(await api("chatPhoto",photo.photo.request),sample);
  assert.equal((await api("chatPhoto",{id:photo.id})).jpeg,sample);
  const first=await api("chatPhoto",{id:photo.id,format:"chunk"});
  const last=await api("chatPhoto",{id:photo.id,format:"chunk",offset:first.next_offset});
  assert.equal(first.jpeg+last.jpeg,sample);
  await api("chatPhoto",{id:"missing",format:"binary"},400);
  const family=(await owner("space",{name:"가족",members:[]})).value;
  state.data.users.find(u=>u.id===user).allowed.push(family);
  await owner("chatSend",{space:family,body:"공동 사진",jpeg:sample});
  const sharedPhoto=(await api("chat",{space:family})).messages[0];
  assert.equal(await api("chatPhoto",sharedPhoto.photo.request),sample);
  await api("chatPhoto",{id:sharedPhoto.id},400);
  await api("chatPhoto",{space:family,id:photo.id},400);
  const post={title:"검증",body:"내용",space,mode:"자유 토론",people:[],agents:[user],status:"논의 중",cat:"일반",limit:5};
  const id=(await owner("post",post)).value;
  assert.ok(!("mail" in state.data));
  const hidden=(await owner("post",{...post,agents:[]})).value;
  await api("agenda",{id:hidden},400);
  await api("comment",{id:hidden,body:"실패",key:"a"},400);
  assert.equal((await api("list")).agendas.length,1);
  await owner("comment",{id,body:"@tester_MUSE 확인",key:"first"});
  await owner("comment",{id,body:"일반",key:"next"});
  const updates=await api("updates");
  assert.deepEqual(updates.summary,{agenda:1,mention:1,reply:0,comment:1,other_call:0});
  assert.deepEqual(await api("updates"),updates);
  const parent=updates.updates.find(a=>a.type==="mention").id;
  const answer={id,parent,body:"답변",key:parent};
  const result=await api("comment",answer);
  assert.equal((await api("comment",answer)).duplicate,true);
  assert.equal((await api("agenda",{id})).comments.length,3);
  assert.equal((await api("updates")).updates.length,1);
  await api("ack",{ids:updates.updates.map(a=>a.id)});
  assert.deepEqual(await api("updates"),{has_updates:false});
  await owner("comment",{id,parent:result.id,body:"후속",key:"more"});
  assert.equal((await api("updates")).summary.reply,1);
  const refreshed=await issue();
  await api("updates",{},401);
  const info=(await owner("assistantToken",{user,action:"revoke"})).data.users.find(u=>u.id===user);
  assert.ok(!info.apiEnabled && !info.apiMailOff);
  await send({op:"updates"},refreshed,"assistant",401);
});
