<script setup lang="ts">
// A picture that somebody sent. Pressing it shows it larger.
import { ref, watch } from "vue";

const { name, load, isOnline } = defineProps<{
  name: string;
  load: (name: string) => Promise<{ type: string; data: string }>;
  /** What has the picture runs. It may start later than this page. */
  isOnline: boolean;
}>();
const address = ref("");
const problem = ref("");
const isLarge = ref(false);
watch(
  () => [name, isOnline] as const,
  async ([name, isOnline], before) => {
    if (!isOnline || (address.value && before?.[0] === name)) return;
    problem.value = "";
    try {
      const { type, data } = await load(name);
      address.value = `data:${type};base64,${data}`;
    } catch (error) {
      problem.value = (error as Error).message;
    }
  },
  { immediate: true },
);
</script>

<template>
  <button v-if="address" type="button" class="sent" :class="{ large: isLarge }" :aria-label="isLarge ? 'Show it smaller' : 'Show it larger'" @click="isLarge = !isLarge">
    <img :src="address" alt="A picture that was sent" />
  </button>
  <small v-else class="dim" :title="problem">{{ problem ? "A picture that cannot be shown" : "A picture…" }}</small>
</template>

<style scoped>
.sent {
  padding: 0;
  overflow: hidden;
  border-radius: 0.6rem;
  line-height: 0;
}
img {
  max-width: 100%;
  height: 8rem;
  object-fit: cover;
}
.large img {
  height: auto;
  max-height: 80vh;
  object-fit: contain;
}
</style>
