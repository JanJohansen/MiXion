<script setup lang="ts">
// A link, seen from the port at one side of it. Without a side, both ends are shown (DESIGN 14.18).
import type { LinkInfo } from "@mixion/core";
import Icon from "@mixion/ui/Icon.vue";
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
  <span v-if="side" class="pill-wrap">
    <span class="link-pill">
      <span class="arrow" :aria-label="side === 'from' ? 'to' : 'from'">{{ side === "from" ? "→" : "←" }}</span>
      <RefName :port-ref="side === 'from' ? link.to : link.from" />
      <span v-if="link.exclusive" class="tag" title="The input cannot be set by hand">excl</span>
      <span
        v-if="link.overridden"
        class="tag warn"
        title="Somebody has set the input by hand. It follows the link again at its next change."
      >
        override
      </span>
      <button
        type="button"
        class="unlink"
        :aria-label="`Remove the link from ${link.from} to ${link.to}`"
        title="Remove link"
        @click="remove"
      >
        <Icon name="x" />
      </button>
    </span>
    <span v-if="link.problem" class="problem">{{ link.problem.message }}</span>
    <span v-if="problem" class="problem" role="alert">{{ problem }}</span>
  </span>
  <div v-else class="link">
    <span class="ends">
      <RefName :port-ref="link.from" />
      <span class="arrow" aria-label="to">→</span>
      <RefName :port-ref="link.to" />
    </span>
    <span class="chips">
      <span v-if="link.exclusive" class="chip accent" title="The input cannot be set by hand">exclusive</span>
      <span
        v-if="link.overridden"
        class="chip warn"
        title="Somebody has set the input by hand. It follows the link again at its next change."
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
.pill-wrap {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem;
}
.link-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.1rem 0.4rem;
  border-radius: var(--radius-sm);
  background: var(--accent-subtle);
  border: 1px solid var(--accent-border);
  font-size: 0.72rem;
  color: var(--text-primary);
}
.arrow {
  color: var(--accent);
  font-weight: 700;
}
.tag {
  padding: 0 0.25rem;
  border-radius: 3px;
  background: var(--bg-elevated);
  color: var(--text-secondary);
  font-size: 0.64rem;
  font-weight: 600;
}
.tag.warn {
  background: var(--warn-subtle);
  color: var(--warn);
}
.unlink {
  display: inline-grid;
  place-items: center;
  min-height: 0;
  width: 1.05rem;
  height: 1.05rem;
  padding: 0;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--text-secondary);
  --icon: 0.72rem;
}
.unlink:hover {
  background: var(--bad-subtle);
  color: var(--bad);
}
.link {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 0.25rem 0.85rem;
  font-size: 0.78rem;
}
.ends {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
}
.problem {
  flex-basis: 100%;
  font-size: 0.73rem;
}
</style>
