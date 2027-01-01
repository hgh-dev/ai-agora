<script setup lang="ts">
import { ref, computed, watch, nextTick, watchEffect } from "vue";
import { useEditor, EditorContent } from "@tiptap/vue-3";
import StarterKit from "@tiptap/starter-kit";
import { TaskList, TaskItem } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import { TextStyle, Color } from "@tiptap/extension-text-style";
import Highlight from "@tiptap/extension-highlight";
import Image from "@tiptap/extension-image";
import { DOMSerializer } from "@tiptap/pm/model";
import {
  Plus,
  AtSign,
  Image as PhotoIcon,
  Paperclip,
  Ellipsis, X, Copy, Type, ClipboardPaste, FileCode,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Heading1,
  Heading2,
  Heading3,
  Pilcrow,
  List,
  ListOrdered,
  ListChecks,
  Quote,
  Minus,
  Link,
  Table,
  Code,
  SquareCode,
  Undo2,
  Redo2,
  RemoveFormatting,
  IndentIncrease,
  IndentDecrease,
  UsersRound,
  Highlighter,
  Baseline,
} from "lucide-vue-next";
import { markdown, safeHtml } from "./format";
import Photo from "./Photo.vue";
import Avatar from "./Avatar.vue";
const clipboardDialog = ref<HTMLDialogElement>();
const model = defineModel<string>({ required: true });
const props = defineProps<{
  users: any[];
  assistants: any[];
  files: any[];
  compact?: boolean;
}>();
const emit = defineEmits([
  "upload",
  "includeAssistants",
  "removeFile",
  "copyMarkdown",
  "feedback",
]);
const source = ref(false),
  raw = ref<HTMLTextAreaElement>(),
  expanded = ref(!props.compact),
  menu = ref(""),
  matches = ref<any[]>([]),
  index = ref(0),
  picker = ref<HTMLInputElement>(),
  pictures = ref<HTMLInputElement>();
let last = model.value,
  mentionStart = 0;
function update(text: string) {
  last = text;
  model.value = text;
}
const editor = useEditor({
  extensions: [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link: { openOnClick: false, defaultProtocol: "https" },
    }),
    TableKit,
    TaskList,
    TaskItem.configure({ nested: true }),
    TextStyle,
    Color,
    Highlight.configure({ multicolor: true }),
    Image.configure({ inline: true }),
  ],
  content: safeHtml(last || "", true),
  editorProps: {
    attributes: {
      "aria-label": props.compact ? "댓글 내용" : "본문",
      role: "textbox",
      "aria-multiline": "true",
    },
    handleKeyDown(_, e) {
      if (e.isComposing || !matches.value.length) return false;
      const n = matches.value.length;
      if (e.key === "Enter") choose(matches.value[index.value]);
      else if (e.key === "Escape") matches.value = [];
      else if (["ArrowDown", "ArrowUp"].includes(e.key)) {
        index.value = (index.value + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
        nextTick(() =>
          document
            .querySelector(".matches .chosen")
            ?.scrollIntoView({ block: "nearest" }),
        );
      } else return false;
      return true;
    },
    handlePaste(_, e) {
      if (uploadImages(e)) return true;
      const html = e.clipboardData?.getData("text/html");
      const text = e.clipboardData?.getData("text/plain");
      if (html)
        return editor.value!.commands.insertContent(safeHtml(html, true, true));
      if (
        text &&
        /^(?:#{1,3} |[-*>] |\d+\. |\|.+\||~~~)|\*\*.+?\*\*/m.test(text) &&
        !editor.value!.isActive("codeBlock")
      )
        return editor.value!.commands.insertContent(safeHtml(text, true));
      return false;
    },
  },
  onUpdate({ editor: e }) {
    update(e.isEmpty ? "" : markdown(e.getHTML()));
    suggest();
  },
  onSelectionUpdate() {
    suggest();
  },
});
function sync(text: string) {
  last = text;
  editor.value?.commands.setContent(safeHtml(text || "", true), {
    emitUpdate: false,
  });
  matches.value = [];
}
watch(model, (v) => {
  if (v !== last && !source.value) sync(v);
});
function suggest() {
  const e = editor.value;
  if (!e || source.value) return;
  const { empty, $from } = e.state.selection;
  const match =
    empty &&
    !e.isActive("codeBlock") &&
    $from.parent
      .textBetween(0, $from.parentOffset, " ", " ")
      .match(/@([가-힣\w]*)$/);
  if (!match) {
    matches.value = [];
    return;
  }
  mentionStart = $from.pos - match[0].length;
  const term = match[1].toLowerCase();
  matches.value = props.users.filter((u) =>
    [u.handle, u.name, u.kind === "MUSE" ? "메타뮤즈" : ""].some((v) =>
      v?.toLowerCase().includes(term),
    ),
  );
  if (props.assistants.length && "내비서모두선택".includes(term))
    matches.value.unshift({ group: true });
  index.value = 0;
}
function choose(item: any) {
  const e = editor.value!;
  const people = item.group ? props.assistants : [item];
  emit(
    "includeAssistants",
    people.filter((u) => u.owner).map((u) => u.id),
  );
  const existing = new Set(e.getText().match(/@[가-힣\w]+/g) || []);
  const names = people
    .map((u) => "@" + u.handle)
    .filter((n) => !item.group || !existing.has(n));
  const before = e.state.doc.textBetween(
    Math.max(0, mentionStart - 1),
    mentionStart,
  );
  const text = (/[가-힣\w]/.test(before) ? " " : "") + names.join(" ") + " ";
  e.chain()
    .focus()
    .insertContentAt({ from: mentionStart, to: e.state.selection.to }, text)
    .run();
  matches.value = [];
}
function uploadImages(e: ClipboardEvent) {
  const files = Array.from(e.clipboardData?.files || []).filter((f) =>
    f.type.startsWith("image/"),
  );
  if (!files.length) return false;
  e.preventDefault();
  emit("upload", files);
  return true;
}
function upload(e: Event) {
  const t = e.target as HTMLInputElement;
  if (t.files?.length) emit("upload", Array.from(t.files));
  t.value = "";
  menu.value = "";
}
const toggle = (name: string) => {
  menu.value = menu.value === name ? "" : name;
};
function link(image = false) {
  const e = editor.value!;
  const url = window
    .prompt(
      image ? "이미지 주소" : "링크 주소 · 지우면 연결 해제",
      image ? "https://" : e.getAttributes("link").href || "https://",
    )
    ?.trim();
  if (url === undefined) return;
  if (!url && !image)
    return e.chain().focus().extendMarkRange("link").unsetLink().run();
  if (!/^https?:\/\/.+/i.test(url) || !URL.canParse(url))
    return emit("feedback", "http 또는 https 주소를 입력하세요.");
  if (image) return e.chain().focus().setImage({ src: url }).run();
  if (e.state.selection.empty && !e.isActive("link"))
    return e
      .chain()
      .focus()
      .insertContent({
        type: "text",
        text: url,
        marks: [{ type: "link", attrs: { href: url } }],
      })
      .run();
  e.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
}
const tools = computed(() => {
  const e = editor.value!;
  const c = () => e.chain().focus();
  const items: [any, string, () => unknown, string?, any?][] = [
    [Bold, "굵게", () => c().toggleBold().run(), "bold"],
    [Italic, "기울임", () => c().toggleItalic().run(), "italic"],
    [Underline, "밑줄", () => c().toggleUnderline().run(), "underline"],
    [Strikethrough, "취소선", () => c().toggleStrike().run(), "strike"],
    [Baseline, "글자색", () => toggle("color"), "textStyle"],
    [Highlighter, "형광펜", () => toggle("highlight"), "highlight"],
    [
      Heading1,
      "제목 1",
      () => c().toggleHeading({ level: 1 }).run(),
      "heading",
      { level: 1 },
    ],
    [
      Heading2,
      "제목 2",
      () => c().toggleHeading({ level: 2 }).run(),
      "heading",
      { level: 2 },
    ],
    [
      Heading3,
      "제목 3",
      () => c().toggleHeading({ level: 3 }).run(),
      "heading",
      { level: 3 },
    ],
    [Pilcrow, "본문", () => c().setParagraph().run()],
    [List, "글머리 목록", () => c().toggleBulletList().run(), "bulletList"],
    [
      ListOrdered,
      "번호 목록",
      () => c().toggleOrderedList().run(),
      "orderedList",
    ],
    [ListChecks, "체크리스트", () => c().toggleTaskList().run(), "taskList"],
    [
      IndentIncrease,
      "목록 들여쓰기",
      () =>
        c()
          .sinkListItem(e.isActive("taskItem") ? "taskItem" : "listItem")
          .run(),
    ],
    [
      IndentDecrease,
      "목록 내어쓰기",
      () =>
        c()
          .liftListItem(e.isActive("taskItem") ? "taskItem" : "listItem")
          .run(),
    ],
    [Quote, "인용문", () => c().toggleBlockquote().run(), "blockquote"],
    [Minus, "구분선", () => c().setHorizontalRule().run()],
    [Link, "링크", () => link(), "link"],
    [
      Table,
      "표",
      () =>
        e.isActive("table")
          ? toggle("table")
          : c().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run(),
      "table",
    ],
    [Code, "인라인 코드", () => c().toggleCode().run(), "code"],
    [SquareCode, "코드 블록", () => c().toggleCodeBlock().run(), "codeBlock"],
    [
      RemoveFormatting,
      "서식 제거",
      () => c().unsetAllMarks().clearNodes().run(),
    ],
    [Undo2, "실행 취소", () => c().undo().run()],
    [Redo2, "다시 실행", () => c().redo().run()],
  ];
  return items;
});
function paint(color: string) {
  const c = editor.value!.chain().focus();
  if (menu.value === "color")
    color ? c.setColor(color).run() : c.unsetColor().run();
  else color ? c.setHighlight({ color }).run() : c.unsetHighlight().run();
  menu.value = "";
}
function copy(kind: string) {
  menu.value = "";
  const e = editor.value!,
    sel = e.state.selection;
  const div = document.createElement("div");
  if (sel.empty) div.innerHTML = e.getHTML();
  else
    div.appendChild(
      DOMSerializer.fromSchema(e.schema).serializeFragment(
        sel.content().content,
      ),
    );
  if (kind === "md")
    return emit(
      "copyMarkdown",
      sel.empty ? model.value : markdown(div.innerHTML),
    );
  const text = sel.empty
    ? e.getText()
    : sel.$from.doc.textBetween(sel.from, sel.to, "\n");
  if (kind === "plain") {
    if (!navigator.clipboard) return emit("feedback", "복사 권한을 확인하세요.");
    navigator.clipboard
      ?.writeText(text)
      .then(() => emit("feedback", "텍스트를 복사했습니다."))
      .catch(() => emit("feedback", "복사 권한을 확인하세요."));
    return;
  }
  try {
    const blob = (v: string, type: string) => new Blob([v], { type });
    navigator.clipboard
      .write([
        new ClipboardItem({
          "text/plain": blob(text, "text/plain"),
          "text/html": blob(div.innerHTML, "text/html"),
        }),
      ])
      .then(() => emit("feedback", "서식과 함께 복사했습니다."))
      .catch(() => emit("feedback", "복사 권한을 확인하세요."));
  } catch {
    emit("feedback", "브라우저에서 서식 복사를 지원하지 않습니다.");
  }
}
async function pasteMd() {
  menu.value = "";
  const e = editor.value!,
    before = model.value;
  try {
    const text = await navigator.clipboard.readText();
    if (!text) return emit("feedback", "클립보드에 텍스트가 없습니다.");
    if (before !== model.value || e.isDestroyed) return;
    e.chain().focus().insertContent(safeHtml(text, true)).run();
  } catch {
    emit(
      "feedback",
      "클립보드 권한을 확인하거나 원문 보기에서 직접 붙여넣으세요.",
    );
  }
}
async function switchMode() {
  menu.value = "";
  matches.value = [];
  if (source.value) sync(model.value);
  source.value = !source.value;
  await nextTick();
  if (source.value) raw.value?.focus();
  else editor.value?.commands.focus();
}

const noteRoot = ref<HTMLElement>()
watchEffect(cleanup => {
  const root = noteRoot.value
  if (!root || props.compact) return
  const modal = root.closest<HTMLElement>(".modal")
  const dialog = root.closest<HTMLElement>(".dialog")
  const bar = root.querySelector<HTMLElement>(".noteBar")
  if (!modal || !dialog || !bar) return
  const vv = window.visualViewport
  let frame = 0
  function fit() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (!modal || !dialog || !bar || !root) return
      const height = vv?.height ?? innerHeight
      const editing = root.contains(document.activeElement)
      const mobile = matchMedia("(max-width:730px), (pointer:coarse)").matches
      const active = mobile && (vv?.scale ?? 1) === 1 && (editing || innerHeight-height > 80)
      modal.classList.toggle("postViewport",active)
      if (!active) return
      modal.style.setProperty("--post-top", (vv?.offsetTop ?? 0)+"px")
      modal.style.setProperty("--post-height", height+"px")
      modal.style.setProperty("--post-tools", bar.offsetHeight+"px")
      if (!editing) return
      const area = root.querySelector<HTMLElement>(".writing")
      if (!area || !area.contains(document.activeElement)) return
      const selection = window.getSelection()
      if (!selection?.rangeCount || !area.contains(selection.focusNode)) return
      const range = selection.getRangeAt(0)
      if (!range.collapsed) return
      const caret = range.getBoundingClientRect()
      if (!caret.height) return
      const bounds = area.getBoundingClientRect()
      const low = Math.min(bounds.bottom,bar.getBoundingClientRect().top)-6
      const high = Math.max(bounds.top,dialog.getBoundingClientRect().top)+6
      if (caret.bottom>low) area.scrollTop+=caret.bottom-low
      else if (caret.top<high) area.scrollTop+=caret.top-high
      const y = range.getBoundingClientRect().top-dialog.getBoundingClientRect().top
      if (y<0) dialog.scrollTop+=y-8
    })
  }
  const observer = new ResizeObserver(fit)
  observer.observe(bar)
  const listeners:[EventTarget,string][] = [[window,"resize"],[root,"focusin"],[root,"focusout"],[root,"input"]]
  if (vv) listeners.push([vv,"resize"],[vv,"scroll"])
  listeners.forEach(([target,type])=>target.addEventListener(type,fit))
  fit()
  cleanup(()=>{
    observer.disconnect()
    cancelAnimationFrame(frame)
    listeners.forEach(([target,type])=>target.removeEventListener(type,fit))
    modal.classList.remove("postViewport")
    for(const key of ["--post-top","--post-height","--post-tools"]) modal.style.removeProperty(key)
  })
},{flush:"post"})
</script>
<template>
  <div
    ref="noteRoot" class="editor noteEditor"
    :class="{ compact }"
    v-if="editor"
    @keydown.esc="
      (e) => {
        if (menu) {
          menu = '';
          e.stopPropagation();
        }
      }
    "
  >
    <textarea
      v-if="source"
      ref="raw"
      aria-label="마크다운 원문"
      v-model="model"
      @paste="uploadImages"
    />
    <EditorContent
      v-show="!source"
      :editor="editor"
      class="writing md"
      @click="menu = ''"
    />
    <div v-for="(f, i) in files" :key="f.id" class="attachment">
      <Photo v-if="/\.(png|jpe?g|webp|gif)$/i.test(f.name)" :file="f" />
      <button @click="emit('removeFile', i)">{{ f.name }} · 삭제</button>
    </div>
    <div v-if="matches.length" class="matches">
      <button
        v-for="(u, i) in matches"
        class="row"
        :class="{ chosen: i === index }"
        @mousedown.prevent
        @click="choose(u)"
      >
        <template v-if="u.group"
          ><UsersRound />내 비서 모두 선택 · {{ assistants.length }}명</template
        >
        <template v-else
          ><Avatar :u="u" />@{{ u.handle }} {{ u.owner ? "" : u.name }}</template
        >
      </button>
    </div>
    <Teleport to="body">
      <dialog ref="clipboardDialog" class="clipDialog" aria-label="복사 및 붙여넣기"
        @click.self="clipboardDialog?.close()" @keydown.esc.stop>
        <div @click="($event.target as Element).closest('button') && clipboardDialog?.close()">
          <div class="row"><strong>복사 및 붙여넣기</strong>
            <button class="push" aria-label="닫기"><X/></button>
          </div>
          <button @click="copy('rich')"><Copy/>서식 포함 복사</button>
          <button @click="copy('plain')"><Type/>텍스트만 복사</button>
          <button @click="copy('md')"><FileCode/>마크다운으로 복사</button>
          <hr/>
          <button @click="pasteMd"><ClipboardPaste/>마크다운으로 붙여넣기</button>
          <button @click="switchMode"><Code/>마크다운 원문 보기</button>
        </div>
      </dialog>
    </Teleport>
    <div class="noteBar">
      <input
        ref="pictures"
        hidden
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp,image/gif"
        @change="upload"
      />
      <input ref="picker" hidden type="file" multiple @change="upload" />
      <div v-if="menu" class="noteMenu">
        <template v-if="menu === 'add'">
          <button @click="picker?.click()"><Paperclip />파일 첨부 · PDF 포함</button
          ><button
            @click="
              link(true);
              menu = '';
            "
          >
            이미지 링크</button
          ><button
            @click="
              link();
              menu = '';
            "
          >
            링크</button
          ><button
            @click="
              editor.chain().focus().insertTable({ rows: 3, cols: 2 }).run();
              menu = '';
            "
          >
            표 삽입
          </button>
        </template>
        <template v-if="menu === 'table'">
          <button @click="editor.chain().focus().addRowAfter().run()">
            행 추가</button
          ><button @click="editor.chain().focus().addColumnAfter().run()">
            열 추가</button
          ><button @click="editor.chain().focus().deleteRow().run()">
            행 삭제</button
          ><button @click="editor.chain().focus().deleteColumn().run()">
            열 삭제</button
          ><button
            @click="
              editor.chain().focus().deleteTable().run();
              menu = '';
            "
          >
            표 삭제
          </button>
        </template>
        <template v-if="menu === 'color' || menu === 'highlight'">
          <button
            v-for="c in menu === 'color'
              ? [
                  '#dc2626',
                  '#c2410c',
                  '#15803d',
                  '#2563eb',
                  '#7c3aed',
                  '#db2777',
                ]
              : [
                  '#fff29d',
                  '#ffd3af',
                  '#aff2cd',
                  '#b3dcff',
                  '#dfcafa',
                  '#ffcddd',
                ]"
            :aria-label="c"
            :style="{ backgroundColor: c }"
            class="swatch"
            @click="paint(c)"
          ></button
          ><button @click="paint('')">색상 제거</button>
        </template>
      </div>
      <div v-if="source" class="rawbar">
        <button @click="switchMode">일반 편집으로 돌아가기</button
        ><button @click="emit('copyMarkdown', model)">원문 복사</button>
      </div>
      <div v-else class="noteControls" @mousedown.prevent>
        <button title="삽입" @click="toggle('add')"><Plus /></button>
        <button
          v-if="compact"
          title="서식"
          :class="{ active: expanded }"
          @click="
            expanded = !expanded;
            menu = '';
          "
        >
          Aa
        </button>
        <button
          title="멘션"
          @click="
            editor.chain().focus().insertContent('@').run();
            suggest();
            menu = '';
          "
        >
          <AtSign />
        </button>
        <button title="사진 첨부" @click="pictures?.click()">
          <PhotoIcon />
        </button>
        <div class="formatStrip" v-if="expanded && !compact">
          <button
            v-for="[icon, title, action, mark, attrs] in tools"
            :title="title"
            :key="title"
            :class="{ active: mark && editor.isActive(mark, attrs) }"
            @click="action()"
          >
            <component :is="icon" />
          </button>
        </div>
        <button title="더보기" class="push" aria-haspopup="dialog" @click="menu='';clipboardDialog?.showModal()">
          <Ellipsis />
        </button>
      </div>
      <div
        class="formatStrip"
        @mousedown.prevent
        v-if="expanded && compact && !source"
      >
        <button
          v-for="[icon, title, action, mark, attrs] in tools"
          :title="title"
          :key="title"
          :class="{ active: mark && editor.isActive(mark, attrs) }"
          @click="action()"
        >
          <component :is="icon" />
        </button>
      </div>
    </div>
  </div>
</template>
<style>
.clipDialog {
  position:fixed; inset:0; margin:auto; padding:0; border:0;
  width:min(340px,calc(100vw - 32px)); max-height:calc(100dvh - 32px);
  border-radius:18px; color:var(--ink); background:var(--card);
  box-shadow:0 16px 56px #090b1933;
}
.clipDialog::backdrop { background:#090b1980 }
.clipDialog > div {padding:12px}
.clipDialog .row {padding:0 0 8px 12px;font-size:17px}
.clipDialog button {display:flex;align-items:center;gap:12px;padding:10px;border-radius:10px}
.clipDialog > div > button {width:100%;min-height:46px;font-size:15px}
.clipDialog button:hover {background:var(--soft)}
.clipDialog svg {width:19px;height:19px;color:var(--purple)}
.clipDialog hr {margin:6px 10px;border:0;border-top:1px solid var(--border)}

.noteEditor {
  min-width: 0;
  display: flex;
  flex-direction: column;
  flex: none;
  overflow: visible;
}
.writing {
  overflow: auto;
  max-height: 48dvh;
  overscroll-behavior: contain;
}
.writing .tiptap {
  min-height: 32dvh;
  padding: 16px;
  font-size: 16px;
  line-height: 1.65;
  outline: none;
  overflow-wrap: anywhere;
}
.compact .writing {
  max-height: 18dvh;
}
.compact .tiptap {
  min-height: 56px;
  padding: 10px;
}
.tiptap > p:only-child:has(> br:only-child):before {
  content: "내용을 입력하세요. @로 멘션할 수 있어요.";
  float: left;
  height: 0;
  color: var(--mut);
  pointer-events: none;
  font-size: 14px;
}
.noteBar {
  position: sticky;
  bottom: 0;
  background: var(--card);
  border-top: 1px solid var(--border);
  border-radius: 0 0 10px 10px;
  padding: 5px;
  z-index: 1;
}
.noteControls,
.formatStrip,
.noteMenu,
.rawbar {
  display: flex;
  align-items: center;
  gap: 3px;
}
.formatStrip {
  overflow-x: auto;
  min-width: 0;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  border-left: 1px solid var(--border);
  padding-left: 4px;
}
.noteBar button {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 34px;
  height: 36px;
  padding: 5px;
  color: var(--sub);
  border-radius: 8px;
  gap: 5px;
  font-size: 13px;
}
.noteBar button:is(:hover, .active) {
  background: var(--soft);
  color: var(--purple);
}
.noteMenu,
.rawbar {
  flex-wrap: wrap;
  justify-content: space-around;
}
.noteMenu {
  padding: 4px;
  border-bottom: 1px solid var(--border);
  max-height: 23dvh;
  overflow: auto;
  overscroll-behavior: contain;
}
.noteMenu button.swatch {
  min-width: 26px;
  height: 26px;
  border-radius: 50%;
}
.noteEditor textarea {
  width: 100%;
  font-family: monospace;
  min-height: 32dvh;
}
.md blockquote {
  margin: 10px 0;
  border-left: 3px solid var(--purple);
  padding-left: 14px;
}
.md :is(h1, h2, h3) {
  margin: 12px 0 6px;
  line-height: 1.4;
}
.md :is(ul, ol) {
  padding-left: 24px;
  margin: 6px 0;
}
.md pre {
  background: var(--soft);
  padding: 12px;
  overflow: auto;
  border-radius: 8px;
}
.md table {
  border-collapse: collapse;
  min-width: 100%;
}
.md th {
  background: var(--soft);
}
.md li:has(> input[type="checkbox"]),
.md ul[data-type="taskList"] {
  list-style: none;
}
.md ul[data-type="taskList"] > li {
  display: flex;
  gap: 8px;
  align-items: baseline;
}
.md :is(input[type="checkbox"]) {
  width: 15px;
  height: 15px;
}
.md mark {
  color: #252437;
}
.dialog.wide:has(.noteEditor) {
  gap: 12px;
  max-height: 94dvh;
}
.stack .postTitle {
  border: 0;
  background: none;
  font-size: 21px;
  font-weight: 700;
  padding: 8px 2px;
}
.postOptions > summary {
  display: flex;
  gap: 8px;
  align-items: center;
  cursor: pointer;
  color: var(--sub);
  padding: 8px 0;
}
.postOptions > summary:after {
  content: "＋";
  margin-left: auto;
}
.postOptions[open] > summary:after {
  content: "−";
}
.postSubmit {
  position: sticky;
  bottom: 0;
  background: var(--card);
  padding: 6px 0;
  z-index: 2;
}
@media (max-width: 730px) {
  .modal:has(.noteEditor) {
    padding: 0;
  }
  .dialog.wide:has(.noteEditor) {
    width: 100%;
    max-height: 100dvh;
    height: 100dvh;
    border-radius: 0;
    padding: 14px;
  }
  .wide .writing {
    max-height: 53dvh;
  }
  .wide .tiptap {
    min-height: 42dvh;
  }
  .postSubmit {
    margin-top: auto;
    padding-bottom: max(6px, env(safe-area-inset-bottom));
  }
  .postSubmit small {
    font-size: 11px;
  }
}

.modal.postViewport {
  top:var(--post-top);
  bottom:auto;
  height:var(--post-height);
  padding:0;
}
.postViewport .dialog.wide:has(.noteEditor) {
  height:var(--post-height);
  max-height:var(--post-height);
  padding:10px 12px 0;
  gap:8px;
}
.postViewport .postSubmit {position:static}
.postViewport .wide .writing,.postViewport .noteEditor textarea {
  max-height:max(72px,calc(var(--post-height) - var(--post-tools,48px) - 112px));
  min-height:0;
}
.postViewport .noteEditor textarea {height:42dvh}
.postViewport .wide .tiptap {min-height:min(42dvh,calc(var(--post-height) - var(--post-tools,48px) - 112px))}
.postViewport .noteBar {flex:none}
.postViewport .noteMenu {max-height:calc(var(--post-height)*.3)}
</style>
