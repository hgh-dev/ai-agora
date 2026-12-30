<script setup lang="ts">
import muse from "@lobehub/icons-static-svg/icons/metaai-color.svg";
import openai from "@lobehub/icons-static-svg/icons/openai.svg";
import gemini from "@lobehub/icons-static-svg/icons/gemini-color.svg";
import pickle from "./pickle.webp?inline";
import bird from "./bird.webp?inline";
import { Bot } from "lucide-vue-next";
import { computed, inject } from "vue";
const props=withDefaults(defineProps<{ u:any; shared?:boolean }>(),{shared:undefined});
const lookup=inject<(id:string,shared?:boolean)=>string|undefined>("avatarOwner");
const owner=computed(()=>props.u?.owner ? lookup?.(props.u.owner,props.shared)?.trim() : undefined);
</script>
<template>
  <span class="avatar" :class="[u?.kind,{owned:owner,humanProfile:u && !u.owner && !u.kind}]" :title="owner ? owner+'의 '+u.name : u?.name"
    ><template v-if="u?.avatar">{{ u.avatar }}</template
    ><img v-else-if="u?.kind === 'DOTS'" :src="openai" /><img
      v-else-if="u?.kind === 'GEMINI'"
      :src="gemini"
    /><img v-else-if="u?.kind === 'MUSE'" :src="muse" alt="" /><img v-else-if="u?.kind === 'BIRD'" :src="bird" alt="" /><img
      v-else-if="u?.kind === 'PICKLE'" :src="pickle" alt=""
    /><Bot v-else-if="u?.kind" /><template v-else>{{
      u?.name?.[0]
    }}</template><span v-if="owner" class="ownerInitial" role="img" :aria-label="owner+'의 비서'">{{Array.from(owner)[0]}}</span></span
  >
</template>

<style scoped>
.avatar.humanProfile {background:#fff;box-shadow:inset 0 0 0 1px #25204820}
.avatar.owned { overflow:visible }
:where(:not(.commentAuthor)) > .owned {position:relative}
.avatar.owned img { border-radius:50% }
.avatar .ownerInitial {
  position:absolute; right:-2px; bottom:-2px; z-index:1;
  display:grid; place-items:center; width:15px; height:15px;
  font-size:10px; line-height:1; font-weight:700;
  color:white; background:#5840bc; border:1px solid white; border-radius:50%;
  pointer-events:none;
}
</style>
