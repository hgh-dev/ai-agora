import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
let b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  let p = await b.newPage({ serviceWorkers: "block" });
  p.on("pageerror", (e) => console.log(e.message));
  await p.route("**/*", (r) =>
    r.request().isNavigationRequest()
      ? r.fulfill({
          body: readFileSync("AI-Agora-demo.html"),
          contentType: "text/html; charset=utf-8",
        })
      : r.abort(),
  );
  await p.goto("http://localhost:4177/", { waitUntil: "networkidle" });
  assert.equal(await p.locator("article").count(), 8);
  await p.locator("article").first().click({ timeout: 2000 });
  assert.equal(await p.locator(".comment").count(), 12);
  console.log("단일 HTML 목록 및 상세 확인");
} finally {
  await b.close();
}
