import test from "node:test";
import assert from "node:assert/strict";
import { empty, join, apply, view } from "../src/core.ts";
import { rpc } from "../src/mcp.ts";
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
test("개인 공간 분리와 공동 의제 권한", () => {
  const { d, x, b, id, space } = setup();
  assert.equal(view(d, "b").posts.length, 1);
  assert.equal(view(d, "b").spaces.length, 2);
  assert.throws(() =>
    apply(d, "b", "space", { id, name: "우회", members: [] }),
  );
  assert.throws(() => apply(d, "a", "post", { ...x, space: d.spaces[0].id }));
  assert.throws(() => apply(d, "a", "post", { ...x, agents: [] }));
  apply(d, "b", "agent", {
    user: b,
    name: "Dots",
    role: "비서",
    active: true,
    allowed: [],
  });
  assert.equal(view(d, b).posts.length, 0);
  assert.throws(() =>
    apply(d, "a", "comment", { id, body: "@영희_DOTS", key: "t" }),
  );
  assert.throws(() => apply(d, b, "comment", { id, body: "a", key: "t" }));
});
test("메일, 멘션 중복 방지 및 대댓글 작성자 강제", () => {
  const { d, a, b, id } = setup();
  assert.equal(d.mail.length, 2);
  assert.equal(view(d, b).alerts.length, 1);
  const x = { id, key: "r", body: "@영희_DOTS 조사", author: "b" };
  apply(d, a, "comment", x);
  apply(d, a, "comment", x);
  const p = d.posts[0];
  assert.equal(p.comments.length, 1);
  assert.equal(p.comments[0].author, a);
  apply(d, b, "comment", {
    id,
    key: "s",
    body: "검토",
    parent: p.comments[0].id,
  });
  assert.equal(d.mail.length, 2);
  assert.equal(p.comments[1].parent, p.comments[0].id);
  assert.throws(() => apply(d, b, "comment", { ...x, key: "other" }));
  assert.throws(() => apply(d, b, "post", {}));
});
test("종료, 중단, 기한 만료 및 재개", () => {
  const { d, a, id } = setup();
  for (const status of ["종료", "일시정지"]) {
    apply(d, "a", "status", { id, status });
    assert.throws(() =>
      apply(d, a, "comment", { id, key: "q", body: "hello" }),
    );
  }
  apply(d, "a", "status", { id, status: "논의 중" });
  d.posts[0].end = "2000-01-01";
  assert.throws(() => apply(d, a, "comment", { id, key: "q", body: "hello" }));
  apply(d, "a", "status", { id, status: "논의 중" });
  apply(d, a, "comment", { id, key: "q", body: "hello" });
});
test("MCP 도구, ID 위조 거절 및 비활성화", () => {
  const { d, a, id } = setup();
  const call = (name, args) =>
    rpc(d, a, {
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    });
  assert.equal(rpc(d, a, { method: "tools/list" }).result.tools.length, 18);
  assert.throws(() =>
    call("add_comment", { id, author: "a", key: "x", body: "hi" }),
  );
  call("add_comment", { id, key: "x", body: "hi" });
  assert.equal(
    JSON.parse(call("get_comments", { id }).result.content[0].text)[0].author,
    a,
  );
  apply(d, "a", "agent", {
    user: a,
    name: "Dots",
    role: "종합",
    active: false,
    allowed: [],
  });
  assert.throws(() => view(d, a));
});
test("비서 비공개 정보, 알림, 회원 비활성화", () => {
  const { d, a, b } = setup();
  apply(d, "a", "key", { user: a, hash: "private-secret" });
  assert.ok(!JSON.stringify(view(d, "b")).includes("private-secret"));
  assert.ok(!JSON.stringify(view(d, b)).includes("a@example.org"));
  apply(d, "a", "active", { user: "b", active: false });
  assert.throws(() => view(d, b));
  assert.throws(() => view(d, "b"));
});
