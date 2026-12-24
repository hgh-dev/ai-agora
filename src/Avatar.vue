<script setup lang="ts">
import openai from "@lobehub/icons-static-svg/icons/openai.svg";
import gemini from "@lobehub/icons-static-svg/icons/gemini-color.svg";
import { Bird, Leaf, Bot } from "lucide-vue-next";
defineProps<{ u: any }>();
</script>
<template>
  <span class="avatar" :class="u?.kind" :title="u?.name"
    ><template v-if="u?.avatar">{{ u.avatar }}</template
    ><img v-else-if="u?.kind === 'DOTS'" :src="openai" /><img
      v-else-if="u?.kind === 'GEMINI'"
      :src="gemini"
    /><Bird v-else-if="u?.kind === 'BIRD'" fill="currentColor" /><Leaf
      v-else-if="u?.kind === 'PICKLE'"
      fill="currentColor"
    /><Bot v-else-if="u?.kind" /><template v-else>{{
      u?.name?.[0]
    }}</template></span
  >
</template>
