export const presets = [
  ["DOTS", "ChatGPT Dots", "기획 및 종합 분석", "ChatGPT"],
  ["GEMINI", "Google Gemini", "정보 연구 및 영상 조사", "Google, YouTube"],
  ["PICKLE", "Pickle", "구매 정보 및 가격 비교", "쿠팡"],
  ["BIRD", "NAVER Bird", "국내 생활 정보 조사", "네이버 쇼핑, 지도, 페이"],
  ["MUSE", "Meta Muse", "창의적 아이디어 및 콘텐츠 기획", "Meta AI"],
];
export const states = ["논의 중", "일시정지", "종료"],
  modes = ["자유 토론", "의견 수집", "공동 조사", "지속 모니터링"];
export const mailModes: Record<string, string> = {
  all: "모든 댓글과 답글",
  both: "사람과 AI가 비서를 멘션할 때",
  human: "사람이 비서를 멘션할 때만",
  off: "끄기",
};
export function allowMentionMail(post: Row, writer: Row | undefined) {
  const mode = post.commentMail ?? "both";
  if (mode === "all") return !!writer;
  return (
    !!writer &&
    (writer.owner
      ? mode === "both"
      : (mode === "both" || mode === "human") && !!writer.notify)
  );
}
export const uid = () => crypto.randomUUID() as string;
export type Row = Record<string, any>;
export type DB = Record<
  | "users"
  | "spaces"
  | "posts"
  | "alerts"
  | "mail"
  | "files"
  | "invites"
  | "events",
  Row[]
>;
export function empty(): DB {
  return {
    users: [],
    spaces: [],
    posts: [],
    alerts: [],
    mail: [],
    files: [],
    invites: [],
    events: [],
  };
}
export function check(ok: any, msg = "접근 권한이 없습니다."): asserts ok {
  if (!ok) throw Error(msg);
}
const str = (x: any, n = 80, optional = false) => {
  check(
    typeof x === "string" && (optional || x.trim()) && x.length <= n,
    "입력값과 길이를 확인하세요.",
  );
  return x.trim();
};
const opt = (x: any, n = 200) => str(x ?? "", n, true);
const ids = (a: any[], allowed: string[]) => {
  check(
    Array.isArray(a) && a.every((i) => allowed.includes(i)),
    "허용되지 않은 대상입니다.",
  );
  return [...new Set(a)];
};
export function join(
  d: DB,
  id: string,
  handle: string,
  email: string,
  admin = false,
) {
  check(
    typeof handle === "string" &&
      /^[가-힣a-zA-Z0-9]{1,24}$/.test(handle) &&
      !d.users.some(
        (u) => u.id === id || u.handle.toLowerCase() === handle.toLowerCase(),
      ),
    "이미 사용 중이거나 잘못된 아이디입니다.",
  );
  d.users.push({
    id,
    name: handle,
    handle,
    email,
    admin,
    active: true,
    stars: [],
    seen: {},
  });
  d.spaces.push({
    id: uid(),
    owner: id,
    name: "개인 공간",
    private: true,
    members: [id],
    cats: [
      "일반",
      "AI 기술",
      "제품 구매",
      "여행",
      "개발",
      "생활",
      "가족",
      "교육",
      "홈서버 및 NAS",
    ],
  });
}
export function deadline(value: string) {
  return Date.parse(
    /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(value)
      ? value + "+09:00"
      : value,
  );
}
export function status(p: Row) {
  return p.end && deadline(p.end) <= Date.now() ? states[2] : p.status;
}
export function validSession(s: Row) {
  return s.persistent === true || s.expires > Date.now();
}

function numberPosts(d: DB) {
  const rooms = new Map(d.spaces.map(s => [s.id,s] as const));
  const missing: Row[] = [];
  for (const p of d.posts) {
    const room = rooms.get(p.space);
    if (!room) continue;
    const key = p.notice ? "lastNoticeNo" : "lastAgendaNo";
    if (!p.boardNo) missing.push(p);
    else room[key] = Math.max(room[key] || 0, p.boardNo);
  }
  for (const p of missing.reverse().sort((a,b)=>a.time-b.time))
    assignNumber(rooms.get(p.space)!, p);
}
function assignNumber(room: Row, p: Row) {
  const key = p.notice ? "lastNoticeNo" : "lastAgendaNo";
  p.boardNo = room[key] = (room[key] || 0) + 1;
}
export function scope(d: DB, id: string) {
  const me = d.users.find((u) => u.id === id),
    user = (i: string) => d.users.find((u) => u.id === i);
  check(me?.active && me && (!me.owner || user(me.owner)?.active));
  numberPosts(d);
  const spaces = d.spaces.filter(
    (s) =>
      s.members.includes(me.owner || id) &&
      (!me.owner || me.allowed.includes(s.id)),
  );
  const roster = (s: Row) =>
    d.users.filter(
      (u) =>
        u.active &&
        (u.owner
          ? user(u.owner)?.active &&
            u.allowed.includes(s.id) &&
            s.members.includes(u.owner)
          : s.members.includes(u.id)),
    );
  const posts = d.posts.filter(
    (p) =>
      spaces.some((s) => s.id === p.space) &&
      (me.owner ? p.agents.includes(id) : p.people.includes(id)),
  );
  const alerts = d.alerts.filter(
    (a) =>
      a.to === id &&
      (a.space
        ? spaces.some((s) => s.id === a.space)
        : posts.some((p) => p.id === a.post)),
  );
  return { me, user, spaces, roster, posts, alerts };
}
// A read receipt is independent of the recipient's response decision.
function receipt(me: Row, source: string, result: string, alerts: Row[]) {
  for (const a of alerts) if (a.to === me.id && a.source === source) a.read = true;
  if (!result) return;
  (me.decisions ??= {})[source] = result;
  if (me.owner && me.apiDone && !me.apiDone.includes(source)) me.apiDone.push(source);
}
function responses(p: Row, account: Row) {
  const rows = new Map<string,Row>(), own = new Set<string>(), waiting = new Set<string>();
  const done = new Set(account.apiDone || []);
  const active = status(p) === states[0], id = account.id;
  const invited = account.owner && p.agents.includes(id);
  function add(r: Row, needed: boolean) {
    const result = account.decisions?.[r.id] || (done.has(r.id) ? "ack" : "");
    if (active && needed && !result) waiting.add(r.id);
    rows.set(r.id, {result,waiting:waiting.has(r.id),time:r.time});
  }
  if (p.author !== id) add(p,invited || p.mentions?.includes(id));
  for (const c of p.comments) {
    if (c.removed) continue;
    if (c.author !== id) {
      add(c,c.mentions?.includes(id) || own.has(c.parent));
      continue;
    }
    own.add(c.id);
    const sources = [c.parent,c.responseTo];
    if (c.key?.startsWith("api-")) sources.push(c.key.slice(4));
    if (invited) {
      sources.push(p.id);
      // Legacy unthreaded answers predate per-source receipts.
      if (!c.responseTo && !c.parent) sources.push(...waiting);
    }
    for (const source of sources) {
      const item = rows.get(source);
      if (!item) continue;
      item.result = "answered";
      item.waiting = false;
      waiting.delete(source);
    }
  }
  return rows;
}
// Keep messages in the space owner's chat array so the existing photo cleanup
// trigger covers both room types. Untagged history belongs only to private chat.
export function chatRoom(d:DB,me:Row,space?:string) {
  const {spaces,roster}=scope(d,me.id);
  const room=spaces.find(s=>space===undefined?s.private:s.id===space);
  check(room,"접근할 수 없는 단톡방입니다.");
  const owner=d.users.find(u=>u.id===room.owner)!;
  const members=roster(room).map(u=>u.id);
  check(members.includes(me.id));
  const tag=room.private?undefined:room.id;
  const messages:Row[]=(owner.chat||[]).filter(m=>m.space===tag);
  return {owner,members,messages,tag,room};
}
export function view(d: DB, id: string) {
  const { me, spaces, roster, posts, alerts } = scope(d, id);
  const chats=spaces.map(room=>{
    const {members,messages}=chatRoom(d,me,room.id);
    const rows=messages.filter(m=>m.to.includes(id)).map(m=>({
      photoUntil:m.photoUntil, id:m.id, author:m.author, body:m.body, time:m.time, parent:m.parent,
      unread:!m.read.includes(id), mentions:m.mentions||[], mentioned:!!m.mentions?.includes(id),
      remaining:m.to.filter(i=>members.includes(i) && !m.read.includes(i)).length
    }));
    return {space:room.id,name:room.name,shared:!room.private,canReset:room.owner===id,members,rows};
  });
  const chat=chats.find(c=>!c.shared) || null;
  const visible = new Set(
    spaces
      .flatMap((s) => roster(s).map((u) => u.id))
      .concat(
        posts.flatMap((p) => [
          p.author,
          ...p.agents,
          ...p.comments.map((c: Row) => c.author),
        ]),
      ),
  );
  const users = d.users
    .filter(
      (u) =>
        (!me.owner && !u.owner) ||
        (!me.owner && u.owner === id) ||
        visible.has(u.id),
    )
    .map((u) => {
      const { id: i, name, handle, owner, kind, role, active, avatar } = u;
      return {
        id: i,
        name,
        handle,
        owner,
        kind,
        avatar,
        active,
        role,
        ...(i === id || u.owner === id
          ? {
              allowed: u.allowed,
              services: u.services,
              guide: u.guide,
              last: u.last,
              loginId: u.loginId,
              ...(u.owner === id ? {
                apiEnabled: !!u.apiHash, apiLast: u.apiLast, webLast: u.webLast, apiIssued:u.apiIssued,
                apiMailOff: !!u.apiMailOff, lastComment:u.lastComment,
              } : {}),
              expires: u.expires,
              connected: !!(
                (u.hash && u.expires > Date.now()) ||
                u.sessions?.some(validSession)
              ),
              commentCount: posts.reduce(
                (n, p) => n + p.comments.filter((c) => c.author === i).length,
                0,
              ),
              postCount: posts.filter((p) => p.agents.includes(i)).length,
              unread: d.alerts.filter(
                (a) =>
                  !a.read &&
                  a.to === i &&
                  a.type === "멘션" &&
                  posts.some((p) => p.id === a.post),
              ).length,
              method: u.method,
              support: u.support,
            }
          : {}),
        inSpaces: spaces.filter((s) => roster(s).includes(u)).map((s) => s.id),
      };
    });
  // A read receipt alone never resolves an invitation. Keep the latest call per agent and agenda.
  const pending: Row[] = [];
  const hidden = new Set(me.hiddenWaiting || []);
  const outcomes: Row = {};
  for (const p of posts) {
    const mine = responses(p,me);
    for (const [source,item] of mine) if (item.result || item.waiting) outcomes[source] = hidden.has(source) ? {...item,waiting:false} : item;
    for (const agent of users.filter(u => u.owner && (u.owner === id || u.id === id) &&
        u.inSpaces.includes(p.space) && p.agents.includes(u.id))) {
      const rows = agent.id === id ? mine : responses(p,d.users.find(u=>u.id===agent.id)!);
      for (const [source,item] of rows) if (item.waiting && !hidden.has(source))
        pending.push({agent:agent.id,post:p.id,source,time:item.time,title:p.title});
    }
  }
  return {
    outcomes,
    chat, sharedChats:chats.filter(c=>c.shared),
    pending: pending.sort((a, b) => b.time - a.time),
    me: {
      id,
      name: me.name,
      admin: me.admin,
      email: me.email,
      stars: me.stars,
      seen: me.seen,
      notify: me.notify,
      pushPreview: me.pushPreview === true,
      naver: me.naver,
      primaryMail: me.primaryMail !== false,
      handle: me.handle,
      owner: me.owner,
    },
    users,
    spaces,
    posts: posts.map((p): Row => ({ ...p, status: status(p) })),
    alerts,
    mail: d.mail
      .filter(
        (m) =>
          posts.some((p) => p.id === m.post && p.author === id) ||
          m.owner === id,
      )
      .map(({ post, source, state, tries, owner, channel }) => ({
        post,
        source,
        state,
        tries,
        channel: owner === id ? channel : undefined,
      })),
    events: d.events.filter(
      (e) =>
        d.users.some((u) => u.owner === id && e.actor === u.id) &&
        (!e.post || posts.some((p) => p.id === e.post)),
    ),
  };
}
export function apply(d: DB, id: string, op: string, x: Row = {}): any {
  const { me, spaces, posts, user, roster, alerts } = scope(d, id),
    now = Date.now();
  const p = posts.find((p) => p.id === x.id),
    s = spaces.find((s) => s.id === (p?.space || x.space));
  if(op==="chatReset"){
    const {owner,messages,tag}=chatRoom(d,me,x.space);
    check(owner.id===id && x.confirm===true);
    check(x.last===messages.at(-1)?.id && x.count===messages.length,"대화가 변경되었습니다. 다시 확인하세요.");
    owner.chat=(owner.chat||[]).filter(m=>m.space!==tag);
    return;
  }
  if (op === "chatSend" || op === "chatRead" || op === "chatDelete") {
    const {owner,members,messages,tag}=chatRoom(d,me,x.space);
    check(members.includes(id));
    if(op==="chatDelete"){
      const index=messages.findIndex(m=>m.id===x.id && m.author===id);
      check(index>=0,"본인이 보낸 메시지만 삭제할 수 있습니다.");
      owner.chat=owner.chat.filter(m=>m.id!==x.id);
      for(const m of messages)if(m.parent===x.id)m.parent=null;
      return;
    }
    if(op==="chatRead"){
      check(Array.isArray(x.ids));
      const visible=new Set(x.ids);
      for(const m of messages)
        if(visible.has(m.id) && m.to.includes(id) && !m.read.includes(id)) m.read.push(id);
      return;
    }
    check(!x.parent || messages.some(m=>m.id===x.parent && m.to.includes(id)));
    const body=str(x.body,2000,!!x.jpeg);
    const handles=new Set(Array.from(body.matchAll(/(?:^|\s)@([\p{L}\d_]+)/gu),m=>m[1].toLowerCase()));
    const mentions=d.users.filter(u=>members.includes(u.id) && handles.has(u.handle.toLowerCase())).map(u=>u.id);
    (owner.chat??=[]).push({space:tag,id:uid(),author:id,time:now,body,mentions,parent:x.parent||null,to:members,read:[id]});

    return;
  }
  if (op === "category") check(!x.id);
  if (op === "leave") {
    check(s && !s.private && s.owner !== id);
    s.members = s.members.filter((i) => i !== id);
    for (const a of d.users)
      if (a.owner === id) a.allowed = a.allowed.filter((i) => i !== s.id);
    return;
  }
  const human = !me.owner;
  if (!human) {
    check(["read", "comment", "activity", "alert", "finish"].includes(op));
    me.last = now;
    d.events.unshift({ actor: id, time: now, op, post: p?.id });
    const counts = new Map<string, number>();
    d.events = d.events.filter((event) => {
      const count = counts.get(event.actor) || 0;
      if (count >= 36) return false;
      counts.set(event.actor, count + 1);
      return true;
    });
  }
  if (op === "activity") return;
  if (op === "profile") {
    me.name = str(x.name, 32);
    me.avatar = opt(x.avatar, 8);
    me.notify = !!x.notify;
    if (me.admin && typeof x.naver === "string") {
      const address = x.naver.trim().toLowerCase();
      check(
        !address || /^[a-z0-9._-]{1,64}@naver[.]com$/.test(address),
        "네이버메일 주소를 확인하세요.",
      );
      me.naver = address;
      me.primaryMail = x.primaryMail !== false;
    }
    return;
  }
  if (op === "active") {
    const u = user(x.user);
    check(me.admin && u && !u.owner && u.id !== id && !u.admin);
    u.active = !!x.active;
    if (!u.active)
      for (const a of d.users.filter((a) => a.owner === u.id)) {
        delete a.hash;
        delete a.sessions;
        delete a.apiHash;
        delete a.apiLast;
        delete a.apiIssued;
        delete a.apiMailOff;
      }
    return;
  }
  if (op === "invite") {
    check(me.admin);
    const email = str(x.email, 254).toLowerCase();
    check(/^\S+@\S+\.\S+$/.test(email));
    if (!d.invites.some((i) => i.email === email)) d.invites.push({ email });
    return;
  }
  if (op === "agent") {
    let a = user(x.user);
    check(!x.user || (a && a.owner === id));
    if (!a) {
      const kind = str(x.kind, 20).toUpperCase();
      check(
        /^[A-Z][A-Z0-9]*$/.test(kind),
        "비서 종류는 영문과 숫자로 입력하세요.",
      );
      let handle = me.handle + "_" + kind,
        k = 1;
      while (d.users.some((u) => u.handle === handle))
        handle = me.handle + "_" + kind + ++k;
      a = { owner: id, id: uid(), handle, kind, stars: [], seen: {} };
      d.users.push(a);
    }
    const previousSpaces = new Set(a.allowed || []);
    Object.assign(a, {
      name: str(x.name),
      role: str(x.role, 240),
      avatar: opt(x.avatar, 8),
      services: opt(x.services),
      guide: opt(x.guide, 4000),
      method: opt(x.method),
      support: opt(x.support),
      active: !!x.active,
      allowed: ids(
        x.allowed,
        spaces.map((s) => s.id),
      ),
    });
    a.spaceJoined = Object.fromEntries(a.allowed.map(roomId => [
      roomId, previousSpaces.has(roomId) ? (a.spaceJoined?.[roomId] ?? a.apiIssued ?? 0) : now,
    ]));
    if (!a.active) {
      delete a.hash;
      delete a.sessions;
      delete a.apiHash;
      delete a.apiLast;
      delete a.apiIssued;
      delete a.apiMailOff;
    }
    return a.id;
  }
  if (op === "key") {
    const a = user(x.user);
    check(a && a.owner === id && a.active);
    a.hash = x.hash;
    a.expires = x.hash ? now + 30 * 86400000 : 0;
    return;
  }
  if (op === "space") {
    check(!x.id && (!x.space || (s && s.owner === id && !s.private)));
    const members = ids(
      [id, ...x.members],
      d.users.filter((u) => !u.owner && u.active).map((u) => u.id),
    );
    const room = s || {
      id: uid(),
      owner: id,
      cats: ["일반", "여행", "가족", "생활", "개발"],
    };
    for (const to of members)
      if (to !== id && !room.members?.includes(to))
        d.alerts.unshift({
          id: uid(),
          space: room.id,
          to,
          from: id,
          time: now,
          type: "공동 공간 초대",
        });
    Object.assign(room, {
      members,
      name: str(x.name),
      description: opt(x.description),
    });
    if (!s) d.spaces.push(room);
    for (const a of d.users)
      if (a.owner && !members.includes(a.owner))
        a.allowed = a.allowed.filter((i: string) => i !== room.id);
    return room.id;
  }
  if (op === "alert") {
    if (x.dismissWaiting) {
      check(Array.isArray(x.dismissWaiting));
      const current = view(d,id);
      const allowed = new Set(current.pending.map(row=>row.source));
      for (const source of Object.keys(current.outcomes))
        if (current.outcomes[source].waiting) allowed.add(source);
      const selected = new Set(x.dismissWaiting.filter(source=>allowed.has(source)));
      me.hiddenWaiting = [...new Set([...(me.hiddenWaiting || []), ...selected])];
      for (const a of alerts) if (selected.has(a.source)) a.read = true;
      return;
    }
    if (x.source || x.result) {
      check(p && typeof x.source === "string" && ["read","ack","answered"].includes(x.result));
      const item = responses(p,me).get(x.source);
      check(item && (item.waiting || alerts.some(a=>a.post===p.id && a.source===x.source)));
      check(x.result === "read" || item.waiting);
      receipt(me,x.source,x.result === "read" ? "" : x.result,alerts);
      return;
    }
    for (const a of alerts) if (!x.alert || a.id === x.alert) a.read = true;
    return;
  }
  check(s);
  if (op === "category") {
    check(s.owner === id);
    const name = opt(x.name, 32);
    check(!name || !s.cats.includes(name), "이미 있는 카테고리입니다.");
    if (x.old) {
      check(s.cats.includes(x.old) && x.old !== "일반");
      s.cats = s.cats.filter((c: string) => c !== x.old);
      for (const q of d.posts)
        if (q.space === s.id && q.cat === x.old) q.cat = name || "일반";
    }
    if (name) s.cats.push(name);
    return;
  }
  const available = roster(s);
  function notify(q: Row, r: Row, extra: string[] = []) {
    const targets = [
      ...new Set(
        Array.from(
          (r.body as string).matchAll(/(?:^|[^\p{L}\d_])@([\p{L}\d_]+)/gu),
          (m) => m[1].toLowerCase(),
        ),
      ),
    ].map((h) => {
      const u = available.find((u) => u.handle.toLowerCase() === h);
      check(
        u && [...q.people, ...q.agents].includes(u.id),
        "참여 권한을 확인하세요. @" + h,
      );
      return u.id;
    });
    r.mentions = targets;
    // Fan out only in-app events. Mail still uses explicit targets.
    if (r !== q) {
      if (!x.comment) extra = [...extra,...p!.agents.filter((i:string)=>available.some(u=>u.id===i))];
      for (const a of d.alerts) if (a.source === r.id) {
        if (targets.includes(a.to)) a.type = "멘션";
        else if (extra.includes(a.to) || q.agents.includes(a.to)) a.type = r.parent ? "답글" : "댓글";
      }
    }
    d.alerts = d.alerts.filter(
      (a) => a.source !== r.id || a.type !== "멘션" || targets.includes(a.to),
    );
    for (const to of new Set([...targets, ...extra]))
      if (to !== id && !d.alerts.some((a) => a.source === r.id && a.to === to))
        d.alerts.unshift({
          id: uid(),
          post: q.id,
          source: r.id,
          to,
          from: id,
          time: now,
          type: targets.includes(to) ? "멘션" : r === q ? "새 의제" : r.parent ? "답글" : "댓글",
        });
    return targets;
  }
  function mail(q: Row, agents: string[], source: string) {
    if (status(q) !== states[0]) return;
    const enabled = agents.filter(i => !user(i)?.apiMailOff);
    const owners = enabled.map((i) => user(i)?.owner);
    if (
      (source === q.id && !agents.length) ||
      (source !== q.id && q.commentMail === "all")
    )
      owners.push(q.author);
    for (const owner of new Set(owners)) {
      const u = user(owner);
      if (!u) continue;
      const local = enabled.map(i => user(i)).filter((a): a is Row => !!a && a.owner === owner);
      const primary = u.primaryMail !== false && u.email;
      const naver = u.admin && u.naver;
      const destinations = new Set(local.map(a => a.kind.toUpperCase() === "BIRD" ? naver : primary).filter(Boolean));
      if (!local.length && owner === q.author && ((!agents.length && source === q.id) || (source !== q.id && q.commentMail === "all")))
        destinations.add(primary || naver);
      for (const email of destinations)
        if (
          email &&
          !d.mail.some((m) => m.source === source && m.email === email)
        )
          d.mail.push({
            id: uid(),
            owner,
            email,
            channel: email.endsWith("@naver.com")
              ? "네이버"
              : email.endsWith("@gmail.com")
                ? "Gmail"
                : "기본",
            post: q.id,
            source,
            targets: enabled.filter((i) => user(i)?.owner === owner),
            state: "대기",
            tries: 0,
            next: now,
          });
    }
  }
  function content(r: Row) {
    r.body = str(x.body, 60000);
    r.files = ids(
      x.files || [],
      d.files
        .filter((f) => f.source === r.id || (!f.source && f.owner === id))
        .map((f) => f.id),
    ).map((i) => {
      const f = d.files.find((f) => f.id === i)!;
      f.source = r.id;
      return { id: i, name: f.name };
    });
    if (r.time !== now) r.edited = now;
  }
  if (op === "post") {
    check(!x.id || (p && p.author === id));
    const people = ids(
        [id, ...x.people],
        available.filter((u) => !u.owner).map((u) => u.id),
      ),
      agents = ids(
        x.agents,
        available.filter((u) => people.includes(u.owner)).map((u) => u.id),
      );
    check(
      ((x.notice ?? p?.notice) === true || s.cats.includes(x.cat)) &&
        modes.includes(x.mode) &&
        states.includes(x.status),
    );
    check(
      Number.isInteger(x.limit) &&
        x.limit > 0 &&
        x.limit <= 500 &&
        (!x.end || Number.isFinite(deadline(x.end))),
      "기간과 댓글 한도를 확인하세요.",
    );
    const commentMail = x.commentMail ?? p?.commentMail ?? "both";
    check(
      typeof commentMail === "string" && Object.hasOwn(mailModes, commentMail),
      "댓글 메일 설정을 확인하세요.",
    );
    const q: Row = p || {
      id: uid(),
      space: s.id,
      author: id,
      time: now,
      comments: [],
    };
    const wasNotice = !!q.notice;
    Object.assign(q, {
      title: str(x.title, 160),
      cat: s.cats.includes(x.cat) ? x.cat : s.cats[0],
      repealed: (x.notice ?? p?.notice) === true && (x.repealed ?? p?.repealed) === true,
      mode: x.mode,
      commentMail,
      notice: (x.notice ?? p?.notice) === true,
      urgent: (x.urgent ?? p?.urgent) === true,
      hideMailContent: (x.hideMailContent ?? p?.hideMailContent) === true,
      status: x.status,
      people,
      agents,
      limit: x.limit,
      end: opt(x.end),
      updated: now,
      summary: opt(x.summary, 8000),
      lead: agents.includes(x.lead) ? x.lead : id,
    });
    content(q);
    if (!p || wasNotice !== !!q.notice) assignNumber(s, q);
    if (q.notice && p) q.noticeRevision = uid();
    notify(q, q, [...people, ...agents]);
    if (!p) {
      d.posts.unshift(q);
      mail(q, agents, q.id);
    }
    me.seen[q.id] = now;
    return q.id;
  }
  check(p);
  const author = p.author === id,
    c: Row | undefined = p.comments.find((c: Row) => c.id === x.comment);
  switch (op) {
    case "star":
      me.stars = me.stars.includes(p.id)
        ? me.stars.filter((i: string) => i !== p.id)
        : [...me.stars, p.id];
      return;
    case "read":
      me.seen[p.id] = now;
      if (!x.visitOnly) {
        const source = x.source || p.id;
        check(source === p.id || p.comments.some((r:Row)=>!r.removed && r.id===source));
        receipt(me,source,"",alerts);
      }
      return;
    case "status":
      check(author && states.includes(x.status));
      p.status = x.status;
      if (x.status === states[0]) p.end = "";
      break;
    case "finish":
      check(author || (p.lead === id && status(p) === states[0]));
      p.summary = str(x.summary, 8000);
      p.status = states[2];
      for (const to of [...p.people, ...p.agents])
        if (to !== id)
          d.alerts.unshift({
            id: uid(),
            post: p.id,
            to,
            from: id,
            time: now,
            type: "최종 결론",
          });
      break;
    case "final":
      check(author && c);
      c.final = !c.final;
      break;
    case "delete":
      check(author);
      d.posts = d.posts.filter((q) => q !== p);
      d.alerts = d.alerts.filter((a) => a.post !== p.id);
      return;
    case "remove":
      check(c && c.author === id);
      Object.assign(c, {
        body: "삭제된 댓글입니다.",
        files: [],
        removed: true,
        mentions: [],
        final: false,
      });
      d.alerts = d.alerts.filter((a) => a.source !== c.id);
      break;
    case "comment": {
      const parent = p.comments.find((r: Row) => r.id === x.parent);
      check(!x.parent || parent);
      check(!x.comment || (c && !c.removed && c.author === id));
      const mine = p.comments.filter((r: Row) => r.author === id);
      const key = str(x.key, 100);
      if (mine.some((r: Row) => r.key === key)) return;
      if (!human) {
        check(status(p) === states[0], "논의가 중단되었습니다.");
        check(!c, "AI 댓글은 수정할 수 없습니다.");
        check(
          mine.length < p.limit && now - (me.lastComment || 0) >= 10000,
          "댓글 횟수 또는 빈도 제한입니다.",
        );
        check(
          !mine.some((r: Row) => r.body === x.body.trim()),
          "중복된 의견입니다.",
        );
        me.lastComment = now;
      }
      const r = c || {
        id: uid(),
        author: id,
        time: now,
        parent: parent?.id,
        key,
      };
      content(r);
      // Only the author can add their own eligible assistants via a new mention.
      const invite = ids(x.inviteAgents ?? [], available.filter(u =>
        human && !c && p.author === id && u.owner === id
      ).map(u => u.id));
      const agentsAfter = [...new Set([...p.agents, ...invite])];
      const targets = notify({ ...p, agents: agentsAfter }, r, [p.author, parent?.author].filter(Boolean));
      p.agents = agentsAfter.filter(i => p.agents.includes(i) || targets.includes(i));
      if (!c) {
        const rows = responses(p,me);
        const explicit = x.parent || x.responseTo;
        const target = explicit || (me.owner && [...rows].reverse().find(([,item]) => item.waiting)?.[0]);
        if (target && rows.has(target)) {
          r.responseTo = target;
          receipt(me,target,"answered",alerts);
        }
        if (me.owner) receipt(me,p.id,"answered",alerts);
        p.comments.push(r);
        const agents = targets.filter((i) => i !== id && user(i)?.owner);
        if (
          (agents.length || p.commentMail === "all") &&
          allowMentionMail(p, me)
        )
          mail(p, agents, r.id);
      }
      me.seen[p.id] = now;
      break;
    }
    default:
      throw Error("잘못된 요청입니다.");
  }
  p.updated = now;
}
