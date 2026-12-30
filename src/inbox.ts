import type { Row } from "./core.ts";

export function displayName(u?:Row) {
  if (u?.owner && u.handle) return u.name?.trim() ? `${u.name.trim()}(@${u.handle})` : u.handle;
  return u?.name || u?.handle || "이전 참여자";
}

export function inboxModel(data?: Row) {
  const items = new Map<string, Row>();
  const posts = new Map<string, Row>(),
    members = new Map<string, Row>();
  const me = data?.me.id;
  for (const u of data?.users || []) members.set(u.id, u);
  for (const p of data?.posts || [])
    posts.set(p.id, { p, comments: new Map(p.comments.map((c) => [c.id, c])) });
  function add(a: Row) {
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
    if (author === me) return;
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
        spaceName: data.spaces.find(s=>s.id===p?.space)?.name,
        space: a.space,
        source: a.source,
        id: a.id,
        time: a.time,
        title:
          p?.title ||
          data.spaces.find((s) => s.id === a.space)?.name ||
          "공간 알림",
        author: displayName(members.get(author)),
        preview: String(
          !a.source && p?.summary
            ? p.summary
            : r?.body || (r?.files?.length ? "첨부 파일" : type),
        )
          .replace(/\s+/g, " ")
          .slice(0, 150),
        type,
        unread: false,
        result: outcome.result,
        personal: !!a.id,
      };
      items.set(key, item);
    }
    if (type === "멘션") item.type = type;
    if (!a.read && !outcome.result) item.unread = true;
  }
  for (const a of data?.alerts || []) if (!a.to || a.to === me) add(a);
  const all = [...items.values()].sort((a, b) => b.time - a.time);
  const unread = all.filter((a) => a.unread);
  return {
    tabs: [unread, all],
    count: unread.length,
    label: "알림 " + unread.length + "건, 미확인 " + unread.length + "건",
  };
}
