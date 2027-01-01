<script setup lang="ts">
import {ref,onMounted,onBeforeUnmount,watch,nextTick} from 'vue'
import {ChevronLeft,ChevronRight,Download,Maximize2,Minimize2,ZoomIn,ZoomOut} from 'lucide-vue-next'
import {api,demo} from './api'
import {tableText} from './pdfTable'
import {openPdf,draw,pageText} from './pdf'
import type {Row} from './core'
const props=defineProps<{file:Row,space?:string}>()
const emit=defineEmits(['loaded'])
const wrap=ref<HTMLElement>(),host=ref<HTMLElement>(),dialog=ref<HTMLDialogElement>()
const n=ref(1),total=ref(0),zoom=ref(1),full=ref(false),error=ref(''),loading=ref(false)
let doc:Awaited<ReturnType<typeof openPdf>>|undefined,blob:Blob|undefined,seq=0,dead=false,timer:number,observer:IntersectionObserver
let lastPage=0,lastText=''
async function render(){
  const key=++seq
  await nextTick()
  if(!doc||!host.value||dead)return
  loading.value=true
  try{
    const c=await draw(doc,n.value,Math.min(2400,(full.value?1500:900)*zoom.value))
    if(key!==seq||dead||!host.value)return
    c.style.cssText='display:block;width:'+zoom.value*100+'%;height:auto;margin:auto'
    c.setAttribute('aria-hidden','true')
    const layer=document.createElement('div')
    layer.style.cssText='position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:pre-wrap'
    host.value.replaceChildren(c,layer);host.value.scrollTo(0,0)
    const page=n.value
    if(lastPage!==page){
      let text=''
      if(!demo){
        try{text=(await api('pdfPage',{file:props.file.id,space:props.space,page})).text}catch{}
      }
      if(key!==seq||dead)return
      if(!text){
        try{
          const layout=await pageText(doc,page)
          text=tableText(layout.lines,c,c.width/layout.width)
        }catch{}
      }
      if(key!==seq||dead)return
      lastPage=page;lastText=text
    }
    layer.textContent=lastText||'텍스트가 없는 이미지 페이지입니다.' 
    emit('loaded')
  }catch{if(!dead)error.value='페이지를 표시할 수 없습니다.'}
  finally{if(key===seq)loading.value=false}
}
async function load(){
  loading.value=true
  try{
    const b:Blob=await api('file',{file:props.file.id,space:props.space})
    if(dead)return
    blob=b
    const pdf=await openPdf(b)
    if(dead){void pdf.destroy();return}
    doc=pdf;total.value=pdf.numPages
    await render()
  }catch{if(!dead)error.value='PDF를 열 수 없습니다.'}
  finally{loading.value=false}
}
function save(){
  if(!blob)return
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=props.file.name;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
function toggle(){
  if(full.value)dialog.value?.close()
  else{dialog.value?.showModal();full.value=true}
}
function dispose(){
  dead=true;seq++;observer?.disconnect();void doc?.destroy();blob=undefined;host.value?.replaceChildren();dialog.value?.close()
}
watch([n,zoom,full],render)
onMounted(()=>{
  if(props.file.until!==undefined){
    const ms=props.file.until-Date.now()
    const expire=()=>{error.value='보관 기간 7일이 지났습니다.';dispose()}
    if(ms<=0)return expire()
    timer=window.setTimeout(expire,ms)
  }
  observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){observer.disconnect();void load()}},{rootMargin:'180px'})
  observer.observe(wrap.value!)
})
onBeforeUnmount(()=>{clearTimeout(timer);dispose()})
</script>
<template>
<div ref="wrap" class="pdfWrap" @click.stop @keydown.stop>
  <dialog ref="dialog" class="pdfFull" aria-label="PDF 전체화면" @close="full=false"/>
  <Teleport v-if="dialog" :to="dialog" :disabled="!full">
    <section class="pdfPane" :class="{expanded:full}">
      <div class="pdfName"><span>{{file.name}}</span><button v-if="full && error" type="button" @click="toggle">닫기</button><button type="button" title="PDF 다운로드" :disabled="!blob" @click="save"><Download/></button></div>
      <div v-if="!error" class="pdfTools">
        <button type="button" title="이전 페이지" :disabled="n<=1" @click="n--"><ChevronLeft/></button>
        <span>{{total?n+' / '+total:'준비 중'}}</span>
        <button type="button" title="다음 페이지" :disabled="n>=total" @click="n++"><ChevronRight/></button>
        <button type="button" title="축소" :disabled="zoom<=1" @click="zoom-=.5"><ZoomOut/></button>
        <button type="button" title="확대" :disabled="zoom>=3" @click="zoom+=.5"><ZoomIn/></button>
        <button type="button" :title="full?'전체화면 닫기':'PDF 전체화면'" @click="toggle"><Minimize2 v-if="full"/><Maximize2 v-else/></button>
      </div>
      <small v-if="error">{{error}}</small>
      <div v-else ref="host" role="group" class="pdfPage" :aria-busy="loading" :aria-label="n+'쪽'"/>
    </section>
  </Teleport>
</div>
</template>
<style scoped>
.pdfWrap{margin:8px 0;min-width:0;max-width:100%;white-space:normal}
.pdfPane{background:var(--card);color:var(--ink);border:1px solid var(--border);border-radius:12px;overflow:hidden;display:flex;flex-direction:column;font-size:13px}
.pdfName,.pdfTools{display:flex;align-items:center;gap:2px;padding:3px 6px;flex-wrap:wrap}
.pdfName{flex-wrap:nowrap;font-weight:600;border-bottom:1px solid var(--border)}
.pdfName span{flex:1;overflow-wrap:anywhere}
.pdfTools{justify-content:center;font-variant-numeric:tabular-nums}
.pdfPane button{display:grid;place-items:center;color:inherit;padding:0;width:32px;height:34px}
.pdfPane button:disabled{opacity:.35}
.pdfPane svg{width:17px}
.pdfPage{overflow:auto;max-height:65dvh;min-height:80px;background:#ececf2;overscroll-behavior:contain}
.pdfPage[aria-busy=true]{opacity:.65}
.pdfFull{padding:0;margin:0;border:0;width:100vw;height:100dvh;max-width:none;max-height:none}
.pdfFull::backdrop{background:#111}
.expanded{height:100%;border-radius:0;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)}
.expanded .pdfPage{flex:1;max-height:none}
.pdfPane small{padding:12px}
</style>
