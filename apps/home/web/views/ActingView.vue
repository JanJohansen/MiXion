<script setup lang="ts">
// What goes on for somebody who does not ask any more, such as a flow, and agents with permissions of
// their own (DESIGN 12.3).
import { NOTHING, type Permissions } from "@mixion/core";
import { formatTime } from "@mixion/ui/text";
import { computed, ref } from "vue";
import { describePermissions } from "../logic";
import { useStore } from "../store";
import PermissionForm from "./PermissionForm.vue";

const { hub, lists, clients, mandates, agents, clientCalls } = useStore();
const problem = ref("");
/** The id of the agent whose permissions are being changed. */
const edited = ref("");

const nameOf = (id: string) => lists.objects.value.get(id)?.descriptor.name ?? id;
const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);
const running = computed(() =>
  Object.entries(mandates.value)
    .map(([id, mandate]) => {
      const client = clients.value[mandate.client];
      return { id, ...mandate, name: nameOf(id), person: client?.name ?? mandate.client, isKnown: client !== undefined };
    })
    .sort(byName),
);
const allAgents = computed(() =>
  [...lists.objects.value.values()]
    .filter(({ descriptor }) => descriptor.lineage.includes("Agent@1"))
    .map(({ descriptor: { id, name, parent } }) => ({ id, name, inside: parent ? nameOf(parent) : "", own: agents.value[id]?.permissions }))
    .sort(byName),
);

async function attempt(action: () => Promise<unknown>) {
  problem.value = "";
  try {
    await action();
    edited.value = "";
  } catch (error) {
    problem.value = (error as Error).message;
  }
}
function end(object: string, name: string) {
  const question = `End what ${name} may do? It stops working until somebody deploys it again.`;
  if (confirm(question)) void attempt(() => clientCalls.endMandate({ object }));
}
const change = (agent: string, permissions: Permissions) => attempt(() => clientCalls.setAgent({ agent, permissions }));
const reset = (agent: string) => attempt(() => clientCalls.resetAgent({ agent }));
</script>

<template>
  <div class="view">
    <h1>Flows and agents</h1>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

    <section aria-label="Flows">
      <h2>Flows</h2>
      <p class="dim">
        A flow may do what the one who deployed it may do. If that is taken away from them, the flow loses it too.
      </p>
      <p v-if="running.length === 0" class="dim">No flow has been deployed yet, or only by an older version of MiXion.</p>
      <div v-else class="panel">
        <div v-for="{ id, name, person, client, agent, time, isKnown } in running" :key="id" class="row" :data-mandate="id">
          <div>
            <b>{{ name }}</b> <code class="dim">{{ id }}</code>
            <p v-if="agent">With the permissions of the agent {{ nameOf(agent) }}, for {{ person }}</p>
            <p v-else>With the permissions of {{ person }}<span v-if="client === hub.uid" class="chip own">this browser</span></p>
            <p v-if="!isKnown" class="problem">This client is not approved any more, so the flow may do nothing. Deploy it again.</p>
            <small class="dim">Since {{ formatTime(time) }}</small>
          </div>
          <button type="button" class="quiet" @click="end(id, name)">End…</button>
        </div>
      </div>
    </section>

    <section aria-label="Agents">
      <h2>Agents</h2>
      <p class="dim">
        An agent may do what the one who asks it may do, within its own rules. It can be given permissions of its own
        instead. They then count for everybody who asks it.
      </p>
      <p v-if="allAgents.length === 0" class="dim">There are no agents. They are made in Chat.</p>
      <div v-else class="panel">
        <div v-for="{ id, name, inside, own } in allAgents" :key="id" class="agent" :data-agent="id">
          <div class="row">
            <div>
              <b>{{ name }}</b> <code class="dim">{{ id }}</code>
              <p v-if="own">May {{ describePermissions(own) }}, <b>whoever asks it</b></p>
              <p v-else class="dim">Acts for whoever asks it</p>
              <small v-if="inside" class="dim">In {{ inside }}</small>
            </div>
            <div v-if="edited !== id" class="chips">
              <button type="button" class="quiet" @click="edited = id">{{ own ? "Change…" : "Give it its own…" }}</button>
              <button v-if="own" type="button" class="quiet" @click="reset(id)">Act for whoever asks</button>
            </div>
          </div>
          <PermissionForm
            v-if="edited === id"
            is-agent
            :permissions="own ?? { ...NOTHING, read: ['*'], control: ['*'] }"
            button="Save"
            @submit="change(id, $event)"
            @cancel="edited = ''"
          />
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
section {
  display: grid;
  gap: 0.6rem;
}
.own {
  margin-left: 0.5rem;
}
.row {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: start;
  gap: 0.5rem 2rem;
}
.row > :first-child {
  flex: 1 1 20rem;
}
.panel > * {
  padding: 0.8rem 1rem;
}
.panel > * + * {
  border-top: 1px solid var(--line);
}
.agent form {
  margin-top: 0.9rem;
}
</style>
