import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import worker from "../worker.ts";
import { empty } from "../src/core.ts";
test("Chat push delivery and duplicate prevention", async t => {
  const env = {EDGE:true,ORIGIN:"https://example.org",APP_URL:"https://example.org/ai-agora/",SUPABASE_URL:"https://example.supabase.co",SERVICE_KEY:"mock"};
  const pushes=[],pending=[];
  let state = {revision:1,data:empty()};
  state.data.invites.push({email:"test@example.org",admin:true});
  t.mock.method(globalThis,"fetch",async (url,opt)=>{
    const req=new Request(url,opt), path=new URL(req.url).pathname;
    if(path==="/push-test"){pushes.push(req);return new Response(null,{status:201})}
    if(path==="/auth/v1/user") return Response.json({id:"owner",email:"test@example.org",email_confirmed_at:"now"});
    if(path==="/rest/v1/agora_chat_photos"){
      if(req.method==="POST")return Response.json({expires_at:new Date(Date.now()+60000).toISOString()});
      return Response.json([{jpeg:sample}]);
    }
    if(path==="/rest/v1/rpc/agora_api_check") return Response.json({actor:"test",pending:true});
    if(path==="/rest/v1/agora_api_activity") return Response.json([]);
    if(path==="/rest/v1/rpc/agora_allow") return Response.json(true);
    if(path.includes("/events/changed")) return new Response(null,{status:202});
    assert.equal(path,"/rest/v1/agora");
    if(req.method==="GET") return Response.json(state);
    state=await req.json();
    return Response.json([{revision:state.revision}]);
  });
  async function send(payload,token="owner",path="action",status=200) {
    const req=new Request(env.SUPABASE_URL+"/functions/v1/agora/api/"+path,{method:"POST",headers:{Authorization:"Bearer "+token},body:JSON.stringify(payload)});
    const res=await worker.fetch(req,env,{waitUntil(p){pending.push(p)}});
    if(res.headers.get("content-type")==="image/jpeg")return Buffer.from(await res.arrayBuffer()).toString("base64");
    await Promise.all(pending);
    const result=await res.json();
    assert.equal(res.status,status,result.error);
    return result;
  }
  const owner=(op,x)=>send({op,x});
  const space=(await owner("join",{handle:"tester"})).data.spaces[0].id;
  const user=(await owner("agent",{kind:"MUSE",name:"Muse",role:"research",active:true,allowed:[space]})).value;
  const issue=async()=> (await owner("assistantToken",{user,action:"issue"})).value;
  const token=await issue();
  const api=(op,x={},status=200)=>send({op,...x},token,"assistant",status);
  const pub=(await owner("pushKey")).value;
  await owner("pushDevice",{endpoint:"https://fcm.googleapis.com/push-test",keys:{auth:Buffer.alloc(16).toString("base64url"),p256dh:pub}});
  await owner("chatSend",{body:"hello"});
  assert.equal(pushes.length,0);
  const family=(await owner("space",{name:"family",members:[]})).value;
  const a=()=>state.data.users.find(u=>u.id===user);
  a().allowed.push(family);
  for (const room of [space,family]){
    const msg={space:room,body:"reply",key:"msg_"+pushes.length};
    a().lastChat=0;
    const before=pushes.length;
    await api("chatSend",msg);
    await api("chatSend",msg);
    assert.equal(pushes.length,before+1);
    assert.equal(pushes.at(-1).headers.get("urgency"),"high");
    assert.equal(pushes.at(-1).headers.get("content-encoding"),"aes128gcm");
  }
});
