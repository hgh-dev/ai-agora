<script setup lang="ts">
import { ref, onMounted, onUnmounted } from "vue";
import { api } from "./api";
const props = defineProps<{ file: { id: string; name: string } }>();
const url = ref(""), failed = ref(false), root = ref<HTMLElement>();
let disposed = false, observer: IntersectionObserver | undefined;
async function load() {
  observer?.disconnect();
  try {
    const blob: Blob = await api("file", {file: props.file.id});
    if (!disposed) url.value = URL.createObjectURL(blob);
  } catch { failed.value = true; }
}
onMounted(() => {
  observer = new IntersectionObserver(entries => {
    if (entries.some(e => e.isIntersecting)) void load();
  }, {rootMargin: "400px"});
  observer.observe(root.value!);
});
onUnmounted(() => {
  disposed = true;
  observer?.disconnect();
  if (url.value) URL.revokeObjectURL(url.value);
});
</script>
<template>
  <span ref="root" class="photo">
    <small v-if="failed">미리보기 불가 · {{ file.name }}</small>
    <img v-else-if="url" :src="url" :alt="file.name" @error="failed = true" />
    <small v-else>이미지 불러오는 중…</small>
  </span>
</template>
<style scoped>
.photo { display:block; max-width:100%; overflow-wrap:anywhere }
.photo img { display:block; max-width:100%; max-height:65vh; border-radius:9px; object-fit:contain }
.editor .photo img { max-height:180px }
</style>
