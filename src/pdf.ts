import {tableText} from './pdfTable'
import {api,demo} from './api'
import type {PDFDocumentProxy} from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

class Maps {
  async fetch({name}:{name:string}){
    return {cMapData:(await import('./pdfResources')).resource('cmaps/'+name+'.bcmap'),isCompressed:true}
  }
}
class Wasm {
  async fetch({filename}:{filename:string}){
    return (await import('./pdfResources')).resource('wasm/'+filename)
  }
}
export async function openPdf(blob:Blob){
  const lib=await import('pdfjs-dist')
  lib.GlobalWorkerOptions.workerSrc=worker
  return lib.getDocument({data:new Uint8Array(await blob.arrayBuffer()),isEvalSupported:false, useSystemFonts:true, isOffscreenCanvasSupported:false, useWorkerFetch:false,CMapReaderFactory:Maps,WasmFactory:Wasm}).promise
}

export async function draw(doc:PDFDocumentProxy,n:number,width:number){
  const page=await doc.getPage(n)
  const base=page.getViewport({scale:1})
  const viewport=page.getViewport({scale:Math.min(width/base.width,3200/base.height)})
  const canvas=document.createElement('canvas')
  canvas.width=Math.ceil(viewport.width)
  canvas.height=Math.ceil(viewport.height)
  await page.render({canvas,viewport}).promise
  return canvas
}

export async function pageText(doc:PDFDocumentProxy,n:number){
  const pg=await doc.getPage(n)
  const vp=pg.getViewport({scale:1})
  const words=(await pg.getTextContent()).items.flatMap(i=>{
    if(!('str' in i))return []
    const str=i.str.replaceAll('\0','').trim().replace(/[ \t]+/g,' ')
    if(!str)return []
    const [x,y]=vp.convertToViewportPoint(i.transform[4],i.transform[5])
    return [{str,x,y,h:Math.max(1,i.height),right:x+i.width}]
  }).sort((a,b)=>a.y-b.y)
  const lines:(typeof words)[]=[]
  for(const w of words){
    const row=lines.at(-1)
    if(!row || w.y-row[0].y>Math.min(w.h,row[0].h)*.37)lines.push([w])
    else row.push(w)
  }
  for(const row of lines)row.sort((a,b)=>a.x-b.x)
  return {lines,width:vp.width}
}

export async function pagePreview(doc:PDFDocumentProxy,n:number){
  const pg=await doc.getPage(n)
  const layout=await pageText(doc,n)
  for(const width of [1500,1050,720]){
    const c=await draw(doc,n,width)
    const text=tableText(layout.lines,c,c.width/layout.width)
    const imageOptional=!!text && (text.length>=32 || !(await pg.getOperatorList()).fnArray.some(op=>[82,85,86].includes(op)))
    const limit=Math.min(410000,469000-new Blob([JSON.stringify(text)]).size)
    try{
      for(const q of [.86,.74,.6,.45]){
        const jpeg=c.toDataURL('image/jpeg',q).split(',')[1]
        if(jpeg && jpeg.length<limit)return {text,jpeg,imageOptional}
      }
    }finally{c.width=0}
  }
  throw Error(n+'쪽이 너무 큽니다. 문서를 압축해 주세요.')
}

export async function uploadPdf(file:File){
  if(file.size>20*1024*1024)throw Error('PDF는 파일당 20MB까지 첨부할 수 있습니다.')
  const doc=await openPdf(file).catch(()=>{throw Error('암호가 없고 손상되지 않은 PDF를 선택하세요.')})
  try{
    if(doc.numPages>2000)throw Error('PDF는 2,000쪽까지 첨부할 수 있습니다.')
    const f=await api('upload',{},file)
    if(demo)return f
    let pages:{text:string,jpeg?:string}[]=[],start=1,size=0
    const flush=async(last:boolean)=>{
      await api('pdfIndex',{file:f.id,start,pages,last})
      start+=pages.length; pages=[];size=0
    }
    for(let n=1;n<=doc.numPages;n++){
      const pg=await doc.getPage(n)
      const entry=await pagePreview(doc,n)
      const len=new Blob([JSON.stringify(entry)]).size
      if(len>470000)throw Error(n+'쪽의 내용이 너무 큽니다. 문서를 압축해 주세요.')
      if(size+len>475000 && pages.length)await flush(false)
      pages.push(entry);size+=len+1
      pg.cleanup()
    }
    await flush(true)
    return {...f,pages:doc.numPages}
  }finally{await doc.destroy()}
}
