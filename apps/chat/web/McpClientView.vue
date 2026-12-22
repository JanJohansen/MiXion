<script setup lang="ts">
// A program outside MiXion that may use objects in it (DESIGN 14.10): what it may do, and what it has done.
import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { useHub, useValue } from "@mixion/sdk/vue";
import { computed, onScopeDispose, ref } from "vue";
import AccessSelect from "./AccessSelect.vue";
import CopyText from "./CopyText.vue";
import { type AccessChoice, accessOf, addressOf, connectTexts, describeAge, rulesFor } from "./logic";
import RequestView from "./RequestView.vue";
import { madeToken, useChat } from "./store";
import ToolView from "./ToolView.vue";

const { id } = defineProps<{ id: string }>();
const { objects, hasMcpClients } = useChat();
const hub = useHub();
const item = computed(() => objects.value.get(id));
const isOnline = computed(() => item.value?.descriptor.online ?? false);
const client = computed(() => item.value?.object as RemoteObject<DefinitionOf<"McpClient@1">> | undefined);

const { value: accessRules } = useValue(() => client.value?.ins.accessRules);
const { value: url } = useValue(() => client.value?.outs.url);
const { value: hasToken } = useValue(() => client.value?.outs.hasToken);
const { value: program } = useValue(() => client.value?.outs.program);
const { value: lastUsed } = useValue(() => client.value?.outs.lastUsed);
const { value: requests } = useValue(() => client.value?.outs.requests);
const { value: toolCalls } = useValue(() => client.value?.outs.toolCalls);
const latest = computed(() => Object.entries(toolCalls.value ?? {}).reverse());

const name = ref("");
const newAccess = ref<AccessChoice>("read");
const access = computed<AccessChoice>({
  get: () => (id ? accessOf(accessRules.value ?? {}) : newAccess.value),
  set: (value) => {
    if (!id) newAccess.value = value;
    else if (value !== "rules") void attempt(() => client.value!.ins.accessRules.set(rulesFor(value)));
  },
});

const texts = computed(() =>
  madeToken.value?.client === id && url.value ? connectTexts(url.value, madeToken.value.token) : null,
);
onScopeDispose(() => {
  if (madeToken.value?.client === id) madeToken.value = null;
});

const problem = ref("");
const isBusy = ref(false);
async function attempt(action: () => Promise<unknown>) {
  isBusy.value = true;
  problem.value = "";
  try {
    await action();
  } catch (error) {
    problem.value = (error as Error).message;
  } finally {
    isBusy.value = false;
  }
}
async function makeToken(made: RemoteObject<DefinitionOf<"McpClient@1">>) {
  const { token } = await made.calls.newToken();
  madeToken.value = { client: made.id, token };
}
const create = () =>
  attempt(async () => {
    const ins = { accessRules: newAccess.value === "rules" ? {} : rulesFor(newAccess.value) };
    const made = await hub.create("McpClient@1", { name: name.value.trim() || "MCP client", ins });
    await makeToken(made);
    location.hash = addressOf("mcp", made.id);
  });
function renewToken() {
  if (hasToken.value && !confirm("Make a new token? The program cannot connect until it has the new one.")) return;
  void attempt(() => makeToken(client.value!));
}
function rename() {
  const name = prompt("Name", item.value?.descriptor.name)?.trim();
  if (name) void attempt(() => client.value!.calls.rename({ name }));
}
function remove() {
  if (!confirm("Remove this MCP client? The program can then not connect any more.")) return;
  void attempt(async () => {
    await hub.removeObject(id);
    location.hash = addressOf("new");
  });
}
</script>

<template>
  <form v-if="!id" class="page" @submit.prevent="create">
    <h1>New MCP client</h1>
    <p>
      A program with an AI agent of its own, such as Claude Code, can use the objects in MiXion. It connects with MCP,
      and must run on the same machine as MiXion.
    </p>
    <p v-if="!hasMcpClients" class="warn">Approve “MCP clients” in Administration first.</p>
    <label>
      <b>Name</b>
      <input v-model="name" type="text" placeholder="Claude Code" />
    </label>
    <label>
      <b>Access rules</b>
      <AccessSelect v-model="access" :has-rules="false" />
      <small class="dim">Such as lamps and sensors. You can change it later, while the program is connected.</small>
    </label>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    <div class="chips">
      <button type="submit" class="main" :disabled="!hasMcpClients || isBusy">Create</button>
    </div>
  </form>

  <p v-else-if="!item" class="page dim">This MCP client is not there.</p>

  <article v-else class="page">
    <header>
      <h1>{{ item.descriptor.name }}</h1>
      <p class="dim">
        <span v-if="!isOnline" class="warn">Not running. </span>
        <template v-if="lastUsed">{{ program || "A program" }}, last used: {{ describeAge(lastUsed, Date.now()) }}</template>
        <template v-else-if="program">{{ program }} has connected, and has not used anything yet</template>
        <template v-else>No program has connected yet</template>
      </p>
    </header>

    <template v-if="isOnline">
      <RequestView
        v-for="(request, key) in requests ?? {}"
        :key="key"
        :request
        :reply="(answer) => client!.calls.reply({ request: String(key), answer })"
      />
    </template>

    <section v-if="texts" class="panel" aria-label="Token">
      <h2>Connect the program</h2>
      <p>
        These have the token, which is shown <b>only now</b>. Whoever has it can do what this MCP client may, so keep it
        secret.
      </p>
      <CopyText label="Claude Code: run this command" :text="texts.command" />
      <CopyText label="Other programs: in their settings for MCP servers" :text="texts.json" />
    </section>

    <label>
      <b>Access rules</b>
      <AccessSelect v-model="access" :has-rules="access === 'rules'" :disabled="!isOnline || isBusy" />
      <small class="dim">
        Such as lamps and sensors. It is used at once. It can never use agents, sessions, flows or the
        administration.
      </small>
    </label>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    <div class="chips">
      <button type="button" :class="{ main: !hasToken }" :disabled="!isOnline || isBusy" @click="renewToken">
        {{ hasToken ? "New token" : "Make a token" }}
      </button>
      <button type="button" :disabled="!isOnline || isBusy" @click="rename">Rename</button>
      <button type="button" :disabled="isBusy" @click="remove">Remove</button>
    </div>

    <section class="calls" aria-label="What it has done">
      <h2>What it has done</h2>
      <ToolView v-for="[key, call] in latest" :key="key" v-bind="call" />
      <p v-if="latest.length === 0" class="dim">Nothing yet.</p>
    </section>
  </article>
</template>

<style scoped>
.page {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1rem;
  max-width: 42rem;
  padding: 1.5rem 2rem 4rem;
}
label,
.calls {
  display: grid;
  gap: 0.3rem;
}
.panel {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.8rem;
  padding: 0.8rem 1rem 1rem;
}
.warn {
  color: var(--warn);
}
</style>
