<script setup lang="ts">
// What a camera sees. It is only asked for while somebody can see the tile.
import type { Picture } from "@mixion/core";
import type { RemoteObject } from "@mixion/sdk";
import { showVideo, whileSeen } from "@mixion/sdk/controls";
import { ref, watch } from "vue";
import TileHead from "./TileHead.vue";

const props = defineProps<{ object: RemoteObject; port: string; icon: string; name: string }>();
/** Somebody has pressed it. This is not saved. */
const isWhole = ref(false);
const area = ref<HTMLElement>();
const text = ref("");

function show(area: HTMLElement, object: RemoteObject, port: string): () => void {
  const view = showVideo(
    area,
    `Picture from ${object.descriptor.name}`,
    () => (text.value = ""),
    (why) => (text.value = why),
  );
  let stop: (() => void) | undefined;
  // An old picture must not look like what happens now.
  const clear = (why: string) => {
    view.clear();
    text.value = why;
  };
  const stopSeeing = whileSeen(area, (isSeen) => {
    stop?.();
    stop = undefined;
    clear("Waiting for a picture");
    if (!isSeen) return;
    stop = object.port(port as `outs.${string}`).listen((picture) => view.show(picture as Picture), {
      onClose: () => clear("Nobody sends a picture now"),
    });
  });
  return () => {
    stopSeeing();
    stop?.();
    view.stop();
    area.replaceChildren();
  };
}
watch(
  [area, () => props.object.id, () => props.port],
  ([area, , port], _, onCleanup) => {
    if (area) onCleanup(show(area, props.object, port));
  },
  { flush: "post" },
);
</script>

<template>
  <div class="video" :class="{ whole: isWhole }">
    <div ref="area" class="picture" />
    <p v-if="text" role="status">{{ text }}</p>
    <!-- Over the picture, which has a name of its own for those who cannot see it. -->
    <button type="button" class="plain" :aria-pressed="isWhole" :aria-label="`Show the whole picture from ${name}`" @click="isWhole = !isWhole" />
    <TileHead class="name" :icon :name />
  </div>
</template>

<style scoped>
.video {
  position: absolute;
  inset: 0;
  overflow: hidden;
  border-radius: inherit;
  background: #000;
  color: #fff;
}
.picture,
button {
  position: absolute;
  inset: 0;
}
button {
  width: 100%;
  border-radius: inherit;
}
button:focus-visible {
  outline-offset: -3px;
}
/* The edges are cut off if the tile has another shape. */
.video:not(.whole) .picture :deep(canvas) {
  object-fit: cover !important;
}
p {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  padding: 1rem;
  text-align: center;
}
.name {
  position: absolute;
  inset: auto 0 0;
  height: auto;
  padding: 1.6rem 1.1rem 0.75rem;
  background: linear-gradient(transparent, rgb(0 0 0 / 0.65));
  color: #fff;
  pointer-events: none;
}
.name :deep(strong) {
  color: #fff;
}
</style>
