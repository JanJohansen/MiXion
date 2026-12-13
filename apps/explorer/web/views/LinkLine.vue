<script setup lang="ts">
// A link, seen from the port at one side of it. Without a side, both ends are shown.
import type { LinkInfo } from "@mixion/core";
import { ref } from "vue";
import { useStore } from "../store";
import RefName from "./RefName.vue";

const props = defineProps<{ link: LinkInfo; side?: "from" | "to" }>();
const { hub } = useStore();
const problem = ref("");

async function remove() {
  try {
    await hub.unlink(props.link.id);
  } catch (error) {
    problem.value = (error as Error).message;
  }
}
</script>

<template>
  <div class="link">
    <span class="ends">
      <RefName v-if="side !== 'from'" :port-ref="link.from" />
      <span aria-label="to">→</span>
      <RefName v-if="side !== 'to'" :port-ref="link.to" />
      <span v-else class="dim">here</span>
    </span>
    <span class="chips">
      <span v-if="link.exclusive" class="chip" title="The in cannot be set by hand">exclusive</span>
      <span
        v-if="link.overridden"
        class="chip warn"
        title="Somebody has set the in by hand. It follows the link again at its next change."
      >
        set by hand
      </span>
      <button type="button" class="quiet" :aria-label="`Remove the link from ${link.from} to ${link.to}`" @click="remove">
        Remove
      </button>
    </span>
    <p v-if="link.problem" class="problem">{{ link.problem.message }}</p>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
  </div>
</template>

<style scoped>
.link {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 0 1rem;
  padding-left: 0.7rem;
  border-left: 2px solid var(--accent);
  font-size: 0.92rem;
}
.ends {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.problem {
  flex-basis: 100%;
}
</style>
