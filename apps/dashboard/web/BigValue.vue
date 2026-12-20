<script setup lang="ts">
// A value that is as large as there is room for (DESIGN 14.18). A long text is something to read.
import { computed } from "vue";
import { LONGEST_VALUE, UNIT_SIZE, UNIT_SPACE, valueWidth } from "../shared/text-width";

const { text, unit = "", isOld = false } = defineProps<{ text: string; unit?: string; isOld?: boolean }>();
const isValue = computed(() => text.length <= LONGEST_VALUE);
/** Letters below the line need room that digits do not. */
const line = computed(() => (/^[−\-\d.,: ]+$/.test(text) ? 0.92 : 1.2));
</script>

<template>
  <div class="room" :class="{ old: isOld }">
    <p v-if="isValue" class="big" :style="{ '--wide': valueWidth(text, unit), '--line': line }">
      {{ text }}<small v-if="unit" :style="{ fontSize: `${UNIT_SIZE}em`, marginLeft: `${UNIT_SPACE / UNIT_SIZE}em` }">{{ unit }}</small>
    </p>
    <p v-else class="words">{{ text }}</p>
  </div>
</template>

<style scoped>
.room {
  display: flex;
  flex: 1;
  align-items: end;
  min-height: 0;
  padding: 0 0.25rem;
  overflow: hidden;
  container-type: size;
}
.big {
  font-size: clamp(1rem, min(100cqh / var(--line), 100cqw / var(--wide)), 18rem);
  font-weight: 350;
  line-height: var(--line);
  letter-spacing: -0.02em;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
small {
  color: var(--dim);
  letter-spacing: 0;
}
.words {
  align-self: stretch;
  width: 100%;
  overflow: auto;
  font-size: 1.15rem;
  white-space: pre-line;
}
.old {
  color: var(--dim);
}
</style>
