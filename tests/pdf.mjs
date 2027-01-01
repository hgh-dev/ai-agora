import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import worker from "../worker.ts";
import { empty } from "../src/core.ts";
test("PDF attachments and API authorization", async t => {
  const env = {EDGE:true,ORIGIN:"https://example.org",APP_URL:"https://example.org/ai-agora/",SUPABASE_URL:"https://example.supabase.co",SERVICE_KEY:"mock"};
  const parts=[],pushes=[],pending=[];
  let state = {revision:1,data:empty()};
  state.data.invites.push({email:"test@example.org",admin:true});
  t.mock.method(globalThis,"fetch",async (url,opt)=>{
    const req=new Request(url,opt), path=new URL(req.url).pathname;
    if(path==="/rest/v1/agora_pdf_parts"){
      if(req.method==="POST"){parts.push(...await req.json());return new Response(null,{status:201})}
      const q=new URL(req.url).searchParams;const rows=parts.filter(p=>p.file_id===q.get("file_id").slice(3));
      return Response.json(q.get("part").startsWith("eq")?rows.find(p=>p.part===Number(q.get("part").slice(3))):rows.filter(p=>p.part<0));
    }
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
    const result=res.headers.get("content-type")==="image/jpeg"?Buffer.from(await res.arrayBuffer()).toString("base64"):await res.json();
    assert.equal(res.status,status,result.error);
    return result;
  }
  const owner=(op,x)=>send({op,x});
  const space=(await owner("join",{handle:"tester"})).data.spaces[0].id;
  const user=(await owner("agent",{kind:"MUSE",name:"Muse",role:"research",active:true,allowed:[space]})).value;
  const issue=async()=> (await owner("assistantToken",{user,action:"issue"})).value;
  const token=await issue();
  const api=(op,x={},status=200)=>send({op,...x},token,"assistant",status);
  async function upload(){
    const req=new Request(env.SUPABASE_URL+"/functions/v1/agora/api/upload",{method:"POST",headers:{Authorization:"Bearer owner","X-Name":"test.pdf"},body:"%PDF-1.7\nexample"});
    const res=await worker.fetch(req,env,{});
    const f=await res.json();assert.equal(res.status,200,f.error)
    await owner("pdfIndex",{file:f.id,start:1,last:true,pages:[{text:"first",jpeg:"/9j/AA==",imageOptional:true},{text:"",jpeg:"/9j/abc="}]})
    return f.id
  }
  const file=await upload()
  await api("pdfPage",{file},400)
  await owner("chatSend",{body:"",pdf:file,space})
  const m=(await api("chat",{space})).messages[0]
  assert.equal((await api("pdfPage",m.pdf.request)).text,"first")
  assert.equal((await api("pdfPage",{file,space,page:2})).jpeg,"/9j/abc=")
  const page=await api("pdfPage",m.pdf.request)
  assert.equal(page.has_image,true)
  assert.equal(page.jpeg,undefined)
  assert.equal(await api("pdfPage",page.image_request),"/9j/AA==")
  assert.equal((await api("pdfPage",{...page.image_request,format:"jpeg"})).jpeg,"/9j/AA==")
  await api("pdfPage",{...page.image_request,space:"elsewhere"},400)
  const req=new Request(env.SUPABASE_URL+"/functions/v1/agora/api/file",{method:"POST",headers:{Authorization:"Bearer owner"},body:JSON.stringify({op:"file",x:{file,space}})})
  assert.equal(await (await worker.fetch(req,env,{})).text(),"%PDF-1.7\nexample")
  await owner("chatDelete",{space,id:m.id})
  await api("pdfPage",{file,space},400)
  const board=await upload(),comment=await upload()
  const id=(await owner("post",{title:"test",body:"PDF",files:[board],space,mode:"자유 토론",people:[],agents:[user],status:"논의 중",cat:"일반",limit:5})).value
  await owner("comment",{id,body:"pdf",files:[comment],key:"test"})
  const detail=await api("agenda",{id})
  for(const r of [detail,...detail.comments])assert.equal((await api("pdfPage",r.pdfs[0].request)).text,"first")
  await owner("delete",{id})
  await api("pdfPage",{file:board},400)
  await api("pdfPage",{file:comment},400)
})
test("PDF database retention and deletion",async()=>{
  const pg=new PGlite()
  try{
    await pg.exec("create role anon; create role authenticated; create role service_role; create table agora(data jsonb);insert into agora values ('{\"files\":[]}');")
    await pg.exec(readFileSync("supabase/006.sql","utf8").split("select cron.schedule")[0])
    for(const chat of [false,true]){
      const id=crypto.randomUUID()
      await pg.query("insert into agora_pdf_parts values($1,-1,'pdf',now()+interval '1 hour')",[id])
      const f={id,pdfParts:1,source:"test",until:chat?Date.now()+604800000:undefined}
      await pg.query("update agora set data=$1",[JSON.stringify({files:[f]})])
      const row=(await pg.query("select expires_at from agora_pdf_parts")).rows[0]
      if(chat)assert.ok(Math.abs(+row.expires_at-f.until)<5)
      else assert.equal(row.expires_at,null)
      await pg.exec("update agora set data='{\"files\":[]}'")
      assert.equal((await pg.query("select * from agora_pdf_parts")).rows.length,0)
    }
  }finally{await pg.close()}
})

import { tableText } from "../src/pdfTable.ts";
test("PDF ruled headers retain all cells and unruled text",()=>{
  const width=240,height=120,data=new Uint8ClampedArray(width*height*4).fill(255)
  for(let y=10;y<=50;y++)for(let x=0;x<width;x++)
    if(y===10||y===50||x===80||x===160)data[4*(y*width+x)+1]=0
  const canvas={width,height,getContext:()=>({getImageData:()=>({data})})}
  const word=(str,x,y=35)=>({str,x,y,right:x+20,h:10})
  const rows=[[word("구분",20),word("내용",100),word("참가 대상",180)],[word("본문",10,90)]]
  assert.equal(tableText(rows,canvas,1),"구분 | 내용 | 참가 대상\n본문")
})
