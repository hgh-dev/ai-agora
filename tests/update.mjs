import { chromium } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = await preview({
  build: { outDir: "../dist-demo" },
  preview: { port: 4182, strictPort: true },
});
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await b.newPage();
  let version = JSON.stringify("test-v2"),
    loads = 0;
  page.on("load", () => loads++);
  await page.goto("http://localhost:4182/", { waitUntil: "networkidle" });
  await page.evaluate(
    async () => await navigator.serviceWorker.ready.then(() => true),
  );
  await page.getByText("새 의제", { exact: true }).click();
  await page.getByPlaceholder("의제 제목").fill("보존");
  await page.route("**/version.json", (r) =>
    r.fulfill({ body: version, contentType: "application/json" }),
  );
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.waitForTimeout(300);
  assert.equal(loads, 1);
  await page.keyboard.press("Escape");
  await Promise.all([
    page.waitForEvent("load", { timeout: 6000 }),
    page.evaluate(() => window.dispatchEvent(new Event("online"))),
  ]);
  await page.waitForTimeout(700);
  assert.equal(loads, 2);
  await page.getByText("새 의제", { exact: true }).click();
  assert.equal(await page.getByPlaceholder("의제 제목").inputValue(), "보존");
  console.log(
    "서비스 워커 활성화, 작성 중 갱신 연기, 1회 갱신 및 초안 복구 확인",
  );
} finally {
  await b.close();
  server.httpServer.close();
}
