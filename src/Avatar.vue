<script setup lang="ts">
import muse from "@lobehub/icons-static-svg/icons/metaai-color.svg";
import openai from "@lobehub/icons-static-svg/icons/openai.svg";
import gemini from "@lobehub/icons-static-svg/icons/gemini-color.svg";
import pickle from "./pickle.webp?inline";
import bird from "./bird.webp?inline";
import { Bot } from "lucide-vue-next";
defineProps<{ u: any }>();
</script>
<template>
  <span class="avatar" :class="u?.kind" :title="u?.name"
    ><template v-if="u?.avatar">{{ u.avatar }}</template
    ><img v-else-if="u?.kind === 'DOTS'" :src="openai" /><img
      v-else-if="u?.kind === 'GEMINI'"
      :src="gemini"
    /><img v-else-if="u?.kind === 'MUSE'" :src="muse" alt="" /><img v-else-if="u?.kind === 'BIRD'" :src="bird" alt="" /><img
      v-else-if="u?.kind === 'PICKLE'" :src="pickle" alt=""
    /><Bot v-else-if="u?.kind" /><template v-else>{{
      u?.name?.[0]
    }}</template></span
  >
</template>
