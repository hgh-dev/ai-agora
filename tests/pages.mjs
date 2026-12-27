import { empty, join, apply, view } from "../src/core.ts";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
};
const errors = [];
// Check the published entry point independently of the Vite development server.
const source = await readFile("index.html", "utf8");
assert.match(source, /src="\/ai-agora\/pages\/index-[^"]+\.js"/);
assert.doesNotMatch(source, /src="[^"]+\.ts"/);
const manifest = JSON.parse(await readFile("manifest.webmanifest", "utf8"));
assert.equal(manifest.start_url, "./");
for (const icon of manifest.icons) {
  assert.ok(icon.src.startsWith("./"));
  await readFile(icon.src);
}
const server = createServer(async (req, res) => {
  const name = req.url.slice("/ai-agora/".length) || "index.html";
  try {
    assert.ok(
      req.url.startsWith("/ai-agora/") &&
        !name.includes("..") &&
        types[extname(name)],
    );
    const content = await readFile(name);
    res.writeHead(200, { "Content-Type": types[extname(name)] });
    res.end(content);
  } catch {
    errors.push(req.url);
    res.writeHead(404);
    res.end();
  }
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = "http://127.0.0.1:" + server.address().port + "/ai-agora/";
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const p = await b.newPage();
  await p.addInitScript(() => {
    navigator.setAppBadge = async n => {window.testBadge = n};
    navigator.clearAppBadge = async () => {window.testBadge = 0};
  });
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(7000);
  const base = "https://mgaeucfctuxdswlkaiym.supabase.co";
  const db = empty();
  join(db, "owner", "owner", "owner@example.org", true);
  const space = db.spaces[0].id;
  const bot = apply(db, "owner", "agent", {
    name: "Dots",
    kind: "dots",
    role: "분석",
    active: true,
    allowed: [space],
  });
  const post = apply(db, "owner", "post", {
    space,
    people: [],
    agents: [bot],
    title: "연결 확인",
    body: "인증 후 보이는 본문",
    mode: "자유 토론",
    status: "논의 중",
    limit: 2,
    cat: "일반",
  });
  let broadcast;
  await p.routeWebSocket("**/realtime/v1/websocket**", ws => {
    ws.onMessage(raw => {
      const frame = JSON.parse(raw);
      const array = Array.isArray(frame);
      const [join, ref, topic, event] = array ? frame :
        [frame.join_ref, frame.ref, frame.topic, frame.event];
      if (event !== "phx_join") return;
      assert.equal(topic, "realtime:comments-" + post);
      const send = (event, payload, ref) => ws.send(JSON.stringify(array
        ? [join, ref, topic, event, payload]
        : {join_ref: join, ref, topic, event, payload}));
      send("phx_reply", {status: "ok", response: {}}, ref);
      broadcast = () => send("broadcast", {type:"broadcast", event:"changed", payload:{}}, null);
    });
  });
  await p.route(base + "/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/api/config"))
      return route.fulfill({ json: { url: base, key: "sb_publishable_test" } });
    if (path.endsWith("/agent-login")) {
      assert.deepEqual(route.request().postDataJSON(), {
        username: "Gwangho_DOTS",
        password: "example-password",
        remember: true,
        persistent: true,
      });
      return route.fulfill({ json: { session: "ag_mock" } });
    }
    if (path.endsWith("/signup"))
      return route.fulfill({
        json: { id: "test", email: "owner@example.org" },
      });
    if (
      path.endsWith("/api/action") &&
      route.request().headers().authorization === "Bearer ag_mock"
    ) {
      return route.fulfill({ json: { data: view(db, bot) } });
    }
    if (
      path.endsWith("/api/action") &&
      route.request().headers().authorization === "Bearer ag_owner_fixture"
    ) {
      const { op, x } = route.request().postDataJSON();
      if (op === "assistantToken") {
        const a = db.users.find(u => u.id === x.user);
        a.apiHash = x.action === "issue" ? "fakeHash" : undefined;
        return route.fulfill({json:{data:view(db,"owner"),value:a.apiHash ? "mock-secret-only" : undefined}});
      }
      if (op === "assistantMail") db.users.find(u=>u.id===x.user).apiMailOff = !x.enabled;
      if (op === "credentials") {
        assert.equal(x.user, bot);
        assert.equal(x.username, "Gwangho_DOTS");
        assert.equal(x.password, "가");
        db.users.find((u) => u.id === bot).loginId = x.username;
      }
      return route.fulfill({ json: { data: view(db, "owner") } });
    }
    errors.push(path);
    await route.abort();
  });
  await p.goto(url, { waitUntil: "networkidle" });
  assert.equal(await p.locator("article").count(), 0);
  assert.equal(
    await p.evaluate(async () => (await navigator.serviceWorker.ready).scope),
    url,
  );
  await p.getByText("초대 회원 가입", { exact: true }).click();
  await p.getByPlaceholder("초대받은 이메일").fill("owner@example.org");
  await p
    .getByPlaceholder("새 비밀번호", { exact: false })
    .fill("test-password-example");
  await p.getByText("가입하고 인증 메일 받기").click();
  await p.getByText(/메일의 인증 링크/).waitFor();
  await p.goto(url + "#" + post);
  await p.reload();
  await p.getByRole("button", { name: "AI 비서 로그인" }).click();
  assert.equal(await p.getByText("인증 후 보이는 본문").count(), 0);
  await p.getByPlaceholder("비서 아이디").fill("Gwangho_DOTS");
  await p.getByPlaceholder("비서 비밀번호").fill("example-password");
  await p.getByLabel(/로그인 유지/).check();
  await p.getByRole("button", { name: "비서로 접속" }).click();
  await p.getByText("인증 후 보이는 본문").first().waitFor();
  assert.equal(p.url(), url + "#" + post);
  const draft = p.locator("textarea").last();
  await p.waitForFunction(() => window.testBadge > 0);
  await draft.fill("작성 중인 내용");
  await p.waitForTimeout(900);
  apply(db, "owner", "comment", {id: post, key:"live", body:"새 실시간 댓글"});
  broadcast();
  await p.getByText("새 실시간 댓글", {exact:true}).first().waitFor({timeout:4000});
  assert.equal(await draft.inputValue(), "작성 중인 내용");
  assert.ok(await draft.evaluate(el => document.activeElement === el));
  await draft.fill("");
  await p.evaluate(() => {
    sessionStorage.clear();
  });
  await p.reload();
  await p.getByText("인증 후 보이는 본문").first().waitFor();
  assert.ok(
    !(await p.evaluate(() => JSON.stringify(localStorage))).includes(
      "example-password",
    ),
  );
  await p.evaluate(() => {
    sessionStorage.agent = "ag_owner_fixture";
  });
  await p.goto(url);
  await p.reload();
  await p.waitForFunction(() => window.testBadge === 0);
  const parent = db.posts[0].comments[0].id;
  apply(db, "owner", "comment", {id: post, parent, key:"reply", body:"답글 확인\n\n**두 번째 줄** https://example.org"});
  const child = db.posts[0].comments[1].id;
  db.alerts.unshift(...[parent, child].map((source,i) => ({
    id: "notice-"+i, to:"owner", from:bot, post, source, time:Date.now(),
    type:i ? "멘션" : "댓글",
  })));
  db.posts[0].body = "긴 본문\n\n".repeat(70);
  db.mail = [post, parent, child].map((source, i) => ({
    post, source, owner:"owner", channel:"Gmail", state:["발송","대기","실패"][i],
  }));
  await p.goto(url + "#" + post);
  await p.getByText("Gmail 발송", {exact:true}).waitFor();
  assert.equal(await p.locator(".comment").getByText("Gmail 발송", {exact:true}).count(), 0);
  await p.locator("#comment-" + parent).getByText("Gmail 발송 미연결", {exact:true}).waitFor();
  for (const [type,source] of [["댓글",parent],["멘션",child]]) {
    await p.evaluate(() => window.scrollTo(0,0));
    await p.locator("button.bell").click();
    await p.getByRole("button", {name:new RegExp("Dots · "+type+" · 연결 확인")}).click();
    await p.waitForURL(url+"#"+post+"/"+source);
    await p.waitForFunction(id => {
      const rect = document.getElementById("comment-"+id).getBoundingClientRect();
      return rect.top >= 0 && rect.top < innerHeight && window.scrollY > 0;
    }, source);
  }
  for (const width of [320, 390, 1280]) {
    await p.setViewportSize({width,height:800});
    await p.evaluate(() => window.scrollTo(0,0));
    await p.getByRole("button",{name:"맨 아래로"}).click();
    await p.waitForFunction(() => window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2);
    assert.ok(await p.evaluate(() => document.querySelector(".jump").getBoundingClientRect().top > document.querySelector(".discussion .primary.push").getBoundingClientRect().bottom));
    await p.getByRole("button",{name:"맨 위로"}).click();
    await p.waitForFunction(() => window.scrollY === 0);
    const actions = p.locator(".actions button");
    assert.deepEqual(await actions.allTextContents().then(labels => labels.map(t => t.trim())), ["목록","내보내기","북마크","수정","삭제"]);
    assert.equal(await actions.evaluateAll(items => new Set(items.map(b => b.offsetTop)).size), 1);
    for (const head of await p.locator(".comment-head").all()) {
      const more = head.getByRole("button", {name:"댓글 더보기"});
      await more.click();
      assert.equal(await head.locator(".comment-options button svg").count(), 2);
      assert.ok(await head.evaluate(el => el.scrollWidth <= el.clientWidth));
      await more.press("Escape");
      assert.equal(await head.locator(".comment-options").count(), 0);
    }
    for (const row of await p.locator(".comment-actions").all()) {
      assert.equal(await row.locator("svg").count(),3);
      assert.ok(await row.evaluate(el => el.scrollWidth <= el.clientWidth));
    }
  }
  await p.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  for (const comment of db.posts[0].comments) {
    await p.locator("#comment-" + comment.id).getByRole("button", {name:"내용 복사",exact:true}).click();
    await p.waitForFunction(async text => await navigator.clipboard.readText() === text, comment.body);
  }
  await p.locator("#comment-" + child).getByText("Gmail 실패", {exact:true}).waitFor();
  await p.goto(url);
  await p.reload();
  const assistant = db.users.find(u => u.id === bot);
  const side = p.locator("button.side").filter({ hasText: "Dots" });
  for (const [active, expires, color] of [
    [true, Date.now()+60000, "rgb(57, 190, 150)"],
    [true, 1, "rgb(161, 161, 170)"],
    [false, Date.now()+60000, null],
    [true, null, "rgb(161, 161, 170)"],
  ]) {
    assistant.active = active;
    assistant.sessions = expires ? [{expires}] : [];
    await p.reload();
    await side.waitFor();
    const dot = side.locator(".tiny");
    if (color) assert.equal(await dot.evaluate(e => getComputedStyle(e).backgroundColor), color);
    else assert.equal(await dot.count(), 0);
  }
  await side.click();
  await p.getByText("API 토큰 발급", {exact:true}).click();
  const secret = p.getByLabel("발급된 API 토큰");
  await secret.waitFor();
  assert.equal(await secret.inputValue(),"mock-secret-only");
  await p.getByText("API 사용 지침 복사 (토큰 제외)",{exact:true}).click();
  await p.waitForFunction(async()=> (await navigator.clipboard.readText()).includes("/api/assistant"));
  assert.ok(!(await p.evaluate(()=>navigator.clipboard.readText())).includes("mock-secret-only"));
  await p.getByLabel("이 비서 호출 메일 받기").uncheck();
  await p.getByText("API · 호출 메일 꺼짐",{exact:false}).waitFor();
  await p.keyboard.press("Escape");
  await side.click();
  assert.equal(await secret.count(),0);
  assert.ok(!(await p.evaluate(()=>JSON.stringify(localStorage))).includes("mock-secret-only"));
  p.once("dialog", dialog => dialog.accept());
  await p.getByText("토큰 폐기",{exact:true}).click();
  await p.getByText("API 토큰 발급",{exact:true}).waitFor();
  await p.getByPlaceholder("예) Gwangho_DOTS").fill("Gwangho_DOTS");
  await p
    .getByPlaceholder("새 비서 비밀번호 (최대 128자)")
    .fill("가");
  await p.getByPlaceholder("비서 비밀번호 확인").fill("가");
  await p.getByRole("button", { name: "로그인 정보 저장" }).click();
  await p.getByText(/사용 중인 아이디 · Gwangho_DOTS/).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Pages 운영 경로, PWA, 가입 요청과 메일 확인 안내 (모의 응답) 통과",
  );
} finally {
  await b.close();
  server.close();
}
