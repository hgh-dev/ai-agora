type Word={str:string,x:number,y:number,h:number,right:number}
export function lineText(row:Word[]){
  return row.map((w,i)=>{
    if(!i)return w.str
    const prev=row[i-1],gap=(w.x-prev.right)/Math.min(w.h,prev.h)
    return (gap>1.5?'\t':gap>.13?' ':'')+w.str
  }).join('')
}

// Only split clearly ruled bands. Never discard words outside a detected cell.
export function tableText(lines:Word[][],canvas:HTMLCanvasElement,scale:number){
  const {width,height}=canvas
  const plain=()=>lines.map(lineText).join('\n')
  if(!lines.length || width*height>6000000)return plain()
  const ctx=canvas.getContext('2d')
  if(!ctx)return plain()
  const pixels=ctx.getImageData(0,0,width,height).data
  const dark=(x:number,y:number)=>pixels[(y*width+x)*4+1]<165
  const rules:number[]=[]
  for(let y=0;y<height;y++){
    let count=0
    for(let x=0;x<width;x+=3)if(dark(x,y))count++
    if(count*3>width*.28 && y-(rules.at(-1)??-6)>5)rules.push(y)
  }
  const out:string[]=[]
  let cursor=0
  for(let i=1;i<rules.length;i++){
    const top=rules[i-1],bottom=rules[i]
    const middle=(row:Word[])=>(row[0].y-row[0].h*.35)*scale
    while(cursor<lines.length && middle(lines[cursor])<top)out.push(lineText(lines[cursor++]))
    const start=cursor
    while(cursor<lines.length && middle(lines[cursor])<bottom)cursor++
    if(cursor===start)continue
    const band=lines.slice(start,cursor)
    const cuts:number[]=[]
    if(bottom-top>12)for(let x=0;x<width;x++){
      let count=0
      for(let y=top+3;y<bottom-2;y++)if(dark(x,y))count++
      if(count>(bottom-top-5)*.85 && x-(cuts.at(-1)??-10)>9)cuts.push(x)
    }
    if(!cuts.length || cuts.length>40){out.push(...band.map(lineText));continue}
    const cells=Array.from({length:cuts.length+1},()=>[] as string[])
    for(const row of band){
      const columns=cells.map(()=>[] as Word[])
      for(const w of row){
        const x=(w.x+w.right)*scale/2
        const idx=cuts.findIndex(v=>v>x)
        columns[idx<0?cuts.length:idx].push(w)
      }
      columns.forEach((words,j)=>{if(words.length)cells[j].push(lineText(words))})
    }
    const filled=cells.filter(c=>c.length)
    if(filled.length<2 || cells.filter(c=>c.length>1).length>1)out.push(...band.map(lineText))
    else out.push(filled.map(c=>c.join(' ')).join(' | '))
  }
  return out.concat(lines.slice(cursor).map(lineText)).join('\n')
}
