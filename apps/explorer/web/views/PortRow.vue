<script setup lang="ts">
// One port of an object: its name, its links, and a place for its value or control (DESIGN 14.18).
import type { PortKind, ResolvedType } from "@mixion/core";
import HistoryButton from "@mixion/ui/HistoryButton.vue";
import Icon from "@mixion/ui/Icon.vue";
import { computed, ref } from "vue";
import { isSourceKind } from "../logic";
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
      <small class="mono muted">
        <template v-if="info.label">{{ name }}<template v-if="typeText"> · </template></template>{{ typeText }}
      </small>
    </div>
    <div class="content">
      <p v-if="info.description && kind !== 'calls'" class="muted description">{{ info.description }}</p>
      <p v-if="isMissing" class="muted">This object's program is older and does not have this port.</p>
      <slot v-else />
      <div v-if="links.length > 0" class="link-pills">
        <LinkLine
          v-for="link in links"
          :key="link.id"
          :link
          :side="isSourceKind(kind) ? 'from' : 'to'"
        />
      </div>
    </div>
    <div v-if="!isMissing" class="actions">
      <HistoryButton v-if="item" :item :type :port compact />
      <button type="button" class="quiet icon-only" title="Link…" aria-label="Link…" @click="isLinking = true">
        <Icon name="link" />
      </button>
    </div>
    <LinkDialog v-if="isLinking" :end="{ object, type, port }" @close="isLinking = false" />
  </div>
</template>

<style scoped>
.row {
  display: grid;
  grid-template-columns: 11.5rem minmax(0, 1fr) auto;
  gap: 0.25rem 0.9rem;
  align-items: start;
  padding: 0.5rem 0.75rem;
}
.row + .row {
  border-top: 1px solid var(--border-subtle);
}
.name {
  display: grid;
  gap: 0.1rem;
  overflow-wrap: anywhere;
}
.name b {
  font-weight: 500;
}
.name small {
  font-size: 0.68rem;
  line-height: 1.3;
}
.content {
  display: grid;
  gap: 0.35rem;
  min-width: 0;
  min-height: 1.35rem;
}
.description {
  font-size: 0.73rem;
}
.link-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.15rem;
  --icon: 0.88rem;
}
.missing {
  opacity: 0.55;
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
