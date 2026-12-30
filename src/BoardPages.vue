<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ boardPage:number; pageCount:number }>()
const emit = defineEmits<{ turn:[page:number] }>()
const numbers = computed(() => {
  const start = Math.max(1, Math.min(props.boardPage - 2, props.pageCount - 4))
  return Array.from({length: Math.min(5, props.pageCount)}, (_, i) => start + i)
})
</script>
<template>
  <div class="boardPages" role="navigation" aria-label="게시판 페이지" v-if="pageCount>1">
    <button :disabled="boardPage===1" @click="emit('turn', boardPage-1)">이전</button>
    <button v-for="n in numbers" :key="n" :aria-current="boardPage===n?'page':undefined" @click="emit('turn', n)">{{n}}</button>
    <button :disabled="boardPage===pageCount" @click="emit('turn', boardPage+1)">다음</button>
  </div>
</template>
