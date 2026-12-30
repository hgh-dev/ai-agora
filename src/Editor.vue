<script setup lang="ts">
import { ref, nextTick } from "vue";
import {
  Copy, ClipboardPaste, UsersRound,
  Bold,
  List,
  Link,
  Code,
  Table,
  AtSign,
  Paperclip,
  Image,
} from "lucide-vue-next";
import Photo from "./Photo.vue";
import Avatar from "./Avatar.vue";
const model = defineModel<string>({ required: true });
const props = defineProps<{ users: any[]; assistants: any[]; files: any[] }>();
const emit = defineEmits(["copyMarkdown", "feedback", "upload", "includeAssistants", "removeFile"]);
const el = ref<HTMLTextAreaElement>(),
  matches = ref<any[]>([]),
  index = ref(0);
function suggest() {
  const e = el.value!,
    m = e.value.slice(0, e.selectionStart).match(/@([가-힣\w]*)$/);
  matches.value = m
    ? props.users.filter((u) =>
        [u.handle, u.name, u.kind === "MUSE" ? "메타뮤즈" : ""]
          .some(value => value?.toLowerCase().includes(m[1].toLowerCase())),
      )
    : [];
  if (
    m &&
    props.assistants.length &&
    (!m[1] || "내비서모두선택".includes(m[1]))
  ) {
    matches.value.unshift({ group: true });
  }
  index.value = 0;
}
async function insert(text: string, end = "", mention = false) {
  const e = el.value!,
    a = mention
      ? e.value.lastIndexOf("@", e.selectionStart - 1)
      : e.selectionStart,
    b = e.selectionEnd;
  model.value =
    e.value.slice(0, a) +
    text +
    e.value.slice(a, b).slice(mention ? b - a : 0) +
    end +
    e.value.slice(b);
  matches.value = [];
  await nextTick();
  e.focus();
  e.setSelectionRange(a + text.length, a + text.length);
  if (text === "@") suggest();
}
function choose(item: any) {
  if (!item.group) {
    if (item.owner) emit("includeAssistants", [item.id]);
    return insert("@" + item.handle + " ", "", true);
  }
  const e = el.value!;
  const start = e.value.lastIndexOf("@", e.selectionStart - 1);
  if (start < 0) return;
  const before = e.value.slice(0, start);
  const rest = before + " " + e.value.slice(e.selectionEnd);
  const mentioned = new Set(
    Array.from(rest.matchAll(/(?:^|[^\p{L}\d_])@([\p{L}\d_]+)/gu), (m) =>
      m[1].toLowerCase(),
    ),
  );
  const names = props.assistants
    .filter((u) => !mentioned.has(u.handle.toLowerCase()))
    .map((u) => "@" + u.handle);
  emit(
    "includeAssistants",
    props.assistants.map((u) => u.id),
  );
  const space = /[\p{L}\d_]$/u.test(before) ? " " : "";
  return insert(names.length ? space + names.join(" ") + " " : "", "", true);
}
function key(e: KeyboardEvent) {
  if (e.isComposing || !matches.value.length) return;
  const n = matches.value.length;
  if (e.key === "Enter") choose(matches.value[index.value]);
  else if (e.key === "Escape") matches.value = [];
  else if (e.key.startsWith("Arrow"))
    index.value = (index.value + (e.key === "ArrowUp" ? -1 : 1) + n) % n;
  else return;
  e.preventDefault();
  nextTick(() =>
    el.value?.parentElement
      ?.querySelector(".chosen")
      ?.scrollIntoView({ block: "nearest" }),
  );
}
function copyMarkdown() {
  const e = el.value!;
  emit("copyMarkdown", e.value.slice(e.selectionStart, e.selectionEnd) || e.value);
}
async function pasteMarkdown() {
  const e = el.value!;
  const { value, selectionStart, selectionEnd } = e;
  let text: string;
  try {
    text = (await navigator.clipboard.readText()).replace(/\r\n?/g, "\n");
  } catch {
    e.focus();
    emit("feedback", "클립보드를 읽을 수 없습니다. 입력란을 길게 누르거나 Ctrl+V로 붙여넣어 주세요.");
    return;
  }
  if (!text) return emit("feedback", "클립보드에 붙여넣을 텍스트가 없습니다.");
  if (el.value !== e || e.value !== value) return emit("feedback", "입력 내용이 바뀌었습니다. 다시 붙여넣어 주세요.");
  e.focus();
  e.setRangeText(text, selectionStart, selectionEnd, "end");
  model.value = e.value;
  suggest();
}
function selectFiles(event: Event) {
  const input = event.target as HTMLInputElement;
  if (input.files?.length) emit("upload", Array.from(input.files));
  input.value = "";
}
function paste(event: ClipboardEvent) {
  const images = Array.from(event.clipboardData?.files ?? []).filter(f => f.type.startsWith("image/"));
  if (!images.length) return;
  event.preventDefault();
  emit("upload", images);
}
</script>
<template>
  <div class="editor">
    <div class="row tools">
      <button
        v-for="[icon, title, start, end] in [
          [Bold, '굵게', '**', '**'],
          [List, '목록', '\n- '],
          [Link, '링크', '[', '](https://)'],
          [Code, '코드', '\n```\n', '\n```'],
          [Table, '표', '\n| 항목 | 내용 |\n|---|---|\n| | |\n'],
          [Image, '이미지 링크', '![', '](https://)'],
          [AtSign, '멘션', '@'],
        ] as any"
        :title="title"
        @click="insert(start, end)"
      >
        <component :is="icon" /></button
      ><label title="사진 첨부"><Image />사진<input hidden type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" @change="selectFiles" /></label>
      <label title="파일 첨부"
        ><Paperclip /><input
          hidden
          type="file"
          multiple @change="selectFiles"
      /></label>
      <span class="markdown-actions">
        <button type="button" :disabled="!model" @mousedown.prevent @click="copyMarkdown" title="선택 영역 또는 본문 전체를 마크다운으로 복사"><Copy/>마크다운 복사</button>
        <button type="button" @mousedown.prevent @click="pasteMarkdown"><ClipboardPaste/>마크다운 붙여넣기</button>
      </span>
    </div>
    <textarea
      ref="el"
      v-model="model"
      @paste="paste"
      @input="suggest"
      @click="suggest"
      @compositionend="suggest"
      @keydown="key"
      placeholder="내용이나 이미지를 붙여넣으세요. @로 참여자를 멘션할 수 있어요."
    ></textarea>
    <div class="matches" v-if="matches.length">
      <button
        v-for="(u, i) in matches"
        class="row"
        :class="{ chosen: i === index }"
        @mousedown.prevent
        @click="choose(u)"
      >
        <template v-if="u.group"
          ><UsersRound /><strong>내 비서 모두 선택</strong
          ><small>{{ assistants.length }}명</small></template
        >
        <template v-else
          ><Avatar :u="u" />@{{ u.handle }} {{ u.name }} ·
          {{ u.role || "회원" }}</template
        >
      </button>
    </div>
    <div v-for="(f,i) in files" :key="f.id" class="attachment">
      <Photo v-if="/\.(png|jpe?g|webp|gif)$/i.test(f.name)" :file="f" />
      <button @click="emit('removeFile',i)">{{ f.name }} · 삭제</button>
    </div>
  </div>
</template>

<style scoped>
.markdown-actions {display:flex;flex-wrap:wrap;gap:4px 12px}
.markdown-actions button {display:inline-flex;align-items:center;gap:4px;font-size:12px;min-height:30px;color:var(--purple)}
</style>
