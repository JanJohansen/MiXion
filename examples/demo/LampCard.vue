<script setup lang="ts">
import { useHub } from "@mixion/sdk/vue";
import { onUnmounted, ref } from "vue";

const props = defineProps<{ name: string; id: string }>();

const isOn = ref(false);
const brightness = ref(100);
const isBlinking = ref(false);

const sharing = useHub().share("Lamp@1", { key: props.id, name: props.name });
sharing.then((lamp) => {
  lamp.outs.on.set(false);
  lamp.outs.brightness.set(brightness.value);
  lamp.ins.on.onChange((on) => {
    isOn.value = on ?? false;
    lamp.outs.on.set(isOn.value);
  });
  lamp.ins.brightness.onChange((value) => {
    brightness.value = value ?? 100;
    lamp.outs.brightness.set(brightness.value);
  });
  lamp.calls.identify.handle(() => {
    isBlinking.value = true;
    setTimeout(() => (isBlinking.value = false), 1500);
  });
});
onUnmounted(async () => (await sharing).remove());
</script>

<template>
  <figure :class="{ on: isOn, blinking: isBlinking }" :style="{ '--level': brightness / 100 }">
    <div class="bulb" />
    <figcaption>{{ name }}</figcaption>
  </figure>
</template>

<style scoped>
figure {
  margin: 0;
  padding: 1rem;
  width: 7rem;
  text-align: center;
  border: 1px solid #8886;
  border-radius: 0.75rem;
}
.bulb {
  width: 3.5rem;
  height: 3.5rem;
  margin: 0 auto 0.5rem;
  border-radius: 50%;
  background: #8884;
}
.on .bulb {
  background: #ffc933;
  opacity: calc(0.25 + 0.75 * var(--level));
  box-shadow: 0 0 calc(2.5rem * var(--level)) #ffc933;
}
.blinking .bulb {
  animation: blink 0.3s alternate infinite;
}
@keyframes blink {
  to {
    background: #3b82f6;
    opacity: 1;
  }
}
</style>
