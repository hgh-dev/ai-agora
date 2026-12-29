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
  await page.locator(".homeFeed").waitFor();
  const original=await page.evaluate(()=>localStorage.agora);
  await page.evaluate(()=>{
    const d=JSON.parse(localStorage.agora), p=d.posts.find(p=>p.space===d.spaces[0].id);
    d.posts=Array.from({length:9},(_,i)=>({...p,id:String(i),title:"글"+i,time:1000+i,notice:i<6,end:"",status:i===7?"종료":i===8?"일시정지":"논의 중"}));
    localStorage.agora=JSON.stringify(d);
  });
  await page.reload();
  await page.locator(".homeItem").first().waitFor();
  assert.deepEqual(await page.locator(".homeItem strong").allTextContents().then(a=>a.map(t=>t.trim())),["글5","글4","글3","글2","글1","글6"]);
  await page.evaluate(d=>localStorage.agora=d,original);
  await page.reload({waitUntil:"networkidle"});
  await page.locator("nav button").filter({hasText:"공지게시판"}).click();
  assert.equal(await page.locator(".tabs").count(),0);
  await page.getByText("새 공지",{exact:true}).click();
  assert.ok(await page.locator("#comment-mail").isDisabled());
  assert.ok(await page.getByLabel(/알림 메일에서 공지 제목/).isDisabled());
  assert.equal(await page.getByText("참여 AI 비서",{exact:true}).count(),0);
  assert.equal(await page.locator(".dialog option").filter({hasText:"논의 중"}).count(),0);
  await page.getByPlaceholder("공지 제목").fill("업데이트 안내");
  await page.locator("textarea").fill("새 공지 내용");
  await page.getByText("공지 등록",{exact:true}).click();
  await page.locator("h1").filter({hasText:"업데이트 안내"}).waitFor();
  assert.equal(await page.locator(".state").count(),0);
  assert.equal(await page.getByText("결론 등록",{exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.agora).posts[0].agents.length),5);
  await page.getByText("목록",{exact:true}).click();
  for(const width of [320,390,768,1440]) {
    await page.setViewportSize({width,height:940});
    assert.ok(await page.locator(".noticeRow").first().evaluate(el=>el.scrollWidth<=el.clientWidth));
  }
  await page.setViewportSize({width:1440,height:950});
  await page.locator("nav button").filter({hasText:"의제게시판"}).click();
  assert.equal(await page.locator(".noticeRow").count(),0);
  assert.equal(await page.locator("main").getByText(/업데이트 안내/).count(),0);
  assert.equal(await page.locator(".tabs button").first().locator("span").innerText(),String(await page.locator(".board > article").count()));
  await page.getByText("새 의제",{exact:true}).click();
  assert.ok(await page.locator("#comment-mail").isDisabled());
  assert.ok(await page.getByLabel(/알림 메일에서 의제 제목/).isDisabled());
  await page.keyboard.press("Escape");
  await page.evaluate(()=>{const d=JSON.parse(localStorage.agora);d.users.find(u=>u.id==="me").notify=true;localStorage.agora=JSON.stringify(d)});
  await page.reload({waitUntil:"networkidle"});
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
  assert.equal(await page.locator(".dialog .chip .avatar").count(),0);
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

  await page.getByText("의제 등록", { exact: true }).click();
  await page.getByText("댓글 메일 · 모든 댓글과 답글").waitFor();
  await loaded("button.picture img", 2);
  await page.locator(".showComments").click();
  await editor.fill("@메타");
  await editor.press("Enter");
  assert.equal(await editor.inputValue(), "@광호_MUSE ");
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.agora).posts[0].agents.length),5);
  await page.getByText("댓글 등록",{exact:true}).click();
  await page.getByText("댓글 등록", {exact:true}).waitFor();
  await editor.fill("@");
  await group.waitFor();
  await editor.press("Enter");
  assert.equal(await editor.inputValue(), expected);
  await editor.fill("답변");
  await page.getByText("댓글 등록", { exact: true }).click();
  await page.getByText("답변", { exact: true }).waitFor();
  await page.getByText("답글", { exact: true }).first().click();
  await editor.fill("@");
  await group.click();
  assert.equal(await editor.inputValue(), expected);
  await editor.fill("@광");
  await page.locator("textarea").press("Enter");
  assert.equal(await page.locator("textarea").inputValue(), "@광호 ");
  await page.getByText("댓글 등록", { exact: true }).click();
  await page.locator(".reply .md button").waitFor();
  assert.deepEqual(await page.locator(".comment").evaluateAll(rows=>rows.map(r=>r.classList.contains("reply"))),[false,true,false]);
  await page.locator(".reply .md button").click();
  await page.getByRole("heading", { name: "프로필" }).waitFor();
  await page.keyboard.press("Escape");
  const dl = page.waitForEvent("download");
  await page.getByLabel("댓글 닫기").click();
  await page.getByText("내보내기").click();
  assert.equal((await dl).suggestedFilename(), "테스트.md");
  assert.deepEqual(errors, []);
  console.log(
    "5개 너비, 초안, 댓글, 멘션 답글, 프로필 및 Markdown 다운로드 확인",
  );
} finally {
  await b.close();
}
