<script setup lang="ts">
// Creates an object from an offer (DESIGN 14.18).
import { isStream, type Json } from "@mixion/core";
import { describeType } from "@mixion/ui/text";
import TypeIcon from "@mixion/ui/TypeIcon.vue";
import ValueControl from "@mixion/ui/ValueControl.vue";
import { computed, ref, shallowRef } from "vue";
import { routeTo } from "../route";
import { useStore } from "../store";

const props = defineProps<{ id: string }>();
const { hub, offers, types } = useStore();

const offer = computed(() => offers.value.get(props.id));
const type = computed(() => types.value.get(offer.value?.type ?? ""));
const ins = computed(() => Object.entries(type.value?.ins ?? {}).filter(([, port]) => !isStream(port)));
const name = ref("");
const given = shallowRef<Record<string, Json>>({});
const problem = ref("");

async function create() {
  problem.value = "";
  const values = Object.fromEntries(Object.entries(given.value).filter(([, value]) => value !== null));
  try {
    const object = await hub.create(offer.value!.type, {
      ...(name.value.trim() && { name: name.value.trim() }),
      ins: values,
    });
    location.hash = routeTo("object", object.id);
  } catch (error) {
    problem.value = (error as Error).message;
  }
}
</script>

<template>
  <div v-if="!offer || !type" class="missing-box">
    <p class="dim">This offer is not available at the moment.</p>
  </div>
  <article v-else class="stage">
    <header class="stage-bar">
      <div class="stage-title">
        <TypeIcon class="hdr-icon" :type :category="offer.category" />
        <h1>{{ offer.label }}</h1>
        <a class="chip accent" :href="routeTo('type', type.id)">{{ type.id }}</a>
      </div>
      <span class="chip">{{ offer.category }}</span>
    </header>

    <div class="stage-scroll">
      <div class="stage-inner">
        <p v-if="type.description" class="dim">{{ type.description }}</p>
        <div class="panel fields">
          <label for="object-name">Name</label>
          <input id="object-name" v-model="name" type="text" :placeholder="offer.label" />
          <template v-for="[key, port] in ins" :key="key">
            <span>
              {{ port.label ?? key }}
              <small class="mono muted">{{ describeType(port) }}</small>
            </span>
            <ValueControl
              :type="port"
              :value="given[key] ?? port.default ?? null"
              :label="port.label ?? key"
              @change="given = { ...given, [key]: $event }"
            />
          </template>
          <div class="submit-row">
            <button type="button" class="main" @click="create">Create</button>
          </div>
        </div>
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      </div>
    </div>
  </article>
</template>

<style scoped>
.missing-box {
  padding: 1.5rem;
}
.stage {
  display: flex;
  flex-direction: column;
  height: 100%;
}
.stage-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 0.9rem;
  min-height: 2.75rem;
  padding: 0.35rem 1.25rem;
  background: var(--bg-sidebar);
  border-bottom: 1px solid var(--border-subtle);
  flex: none;
}
.stage-title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.55rem;
}
.stage-title h1 {
  font-size: 0.96rem;
}
.hdr-icon {
  --type-icon: 1.7rem;
}
.stage-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0.95rem 1.25rem 3rem;
}
.stage-inner {
  max-width: 44rem;
  display: grid;
  gap: 0.9rem;
}
.fields {
  display: grid;
  grid-template-columns: minmax(8.5rem, max-content) minmax(0, 1fr);
  gap: 0.7rem 1.25rem;
  align-items: center;
  justify-items: start;
  padding: 0.95rem 1.1rem;
}
.submit-row {
  grid-column: 2;
  padding-top: 0.25rem;
}
small {
  display: block;
  font-size: 0.68rem;
}
</style>
