<script setup lang="ts">
// A button that somebody holds while speaking, with a pointer, the space bar or Enter.
import { onScopeDispose, ref } from "vue";
import type { StationState } from "./station";

const { state, disabled = false } = defineProps<{ state: StationState | null; disabled?: boolean; isLarge?: boolean; isIcon?: boolean }>();
const emit = defineEmits<{ press: []; release: [] }>();

const isHeld = ref(false);
function press(event: PointerEvent | KeyboardEvent) {
  if (disabled || isHeld.value) return;
  // A pointer that leaves the button still holds it.
  if (event instanceof PointerEvent) {
    if (event.button !== 0) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }
  isHeld.value = true;
  emit("press");
}
function release() {
  if (!isHeld.value) return;
  isHeld.value = false;
  emit("release");
}
// Another window has taken over, and it would go on for ever.
window.addEventListener("blur", release);
onScopeDispose(() => {
  window.removeEventListener("blur", release);
  release();
});
</script>

<template>
  <button
    type="button"
    class="talk"
    :class="{ held: isHeld, on: state?.isTalking, large: isLarge, icon: isIcon }"
    :style="{ '--level': state?.level ?? 0 }"
    :disabled
    :aria-pressed="isHeld"
    title="Hold to talk"
    @pointerdown="press"
    @pointerup="release"
    @pointercancel="release"
    @contextmenu.prevent
    @keydown.space.prevent="press"
    @keydown.enter.prevent="press"
    @keyup.space.prevent="release"
    @keyup.enter.prevent="release"
  >
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8" />
    </svg>
    <span class="label">
      {{ state?.isTalking ? "Speak now" : isHeld ? "Wait…" : "Hold to talk" }}
    </span>
  </button>
</template>

<style scoped>
.talk {
  display: inline-flex;
  gap: 0.4rem;
  align-items: center;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}
.talk.on {
  border-color: var(--bad);
  color: var(--bad);
  box-shadow: 0 0 0 calc(var(--level) * 0.6rem) color-mix(in srgb, var(--bad) 25%, transparent);
}
svg {
  width: 1.15em;
  height: 1.15em;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.icon {
  justify-content: center;
}
.icon .label {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.icon.on {
  box-shadow: none;
  background: color-mix(in srgb, var(--bad) calc(15% + var(--level) * 45%), transparent);
}
.large {
  flex-direction: column;
  justify-content: center;
  width: 11rem;
  height: 11rem;
  border-radius: 50%;
  font-size: 1.1rem;
}
.large svg {
  width: 3.2rem;
  height: 3.2rem;
}
.large.on {
  box-shadow: 0 0 0 calc(var(--level) * 2.5rem) color-mix(in srgb, var(--bad) 25%, transparent);
}
</style>
