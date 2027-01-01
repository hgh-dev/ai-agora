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
      const text=(await pg.getTextContent()).items.map(i=>'str' in i?i.str+(i.hasEOL?'\n':' '):'').join('').trim().replaceAll('\0','')
      let jpeg:string|undefined
      if(!text || (text.length<32 && (await pg.getOperatorList()).fnArray.some(op=>[82,85,86].includes(op)))){
        const c=await draw(doc,n,1280)
        for(const q of [.84,.65,.45,.25]){
          jpeg=c.toDataURL('image/jpeg',q).split(',')[1]
          if(jpeg.length<410000)break
        }
        c.width=0
      }
      const entry={text,jpeg}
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
