<script setup lang="ts">
import { ref, onMounted, onUnmounted } from "vue";
import { api } from "./api";
const emit = defineEmits(["loaded"]);
const p = defineProps<{ id: string; space:string; until: number }>();
const src = ref(""),
  expired = ref(p.until <= Date.now()),
  failed = ref(false),
  box = ref<HTMLElement>(),
  dialog = ref<HTMLDialogElement>();
let observer: IntersectionObserver, timer: number;
async function load() {
  if (expired.value) return;
  failed.value = false;
  try {
    const { jpeg } = await api("chatPhoto", { id: p.id, space:p.space });
    if (!expired.value && jpeg) src.value = "data:image/jpeg;base64," + jpeg;
    else failed.value = true;
  } catch {
    failed.value = true;
  }
}
onMounted(() => {
  if (expired.value) return;
  timer = window.setTimeout(() => {
    expired.value = true;
    src.value = "";
    dialog.value?.close();
  }, p.until - Date.now());
  observer = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      observer.disconnect();
      load();
    }
  });
  observer.observe(box.value!);
});
onUnmounted(() => {
  observer?.disconnect();
  clearTimeout(timer);
});
</script>
<template>
  <div ref="box" class="picture">
    <span v-if="expired">보관 기간이 지난 사진</span>
    <button v-else-if="failed" @click="load">사진 다시 불러오기</button>
    <button v-else @click="src && dialog?.showModal()" aria-label="사진 확대">
      <img @load="emit('loaded')" v-if="src" :src="src" alt="첨부 사진" /><span v-else
        >사진 불러오는 중…</span
      >
    </button>
    <dialog ref="dialog" @click="dialog?.close()">
      <img v-if="src" :src="src" alt="첨부 사진" /><button>닫기</button>
    </dialog>
  </div>
</template>
<style scoped>
.picture {
  font-size: 12px;
  max-width: 100%;
}
.picture > button {
  width: 100%;
  grid-template-columns: minmax(0, 1fr);
  display: grid;
  place-items: center;
}
.picture > button img {
  width: auto; max-width: min(100%, 230px, 43vw);
  height: auto; max-height: 55dvh;
  object-fit: contain;
  border-radius: 9px;
}
dialog {
  margin: auto;
  border: none;
  background: #111;
  color: white;
  padding: 10px;
  border-radius: 12px;
}
dialog::backdrop {
  background: #000b;
}
dialog img {
  display: block;
  max-width: 86vw;
  max-height: 80dvh;
  object-fit: contain;
}
dialog button {
  display: block;
  margin: 10px auto 0;
}
</style>
