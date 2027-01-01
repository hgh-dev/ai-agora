import type {Row} from './core.ts'

export const activityLimit=50

// Use visible content as the source of truth for writes, including legacy messages.
export function activityHistory(data:Row,id:string,space?:string):Row[]{
  const own=data.users.some((u:Row)=>u.id===id && u.owner===data.me.id)
  if(!own && (!space || !data.users.some((u:Row)=>u.id===id && u.owner && u.inSpaces.includes(space))))return []
  const items:Row[]=[]
  const chats:Row[]=[data.chat,...data.sharedChats].filter(c=>c && (!space || c.space===space))
  const rooms=new Map(chats.map(c=>[c.space,c.shared?c.name:'개인공간']))
  const posts=new Map<string,Row>()
  for(const post of data.posts){
    if(space && post.space!==space)continue
    posts.set(post.id,post)
    for(const c of post.comments){
      if(c.author!==id || c.removed)continue
      items.push({op:'comment',time:c.time,spaceName:rooms.get(post.space)})
    }
  }
  for(const chat of chats)for(const m of chat.rows){
    if(m.author===id && !m.deleted)items.push({op:'chatSend',time:m.time,spaceName:rooms.get(chat.space)})
  }
  const seen=new Set<string>()
  for(const e of data.events){
    if(e.actor!==id)continue
    if(e.op==='read' && posts.has(e.post) && !seen.has(e.post)){
      seen.add(e.post)
      items.push({op:e.op,time:e.time,spaceName:rooms.get(posts.get(e.post)!.space)})
    }
  }
  return items.sort((a,b)=>b.time-a.time).slice(0,activityLimit)
}
