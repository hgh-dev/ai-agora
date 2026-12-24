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
test("Worker 인증, 비서 토큰 폐기, 첨부파일, 메일 재시도 (외부 HTTP 모의)", async (t) => {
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
  t.mock.method(globalThis, "fetch", async (url, opt) => {
    const req = new Request(url, opt);
    const path = new URL(req.url).pathname;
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
    if (path === "/emails") {
      sent++;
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
  assert.equal(sent, 1);
  assert.equal(state.data.mail[0].state, "재시도");
  state.data.mail[0].next = 0;
  await worker.scheduled({}, env);
  assert.equal(state.data.mail[0].state, "발송");
  assert.equal(
    (await call("file", { file: "unknown" }, key, "/api/file"))[0],
    400,
  );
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
  assert.equal(sent, 2);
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
    assert.equal(data.mail[0].state, "취소");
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
