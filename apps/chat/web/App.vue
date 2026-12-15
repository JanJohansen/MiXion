<script setup lang="ts">
// Conversations with AI models, whichever harness runs them (DESIGN 14.7).
import { ApprovalGate, useStatus, useValue } from "@mixion/sdk/vue";
import { computed, onScopeDispose, ref } from "vue";
import type { SessionInfo } from "../shared/select";
import AgentForm from "./AgentForm.vue";
import CleanUpView from "./CleanUpView.vue";
import ConversationView from "./ConversationView.vue";
import FileForm from "./FileForm.vue";
import FilesView from "./FilesView.vue";
import { addressOf, describeAge, groupSessions, parseAddress } from "./logic";
import NewView from "./NewView.vue";
import OutsideItem from "./OutsideItem.vue";
import OutsideView from "./OutsideView.vue";
import { useChat } from "./store";

const { manager, isOnline, agents, outsideAgents } = useChat();
const status = useStatus();
const { value: sessions } = useValue(() => manager.value?.outs.sessions);

const address = ref(parseAddress(location.hash));
window.addEventListener("hashchange", () => (address.value = parseAddress(location.hash)));
const isChosen = (page: string, id = "") => address.value.page === page && address.value.id === id;

const search = ref("");
const groups = computed(() =>
  groupSessions((sessions.value ?? {}) as Record<string, SessionInfo>, search.value),
);
/** A node can start many conversations, or have one of its own. */
const isGroup = (node: string, items: { id: string }[]) => node !== "" && node !== items[0]!.id;
const now = ref(Date.now());
const timer = setInterval(() => (now.value = Date.now()), 30_000);
onScopeDispose(() => clearInterval(timer));
const BUSY = ["loading", "working"];
</script>

<template>
  <ApprovalGate>
    <div class="app">
      <nav class="side" aria-label="Conversations">
        <header>
          <h1>Chat</h1>
          <span v-if="status !== 'online'" class="warn">No connection</span>
          <span v-else-if="!isOnline" class="warn">Not running</span>
        </header>
        <a :href="addressOf('new')" class="new">New conversation</a>
        <input v-model="search" type="search" placeholder="Search" aria-label="Search" />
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
                <b v-if="session.state === 'waiting'" class="warn">asks you</b>
                <b v-else-if="BUSY.includes(session.state)">answering</b>
                <span v-else-if="session.state === 'failed'" class="warn">failed</span>
                <template v-else>{{ describeAge(session.lastUsed, now) }}</template>
                · {{ session.agentName }}{{ session.node === id ? " · in a flow" : session.keep ? " · kept" : "" }}
              </small>
            </a>
          </component>
          <p v-if="groups.length === 0" class="dim item">
            {{ search ? "Nothing matches the search." : "There are no conversations yet." }}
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
          <h2>Outside agents</h2>
          <a
            v-for="{ id, descriptor, object } in outsideAgents"
            :key="id"
            :href="addressOf('outside', id)"
            class="item"
            :class="{ selected: isChosen('outside', id) }"
          >
            <OutsideItem :name="descriptor.name" :agent="object as never" />
          </a>
          <a :href="addressOf('outside')" class="item" :class="{ selected: isChosen('outside') }">New outside agent</a>
        </section>
        <section>
          <a :href="addressOf('files')" class="item" :class="{ selected: ['files', 'file'].includes(address.page) }">
            Instructions and skills
          </a>
          <a :href="addressOf('clean')" class="item" :class="{ selected: isChosen('clean') }">Clean up</a>
        </section>
      </nav>

      <main>
        <ConversationView v-if="address.page === 'session'" :id="address.id" :key="address.id" />
        <AgentForm v-else-if="address.page === 'agent'" :id="address.id" :key="`agent ${address.id}`" />
        <OutsideView v-else-if="address.page === 'outside'" :id="address.id" :key="`outside ${address.id}`" />
        <FilesView v-else-if="address.page === 'files'" />
        <FileForm v-else-if="address.page === 'file'" :id="address.id" :key="`file ${address.id}`" />
        <CleanUpView v-else-if="address.page === 'clean'" />
        <NewView v-else />
      </main>
    </div>
  </ApprovalGate>
</template>

<style scoped>
.app {
  display: grid;
  grid-template-columns: 18rem minmax(0, 1fr);
  height: 100dvh;
}
.side {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  min-height: 0;
  padding: 1rem;
  border-right: 1px solid var(--line);
  background: var(--panel);
}
header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}
h1 {
  font-size: 1.2rem;
}
h2 {
  padding: 0 0.5rem 0.2rem;
  font-size: 0.85rem;
  color: var(--dim);
}
.new {
  padding: 0.4rem 0.65rem;
  border-radius: 0.45rem;
  background: var(--accent);
  color: light-dark(white, #10131a);
  text-align: center;
}
.warn {
  color: var(--warn);
}
small {
  font-size: 0.82rem;
  color: var(--dim);
}
small b:not(.warn) {
  color: var(--accent);
}
.list,
section {
  margin: 0 -0.5rem;
  overflow-y: auto;
}
.list {
  flex: 1;
  min-height: 6rem;
}
section {
  flex-shrink: 0;
  max-height: 30vh;
}
.item {
  display: grid;
  padding: 0.35rem 0.5rem;
  border-radius: 0.45rem;
  color: inherit;
}
.item > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
a.item:hover {
  background: var(--back);
  text-decoration: none;
}
a.item.selected {
  background: var(--accent-back);
}
summary {
  padding: 0.35rem 0.5rem;
  cursor: pointer;
}
details .item {
  margin-left: 1rem;
}
main {
  min-height: 0;
  overflow-y: auto;
}
@media (max-width: 50rem) {
  .app {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
  }
  .side {
    max-height: 35dvh;
    overflow-y: auto;
    border-right: 0;
    border-bottom: 1px solid var(--line);
  }
  .list {
    flex: none;
    min-height: 0;
    overflow: visible;
  }
}
</style>
