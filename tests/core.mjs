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
test("멘션 중복 방지 및 대댓글 작성자 강제", () => {
  const { d, a, b, id } = setup();
  assert.ok(!("mail" in d));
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

test("답변 대기는 읽은 후에도 유지되며 소유자와 비서만 조회", () => {
  const { d, a, b, id } = setup();
  apply(d, a, "read", { id });
  assert.deepEqual(
    view(d, "a").pending.map((x) => x.agent),
    [a],
  );
  assert.deepEqual(
    view(d, b).pending.map((x) => x.agent),
    [b],
  );
  assert.equal(view(d, a).pending.length, 1);
  apply(d, a, "comment", { id, key: "reply", body: "첫 의견" });
  assert.equal(view(d, "a").pending.length, 0);
  apply(d, "b", "comment", { id, key: "again", body: "@광호_DOTS 재확인" });
  assert.equal(view(d, a).pending[0].source, d.posts[0].comments[1].id);
  apply(d, "a", "status", { id, status: "일시정지" });
  assert.equal(view(d, a).pending.length, 0);
});
test("기존 의제에 작성자가 멘션한 내 비서만 초대", () => {
  const { d, id, space, b } = setup();
  const muse = apply(d,"a","agent",{kind:"MUSE",name:"Meta Muse",role:"기획",active:true,allowed:[space]});
  const x = {id, body:"@광호_MUSE 확인", key:"invite", inviteAgents:[muse]};
  assert.equal(view(d,muse).posts.length,0);
  for (const actor of ["b", b]) assert.throws(() => apply(d,actor,"comment",x));
  apply(d,"a","comment",{...x,key:"plain",body:"일반 댓글"});
  assert.equal(view(d,muse).posts.length,0);
  apply(d,"a","comment",x);
  assert.equal(view(d,muse).posts[0].comments.length,2);
  assert.ok(view(d,muse).alerts.some(a=>a.type==="멘션"));
});

test("공지 지정, 기존 글 수정 시 유지 및 해제", () => {
  const {d, id, x} = setup();
  const post = () => view(d,"a").posts.find(p => p.id === id);
  assert.equal(post().notice, false);
  apply(d,"a","post",{...x,id,notice:true});
  apply(d,"a","post",{...x,id,title:"수정한 공지"});
  assert.equal(post().notice,true);
  assert.equal(post().repealed,false);
  apply(d,"a","post",{...x,id,cat:undefined,repealed:true});
  apply(d,"a","post",{...x,id});
  assert.equal(post().repealed,true);
  apply(d,"a","post",{...x,id,repealed:false});
  assert.equal(post().repealed,false);
  assert.throws(() => apply(d,"b","post",{...x,id,notice:false}));
  apply(d,"a","post",{...x,id,notice:false});
  assert.equal(post().notice,false);
});

import { inboxModel } from "../src/inbox.ts";
import { assistant } from "../assistant.ts";
test("알림 원본 중복 제거, 비서별 읽음과 응답, API ack, 재접속",()=>{
  const {d,id,a,b}=setup();
  const inbox=u=>inboxModel(view(JSON.parse(JSON.stringify(d)),u));
  const agent=d.users.find(u=>u.id===a);
  agent.apiHash="mock";
  apply(d,"a","comment",{id,body:"새 댓글",key:"one"});
  const first=d.posts[0].comments[0].id;
  apply(d,"a","comment",{id,body:"@광호_DOTS 확인",key:"two",parent:first});
  const second=d.posts[0].comments[1].id;
  assert.ok(!("mail" in d));
  assert.equal(inbox(a).label,"알림 3건, 미확인 3건");
  assert.equal(inbox(b).tabs[0][0].type,"답글");
  const other=inbox(b).label;
  const duplicate=d.alerts.find(x=>x.source===second && x.to===a);
  d.alerts.push({...duplicate,id:"duplicate",type:"댓글"});
  assert.equal(inbox(a).count,3);
  apply(d,a,"read",{id,source:second});
  assert.equal(inbox(a).label,"알림 2건, 미확인 2건");
  assert.throws(()=>apply(d,b,"alert",{id,source:second,result:"ack"}));
  assistant(d,a,{op:"ack",ids:[id]},"");
  assert.equal(inbox(a).label,"알림 1건, 미확인 1건");
  apply(d,a,"comment",{id,parent:second,body:"답변",key:"reply"});
  assert.equal(inbox(a).label,"알림 1건, 미확인 1건");
  assert.equal(inbox(a).tabs[1].length,3);
  assert.equal(inbox(b).count,4);
  assert.equal(other,"알림 3건, 미확인 3건");
  apply(d,a,"alert",{id,source:first,result:"read"});
  assert.equal(inbox(a).count,0);
  apply(d,"a","comment",{id,body:"답글",parent:d.posts[0].comments[2].id,key:"three"});
  const third=d.posts[0].comments[3].id;
  assert.equal(inbox(a).tabs[0][0].source,third);
  apply(d,a,"alert",{id,source:third,result:"ack"});
  assert.equal(inbox(a).count,0);
  assert.equal(assistant(d,a,{op:"updates"},"").updates.some(u=>u.id===third),false);
  assert.equal(inbox(b).count,5);
});
test("소유자가 대기 알림을 지워도 비서의 요청은 유지",()=>{
 const {d,id,a}=setup();
 assert.equal(inboxModel(view(d,"a")).count,0);
 assert.equal(inboxModel(view(d,"a")).tabs[1].length,0);
 apply(d,"a","alert",{dismissWaiting:[id]});
 assert.equal(inboxModel(view(d,"a")).tabs[1].length,0);
 assert.equal(view(d,a).pending.length,1);
 apply(d,"a","comment",{id,key:"again",body:"@광호_DOTS 확인"});
 assert.equal(view(d,"a").pending.length,1);
});

test("API 공지 열람 범위, 수정별 확인, 폐지와 재시행",()=>{
  const {d,a,b,id,x}=setup();
  for(const i of [a,b]) d.users.find(u=>u.id===i).apiHash="test";
  const call=(i,op,args={})=>assistant(d,i,{op,...args},"");
  const post={...x,body:"안내",notice:true,agents:[a]};
  const n=apply(d,"a","post",post);
  assert.equal(call(b,"notices").notices[0].read_only,true);
  assert.equal(call(b,"agenda",{id:n}).body,"안내");
  assert.throws(()=>call(b,"comment",{id:n,body:"내용",key:"test"}));
  assert.equal(call(a,"updates").updates.find(e=>e.id===n).type,"notice");
  call(a,"ack",{ids:[n]});
  assert.equal(call(b,"updates").updates.some(e=>e.id===n),true);
  apply(d,"a","post",{...post,id:n,body:"수정"});
  const ev=call(a,"updates",{chat:true}).updates.find(e=>e.agenda===n);
  assert.equal(ev.type,"notice_updated");
  assert.notEqual(ev.id,n);
  call(a,"ack",{ids:[ev.id]});
  assert.equal(call(a,"updates").updates.some(e=>e.agenda===n),false);
  apply(d,"a","post",{...post,id:n,repealed:true});
  assert.equal(call(a,"notices",{status:"폐지"}).notices.length,1);
  assert.equal(call(a,"updates").updates.find(e=>e.agenda===n).notice_status,"폐지");
  assert.throws(()=>call(b,"agenda",{id:n}));
  apply(d,"a","post",{...post,id:n,repealed:false});
  assert.equal(call(b,"notices").notices.length,1);
  d.users.find(u=>u.id===b).allowed=[];
  assert.throws(()=>call(b,"agenda",{id:n}));
  assert.equal(call(b,"notices").notices.length,0);
});

test("공동방과 개인방 격리, 비서 API 답글과 의제 댓글, 탈퇴",()=>{
 const {d,space,a,b,id}=setup();
 const agent=d.users.find(u=>u.id===b);
 agent.apiHash="mock";
 const call=(op,x={})=>assistant(d,b,{op,...x},"");
 apply(d,"a","chatSend",{body:"비공개"});
 apply(d,"a","chatSend",{space,body:"공동"});
 const msg=view(d,"b").sharedChats[0].rows[0];
 assert.equal(msg.body,"공동");
 assert.equal(view(d,"b").chat.rows.length,0);
 assert.equal(view(d,"a").chat.rows.length,1);
 assert.equal(call("updates",{chat:true}).chat_rooms.find(c=>c.space===space).unread,1);
 assert.equal(call("chat",{space}).messages[0].body,"공동");
 assert.throws(()=>call("chat"));
 call("chatSend",{space,parent:msg.id,body:"답글",key:"one"});
 assert.equal(call("chat",{space}).unread,0);
 assert.equal(view(d,"a").sharedChats[0].rows[1].parent,msg.id);
 assert.equal(view(d,"b").sharedChats[0].rows[0].unread,true);
 assert.equal(call("list",{space}).agendas[0].space_name,"가족");
 assert.equal(call("agenda",{space,id}).shared,true);
 assert.throws(()=>call("agenda",{id,space:"bad"}));
 call("comment",{space,id,body:"공동 댓글",key:"second"});
 assert.equal(view(d,"a").posts[0].comments.at(-1).body,"공동 댓글");
 assert.throws(()=>apply(d,"b","chatDelete",{space,id:msg.id}));
 apply(d,"a","chatDelete",{space,id:msg.id});
 for(const person of ["a","b"]){
   const rows=view(d,person).sharedChats[0].rows;
   assert.equal(rows[0].body,"삭제된 메시지입니다");
   assert.equal(rows[0].unread,false);
   assert.equal(rows[1].parent,msg.id);
 }
 assert.equal(call("chat",{space,recent:true}).messages[0].deleted,true);
 assert.equal(view(d,"a").chat.rows[0].body,"비공개");
 const reset={space,confirm:true,count:2,last:view(d,"a").sharedChats[0].rows[1].id};
 assert.throws(()=>apply(d,"b","chatReset",reset));
 apply(d,"b","leave",{space});
 assert.throws(()=>call("chat",{space}));
 assert.throws(()=>apply(d,"b","chatSend",{space,body:"금지"}));
 assert.equal(view(d,"b").sharedChats.length,0);
 apply(d,"a","chatReset",reset);
 assert.equal(view(d,"a").chat.rows.length,1);
 assert.equal(view(d,"a").sharedChats[0].rows.length,0);
});

test("단톡방 멘션은 해당 방의 지정된 참여자에게만 표시",()=>{
 const {d,a,b,space}=setup();
 const bot=d.users.find(u=>u.id===a);
 bot.apiHash="test";
 apply(d,"a","chatSend",{space,body:"@"+bot.handle+" 확인"});
 const call=op=>assistant(d,a,{op,space,chat:true},"");
 assert.equal(call("chat").messages[0].mentioned,true);
 assert.equal(call("updates").chat_rooms.find(c=>c.space===space).mention_count,1);
 assert.equal(view(d,b).sharedChats[0].rows[0].mentioned,false);
 assert.equal(view(d,a).sharedChats[0].rows[0].mentioned,true);
});

test("가족 의제 댓글 4건 개별 및 일괄 확인 후 다른 비서와 API 처리 상태 유지",()=>{
  const {d,id,a,b}=setup();
  apply(d,a,"alert",{});
  for(let i=0;i<4;i++)apply(d,"a","comment",{id,key:"family-"+i,body:"댓글 "+i});
  const unread=u=>inboxModel(view(structuredClone(d),u)).tabs[0];
  const other=unread(b),agent=d.users.find(u=>u.id===a);
  const done=structuredClone(agent.apiDone);
  assert.equal(unread(a).length,4);
  apply(d,a,"alert",{id,source:unread(a)[0].source,result:"read"});
  assert.equal(unread(a).length,3);
  apply(d,a,"alert",{});
  assert.equal(unread(a).length,0);
  assert.deepEqual(unread(b),other);
  assert.deepEqual(agent.apiDone,done);
});

test("새 API 비서의 기존 의제 열람은 주인의 참여 범위와 허용 공간으로 제한",()=>{
  const {d,id,space}=setup();
  d.posts[0].time-=1000;
  apply(d,"a","comment",{id,body:"기존 댓글",key:"old"});
  const agent=apply(d,"a","agent",{kind:"MUSE",name:"Muse",role:"기획",active:true,allowed:[space]});
  const u=d.users.find(a=>a.id===agent);
  u.apiHash="test";
  const call=(op,x={})=>assistant(d,agent,{op,...x},"");
  assert.equal(call("list",{space}).agendas.find(p=>p.agenda===id).read_only,true);
  assert.equal(call("agenda",{id}).comments[0].body,"기존 댓글");
  assert.equal(call("updates").has_updates,false);
  assert.throws(()=>call("comment",{id,key:"old",body:"응답"}));
  assert.throws(()=>call("ack",{ids:[id]}));
  u.allowed=[];
  assert.equal(call("list").agendas.length,0);
  assert.throws(()=>call("agenda",{id}));
  u.allowed=[space];
  d.posts[0].people=["b"];
  assert.throws(()=>call("agenda",{id}));
});

test("공간·게시판별 글 번호, 이전 글 복원과 삭제 후 번호 유지",()=>{
  const {d,id,x,a}=setup();
  const no=i=>view(d,"a").posts.find(p=>p.id===i).boardNo;
  delete d.posts[0].boardNo;
  delete d.spaces.find(s=>s.id===x.space).lastAgendaNo;
  assert.equal(no(id),1);
  const post=opts=>apply(d,"a","post",{...x,...opts});
  const n=post({notice:true}), second=post({});
  assert.equal(no(n),1);
  assert.equal(no(second),2);
  post({id,title:"수정"});
  assert.equal(no(id),1);
  apply(d,"a","delete",{id:second});
  assert.equal(no(post({})),3);
  post({id,notice:true});
  assert.equal(no(id),2);
  const space=d.spaces.find(s=>s.private && s.owner==="a").id;
  assert.equal(no(post({space,agents:[],people:[],body:"개인"})),1);
  d.users.find(u=>u.id===a).apiHash="test";
  assert.equal(assistant(d,a,{op:"agenda",id},"").board_number,2);
});

test("공동공간의 비서 상태는 현재 참여자에게만 공유",()=>{
 const {d,space,b}=setup()
 const other=d.users.find(u=>u.id===b)
 Object.assign(other,{apiHash:"secret",apiIssued:10,apiLast:40,webLast:20,sessions:[{persistent:true}],loginId:"private"})
 const peer=()=>view(d,"a").users.find(u=>u.id===b)
 assert.equal(peer().apiLast,40)
 assert.equal(peer().webLast,20)
 assert.equal(peer().connected,true)
 for(const k of ["apiHash","sessions","loginId","guide","apiIssued","allowed"])assert.equal(peer()[k],undefined)
 other.sessions=[]
 assert.equal(peer().connected,false)
 other.allowed=other.allowed.filter(s=>s!==space)
 assert.equal(peer()?.apiLast,undefined)
 assert.equal(peer()?.connected,undefined)
})

import {activityHistory,activityLimit} from "../src/activity.ts"
test("비서 활동은 웹·API 조회 통합, 답글과 채팅 복원, 중복 읽음 제외",()=>{
 const {d,a,b,id,space}=setup()
 d.users.find(u=>u.id===a).apiHash="test"
 const call=(op,x={})=>assistant(d,a,{op,...x},"")
 const history=()=>activityHistory(view(d,"a"),a)
 call("updates");call("list")
 assert.equal(history().length,0)
 apply(d,a,"read",{id})
 call("agenda",{id})
 call("agenda",{id,offset:20})
 assert.equal(history().length,1)
 assert.equal(history()[0].spaceName,"가족")
 apply(d,"b","comment",{id,body:"hi",key:"hi"})
 const parent=d.posts.find(p=>p.id===id).comments[0].id
 apply(d,a,"comment",{id,parent,body:"reply",key:"reply"})
 apply(d,"b","chatSend",{space,body:"test"})
 const ids=call("chat",{space}).messages.map(m=>m.id)
 call("chatRead",{ids,space});call("chatRead",{ids,space})
 apply(d,a,"chatSend",{space,body:"hello"})
 assert.deepEqual(history().map(e=>e.op).sort(),["chatSend","comment","read"])
 assert.equal(d.events.find(e=>e.op==="chatRead").count,1)
 assert.ok(history().every(e=>e.spaceName==="가족" && !("title" in e) && e.time))
 assert.equal(activityHistory(view(d,"b"),a,space).length,3)
 d.events=[]
 assert.equal(history().length,2)
 for(let i=0;i<60;i++)apply(d,a,"chatSend",{space,body:"test"+i})
 assert.equal(history().length,50)
 assert.equal(activityLimit,50)
})
test("비서별 확인 기록은 최신 50개, 공동공간 밖에서는 비공개",()=>{
 const {d,a,x,space}=setup()
 for(let i=0;i<52;i++){
  const id=apply(d,"a","post",{...x,title:"게시글"+i})
  apply(d,a,"read",{id})
 }
 assert.equal(d.events.filter(e=>e.actor===a).length,50)
 assert.equal(activityHistory(view(d,"b"),a,space).length,50)
 apply(d,"b","leave",{space})
 assert.equal(view(d,"b").events.filter(e=>e.actor===a).length,0)
})
