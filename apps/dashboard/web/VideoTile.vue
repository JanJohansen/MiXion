<script setup lang="ts">
// What a camera sees. It is only asked for while somebody can see the tile.
import type { Picture } from "@mixion/core";
import type { RemoteObject } from "@mixion/sdk";
import { showVideo, whileSeen } from "@mixion/sdk/controls";
import { ref, watch } from "vue";

const props = defineProps<{ object: RemoteObject; port: string }>();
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
  <div class="video">
    <div ref="area" class="picture" />
    <p v-if="text" class="dim" role="status">{{ text }}</p>
  </div>
</template>

<style scoped>
.video {
  position: relative;
  flex: 1;
  min-height: 0;
  margin: 0 -0.5rem -0.35rem;
}
.picture {
  position: absolute;
  inset: 0;
}
p {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  text-align: center;
}
</style>
