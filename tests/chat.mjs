import {seed} from '../src/demo.ts'
import {apply,view} from '../src/core.ts'
import assert from 'node:assert/strict'
const d=seed(), chat=id=>view(d,id).chat.rows, agents=view(d,'me').chat.members.filter(i=>i!=='me')
apply(d,'me','chatSend',{body:'hello'})
const id=chat('me')[0].id
assert.equal(chat('me')[0].remaining,agents.length)
assert.equal(chat('wife').length,0)
assert.throws(()=>apply(d,'wife','chatSend',{body:'private',parent:id}))
for(const a of agents){
 assert.equal(chat(a)[0].unread,true)
 apply(d,a,'chatRead',{ids:[id]})
 assert.equal(chat(a)[0].unread,false)
}
assert.equal(chat('me')[0].remaining,0)
apply(d,agents[0],'chatSend',{body:'reply',parent:id})
assert.equal(chat('me')[1].parent,id)
assert.equal(chat('me')[1].unread,true)
import {assistant} from '../assistant.ts'
const bot=agents[1]
d.users.find(u=>u.id===bot).apiHash='test'
const call=(op,x={})=>assistant(d,bot,{op,...x},'')
assert.equal(call('updates',{chat:true}).chat_unread,1)
const source=call('chat').messages[0].id
assert.equal(call('chat').unread,1)
assert.throws(()=>call('chatRead',{ids:['missing']}))
const msg={key:source,parent:source,body:'ok'}
assert.equal(call('chatSend',msg).id,call('chatSend',msg).id)
assert.equal(call('chat').unread,0)
assert.equal(chat('me').at(-1).unread,true)
assert.equal(chat('me').at(-1).parent,source)
apply(d,'me','chatSend',{body:'new'})
call('chatRead',{ids:[call('chat').messages[0].id]})
assert.equal(chat(bot).at(-1).unread,false)
assert.equal(chat(agents[0]).at(-1).unread,true)
assert.throws(()=>apply(d,agents[0],'chatDelete',{id}))
apply(d,'me','chatDelete',{id})
assert.equal(chat(bot).find(m=>m.id===id).body,'삭제된 메시지입니다')
assert.equal(chat('me').some(m=>m.parent===id),true)
apply(d,'wife','chatSend',{body:'other room'})
for(let i=0;i<100;i++) apply(d,'me','chatSend',{body:'test'})
const reset={confirm:true,last:chat('me').at(-1).id,count:chat('me').length}
assert.throws(()=>apply(d,bot,'chatReset',reset))
assert.throws(()=>apply(d,'me','chatReset',{...reset,count:0}))
apply(d,'me','chatReset',reset)
assert.equal(chat('me').length,0)
assert.equal(chat(bot).length,0)
assert.equal(chat('wife').length,1)
