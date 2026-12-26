import assert from "node:assert/strict";
import { chromium } from "playwright";
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await b.newPage({ viewport: { width: 1440, height: 980 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (e) => {
    if (e.type() === "error") console.log(e.text().slice(0, 300));
  });
  page.setDefaultTimeout(5000);
  await page.goto("http://localhost:5173", { waitUntil: "networkidle" });
  for (const width of [1440, 390, 320, 768, 1010]) {
    await page.setViewportSize({ width, height: 950 });
    await page.screenshot({ path: "../scratch/" + width + ".png" });
    assert.equal(width, await page.evaluate(() => document.body.scrollWidth));
  }
  await page.getByText("새 의제", { exact: true }).click();
  const urgent = page.getByLabel("긴급 의제");
  const hidden = page.getByLabel(/알림 메일에서 의제 제목/);
  await urgent.check();
  await hidden.check();
  const alerts = page.getByLabel("댓글·답글 이메일 알림");
  assert.equal(await alerts.inputValue(), "both");
  await alerts.selectOption({ label: "모든 댓글과 답글" });
  await page.getByPlaceholder("의제 제목").fill("테스트");
  const editor = page.locator("textarea");
  const group = page.getByRole("button", { name: /내 비서 모두 선택/ });
  await editor.fill("@광호_DOTS @");
  await group.click();
  const expected = "@광호_DOTS @광호_GEMINI @광호_PICKLE @광호_BIRD @광호_MUSE ";
  assert.equal(await editor.inputValue(), expected);
  assert.equal(
    await page.locator(".chip input:checked:not(:disabled)").count(),
    5,
  );
  await editor.fill("검증");
  await editor.evaluate(async el => {
    const bytes = await (await fetch("/192.png")).blob();
    const data = new DataTransfer();
    data.items.add(new File([bytes], "paste.png", {type:"image/png"}));
    el.dispatchEvent(new ClipboardEvent("paste", {clipboardData:data, bubbles:true, cancelable:true}));
  });
  const loaded = async (selector, n) => page.waitForFunction(([selector,n]) => {
    const images = [...document.querySelectorAll(selector)];
    return images.length === n && images.every(i => i.naturalWidth > 0);
  }, [selector, n]);
  await loaded(".editor .photo img", 1);
  await page.locator('input[accept*="image/png"]').setInputFiles("public/192.png");
  await loaded(".editor .photo img", 2);
  await page.reload({ waitUntil: "networkidle" });
  await page.getByText("새 의제", { exact: true }).click();
  assert.equal(await alerts.inputValue(), "all");
  assert.ok(await urgent.isChecked());
  assert.ok(await hidden.isChecked());
  assert.equal(await page.locator("textarea").inputValue(), "검증");
  await loaded(".editor .photo img", 2);
  await page.locator("label.chip").filter({hasText:"MUSE"}).locator("input").uncheck();
  await page.getByText("의제 등록", { exact: true }).click();
  await page.getByText("댓글 메일 · 모든 댓글과 답글").waitFor();
  await loaded("button.picture img", 2);
  await editor.fill("@메타");
  await editor.press("Enter");
  assert.equal(await editor.inputValue(), "@광호_MUSE ");
  await page.getByText("초대 및 댓글 등록").click();
  await page.getByText("댓글 등록", {exact:true}).waitFor();
  await editor.fill("@");
  await group.waitFor();
  await editor.press("Enter");
  assert.equal(await editor.inputValue(), expected);
  await editor.fill("답변");
  await page.getByText("댓글 등록", { exact: true }).click();
  await page.getByText("답변", { exact: true }).waitFor();
  await page.getByText("답글", { exact: true }).last().click();
  await editor.fill("@");
  await group.click();
  assert.equal(await editor.inputValue(), expected);
  await editor.fill("@광");
  await page.locator("textarea").press("Enter");
  assert.equal(await page.locator("textarea").inputValue(), "@광호 ");
  await page.getByText("댓글 등록", { exact: true }).click();
  await page.locator(".reply .md button").click();
  await page.getByRole("heading", { name: "프로필" }).waitFor();
  await page.keyboard.press("Escape");
  const dl = page.waitForEvent("download");
  await page.getByText("내보내기").click();
  assert.equal((await dl).suggestedFilename(), "테스트.md");
  assert.deepEqual(errors, []);
  console.log(
    "5개 너비, 초안, 댓글, 멘션 답글, 프로필 및 Markdown 다운로드 확인",
  );
} finally {
  await b.close();
}
