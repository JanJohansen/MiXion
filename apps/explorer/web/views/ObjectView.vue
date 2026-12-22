<script setup lang="ts">
import { isStream, type PortKind, type ResolvedType, type StreamType } from "@mixion/core";
import CallPort from "@mixion/ui/CallPort.vue";
import { useControls } from "@mixion/ui/controls";
import EventPort from "@mixion/ui/EventPort.vue";
import Icon from "@mixion/ui/Icon.vue";
import InPort from "@mixion/ui/InPort.vue";
import PluginArea from "@mixion/ui/PluginArea.vue";
import StreamView from "@mixion/ui/StreamView.vue";
import { describeCall, describeType, formatTime } from "@mixion/ui/text";
import TypeIcon from "@mixion/ui/TypeIcon.vue";
import { computed, ref, shallowRef, watch } from "vue";
import { route, routeTo } from "../route";
import { useStore } from "../store";
import OutPort from "./OutPort.vue";
import PortRow from "./PortRow.vue";

const props = defineProps<{ id: string }>();
const { objects, types, links, categories } = useStore();

const item = computed(() => objects.value.get(props.id));
const descriptor = computed(() => item.value?.descriptor);
const problem = ref("");
const copied = ref(false);
const sectionFilter = ref<"all" | PortKind>("all");

const registered = computed(() => types.value.get(descriptor.value?.type ?? ""));
/** The same type, with what the links say about its type variables such as $T. */
const described = shallowRef<ResolvedType>();
const type = computed(() => described.value ?? registered.value);
const description = computed(() => descriptor.value?.description ?? type.value?.description);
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

const TITLES: Record<PortKind, { title: string; badge: string }> = {
  ins: { title: "Inputs", badge: "IN" },
  outs: { title: "Outputs", badge: "OUT" },
  events: { title: "Events", badge: "EVT" },
  calls: { title: "Calls", badge: "CALL" },
  callers: { title: "Call outputs", badge: "CALL OUT" },
};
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
        typeText: port ? describeType(port) : kind === "callers" ? describeCall(value.callers[name]!) : undefined,
        stream: port !== null && isStream(port) ? (port as StreamType) : null,
      };
    });
  };
  return (Object.keys(TITLES) as PortKind[])
    .map((kind) => ({ kind, ...TITLES[kind], rows: rows(kind) }))
    .filter((section) => section.rows.length > 0);
});
const totalPorts = computed(() => sections.value.reduce((sum, s) => sum + s.rows.length, 0));
const shownSections = computed(() =>
  sectionFilter.value === "all" ? sections.value : sections.value.filter((s) => s.kind === sectionFilter.value),
);
const parts = computed(() =>
  [...objects.value.values()].filter(({ descriptor }) => descriptor.parent === props.id),
);
const labelEntries = computed(() => Object.entries(descriptor.value?.labels ?? {}));

async function copyId() {
  try {
    // A page without a certificate has no clipboard.
    await navigator.clipboard.writeText(props.id);
  } catch {
    return;
  }
  copied.value = true;
  setTimeout(() => (copied.value = false), 900);
}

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
  <div v-if="!item || !descriptor" class="missing-box">
    <p class="dim">There is no object <code class="code-pill">{{ id }}</code> at the moment.</p>
  </div>
  <article v-else class="stage">
    <header class="stage-bar">
      <div class="stage-title">
        <TypeIcon class="hdr-icon" :type="registered" :category="categories.get(descriptor.type)" />
        <h1>{{ descriptor.name }}</h1>
        <button type="button" class="code-pill copy-btn" title="Copy object ID" @click="copyId">
          {{ copied ? "Copied!" : id }}
          <Icon v-if="!copied" name="copy" />
        </button>
        <span class="chip" :class="descriptor.online ? 'good' : 'warn'">
          <i class="dot" />
          {{
            descriptor.online
              ? "Online"
              : `Offline${descriptor.offlineSince ? ` since ${formatTime(descriptor.offlineSince)}` : ""}`
          }}
        </span>
      </div>
      <div class="stage-actions">
        <a class="chip accent" :href="routeTo('type', descriptor.type)">{{ descriptor.type }}</a>
        <button v-if="descriptor.created || !descriptor.online" type="button" class="danger" @click="remove">
          Remove
        </button>
      </div>
    </header>

    <div class="stage-scroll">
      <div class="stage-inner">
        <div v-if="description || descriptor.parent || labelEntries.length > 0" class="meta-strip">
          <span v-if="description" class="dim">{{ description }}</span>
          <span v-if="descriptor.parent" class="meta-kv">
            <span class="muted">Part of</span>
            <a :href="routeTo('object', descriptor.parent)">
              {{ objects.get(descriptor.parent)?.descriptor.name ?? descriptor.parent }}
            </a>
          </span>
          <span v-for="[key, value] in labelEntries" :key="key" class="meta-kv">
            <span class="muted">{{ key }}:</span>
            <code class="mono">{{ value }}</code>
          </span>
        </div>

        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

        <div v-if="body && descriptor.online" class="panel own">
          <PluginArea :key="id" :body :object="item.object" />
        </div>

        <div v-if="sections.length > 1 && totalPorts > 4" class="jump-bar">
          <button
            type="button"
            class="jump-pill"
            :class="{ active: sectionFilter === 'all' }"
            @click="sectionFilter = 'all'"
          >
            All <small class="mono">{{ totalPorts }}</small>
          </button>
          <button
            v-for="sec in sections"
            :key="sec.kind"
            type="button"
            class="jump-pill"
            :class="{ active: sectionFilter === sec.kind }"
            @click="sectionFilter = sec.kind"
          >
            <span class="port-badge" :class="sec.kind">{{ sec.badge }}</span>
            <small class="mono">{{ sec.rows.length }}</small>
          </button>
        </div>

        <template v-if="type">
          <section v-for="{ kind, title, badge, rows } in shownSections" :key="kind" class="sec">
            <div class="sec-hdr">
              <span class="port-badge" :class="kind">{{ badge }}</span>
              <h2 class="sec-heading">{{ title }} ({{ rows.length }})</h2>
            </div>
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
                  v-else-if="kind === 'calls'"
                  :object="item.object"
                  :name="row.name"
                  :type="type.calls[row.name]!"
                  :online="descriptor.online"
                  collapsible
                />
              </PortRow>
            </div>
          </section>
        </template>

        <section v-if="parts.length > 0" class="sec">
          <h2 class="sec-heading">Parts ({{ parts.length }})</h2>
          <div class="panel parts">
            <a v-for="{ descriptor: part } in parts" :key="part.id" :href="routeTo('object', part.id)" class="part-row">
              <TypeIcon :type="types.get(part.type)" :category="categories.get(part.type)" />
              <span>{{ part.name }}</span>
              <code class="code-pill">{{ part.id }}</code>
            </a>
          </div>
        </section>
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
  min-width: 0;
}
.stage-title h1 {
  font-size: 0.96rem;
}
.hdr-icon {
  --type-icon: 1.7rem;
}
.copy-btn {
  min-height: 0;
  padding: 0.1rem 0.42rem;
  --icon: 0.72rem;
}
.stage-actions {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}
.stage-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0.95rem 1.25rem 3rem;
}
.stage-inner {
  max-width: 62rem;
  display: grid;
  gap: 1rem;
  align-content: start;
}
.meta-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem 0.9rem;
  font-size: 0.76rem;
}
.meta-kv {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
}
.own {
  padding: 0.75rem;
}
.jump-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.3rem;
}
.jump-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  height: 1.55rem;
  min-height: 0;
  padding: 0 0.5rem;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-secondary);
  font-size: 0.73rem;
}
.jump-pill:hover {
  background: var(--bg-elevated);
  color: var(--text-primary);
}
.jump-pill.active {
  background: var(--bg-elevated);
  border-color: var(--border-default);
  color: var(--text-primary);
}
.jump-pill small {
  font-size: 0.68rem;
  color: var(--text-muted);
}
.sec {
  display: grid;
  gap: 0.38rem;
}
.sec-hdr {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0 0.1rem;
}
.parts {
  overflow: hidden;
}
.part-row {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  padding: 0.45rem 0.75rem;
  color: inherit;
  text-decoration: none;
}
.part-row + .part-row {
  border-top: 1px solid var(--border-subtle);
}
.part-row:hover {
  background: var(--bg-elevated);
  text-decoration: none;
}
</style>
