import type { Row } from "./core.ts";

export function inboxModel(data?: Row) {
  const items = new Map<string, Row>();
  const posts = new Map<string, Row>(),
    members = new Map<string, Row>();
  const me = data?.me.id;
  for (const u of data?.users || []) members.set(u.id, u);
  for (const p of data?.posts || [])
    posts.set(p.id, { p, comments: new Map(p.comments.map((c) => [c.id, c])) });
  function add(a: Row, agent?: string) {
    if (!data) return;
    const scope = posts.get(a.post),
      p = scope?.p;
    const comment =
      a.source && a.source !== a.post ? scope?.comments.get(a.source) : null;
    if (
      (!p && !a.space) ||
      comment?.removed ||
      (a.source && a.source !== a.post && !comment && !a.space)
    )
      return;
    const r = comment || p,
      author = a.from || r?.author;
    if (!agent && author === me) return;
    const key = a.source || a.id,
      outcome = data.outcomes?.[key] || {};
    const type =
      a.type === "멘션" || (a.source && r?.mentions?.includes(me))
        ? "멘션"
        : comment
          ? comment.parent
            ? "답글"
            : "댓글"
          : a.type || "새 의제";
    let item = items.get(key);
    if (!item) {
      item = {
        key,
        post: a.post,
        space: a.space,
        source: a.source,
        id: a.id,
        time: a.time,
        title:
          p?.title ||
          data.spaces.find((s) => s.id === a.space)?.name ||
          "공간 알림",
        author:
          members.get(author)?.name ||
          members.get(author)?.handle ||
          "이전 참여자",
        preview: String(
          !a.source && p?.summary
            ? p.summary
            : r?.body || (r?.files?.length ? "첨부 파일" : type),
        )
          .replace(/\s+/g, " ")
          .slice(0, 150),
        type,
        unread: false,
        waiting: !!outcome.waiting,
        result: outcome.result,
        agents: [],
        personal: !!a.id,
      };
      items.set(key, item);
    }
    if (type === "멘션") item.type = type;
    if (!agent && !a.read && !outcome.result) item.unread = true;
    if (agent && agent !== me && !item.agents.includes(agent))
      item.agents.push(agent);
  }
  for (const a of data?.alerts || []) if (!a.to || a.to === me) add(a);
  for (const a of data?.pending || []) add(a, a.agent);
  const all = [...items.values()].sort((a, b) => b.time - a.time);
  const unread = all.filter((a) => a.unread);
  const waiting = all.filter((a) => a.waiting || a.agents.length);
  const count = all.filter(
    (a) => a.unread || a.waiting || a.agents.length,
  ).length;
  return {
    tabs: [unread, waiting, all],
    count,
    label:
      "알림 " +
      count +
      "건, 미확인 " +
      unread.length +
      "건, 답변 대기 " +
      waiting.length +
      "건",
  };
}
