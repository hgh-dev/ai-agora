<script setup lang="ts">
import PdfViewer from './PdfViewer.vue'
import { uploadPdf } from './pdf' 
import { displayName } from "./inbox.ts";
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from "vue";
import { Reply, X, ArrowUp, ArrowDown, MessagesSquare } from "lucide-vue-next";
import ChatPhoto from "./ChatPhoto.vue";
import { Copy, Trash2, EllipsisVertical, Plus, AtSign, Image as PhotoIcon, FileText } from "lucide-vue-next";
import Avatar from "./Avatar.vue";
import type { Row } from "./core";
defineEmits(["start","move","end","dismiss"]);
const p = defineProps<{
  chat: { space:string; name:string; shared:boolean; canReset?: boolean; members: string[]; rows: Row[] };
  me: string;
  user: (id: string) => Row;
  blocked: boolean;
  run: Function;
}>();
const roomId=p.chat.space;
function runChat(op:string,x:Row,done?:Function){
  return p.run(op,{...x,space:roomId},done);
}
const log = ref<HTMLElement>(),
  input = ref<HTMLTextAreaElement>(),
  draft = ref(""),
  target = ref<Row>(),
  away = ref(false),
  sending = ref(false);
function linkParts(body:string,mentions:string[]=[]) {
  const parts:{text:string;href?:string;mention?:boolean}[]=[]
  let cursor=0
  const urls=/(?<![\w@./-])(?:https?:\/\/|www\.|(?:[a-z0-9-]+\.)+(?:com|net|org|kr|io|ai|dev|app|me|co|ly|be|tv)(?=[/?#\s.,!):]|$))[^\s<>"'“”‘’\x60]*/gi
  for(const match of body.matchAll(urls)){
    let text=match[0].replace(/[.,!?;:…。。，]+$/u,"")
    for(const [open,close] of [["(",")"],["[","]"],["{","}"]]){
      while(text.endsWith(close)&&text.split(close).length>text.split(open).length)text=text.slice(0,-1)
    }
    try{
      const url=new URL(/^https?:\/\//i.test(text)?text:"https://"+text)
      if(!url.hostname||url.username||url.password||url.hostname==="www.")continue
      if(match.index>cursor)parts.push({text:body.slice(cursor,match.index)})
      parts.push({text,href:url.href})
      cursor=match.index+text.length
    }catch{continue}
  }
  if(cursor<body.length)parts.push({text:body.slice(cursor)})
  if(!mentions.length)return parts
  const handles=new Set(mentions.map(id=>p.user(id)?.handle?.toLowerCase()))
  const result:{text:string;href?:string;mention?:boolean}[]=[]
  for(const part of parts){
    if(part.href){result.push(part);continue}
    let pos=0
    for(const m of part.text.matchAll(/(?<!\S)@([\p{L}\d_]+)/gu)){
      if(!handles.has(m[1].toLowerCase()))continue
      if(m.index>pos)result.push({text:part.text.slice(pos,m.index)})
      result.push({text:m[0],mention:true})
      pos=m.index+m[0].length
    }
    if(pos<part.text.length)result.push({text:part.text.slice(pos)})
  }
  return result
}
const byId = computed(() => new Map(p.chat.rows.map((m) => [m.id, m])));
const day = (t: number) =>
  new Date(t).toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  });
const limit = 60;
const lastStart = computed(() => Math.max(0, p.chat.rows.length - limit));
const clamp = (i: number) => Math.max(0, Math.min(i, lastStart.value));
const firstUnread = p.chat.rows.findIndex((m) => m.unread);
const start = ref(firstUnread < 0 ? lastStart.value : clamp(firstUnread - 15));
const visibleRows = computed(() =>
  p.chat.rows.slice(start.value, start.value + limit),
);
let shifting = false;
function covered(){
  return !!log.value?.closest("[inert]") || !!document.querySelector("dialog[open]");
}
async function bottom() {
  if(covered())return;
  start.value = lastStart.value;
  await nextTick();
  const el = log.value;
  if (!el) return;
  el.scrollTop = el.scrollHeight;
  away.value = false;
}
async function jump(id: string) {
  const index = p.chat.rows.findIndex((m) => m.id === id);
  if (index < 0) return;
  start.value = clamp(index - 30);
  away.value = true;
  await nextTick();
  document.getElementById("msg-" + id)?.scrollIntoView({ block: "center" });
  scroll();
}
async function scroll() {
  const el = log.value;
  if (!el || shifting || covered()) return;
  const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
  away.value = start.value < lastStart.value || gap > 55;
  const next = clamp(
    start.value + (el.scrollTop < 120 ? -30 : gap < 120 ? 30 : 0),
  );
  if (next === start.value) return;
  // A retained message anchors the viewport even with mixed photo and text heights.
  const entries = el.querySelectorAll<HTMLElement>(".entry");
  const anchor = entries[next < start.value ? 0 : entries.length - 1];
  if (!anchor) return;
  const top = anchor.getBoundingClientRect().top;
  shifting = true;
  start.value = next;
  await nextTick();
  if (anchor.isConnected)
    el.scrollTop += anchor.getBoundingClientRect().top - top;
  shifting = false;
}
const removal = ref<HTMLDialogElement>(),
  selected = ref<Row>();
let hold = 0,
  startX = 0,
  startY = 0;
function stopHold() {
  clearTimeout(hold);
}
const mode = ref("menu"),
  copyError = ref(false);
const snapshot = ref({ last: "", count: 0 });
const colors=[["연보라","#e6ddfa"],["민트","#d5eee7"],["하늘","#d9ebff"],["살구","#ffe1d2"],["크림","#fff1c7"],["회색","#e4e7ed"]];
const colorKey="agora:color:"+p.me+":"+roomId;
const background=ref(colors[p.chat.shared?1:0][1]);
try{const saved=localStorage.getItem(colorKey);if(saved && colors.some(c=>c[1]===saved))background.value=saved}catch{}
function paint(color:string){
  background.value=color;
  try{localStorage.setItem(colorKey,color)}catch{}
}
const caret=ref(-1)
function syncCaret(){caret.value=input.value?.selectionStart??-1}
const query=computed(()=>caret.value<0?null:draft.value.slice(0,caret.value).match(/(?:^|\s)@([\p{L}\d_]*)$/u)?.[1]??null)
const matches=computed(()=>query.value===null?[]:p.chat.members.filter(id=>{
  const u=p.user(id);
  return [u.handle,u.name].some(v=>v.toLowerCase().includes(query.value!.toLowerCase()))
}))
function mention(id?:string){
  const el=input.value;
  if(!el || sending.value)return;
  syncCaret();
  const start=query.value===null?el.selectionStart:caret.value-query.value.length-1;
  const left=draft.value.slice(0,start);
  const prefix=left+(left&&!/\s$/.test(left)?" ":"")+"@"+(id?p.user(id).handle+" ":"");
  const text=prefix+draft.value.slice(el.selectionEnd);
  if(text.length>2000){photoError.value="메시지는 2000자까지 입력할 수 있습니다.";removal.value?.close();return}
  draft.value=text;
  caret.value=-1;
  removal.value?.close();
  nextTick(()=>{el.focus();el.setSelectionRange(prefix.length,prefix.length);syncCaret()});
}
function participants(){
  selected.value=undefined;
  mode.value="participants";
  removal.value?.showModal();
}
function dismissBackdrop(e:MouseEvent) {
  const box=removal.value;
  if(!box)return;
  const r=box.getBoundingClientRect();
  if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom)box.close();
}
function options() {
  selected.value = undefined;
  mode.value = "room";
  removal.value?.showModal();
}
function confirmReset() {
  snapshot.value = { last: p.chat.rows.at(-1)?.id, count: p.chat.rows.length };
  mode.value = "reset";
}
function resetRoom() {
  if (!p.blocked)
    runChat("chatReset", { ...snapshot.value, confirm: true }, () => {
      removal.value?.close();
      bottom();
    });
}
async function copyText() {
  if (!selected.value?.body) return;
  try {
    await navigator.clipboard.writeText(selected.value.body);
    removal.value?.close();
  } catch {
    copyError.value = true;
  }
}
function ask(m: Row) {
  stopHold();
  if (m.deleted || removal.value?.open) return;
  mode.value = "menu";
  copyError.value = false;
  selected.value = m;
  removal.value?.showModal();
}
function press(e: PointerEvent, m: Row) {
  stopHold();
  if (e.button !== 0 || !e.isPrimary) return;
  startX = e.clientX;
  startY = e.clientY;
  hold = window.setTimeout(() => ask(m), 550);
}
function move(e: PointerEvent) {
  if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) stopHold();
}
function removeMessage() {
  if (!selected.value || p.blocked) return;
  runChat("chatDelete", { id: selected.value.id }, () => removal.value?.close());
}
watch(byId, (map) => {
  if (target.value && (!map.has(target.value.id) || map.get(target.value.id)?.deleted)) target.value = undefined;
  if (selected.value && (!map.has(selected.value.id) || map.get(selected.value.id)?.deleted)) removal.value?.close();
});
onUnmounted(stopHold);
function reply(m: Row) {
  target.value = m;
  input.value?.focus();
}
const pdf=ref<Row>()
const jpeg = ref(""),
  processing = ref(false),
  photoError = ref(""),
  picker = ref<HTMLInputElement>(),
  filePicker = ref<HTMLInputElement>();
function chooseAttachment(kind:"photo"|"file"){
  removal.value?.close()
  const el=kind==="photo"?picker.value:filePicker.value
  el?.click()
}
async function selectPhoto(file?: File) {
  if (!file || sending.value || processing.value) return;
  processing.value = true;
  photoError.value = "";
  jpeg.value = "";
  try {
    pdf.value=undefined
    if(/\.pdf$/i.test(file.name)){pdf.value=await uploadPdf(file);return}
    const img = await createImageBitmap(file);
    try {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d")!;
      for (let limit = 1600; limit >= 400; limit *= 0.75) {
        const scale = Math.min(1, limit / Math.max(img.width, img.height));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const raw = canvas.toDataURL("image/jpeg", 0.84).split(",")[1];
        if (raw && raw.length <= 440000) {
          jpeg.value = raw;
          return;
        }
      }
      throw Error();
    } finally {
      img.close();
    }
  } catch(err) {
    photoError.value = /\.pdf$/i.test(file.name) ? (err instanceof Error ? err.message : "PDF 첨부 실패") : "사진을 열 수 없습니다. 다른 사진을 선택하세요.";
  } finally {
    processing.value = false;
  }
}
async function send() {
  if (
    (!draft.value.trim() && !jpeg.value && !pdf.value) ||
    processing.value ||
    p.blocked ||
    sending.value
  )
    return;
  sending.value = true;
  try {
    await runChat(
      "chatSend",
      { pdf:pdf.value?.id, jpeg: jpeg.value, body: draft.value, parent: target.value?.id },
      () => {
        pdf.value=undefined; jpeg.value = "";
        draft.value = "";
        target.value = undefined;
        nextTick(bottom);
      },
    );
  } finally {
    sending.value = false;
  }
}
function read() {
  const el = log.value;
  if (
    !el ||
    p.blocked ||
    covered() ||
    document.hidden ||
    !document.hasFocus() ||
    !navigator.onLine
  )
    return;
  const box = el.getBoundingClientRect();
  const visibleTop = box.top + parseFloat(getComputedStyle(el).scrollPaddingTop);
  const ids = Array.from(el.querySelectorAll<HTMLElement>("[data-unread]"))
    .filter((n) => {
      const r = n.getBoundingClientRect();
      return (
        Math.min(box.bottom, innerHeight, r.bottom) -
          Math.max(0, visibleTop, r.top) >=
        Math.min(r.height * 0.6, 100)
      );
    })
    .map((n) => n.dataset.unread);
  if (ids.length) runChat("chatRead", { ids });
}
let timer: number;
function resumeChat(){
 if(!covered() && !away.value) bottom();
}
watch(()=>p.blocked,blocked=>{if(!blocked)nextTick(resumeChat)});
onMounted(()=>document.addEventListener("close",resumeChat,true));
onUnmounted(()=>document.removeEventListener("close",resumeChat,true));
onMounted(() => {
  const first = p.chat.rows.find((m) => m.unread);
  if (first)
    document
      .getElementById("msg-" + first.id)
      ?.scrollIntoView({ block: "start" });
  else bottom();
  if (first) scroll();
  timer = window.setInterval(read, 900);
});
onUnmounted(() => clearInterval(timer));
watch(
  () => p.chat.rows.length,
  () => {
    if (!away.value) bottom();
    else start.value = clamp(start.value);
  },
);
</script>
<template>
  <section class="talk" :style="{backgroundColor:background}">
    <div class="people sheetTitle" @pointerdown="$emit('start',$event)" @pointermove="$emit('move',$event)"
      @pointerup="$emit('end',$event)" @pointercancel="$emit('end',$event)" @lostpointercapture="$emit('end',$event)">
      <strong class="chatRoomTitle"><span :title="chat.name">{{ chat.shared ? chat.name+" 단톡방" : "개인 단톡방" }}</span> <small>({{ chat.members.length }}명)</small></strong>
      <div class="chatHeaderActions">
      <button aria-label="단톡방 메뉴" @click="options">
        <EllipsisVertical />
      </button>
      <button aria-label="단톡방 닫기" @click="$emit('dismiss')"><X/></button>
      </div>
    </div>
      <button class="memberButton" aria-label="참여자 목록" @click="participants">
      <span class="faces">
        <Avatar :shared="chat.shared" v-for="id in chat.members" :key="id" :u="user(id)" />
      </span></button>
    <div
      class="log"
      ref="log"
      role="log"
      aria-label="단톡방 대화"
      @scroll="scroll"
    >
      <div v-if="!chat.rows.length" class="hello">
        <MessagesSquare /><strong>오늘은 무슨 얘기 할까요?</strong>참여자들에게 첫
        메시지를 보내 보세요.
      </div>
      <template v-for="(m, i) in visibleRows" :key="m.id">
        <div
          v-if="!i || day(visibleRows[i - 1].time) !== day(m.time)"
          class="day"
        >
          {{ day(m.time) }}
        </div>
        <div
          class="entry"
          :class="{ mine: m.author === me }"
          :id="'msg-' + m.id"
          :data-unread="m.unread ? m.id : undefined"
        >
          <Avatar :shared="chat.shared" v-if="m.author !== me" :u="user(m.author)" />
          <div class="col">
            <strong v-if="m.author !== me">{{ displayName(user(m.author)) }}</strong>
            <div
              class="bubble" :class="{ deleted: m.deleted }"
              @pointerdown="press($event, m)"
              @pointermove="move"
              @pointerup="stopHold"
              @pointerleave="stopHold"
              @pointercancel="stopHold"
              @contextmenu.prevent="ask(m)"
              @click.capture="
                (e) => {
                  if (removal?.open) {
                    e.stopPropagation();
                    e.preventDefault();
                  }
                }
              "
              :tabindex="m.deleted ? -1 : 0"
              @keydown.enter.self="ask(m)"
              @keydown.delete.self="ask(m)"
            >
              <button
                v-if="m.parent && byId.has(m.parent)"
                class="quote"
                @click="jump(m.parent)"
              >
                <b>{{ displayName(user(byId.get(m.parent)!.author)) }}에게 답장</b
                >{{ byId.get(m.parent)!.body || byId.get(m.parent)!.pdf?.name || "사진" }}</button
              ><PdfViewer v-if="m.pdf" :file="m.pdf" :space="roomId" @loaded="!away && bottom()"/><ChatPhoto
                v-if="m.photoUntil"
                :id="m.id" :space="roomId"
                :until="m.photoUntil"
                @loaded="!away && bottom()"
              /><b class="called" v-if="m.mentioned">@ 나를 호출함</b><template v-for="(part,k) in linkParts(m.body,m.mentions)" :key="k"><a v-if="part.href" :href="part.href" target="_blank" rel="noopener noreferrer" draggable="false">{{ part.text }}</a><span v-else-if="part.mention" class="mention">{{part.text}}</span><template v-else>{{ part.text }}</template></template>
            </div>
          </div>
          <div class="meta">
            <b
              v-if="m.remaining"
              :aria-label="'안 읽은 사람 ' + m.remaining + '명'"
              >{{ m.remaining }}</b>{{
              new Date(m.time).toLocaleTimeString("ko-KR", {
                hour: "numeric",
                minute: "2-digit",
              })
            }}
          </div>
        </div>
      </template>
    </div>
    <div class="foot">
      <div v-if="matches.length" class="mentionChoices">
        <button v-for="id in matches" :key="id" @mousedown.prevent @click="mention(id)">
          <Avatar :shared="chat.shared" :u="user(id)"/>{{user(id).owner ? displayName(user(id)) : "@"+user(id).handle}}
        </button>
      </div>
      <button v-if="away" class="down" aria-label="최신 메시지" @click="bottom">
        <ArrowDown />
      </button>
      <div class="preview" v-if="target">
        <span
          ><b>{{ displayName(user(target.author)) }}에게 답장</b>
          {{ target.body || target.pdf?.name || "사진" }}</span
        ><button aria-label="답장 취소" @click="target = undefined">
          <X />
        </button>
      </div>
      <small v-if="processing || photoError">{{
        photoError || "첨부파일 준비 중…"
      }}</small>
      <div class="preview" v-if="pdf"><span style="overflow-wrap:anywhere">{{pdf.name}} · 7일 후 삭제</span><button aria-label="PDF 제거" :disabled="sending" @click="pdf=undefined"><X/></button></div>
      <div class="preview" v-if="jpeg">
        <img
          :src="'data:image/jpeg;base64,' + jpeg"
          width="56"
          height="56"
          style="object-fit: cover; border-radius: 8px"
        /><span>사진은 7일 후 삭제됩니다</span
        ><button :disabled="sending" aria-label="사진 제거" @click="jpeg = ''">
          <X />
        </button>
      </div>
      <form @submit.prevent="send">
        <input
          hidden
          type="file"
          accept="image/*"
          ref="picker"
          @change="
            selectPhoto(picker?.files?.[0]);
            picker!.value = '';
          "
        />
        <input hidden type="file" accept="application/pdf,.pdf" ref="filePicker"
          @change="selectPhoto(filePicker?.files?.[0]); filePicker!.value = ''" />
        <button
          type="button" class="composeTool"
          aria-label="첨부 메뉴" title="사진 또는 파일 첨부"
          :disabled="sending || processing"
          @click="mode='attach'; removal?.showModal()"
        >
          <Plus />
        </button>
        <textarea
          ref="input" @input="syncCaret" @click="syncCaret" @keyup="syncCaret"
          @keydown.esc="e=>{if(matches.length){e.stopPropagation();caret=-1}}"
          @paste="
            (e) => {
              const f = e.clipboardData?.files[0];
              if (f?.type.startsWith('image/')) {
                e.preventDefault();
                selectPhoto(f);
              }
            }
          "
          maxlength="2000"
          rows="2"
          placeholder="메시지 입력"
          aria-label="메시지 입력"
          v-model="draft"
          :readonly="sending"
          enterkeyhint="enter"
        />
        <button type="button" class="composeTool" aria-label="참여자 멘션" title="참여자 멘션"
          :disabled="sending" @mousedown.prevent @click="mention()"><AtSign /></button>
        <button
          aria-label="전송"
          :disabled="
            (!draft.trim() && !jpeg && !pdf) || processing || blocked || sending
          "
        >
          <ArrowUp />
        </button>
      </form>
    </div>
    <dialog
      class="removeBox"
      ref="removal"
      @click.self="dismissBackdrop"
      aria-label="단톡방 작업"
      @close="selected = undefined"
    >
      <div v-if="mode==='attach'" class="chatActions">
        <button @click="chooseAttachment('photo')"><PhotoIcon/>사진</button>
        <button @click="chooseAttachment('file')"><FileText/>파일 (PDF)</button>
        <button @click="removal?.close()">취소</button>
      </div>
      <div v-else-if="mode==='participants'" class="chatActions participants">
        <strong>참여자 {{chat.members.length}}명</strong><p>선택하면 메시지에 멘션이 추가됩니다.</p>
        <button v-for="id in chat.members" :key="id" @click="mention(id)">
          <Avatar :shared="chat.shared" :u="user(id)"/>{{user(id).owner ? displayName(user(id)) : "@"+user(id).handle}}
        </button>
        <button @click="removal?.close()">닫기</button>
      </div>
      <div v-else-if="mode === 'room'" class="chatActions">
        <strong>단톡방 배경색</strong>
        <p>이 기기의 현재 단톡방에만 적용됩니다.</p>
        <div class="palette">
          <button v-for="[name,color] in colors" :key="color" :style="{backgroundColor:color}" :aria-pressed="background===color" @click="paint(color)">{{name}}</button>
        </div>
        <button v-if="chat.canReset" :disabled="!chat.rows.length" @click="confirmReset">
          <Trash2 />단톡방 초기화
        </button>
        <button @click="removal?.close()">닫기</button>
      </div>
      <template v-else-if="mode === 'reset'">
        <strong>{{chat.name}} 단톡방을 초기화할까요?</strong>
        <p>
          모든 참여자의 메시지 {{ snapshot.count }}개와 첨부파일을 서버에서
          삭제합니다. 복구할 수 없습니다.
        </p>
        <button autofocus @click="removal?.close()">취소</button>
        <button :disabled="blocked" @click="resetRoom">전체 삭제</button>
      </template>
      <div v-else-if="mode === 'menu'" class="chatActions">
        <button @click="removal?.close(); selected && reply(selected)"><Reply/>답글 달기</button>
        <button :disabled="!selected?.body" @click="copyText">
          <Copy />내용 복사
        </button>
        <p v-if="copyError">복사 권한을 확인하세요.</p>
        <button
          v-if="selected?.author === me"
          class="danger"
           :disabled="blocked" @click="removeMessage"
        >
          <Trash2 />메시지 삭제
        </button>
        <button @click="removal?.close()">취소</button>
      </div>
    </dialog>
  </section>
</template>
<style scoped>
.bubble a,.bubble .mention{color:#074da3}
form button.composeTool{background:transparent;width:36px;flex:none;padding:0}
.composeTool svg{width:22px;height:22px}
.bubble a {text-decoration:underline;text-underline-offset:3px;overflow-wrap:anywhere}

.bubble {
  -webkit-touch-callout: none;
  touch-action: pan-y;
  user-select: none;
  -webkit-user-select: none;
}
.bubble :deep(img) {
  -webkit-user-drag: none;
}
.removeBox {
  margin: auto;
  border: none;
  border-radius: 18px;
  background: var(--card);
  color: var(--text);
  width: min(330px, 90vw);
  padding: 16px 16px 10px;
}
.chatActions > button:last-child {border-top:1px solid var(--border);border-radius:0;margin-top:4px}
.removeBox .participants button:last-child {justify-content:center}
.removeBox:has(.chatActions) {padding-bottom:6px}
.removeBox::backdrop {
  background: #0007;
}
.removeBox p {
  font-size: 14px;
  margin: 6px 0 12px;
}
.removeBox button {
  width: 50%;
  padding: 12px;
  justify-content: center;
}
.removeBox .chatActions button {
  display: flex;
  gap: 8px;
  width: 100%;
}
.removeBox .danger,
.removeBox > button:last-child,
.removeBox .chatActions button:has(svg.lucide-trash-2) {
  color: #dc3545;
  font-weight: 700;
}

.talk {
  --member-height:46px;
  height: 100%;
  background: #e6ddfa;
  color: #182635;
  display: flex;
  flex-direction: column;
  position: relative;
}
.people,
.preview,
form,
.faces,
.entry {
  display: flex;
  align-items: center;
  gap: 7px;
}
.chatRoomTitle {display:flex;align-items:center;gap:4px;white-space:nowrap;min-width:0;font-size:clamp(14px,4vw,16px);color:#182635;flex:1 1 0}
.chatRoomTitle span {min-width:0;white-space:normal;word-break:keep-all;overflow-wrap:anywhere;line-height:1.35}
.chatRoomTitle small {flex:none;font-size:.88em;font-weight:500}
.people {
  flex-shrink:0;
  padding: 16px 16px 9px;
  position:relative;
  z-index:2;
  background-color:inherit;
  box-shadow:0 2px 5px rgba(29,25,55,.12),0 1px 1px rgba(29,25,55,.04);
  font-weight: 600;
  font-size: 14px;
}
.faces {
  padding:3px;
  margin-left: auto;
  gap: 0;
  overflow: hidden;
}
.faces :deep(.avatar) {
  width: 26px;
  height: 26px;
  margin-left: -4px;
  border: 1px solid white;
}
.log {
  overflow-anchor: none;
  overflow: auto;
  overscroll-behavior: contain;
  flex: 1;
  isolation:isolate;
  margin-top:calc(-1 * var(--member-height));
  scroll-padding-top:var(--member-height);
  padding:calc(var(--member-height) + 8px) clamp(10px, 3vw, 36px) 20px;
}
.day {
  background: #435e7559;
  color: white;
  margin: 15px auto;
  padding: 5px 14px;
  border-radius: 20px;
  font-size: 12px;
  width: fit-content;
}
.entry {
  align-items: flex-end;
  margin: 15px 0;
  gap: 5px;
}
.entry :deep(.avatar) {
  align-self: flex-start;
  width: 36px;
  height: 36px;
  border-radius: 14px;
  margin-right: 4px;
}
.mine {
  flex-direction: row-reverse;
}
.col {
  min-width: 0;
  max-width: min(68%, 570px);
  overflow-wrap: anywhere;
}
.col strong {
  display: block;
  font-size: 13px;
  margin-bottom: 5px;
}
.bubble {
  background: white;
  white-space: pre-wrap;
  border-radius: 2px 14px 14px 14px;
  padding: 9px 12px;
  font-size: 14px;
  line-height: 1.5;
  box-shadow: 0 1px 2px #24395118;
}
.mine .bubble,
form button {
  background: #ffeb34;
  border-radius: 14px 2px 14px 14px;
}
.meta {
  font-size: 10px;
  white-space: nowrap;
  color: #45596a;
}
.meta b {
  display: block;
  color: #ffed38;
  text-shadow: 0 1px 2px #75590080;
  font-size: 13px;
}
.mine .meta {
  text-align: right;
}
.talk .sheetTitle::before{background:#000}
 .talk > .memberButton{
  display:flex;
  align-items:center;
  justify-content:center;
  flex:none;
  width:100%;
  position:relative;
  z-index:1;
  height:var(--member-height);
  padding:0 12px;
  background:rgba(255,255,255,.74);
  backdrop-filter:blur(2px);
  -webkit-backdrop-filter:blur(2px);
  border:0;
  border-radius:0;
  color:#182635;
}
.memberButton .faces{min-width:0;margin:0;justify-content:center;flex-wrap:wrap;align-content:flex-start;height:32px;row-gap:8px}
.memberButton .faces :deep(.avatar){flex:none;margin-inline:-2px}
.chatHeaderActions{flex:none;min-width:0;display:flex;justify-content:flex-end;gap:7px}
.chatHeaderActions button{color:#182635}

.removeBox{max-height:75dvh;color:var(--ink);overflow:auto}
.removeBox .participants button,.mentionChoices button{width:100%;display:flex;justify-content:flex-start;gap:10px;padding:10px;overflow-wrap:anywhere}
.mentionChoices{position:absolute;bottom:100%;left:8px;max-height:30dvh;overflow:auto;overscroll-behavior:contain;border-radius:14px;background:var(--card);color:var(--ink);width:min(330px,95%);box-shadow:0 4px 20px #19123824}
.palette{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:14px}
.palette button{color:#202337;border-radius:10px}
.palette button[aria-pressed=true]{outline:2px solid var(--purple)}
.called{display:block;color:#633bb3;font-size:12px}
.foot {
  position: relative;
  background: white;
  padding: 10px 14px max(10px, env(safe-area-inset-bottom));
}
form textarea {
  flex: 1;
  min-width: 0;
  resize: none;
  color: #182635;
  background: #f6f7f8;
  border: 1px solid #ddd;
  border-radius: 20px;
  padding: 10px 15px;
  height: auto;
  max-height: 130px;
  field-sizing: content;
  min-height: 46px;
  font-size: 14px;
}
form button,
.down {
  display: grid;
  place-items: center;
  border-radius: 50%;
  width: 40px;
  height: 40px;
  color: #182635;
}
.down {
  position: absolute;
  right: 15px;
  top: -50px;
  background: white;
}
.preview span,
.quote {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  text-align: left;
  color: #526070;
}
.preview {
  justify-content: space-between;
  margin-bottom: 8px;
}
.quote {
  width: 100%;
  border-bottom: 1px solid #0002;
  padding: 0 0 7px;
  margin-bottom: 7px;
}
.quote b {
  display: block;
}
.hello {
  display: grid;
  justify-items: center;
  gap: 10px;
  margin-top: 20vh;
  font-size: 14px;
}
.hello strong {
  font-size: 18px;
}
@media (max-width: 730px) {
  .people {display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 8px;padding-block:12px 5px}
  .chatHeaderActions {grid-area:1 / 2}
}
.bubble.deleted { color:#888b90; cursor:default; }
</style>
