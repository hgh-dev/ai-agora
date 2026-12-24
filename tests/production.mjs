import { preview } from "vite";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const server = await preview({ preview: { port: 4191, strictPort: true } });
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  page.setDefaultTimeout(5000);
  let ready = false;
  await page.route("**/api/config", (route) =>
    route.fulfill(
      ready
        ? {
            json: {
              url: "https://example.supabase.co",
              key: "sb_publishable_test",
            },
          }
        : { status: 503, json: { error: "서버 설정 대기" } },
    ),
  );
  await page.goto("http://localhost:4191/");
  await page.getByText("Supabase 연결 설정이 필요합니다.").waitFor();
  assert.equal(await page.locator("input").count(), 0);
  ready = true;
  await page.reload();
  await page.getByPlaceholder("초대받은 이메일").waitFor();
  assert.equal(await page.locator("article").count(), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem("agora")), null);
  console.log(
    "운영 빌드 설정 누락 시 입력 차단, 설정 후 로그인 화면, 예시 글 없음 확인",
  );
} finally {
  await browser.close();
  server.httpServer.close();
}
