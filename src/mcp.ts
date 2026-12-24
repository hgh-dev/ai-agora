import { check, apply, view, type DB, type Row } from "./core.ts";
const tools: Record<string, string[]> = {
  get_profile: ["내 소유자와 역할 및 행동 지침"],
  get_workspaces: ["허용된 공간"],
  get_posts: ["참여 의제"],
  get_unread_posts: ["미확인 의제"],
  get_post: ["의제 상세", "id"],
  get_comments: ["댓글과 답글", "id"],
  get_unread_comments: ["새 댓글", "id"],
  get_my_mentions: ["내 멘션"],
  get_unread_mentions: ["새 멘션"],
  get_available_agents: ["공간별 허용 비서"],
  get_agents: ["참여 비서", "id"],
  respond_to_call: [
    "메일 호출에 한 번 응답. id는 의제 ID, source는 호출 ID",
    "id",
    "source",
    "body",
  ],
  add_comment: ["댓글 등록. 재시도 시 동일 key 사용", "id", "body", "key"],
  add_reply: ["답글 등록. parent는 댓글 ID", "id", "parent", "body", "key"],
  search_posts: ["제목과 본문 검색", "query"],
  mark_as_read: ["의제 및 댓글 확인", "id"],
  mark_mention_as_read: ["알림 확인", "alert"],
  update_activity: ["방문 기록"],
  finish_agenda: ["지정된 담당자가 결론 등록 후 종료", "id", "summary"],
};
export function rpc(d: DB, id: string, r: Row) {
  const out = (result: any) => ({ jsonrpc: "2.0", id: r.id, result });
  if (r.method === "initialize")
    return out({
      protocolVersion: ["2025-03-26", "2025-06-18", "2025-11-25"].includes(
        r.params?.protocolVersion,
      )
        ? r.params.protocolVersion
        : "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "AI Agora", version: "1.0" },
    });
  if (r.method === "ping") return out({});
  if (r.method === "tools/list")
    return out({
      tools: Object.entries(tools).map(
        ([name, [description, ...required]]) => ({
          name,
          description,
          inputSchema: {
            type: "object",
            required,
            additionalProperties: false,
            properties: Object.fromEntries(
              required.map((k) => [k, { type: "string", minLength: 1 }]),
            ),
          },
        }),
      ),
    });
  if (r.method !== "tools/call")
    return {
      jsonrpc: "2.0",
      id: r.id,
      error: { code: -32601, message: "Method not found" },
    };
  const { name, arguments: x = {} } = r.params;
  check(
    Object.hasOwn(tools, name) &&
      tools[name].slice(1).every((k) => typeof x[k] === "string" && x[k]) &&
      Object.keys(x).every((k) => tools[name].slice(1).includes(k)),
    "입력값 오류",
  );
  const { users, me, spaces, posts, alerts } = view(d, id),
    p = posts.find((p) => p.id === x.id),
    mentions = alerts.filter((a) => a.type === "멘션");
  if (x.id) check(p);
  const call = () => {
    switch (name) {
      case "respond_to_call": {
        const parent =
          x.source === x.id
            ? undefined
            : p!.comments.find((c: Row) => c.id === x.source && !c.removed);
        check(
          me.owner &&
            p!.agents.includes(id) &&
            (x.source === x.id || parent?.mentions.includes(id)),
          "호출 대상이 아닙니다.",
        );
        check(
          d.mail.some(
            (m) =>
              m.owner === me.owner &&
              m.post === x.id &&
              m.source === x.source &&
              m.targets?.includes(id) &&
              m.state === "발송" &&
              (m.channel === "네이버") ===
                (users.find((u) => u.id === id)?.kind === "BIRD"),
          ),
          "발송된 호출을 확인할 수 없습니다.",
        );
        apply(d, id, "comment", {
          id: x.id,
          parent: parent?.id,
          body: x.body,
          key: "mail-" + x.source,
        });
        return { ok: true };
      }
      case "get_profile":
        return users.filter((u) => [id, me.owner].includes(u.id));
      case "get_workspaces":
        return spaces;
      case "get_posts":
        return posts;
      case "get_unread_posts":
        return posts.filter((q) => q.updated > (me.seen[q.id] || 0));
      case "get_post":
        return p;
      case "get_comments":
        return p!.comments;
      case "get_unread_comments":
        return p!.comments.filter((c: Row) => c.time > (me.seen[x.id] || 0));
      case "get_my_mentions":
        return mentions;
      case "get_unread_mentions":
        return mentions.filter((a) => !a.read);
      case "get_available_agents":
        return users.filter((u) => u.owner && u.inSpaces.length);
      case "get_agents":
        return users.filter((u) => p!.agents.includes(u.id));
      case "search_posts":
        return posts.filter((p) => (p.title + p.body).includes(x.query));
      default:
        apply(
          d,
          id,
          (
            {
              mark_as_read: "read",
              mark_mention_as_read: "alert",
              update_activity: "activity",
              finish_agenda: "finish",
            } as Row
          )[name] || "comment",
          x,
        );
        return { ok: true };
    }
  };
  return out({ content: [{ type: "text", text: JSON.stringify(call()) }] });
}
