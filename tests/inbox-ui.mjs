import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { empty, join, apply, view } from "../src/core.ts";

function setup() {
  const d = empty();
  join(d, "a", "광호", "a@example.org", true);
  join(d, "b", "영희", "b@example.org");
  const space = apply(d, "a", "space", { name: "가족", members: ["b"] });
  const agent = (u) =>
    apply(d, u, "agent", {
      name: "Dots",
      role: "종합",
      kind: "dots",
      active: true,
      allowed: [space],
    });
  const a = agent("a"),
    b = agent("b");
  const x = {
    space,
    agents: [a, b],
    people: ["b"],
    title: "제주",
    body: "@영희_DOTS @영희_DOTS",
    mode: "자유 토론",
    status: "논의 중",
    limit: 2,
    cat: "일반",
  };
  const id = apply(d, "a", "post", x);
  return { d, space, a, b, id, x };
}
import { chromium } from "playwright";
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const server = createServer(async (req, res) => {
  const file = req.url.split("?")[0].slice("/ai-agora/".length) || "index.html";
  if (!/^[a-zA-Z0-9_./-]+$/.test(file) || file.includes(".."))
    return res.writeHead(400).end();
  try {
    const bytes = await readFile("dist-pages/" + file);
    res.setHeader(
      "Content-Type",
      {
        js: "text/javascript",
        css: "text/css",
        html: "text/html",
        svg: "image/svg+xml",
        json: "application/json",
      }[file.split(".").pop()] || "application/octet-stream",
    );
    res.end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
try {
  for (const width of [1440, 838, 390, 320]) {
    const { d, a, id } = setup();
    const page = await browser.newPage({
      viewport: { width, height: 820 },
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.hostname === "127.0.0.1") return route.continue();
      const send = (json) =>
        route.fulfill({
          json,
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      if (url.pathname.endsWith("/config"))
        return send({ url: "https://test.supabase.co", key: "test" });
      if (url.pathname.endsWith("/agent-login"))
        return send({ session: "ag_test" });
      if (!url.pathname.endsWith("/action")) return route.abort();
      const { op, x } = req.postDataJSON();
      if (op !== "view" && op !== "agentLogout") apply(d, a, op, x);
      return send({ data: view(d, a) });
    });
    const login = async () => {
      await page.goto(
        "http://127.0.0.1:" + server.address().port + "/ai-agora/",
      );
      await page.getByText("AI 비서 로그인", { exact: true }).click();
      await page.getByPlaceholder("비서 아이디").fill("test");
      await page.getByPlaceholder("비서 비밀번호").fill("mock");
      await page.getByPlaceholder("비서 비밀번호").press("Enter");
      await page.locator(".bell").waitFor();
    };
    await login();
    const label = () => page.locator(".bell").getAttribute("aria-label");
    assert.equal(await label(), "알림 1건, 미확인 1건, 답변 대기 1건");
    apply(d, "a", "comment", { id, body: "일반 댓글", key: "one" });
    apply(d, "a", "comment", { id, body: "@광호_DOTS 확인", key: "two" });
    const source = d.posts[0].comments[1].id;
    if (width === 390)
      await page
        .locator(".inBadge")
        .getByText("3")
        .or(page.locator(".inBadge:text-is('3')"))
        .first()
        .waitFor({ timeout: 23000 });
    else await page.reload();
    await page.locator(".bell").click();
    assert.equal(await page.locator("main[inert],aside[inert]").count(),2);
    assert.equal(await page.evaluate(()=>getComputedStyle(document.body).overflow),"hidden");
    await page.keyboard.press("Escape");
    await page.locator(".bell:focus").waitFor();
    await page.locator(".bell").click();
    assert.equal(await label(), "알림 3건, 미확인 3건, 답변 대기 2건");
    await page.locator(".inGroup summary").click();
    assert.equal(await page.locator(".inVisit").count(), 3);
    assert.equal(
      await page
        .locator(".inDialog")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
      true,
    );
    for (const tab of [2, 0]) {
      await page.locator(".inTabs button").nth(tab).click();
      await page.locator(".inGroup summary").click();
      const widths = await page.locator(".inVisit").first().evaluate(el => {
        const parent = el.parentElement;
        const style = getComputedStyle(parent);
        return [el.clientWidth, parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)];
      });
      console.log(width, tab, widths);
      assert.ok(Math.abs(widths[0]-widths[1]) <= 1, "알림 내용이 행 전체 너비를 사용해야 합니다");
    }
    await page.locator(".inVisit").first().click();
    await page.locator("#comment-" + source).waitFor();
    await page.getByLabel("댓글 닫기").click();
    assert.equal(await label(), "알림 3건, 미확인 2건, 답변 대기 2건");
    await page.reload();
    await page.getByLabel("댓글 닫기").click();
    await page.locator(".bell").click();
    await page.locator(".inTabs button").nth(1).click();
    await page.locator(".inGroup summary").click();
    await page.getByText("응답 불필요", { exact: true }).first().click();
    await page.locator(".inBadge:text-is('2')").waitFor();
    await page.evaluate(() => sessionStorage.clear());
    await login();
    assert.equal(await label(), "알림 2건, 미확인 2건, 답변 대기 1건");
    await page.locator(".bell").click();
    await page.locator(".inGroup summary").click();
    if(width===1440) {
      await page.getByText("확인함으로 표시", {exact:true}).first().click();
    } else {
      await page.getByRole("button",{name:/모두 확인함으로 표시/}).click();
      await page.getByText("미확인 알림이 없습니다.").waitFor();
      assert.equal(await label(),"알림 1건, 미확인 0건, 답변 대기 1건");
      await page.locator(".inTabs button").nth(1).click();
    }
    await page.locator(".inBadge:text-is('1')").waitFor();
    if(width===320) await page.getByText(/답변 대기 모두 지우기/).click();
    else if(width===390) await page.getByText("대기에서 지우기").click();
    else await page
      .locator(".inActions button")
      .getByText("답변 완료", { exact: true })
      .click();
    await page.locator(".inBadge").waitFor({ state: "detached" });
    assert.equal(await label(), "알림 0건, 미확인 0건, 답변 대기 0건");
    assert.deepEqual(errors, []);
    await page.close();
    console.log("PASS", width);
  }
} finally {
  server.close();
  await browser.close();
}
