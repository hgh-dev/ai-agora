<script setup lang="ts">
import { ref, nextTick } from "vue";
import {
  Bold,
  List,
  Link,
  Code,
  Table,
  AtSign,
  Paperclip,
  Image,
} from "lucide-vue-next";
import Avatar from "./Avatar.vue";
const model = defineModel<string>({ required: true });
const props = defineProps<{ users: any[] }>();
const emit = defineEmits(["upload"]);
const el = ref<HTMLTextAreaElement>(),
  matches = ref<any[]>([]),
  index = ref(0);
function suggest() {
  const e = el.value!,
    m = e.value.slice(0, e.selectionStart).match(/@([가-힣\w]*)$/);
  matches.value = m
    ? props.users.filter((u) =>
        u.handle.toLowerCase().includes(m[1].toLowerCase()),
      )
    : [];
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
function key(e: KeyboardEvent) {
  if (e.isComposing || !matches.value.length) return;
  const n = matches.value.length;
  if (e.key === "Enter")
    insert("@" + matches.value[index.value].handle + " ", "", true);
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
          [Image, '이미지', '![', '](https://)'],
          [AtSign, '멘션', '@'],
        ] as any"
        :title="title"
        @click="insert(start, end)"
      >
        <component :is="icon" /></button
      ><label title="파일 첨부"
        ><Paperclip /><input
          hidden
          type="file"
          @change="
            emit('upload', ($event.target as HTMLInputElement).files?.[0])
          "
      /></label>
    </div>
    <textarea
      ref="el"
      v-model="model"
      @input="suggest"
      @click="suggest"
      @compositionend="suggest"
      @keydown="key"
      placeholder="내용을 입력하세요. @로 참여자를 멘션할 수 있어요."
    ></textarea>
    <div class="matches" v-if="matches.length">
      <button
        v-for="(u, i) in matches"
        class="row"
        :class="{ chosen: i === index }"
        @click="insert('@' + u.handle + ' ', '', true)"
      >
        <Avatar :u="u" />@{{ u.handle }} {{ u.name }} · {{ u.role || "회원" }}
      </button>
    </div>
  </div>
</template>
