import assert from 'node:assert/strict'
import {apply} from './src/core.ts'
import {seed} from './src/demo.ts'
const d=seed()
const [a,b]=d.users.filter(u=>u.owner==='me')
d.events=Array.from({length:500},(_,i)=>({actor:i%2?a.id:b.id,time:500-i,op:'read'}))
apply(d,a.id,'activity')
const history=id=>d.events.filter(e=>e.actor===id)
assert.equal(history(a.id).length,36)
const previous=history(b.id)
assert.equal(previous.length,36)
assert.equal(previous.at(-1).time,430)
for(let i=0;i<600;i++)apply(d,a.id,'activity')
assert.deepEqual(history(b.id),previous)
assert.equal(history(a.id).length,36)
