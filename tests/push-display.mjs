import test from "node:test";
import assert from "node:assert/strict";
import { deliveries } from "../push.ts";

test("Space-specific private notifications and click destinations",async ()=>{
  const u={id:"u",active:true,devices:[{}]}, a={id:"a",name:"비전"};
  const d={users:[u,a],spaces:[{id:"s",owner:"u",members:["u"],name:"우리가족"},{id:"p",private:true,members:["u"],owner:"u"}],posts:[],alerts:[]};
  const chat={space:"s",author:"a",to:["u"],read:[],body:"SECRET"};
  u.chat=[chat];
  const get=m=>deliveries(d,new Set(),m)[0].payload;
  const first=get(chat);
  assert.equal(first.text,"우리가족 공동공간 단톡방에 새 메시지가 도착했습니다.");
  assert.equal(first.detail,"");
  u.pushPreview=true;
  assert.equal(get(chat).detail,"비전");
  assert.ok(!JSON.stringify(get(chat)).includes("SECRET"));
  d.posts.push({id:"post",space:"p",people:["u"],title:"제목",comments:[{id:"c",body:"SECRET"}]});
  d.alerts.push({id:"event",to:"u",post:"post",from:"a",source:"post",type:"새 의제"});
  assert.equal(get().text,"개인공간에 새 게시글이 등록되었습니다.");
  d.alerts[0].source="c";
  const second=get();
  assert.equal(second.detail,"비전 · 제목");
  assert.ok(!JSON.stringify(second).includes("SECRET"));
  const events={},seen=[],scope="https://example.org/app/";
  let url;
  globalThis.self={addEventListener:(k,v)=>events[k]=v,registration:{scope,showNotification:(_,opts)=>seen.push(opts)},navigator:{},clients:{matchAll:async()=>[],openWindow:v=>url=v}};
  await import("../public/sw.js");
  for(const item of [first,second]){
    let work;
    const waitUntil=p=>work=p;
    events.push({data:{json:()=>item},waitUntil});
    await work;
    events.notificationclick({notification:{...seen.at(-1),close(){}},waitUntil});
    await work;
    assert.equal(url,scope+(item===first?"#push/chat/s":"#post/c"));
  }
  assert.notEqual(seen[0].tag,seen[1].tag);
});
