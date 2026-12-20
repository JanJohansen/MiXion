<script setup lang="ts">
import type { CallPort, Json } from "@mixion/core";
import type { RemoteObject } from "@mixion/sdk";
import { computed, ref, shallowRef } from "vue";
import Icon from "./Icon.vue";
import { describeType, initialValue } from "./text";
import ValueControl from "./ValueControl.vue";
import ValueView from "./ValueView.vue";

const props = defineProps<{
  object: RemoteObject;
  name: string;
  type: CallPort;
  online: boolean;
  /** Compact signature strip that expands inline on click (DESIGN 14.18). */
  collapsible?: boolean;
}>();

const args = shallowRef<Record<string, Json>>(
  Object.fromEntries(Object.entries(props.type.args).map(([name, field]) => [name, initialValue(field)])),
);
const isOpen = ref(!props.collapsible);
const isRunning = ref(false);
const problem = ref("");
const result = shallowRef<Json | null>(null);
const hasResult = computed(() => Object.keys(props.type.result).length > 0);
const signature = computed(() => {
  const params = Object.entries(props.type.args)
    .map(([key, field]) => `${key}${field.default !== undefined ? "?" : ""}: ${describeType(field)}`)
    .join(", ");
  const ret = Object.keys(props.type.result).join(", ");
  return `(${params}) → {${ret ? ` ${ret} ` : ""}}`;
});

async function call() {
  isRunning.value = true;
  problem.value = "";
  result.value = null;
  // What is not set is left out, and is then missing or has its default.
  const given = Object.fromEntries(Object.entries(args.value).filter(([, value]) => value !== null));
  try {
    result.value = await props.object.port(`calls.${props.name}`)(given);
  } catch (error) {
    problem.value = (error as Error).message;
  } finally {
    isRunning.value = false;
  }
}
</script>

<template>
  <div v-if="collapsible" class="collapsible">
    <button type="button" class="sig-head" :aria-expanded="isOpen" @click="isOpen = !isOpen">
      <Icon name="caret-right" filled class="caret" :class="{ open: isOpen }" />
      <span class="sig mono">
        {{ signature }}
        <span v-if="type.description" class="desc">— {{ type.description }}</span>
      </span>
      <span class="toggle">{{ isOpen ? "Hide" : "Invoke…" }}</span>
    </button>
    <div v-if="isOpen" class="body">
      <div class="call">
        <div v-for="(field, key) in type.args" :key="key" class="arg" :title="field.description">
          <span class="dim">{{ field.label ?? key }}</span>
          <ValueControl
            :type="field"
            :value="args[key]"
            :label="field.label ?? String(key)"
            @change="args = { ...args, [key]: $event }"
          />
        </div>
        <button type="button" class="main" :disabled="!online || isRunning" @click="call">
          {{ isRunning ? "Calling…" : "Call" }}
        </button>
      </div>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <div v-else-if="result !== null" class="result" role="status">
        <ValueView v-if="hasResult" :type="{ type: 'struct', fields: type.result }" :value="result" />
        <span v-else class="chip good">Done</span>
      </div>
    </div>
  </div>
  <template v-else>
    <!-- A div and not a form, since controls for JSON are forms. -->
    <div class="call">
      <div v-for="(field, key) in type.args" :key="key" class="arg" :title="field.description">
        <span class="dim">{{ field.label ?? key }}</span>
        <ValueControl
          :type="field"
          :value="args[key]"
          :label="field.label ?? String(key)"
          @change="args = { ...args, [key]: $event }"
        />
      </div>
      <button type="button" class="main" :disabled="!online || isRunning" @click="call">
        {{ isRunning ? "Calling…" : "Call" }}
      </button>
    </div>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    <div v-else-if="result !== null" class="result" role="status">
      <ValueView v-if="hasResult" :type="{ type: 'struct', fields: type.result }" :value="result" />
      <span v-else class="chip good">Done</span>
    </div>
  </template>
</template>

<style scoped>
.collapsible {
  display: grid;
  gap: 0.45rem;
}
.sig-head {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  width: 100%;
  min-height: 0;
  padding: 0.2rem 0.4rem;
  margin: -0.2rem -0.4rem;
  border: 0;
  background: transparent;
  text-align: left;
  font-weight: 400;
}
.sig-head:hover {
  background: var(--bg-elevated);
}
.sig {
  flex: 1;
  min-width: 0;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.desc {
  font-family: inherit;
  color: var(--text-muted);
}
.toggle {
  flex: none;
  font-size: 0.72rem;
  color: var(--text-secondary);
}
.caret {
  --icon: 0.65rem;
  color: var(--text-muted);
  transition: transform 0.1s;
}
.caret.open {
  transform: rotate(90deg);
}
.body {
  display: grid;
  gap: 0.5rem;
  padding: 0.6rem 0.75rem;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-subtle);
  background: var(--bg-canvas);
}
.call {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 0.55rem 1rem;
}
.arg {
  display: grid;
  gap: 0.15rem;
  justify-items: start;
}
.result {
  padding-top: 0.25rem;
}
</style>
