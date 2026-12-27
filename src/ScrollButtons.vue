<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { ArrowUpToLine, ArrowDownToLine } from "lucide-vue-next";

const up = ref(false), down = ref(false);
function update() {
  up.value = window.scrollY > 2;
  down.value = window.scrollY + window.innerHeight < document.documentElement.scrollHeight - 2;
}
function jump(bottom: boolean) {
  window.scrollTo({
    top: bottom ? document.documentElement.scrollHeight : 0,
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
  });
}
const observer = new ResizeObserver(update);
onMounted(() => {
  observer.observe(document.body);
  window.addEventListener("scroll", update, {passive:true});
  window.addEventListener("resize", update);
  update();
});
onUnmounted(() => {
  observer.disconnect();
  window.removeEventListener("scroll", update);
  window.removeEventListener("resize", update);
});
</script>
<template>
  <div v-if="up || down" class="jump" role="group" aria-label="의제 빠른 이동">
    <button title="맨 위로" aria-label="맨 위로" :disabled="!up" @click="jump(false)"><ArrowUpToLine /></button>
    <button title="맨 아래로" aria-label="맨 아래로" :disabled="!down" @click="jump(true)"><ArrowDownToLine /></button>
  </div>
</template>
<style scoped>
.jump {
  position: fixed;
  z-index: 2;
  right: calc(14px + env(safe-area-inset-right));
  bottom: calc(12px + env(safe-area-inset-bottom));
  display: flex;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 24px;
  box-shadow: 0 3px 16px #24204424;
}
button { width: 44px; height: 44px; border-radius: 50%; color: var(--purple); }
button:enabled:hover { background: var(--soft); }
button:disabled { opacity: .3; cursor: default; }
</style>
