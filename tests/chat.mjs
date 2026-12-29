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
