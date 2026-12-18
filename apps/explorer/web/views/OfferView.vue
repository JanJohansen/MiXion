<script setup lang="ts">
// Creates an object from an offer.
import { isStream, type Json } from "@mixion/core";
import { computed, ref, shallowRef } from "vue";
import { describeType } from "@mixion/ui/text";
import { routeTo } from "../route";
import { useStore } from "../store";
import ValueControl from "@mixion/ui/ValueControl.vue";
import TypeIcon from "@mixion/ui/TypeIcon.vue";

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
  <p v-if="!offer || !type" class="dim">This offer is not available at the moment.</p>
  <article v-else class="view">
    <header>
      <h1><TypeIcon :type :category="offer.category" /> {{ offer.label }}</h1>
      <p v-if="type.description">{{ type.description }}</p>
      <a :href="routeTo('type', type.id)">{{ type.id }}</a>
    </header>
    <div class="panel fields">
      <label for="object-name">Name</label>
      <input id="object-name" v-model="name" type="text" :placeholder="offer.label" />
      <template v-for="[key, port] in ins" :key="key">
        <span>
          {{ port.label ?? key }} <small class="dim">{{ describeType(port) }}</small>
        </span>
        <ValueControl
          :type="port"
          :value="given[key] ?? port.default ?? null"
          :label="port.label ?? key"
          @change="given = { ...given, [key]: $event }"
        />
      </template>
    </div>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    <div><button type="button" class="main" @click="create">Create</button></div>
  </article>
</template>

<style scoped>
header {
  display: grid;
  gap: 0.4rem;
  justify-items: start;
}
.fields {
  display: grid;
  grid-template-columns: minmax(8rem, max-content) minmax(0, 1fr);
  gap: 0.9rem 1.5rem;
  align-items: center;
  justify-items: start;
  padding: 1.1rem;
}
small {
  display: block;
}
</style>
