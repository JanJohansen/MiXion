<script setup lang="ts">
// Sessions with AI models, whichever harness type works with them (DESIGN 14.7).
import { ApprovalGate, useStatus, useValue } from "@mixion/sdk/vue";
import Icon from "@mixion/ui/Icon.vue";
import { computed, onScopeDispose, ref } from "vue";
import type { SessionInfo } from "../shared/select";
import AgentForm from "./AgentForm.vue";
import CleanUpView from "./CleanUpView.vue";
import SessionView from "./SessionView.vue";
import FileForm from "./FileForm.vue";
import FilesView from "./FilesView.vue";
import { addressOf, describeAge, groupSessions, parseAddress } from "./logic";
import NewView from "./NewView.vue";
import McpClientItem from "./McpClientItem.vue";
import McpClientView from "./McpClientView.vue";
import { useChat } from "./store";
import Workbench from "@mixion/ui/Workbench.vue";

const { manager, isOnline, agents, mcpClients } = useChat();
const status = useStatus();
const { value: sessions } = useValue(() => manager.value?.outs.sessions);

const address = ref(parseAddress(location.hash));
window.addEventListener("hashchange", () => (address.value = parseAddress(location.hash)));
const isChosen = (page: string, id = "") => address.value.page === page && address.value.id === id;

const search = ref("");
const groups = computed(() =>
  groupSessions((sessions.value ?? {}) as Record<string, SessionInfo>, search.value),
);
/** A node can start many sessions, or have one of its own. */
const isGroup = (node: string, items: { session: SessionInfo }[]) => node !== "" && node !== items[0]!.session.harness;
const now = ref(Date.now());
const timer = setInterval(() => (now.value = Date.now()), 30_000);
onScopeDispose(() => clearInterval(timer));
const BUSY = ["loading", "working"];
</script>

<template>
  <ApprovalGate>
    <Workbench title="Chat" label="Sessions">
      <template #status>
        <span v-if="status !== 'online'" class="warn">No connection</span>
        <span v-else-if="!isOnline" class="warn">Not running</span>
      </template>
      <template #side>
        <a :href="addressOf('new')" class="new">New session</a>
        <div class="search-box">
          <Icon name="magnifying-glass" />
          <input v-model="search" type="search" placeholder="Search" aria-label="Search" />
          <button v-if="search" type="button" class="clear" aria-label="Clear search" @click="search = ''">
            <Icon name="x" />
          </button>
        </div>
        <div class="list">
          <component
            :is="isGroup(node, items) ? 'details' : 'div'"
            v-for="{ node, items } in groups"
            :key="node || items[0]!.id"
          >
            <summary v-if="isGroup(node, items)" :title="`Started by ${node}`">
              {{ items[0]!.session.title }} ({{ items.length }})
            </summary>
            <a
              v-for="{ id, session } in items"
              :key="id"
              :href="addressOf('session', id)"
              class="item"
              :class="{ selected: isChosen('session', id) }"
            >
              <span>{{ session.title }}</span>
              <small>
                <b v-if="session.status === 'waiting'" class="warn">asks you</b>
                <b v-else-if="BUSY.includes(session.status)">answering</b>
                <span v-else-if="session.status === 'error'" class="warn">error</span>
                <template v-else>{{ describeAge(session.lastUsed, now) }}</template>
                · {{ session.agentName }}{{ session.node && session.node === session.harness ? " · in a flow" : session.keep || session.keepDays === 0 ? " · kept" : "" }}
              </small>
            </a>
          </component>
          <p v-if="groups.length === 0" class="dim item">
            {{ search ? "Nothing matches the search." : "There are no sessions yet." }}
          </p>
        </div>
        <section>
          <h2>Agents</h2>
          <a
            v-for="{ id, descriptor } in agents"
            :key="id"
            :href="addressOf('agent', id)"
            class="item"
            :class="{ selected: isChosen('agent', id) }"
          >
            {{ descriptor.name }}
          </a>
          <a :href="addressOf('agent')" class="item" :class="{ selected: isChosen('agent') }">New agent</a>
        </section>
        <section>
          <h2>MCP clients</h2>
          <a
            v-for="{ id, descriptor, object } in mcpClients"
            :key="id"
            :href="addressOf('mcp', id)"
            class="item"
            :class="{ selected: isChosen('mcp', id) }"
          >
            <McpClientItem :name="descriptor.name" :client="object as never" />
          </a>
          <a :href="addressOf('mcp')" class="item" :class="{ selected: isChosen('mcp') }">New MCP client</a>
        </section>
        <section>
          <a :href="addressOf('files')" class="item" :class="{ selected: ['files', 'file'].includes(address.page) }">
            Instructions and skills
          </a>
          <a :href="addressOf('clean')" class="item" :class="{ selected: isChosen('clean') }">Clean up</a>
        </section>
      </template>

      <SessionView v-if="address.page === 'session'" :id="address.id" :key="address.id" />
      <AgentForm v-else-if="address.page === 'agent'" :id="address.id" :key="`agent ${address.id}`" />
      <McpClientView v-else-if="address.page === 'mcp'" :id="address.id" :key="`mcp ${address.id}`" />
      <FilesView v-else-if="address.page === 'files'" />
      <FileForm v-else-if="address.page === 'file'" :id="address.id" :key="`file ${address.id}`" />
      <CleanUpView v-else-if="address.page === 'clean'" />
      <NewView v-else :key="address.id" :flow="address.page === 'flow' ? address.id : ''" />
    </Workbench>
  </ApprovalGate>
</template>

<style scoped>
h2 {
  padding: 0.25rem 0.5rem 0.15rem;
  font-size: 0.68rem;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--text-muted);
}
.new {
  padding: 0.32rem 0.6rem;
  border-radius: var(--radius-sm);
  background: var(--accent);
  color: var(--accent-fg);
  font-weight: 600;
  text-align: center;
}
.new:hover {
  background: var(--accent-hover);
  text-decoration: none;
}
small b:not(.warn) {
  color: var(--accent);
}
.list {
  min-height: 6rem;
}
section {
  flex-shrink: 0;
  max-height: 30vh;
  overflow-y: auto;
}
.item > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
summary {
  padding: 0.35rem 0.5rem;
  cursor: pointer;
}
details .item {
  margin-left: 1rem;
}
</style>
