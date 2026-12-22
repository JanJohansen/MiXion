<script setup lang="ts">
// Chooses the other end of a link, among the ports that fit.
import { computed, onMounted, ref } from "vue";
import { matchesText } from "@mixion/ui/text";
import { type Candidate, candidates, isSourceKind, type LinkEnd } from "../logic";
import { useStore } from "../store";

const props = defineProps<{ end: LinkEnd }>();
const emit = defineEmits<{ close: [] }>();

const { hub, objects, types, linksByPort, isA } = useStore();
const dialog = ref<HTMLDialogElement>();
const search = ref("");
const exclusive = ref(false);
const problem = ref("");
const isSource = computed(() => isSourceKind(props.end.port.split(".")[0]!));
const ownRef = computed(() => `${props.end.object}#${props.end.port}`);

onMounted(() => dialog.value!.showModal());

const groups = computed(() => {
  const result: { id: string; name: string; ports: Candidate[] }[] = [];
  for (const { descriptor } of objects.value.values()) {
    const type = types.value.get(descriptor.type);
    if (!type || !matchesText(search.value, descriptor.name, descriptor.id, type.id, ...Object.values(descriptor.labels))) continue;
    const ports = candidates(props.end, descriptor.id, type, linksByPort.value, isA).filter(
      ({ port }) => !descriptor.missing.includes(port),
    );
    if (ports.length > 0) result.push({ id: descriptor.id, name: descriptor.name, ports });
  }
  return result.sort((a, b) => a.name.localeCompare(b.name));
});

async function link(other: string) {
  const [from, to] = isSource.value ? [ownRef.value, other] : [other, ownRef.value];
  try {
    await hub.link(from, to, { exclusive: exclusive.value });
    emit("close");
  } catch (error) {
    problem.value = (error as Error).message;
  }
}
</script>

<template>
  <dialog ref="dialog" class="panel" aria-labelledby="link-title" @close="emit('close')">
    <header>
      <h2 id="link-title">Link {{ end.port }} {{ isSource ? "to" : "from" }}…</h2>
      <button type="button" class="quiet" @click="dialog?.close()">Cancel</button>
    </header>
    <input v-model="search" type="search" placeholder="Search" aria-label="Search objects" />
    <div class="list">
      <section v-for="{ id, name, ports } in groups" :key="id">
        <h3>{{ name }} <code class="dim">{{ id }}</code></h3>
        <button
          v-for="{ ref: other, port, obstacle } in ports"
          :key="port"
          type="button"
          :disabled="obstacle !== null"
          :data-ref="other"
          @click="link(other)"
        >
          {{ port }}<small v-if="obstacle"> ({{ obstacle }})</small>
        </button>
      </section>
      <p v-if="groups.length === 0" class="dim">No other object has a port that fits.</p>
    </div>
    <label v-if="!/^(events|calls)\./.test(end.port)">
      <input v-model="exclusive" type="checkbox" /> Exclusive: the input cannot be set by hand
    </label>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
  </dialog>
</template>

<style scoped>
dialog {
  width: min(36rem, calc(100vw - 2rem));
  max-height: 80vh;
  padding: 1.05rem 1.15rem;
  color: inherit;
  box-shadow: var(--shadow-pop);
}
dialog[open] {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
dialog::backdrop {
  background: rgb(0 0 0 / 0.55);
}
header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.list {
  overflow-y: auto;
  display: grid;
  gap: 0.9rem;
}
h3 {
  font-size: 0.95rem;
  margin-bottom: 0.3rem;
}
section button {
  margin: 0 0.4rem 0.4rem 0;
}
</style>
