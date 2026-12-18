<script setup lang="ts">
import { isStream, type PortKind, type ResolvedType, type StreamType } from "@mixion/core";
import { computed, ref, shallowRef, watch } from "vue";
import { describeType, formatTime } from "@mixion/ui/text";
import { route, routeTo } from "../route";
import { useStore } from "../store";
import CallPort from "@mixion/ui/CallPort.vue";
import EventPort from "@mixion/ui/EventPort.vue";
import { useControls } from "@mixion/ui/controls";
import InPort from "@mixion/ui/InPort.vue";
import PluginArea from "@mixion/ui/PluginArea.vue";
import StreamView from "@mixion/ui/StreamView.vue";
import TypeIcon from "@mixion/ui/TypeIcon.vue";
import OutPort from "./OutPort.vue";
import PortRow from "./PortRow.vue";

const props = defineProps<{ id: string }>();
const { objects, types, links, categories } = useStore();

const item = computed(() => objects.value.get(props.id));
const descriptor = computed(() => item.value?.descriptor);
const problem = ref("");

const registered = computed(() => types.value.get(descriptor.value?.type ?? ""));
/** The same type, with what the links say about its type variables such as $T. */
const described = shallowRef<ResolvedType>();
const type = computed(() => described.value ?? registered.value);
const hasVariables = computed(() => /"type":"\$/.test(JSON.stringify(registered.value ?? "")));
const ownLinks = computed(() =>
  [...links.value.values()]
    .filter(({ from, to }) => [from, to].some((ref) => ref.startsWith(`${props.id}#`)))
    .map(({ id }) => id)
    .join(),
);
watch(
  () => [registered.value, hasVariables.value && links.value.size, ownLinks.value],
  async (_, __, onCleanup) => {
    let isCurrent = true;
    onCleanup(() => (isCurrent = false));
    if (!hasVariables.value) {
      described.value = undefined;
      return;
    }
    // If it fails, the object has gone, and the registered type will do.
    const answer = await item.value?.object.describe().catch(() => undefined);
    if (isCurrent) described.value = answer;
  },
  { immediate: true },
);

/** What a plugin has made for this type. */
const controls = useControls();
const body = computed(() => controls?.bodies.value.get(descriptor.value?.type ?? ""));

const TITLES: Record<PortKind, string> = { ins: "Ins", outs: "Outs", events: "Events", calls: "Calls" };
const sections = computed(() => {
  const { value } = type;
  if (!value) return [];
  const rows = (kind: PortKind) => {
    const missing = descriptor.value?.missing ?? [];
    return Object.keys(value[kind]).map((name) => {
      const port = kind === "ins" || kind === "outs" ? value[kind][name]! : null;
      return {
        name,
        isMissing: missing.includes(`${kind}.${name}`),
        typeText: port ? describeType(port) : undefined,
        stream: port !== null && isStream(port) ? (port as StreamType) : null,
      };
    });
  };
  return (Object.keys(TITLES) as PortKind[])
    .map((kind) => ({ kind, title: TITLES[kind], rows: rows(kind) }))
    .filter((section) => section.rows.length > 0);
});
const parts = computed(() =>
  [...objects.value.values()].filter(({ descriptor }) => descriptor.parent === props.id),
);

async function remove() {
  try {
    await item.value!.object.remove();
    if (route.value.id === props.id) location.hash = routeTo("object");
  } catch (error) {
    problem.value = (error as Error).message;
  }
}
</script>

<template>
  <p v-if="!item || !descriptor" class="dim">
    There is no object <code>{{ id }}</code> at the moment.
  </p>
  <article v-else class="view">
    <header>
      <div>
        <h1><TypeIcon :type="registered" :category="categories.get(descriptor.type)" /> {{ descriptor.name }}</h1>
        <code class="dim">{{ id }}</code>
      </div>
      <div class="chips">
        <span v-if="!descriptor.online" class="chip warn">
          offline{{ descriptor.offlineSince ? ` since ${formatTime(descriptor.offlineSince)}` : "" }}
        </span>
        <a class="chip" :href="routeTo('type', descriptor.type)">{{ descriptor.type }}</a>
        <span v-for="(value, key) in descriptor.labels" :key="key" class="chip">{{ key }}: {{ value }}</span>
        <button v-if="descriptor.created || !descriptor.online" type="button" @click="remove">
          Remove
        </button>
      </div>
    </header>
    <p v-if="type?.description">{{ type.description }}</p>
    <p v-if="descriptor.parent">
      Part of
      <a :href="routeTo('object', descriptor.parent)">
        {{ objects.get(descriptor.parent)?.descriptor.name ?? descriptor.parent }}
      </a>
    </p>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

    <div v-if="body && descriptor.online" class="panel own">
      <PluginArea :key="id" :body :object="item.object" />
    </div>

    <template v-if="type">
      <section v-for="{ kind, title, rows } in sections" :key="kind">
        <h2>{{ title }}</h2>
        <div class="panel">
          <PortRow
            v-for="row in rows"
            :key="row.name"
            :object="id"
            :type
            :kind
            :name="row.name"
            :type-text="row.typeText"
            :is-missing="row.isMissing"
          >
            <StreamView
              v-if="row.stream"
              :key="`${id} ${row.name}`"
              :object="item.object"
              :port="`${kind as 'ins' | 'outs'}.${row.name}`"
              :type="row.stream"
            />
            <InPort
              v-else-if="kind === 'ins'"
              :object="item.object"
              :name="row.name"
              :type="type.ins[row.name]!"
              :online="descriptor.online"
            />
            <OutPort
              v-else-if="kind === 'outs'"
              :object="item.object"
              :name="row.name"
              :type="type.outs[row.name]!"
            />
            <EventPort
              v-else-if="kind === 'events'"
              :object="item.object"
              :name="row.name"
              :type="type.events[row.name]!"
            />
            <CallPort
              v-else
              :object="item.object"
              :name="row.name"
              :type="type.calls[row.name]!"
              :online="descriptor.online"
            />
          </PortRow>
        </div>
      </section>
    </template>

    <section v-if="parts.length > 0">
      <h2>Parts</h2>
      <ul>
        <li v-for="{ descriptor: part } in parts" :key="part.id">
          <a :href="routeTo('object', part.id)">{{ part.name }}</a>
        </li>
      </ul>
    </section>
  </article>
</template>

<style scoped>
.own {
  padding: 0.75rem;
}
header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0.75rem;
}
section {
  display: grid;
  gap: 0.5rem;
}
</style>
