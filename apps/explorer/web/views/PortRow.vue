<script setup lang="ts">
// One port of an object: its name, its links, and a place for its value or control.
import type { PortKind, ResolvedType } from "@mixion/core";
import { computed, ref } from "vue";
import HistoryButton from "@mixion/ui/HistoryButton.vue";
import { useStore } from "../store";
import LinkDialog from "./LinkDialog.vue";
import LinkLine from "./LinkLine.vue";

const props = defineProps<{
  object: string;
  type: ResolvedType;
  kind: PortKind;
  name: string;
  typeText?: string;
  isMissing: boolean;
  canLink: boolean;
}>();

const { linksByPort, objects } = useStore();
const isLinking = ref(false);
const port = computed(() => `${props.kind}.${props.name}`);
const info = computed(() => props.type[props.kind][props.name]!);
const item = computed(() => objects.value.get(props.object));
const links = computed(() => linksByPort.value.get(`${props.object}#${port.value}`) ?? []);
</script>

<template>
  <div class="row" :class="{ missing: isMissing }" :data-port="port">
    <div class="name">
      <b>{{ info.label ?? name }}</b>
      <code v-if="info.label" class="dim">{{ name }}</code>
      <small v-if="typeText" class="dim">{{ typeText }}</small>
    </div>
    <div class="content">
      <p v-if="info.description" class="dim description">{{ info.description }}</p>
      <p v-if="isMissing" class="dim">This object's program is older and does not have this port.</p>
      <slot v-else />
      <LinkLine
        v-for="link in links"
        :key="link.id"
        :link
        :side="kind === 'outs' || kind === 'events' ? 'from' : 'to'"
      />
    </div>
    <div v-if="!isMissing" class="actions">
      <HistoryButton v-if="item" :item :type :port />
      <button v-if="canLink" type="button" class="quiet" @click="isLinking = true">Link…</button>
    </div>
    <LinkDialog v-if="isLinking" :end="{ object, type, port }" @close="isLinking = false" />
  </div>
</template>

<style scoped>
.row {
  display: grid;
  grid-template-columns: 11rem minmax(0, 1fr) auto;
  gap: 0.25rem 1.25rem;
  align-items: start;
  padding: 0.7rem 1rem;
}
.row + .row {
  border-top: 1px solid var(--line);
}
.name {
  display: grid;
  overflow-wrap: anywhere;
}
.name small {
  line-height: 1.3;
}
.content {
  display: grid;
  gap: 0.45rem;
  min-height: 1.5rem;
}
.description {
  font-size: 0.9rem;
}
.actions {
  display: flex;
  justify-content: flex-end;
}
.missing {
  opacity: 0.6;
}
@media (max-width: 50rem) {
  .row {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .content {
    grid-row: 2;
    grid-column: 1 / -1;
  }
}
</style>
