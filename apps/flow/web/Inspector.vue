<script setup lang="ts">
// What is selected: the settings in the draft, and the live values.
import { applyPatch, diff, isStream, type Json, type PortType } from "@mixion/core";
import { describeType } from "@mixion/ui/text";
import CallPort from "@mixion/ui/CallPort.vue";
import EventPort from "@mixion/ui/EventPort.vue";
import HistoryButton from "@mixion/ui/HistoryButton.vue";
import InPort from "@mixion/ui/InPort.vue";
import StreamView from "@mixion/ui/StreamView.vue";
import { computed } from "vue";
import { type FlowContent, followingIns, linkTypesOf, splitEnd, typeOfNode } from "../shared/flow";
import { type Change, detailsOf, isShownSetting, showDetails, newerType, showSetting, splitType, versionText } from "./logic";
import LogView from "./LogView.vue";
import PortValue from "./PortValue.vue";
import SettingControl from "./SettingControl.vue";
import type { Selection } from "./Canvas.vue";
import { type FlowObject, objectOf, titleOf, useStore } from "./store";

const props = defineProps<{
  flow: FlowObject;
  draft: FlowContent;
  errors: Record<string, string>;
  selection: Selection;
}>();
const emit = defineEmits<{ change: [change: Change]; remove: []; update: [type: string, node?: string] }>();

const store = useStore();
const { around, lists } = store;

const count = computed(() => props.selection.nodes.length + props.selection.links.length);
const errorsAt = (place: string) => [
  ...new Set([props.errors[`draft.${place}`], props.errors[place]].filter(Boolean)),
];

const node = computed(() => {
  const [id] = props.selection.nodes;
  const content = id === undefined ? undefined : props.draft.nodes?.[id];
  if (count.value !== 1 || id === undefined || !content) return null;
  const type = typeOfNode(content, around);
  const item = objectOf(store, props.flow, props.draft, id);
  return { id, content, type, item, isOnline: item?.descriptor.online ?? false };
});

/** A later version of its type, if there is one. */
const newer = computed(() => {
  const { create } = node.value?.content ?? {};
  return create ? newerType(create, [...lists.offers.value.values()]) : undefined;
});

/** The inputs of a created node, with the types that the links have decided. */
const settings = computed(() => {
  const { id, content, type } = node.value ?? {};
  if (!id || !type || !content?.create) return [];
  const types = linkTypesOf(props.draft, around);
  return Object.entries(type.ins).map(([name, port]) => {
    const source = Object.values(props.draft.links ?? {}).filter(({ to }) => to === `${id}.${name}`);
    const isFollowing = followingIns(props.draft, around).has(`${id}.${name}`);
    return {
      name,
      port,
      type: types.typeOf({ object: id, type, port: `ins.${name}` }) as PortType,
      value: (content.ins?.[name] as Json | undefined) ?? port.default,
      isDefault: content.ins?.[name] === undefined,
      sources: source.map(({ from }) => from),
      isFollowing,
      isShown: isShownSetting(props.draft, id, name),
    };
  });
});

/** The ports that the node leaves out until somebody asks for them. */
const details = computed(() => {
  const { id, type } = node.value ?? {};
  return id && type ? detailsOf(id, props.draft, type) : [];
});
function setDetails(ports: string[], isShown: boolean) {
  emit("change", showDetails(props.draft, node.value!.id, ports, isShown));
}

const link = computed(() => {
  const [id] = props.selection.links;
  const content = id === undefined ? undefined : props.draft.links?.[id];
  return count.value === 1 && id !== undefined && content ? { id, ...content } : null;
});

/** A patch would mix an object with the one it replaces, so this works out the difference. */
function setSetting(name: string, value: Json) {
  const { id } = node.value!;
  const without = applyPatch(props.draft as Json, { nodes: { [id]: { ins: { [name]: null } } } });
  const after = value === null ? without : applyPatch(without, { nodes: { [id]: { ins: { [name]: value } } } });
  const change = diff(props.draft as Json, after);
  if (change) emit("change", change as Change);
}
function rename(event: Event) {
  const name = (event.target as HTMLInputElement).value.trim();
  emit("change", { nodes: { [node.value!.id]: { name: name || null } } });
}
const changeLink = (exclusive: boolean) =>
  emit("change", { links: { [link.value!.id]: { exclusive: exclusive || null } } });
</script>

<template>
  <aside aria-label="Selected">
    <template v-if="node">
      <header>
        <h2>{{ titleOf(store, node.content, node.item) ?? node.id }}</h2>
        <button type="button" class="quiet" @click="emit('remove')">Remove</button>
      </header>
      <p class="dim">
        {{ node.item?.descriptor.description ?? node.type?.description }}
        <code>{{ node.content.object || versionText(node.content.create ?? "") }}</code>{{ " " }}
        <a v-if="node.item" :href="lists.urlOf?.(node.item.descriptor.id)" target="_blank">Show in Explorer</a>
      </p>
      <p v-for="text in errorsAt(`nodes.${node.id}`)" :key="text" class="problem">{{ text }}</p>
      <div v-if="newer" class="row" role="group" aria-label="Update">
        <span>Version {{ splitType(newer).version }} is available.</span>
        <button type="button" @click="emit('update', newer, node.id)">Update this node</button>
        <button type="button" @click="emit('update', newer)">Update everywhere</button>
      </div>
      <label class="field">
        <span>Name in this flow</span>
        <input type="text" :value="node.content.name ?? ''" :placeholder="node.id" @change="rename" />
      </label>

      <section v-if="settings.length > 0">
        <h3>Settings</h3>
        <p class="dim small">They are used after a deploy.</p>
        <div v-for="{ name, port, type, value, isDefault, sources, isFollowing, isShown } in settings" :key="name" class="field">
          <span :title="port.description">
            {{ port.label ?? name }}
            <small class="dim">{{ describeType(type) }}</small>
          </span>
          <span v-if="sources.length > 0" class="dim">from {{ sources.join(", ") }}</span>
          <div v-if="!isFollowing" class="row">
            <SettingControl :key="`${node.id}.${name}`" :type :value :label="name" @change="setSetting(name, $event)" />
            <button v-if="!isDefault" type="button" class="quiet" @click="setSetting(name, null)">Reset</button>
          </div>
          <label v-if="port.setting && sources.length === 0" class="small dim">
            <input
              type="checkbox"
              :checked="isShown"
              @change="emit('change', showSetting(draft, node.id, name, !isShown))"
            />
            Show as input
          </label>
        </div>
      </section>

      <section v-if="details.length > 0">
        <header>
          <h3>More ports</h3>
          <button type="button" class="quiet" @click="setDetails(details.filter(({ isLinked }) => !isLinked).map(({ port }) => port), details.some(({ isShown }) => !isShown))">
            {{ details.some(({ isShown }) => !isShown) ? "Show all of them" : "Hide them" }}
          </button>
        </header>
        <div class="row">
          <label v-for="{ port, isShown, isLinked } in details" :key="port" class="small">
            <input type="checkbox" :checked="isShown" :disabled="isLinked" @change="setDetails([port], !isShown)" />
            {{ port.slice(port.indexOf(".") + 1) }}
          </label>
        </div>
      </section>

      <section v-if="node.item && node.type && node.isOnline">
        <h3>Now</h3>
        <template v-if="node.content.object">
          <p v-if="Object.keys(node.type.ins).length > 0" class="dim small">
            What you set here happens at once, and stays until the flow sends a new value.
          </p>
          <div v-for="(port, name) in node.type.ins" :key="name" class="field">
            <span :title="port.description">{{ port.label ?? name }}</span>
            <StreamView v-if="isStream(port)" :key="`${node.item.descriptor.id} ${name}`" :object="node.item.object" :port="`ins.${name}`" :type="port" />
            <InPort v-else :object="node.item.object" :name="String(name)" :type="port" :online="node.isOnline" />
          </div>
        </template>
        <dl>
          <template v-for="(port, name) in node.type.outs" :key="name">
            <dt :title="port.description">{{ port.label ?? name }}</dt>
            <dd>
              <StreamView v-if="isStream(port)" :key="`${node.item.descriptor.id} ${name}`" :object="node.item.object" :port="`outs.${name}`" :type="port" />
              <PortValue v-else :object="node.item.object" :port="{ name: String(name), port: `outs.${name}`, type: port }" />
              <HistoryButton :item="node.item" :type="node.type" :port="`outs.${name}`" />
            </dd>
          </template>
        </dl>
        <div v-for="(event, name) in node.type.events" :key="`${node.item.descriptor.id} ${name}`">
          <h4 :title="event.description">
            {{ event.label ?? name }}
            <HistoryButton :item="node.item" :type="node.type" :port="`events.${name}`" />
          </h4>
          <EventPort :object="node.item.object" :name="String(name)" :type="event" />
        </div>
        <div v-for="(call, name) in node.type.calls" :key="`${node.item.descriptor.id} call ${name}`">
          <h4 :title="call.description">{{ call.label ?? name }}</h4>
          <CallPort :object="node.item.object" :name="String(name)" :type="call" :online="node.isOnline" />
        </div>
        <LogView
          v-if="node.type.id === 'logic.Log@1'"
          :key="node.item.descriptor.id"
          :object="node.item.object"
          port="ins.input"
        />
      </section>
      <slot name="code" :id="node.id" :type="node.content.create" :object="node.content.object" />
    </template>

    <template v-else-if="link">
      <header>
        <h2>Link</h2>
        <button type="button" class="quiet" @click="emit('remove')">Remove</button>
      </header>
      <p>
        <code>{{ link.from }}</code> → <code>{{ link.to }}</code>
      </p>
      <p v-for="text in errorsAt(`links.${link.id}`)" :key="text" class="problem">{{ text }}</p>
      <label v-if="splitEnd(link.to).node">
        <input
          type="checkbox"
          :checked="link.exclusive ?? false"
          @change="changeLink(($event.target as HTMLInputElement).checked)"
        />
        Exclusive: nobody can set it by hand
      </label>
    </template>

    <template v-else-if="count > 1">
      <header>
        <h2>{{ count }} selected</h2>
        <button type="button" class="quiet" @click="emit('remove')">Remove</button>
      </header>
    </template>
    <slot v-else />
  </aside>
</template>

<style scoped>
aside {
  display: grid;
  gap: 0.9rem;
  align-content: start;
  min-height: 0;
  padding: 0.9rem 1rem;
  overflow-y: auto;
}
header,
.row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}
header {
  justify-content: space-between;
}
section {
  display: grid;
  gap: 0.6rem;
  padding-top: 0.9rem;
  border-top: 1px solid var(--line);
}
h3 {
  font-size: 0.95rem;
}
h4 {
  margin: 0 0 0.2rem;
  font-size: 0.85rem;
}
.small {
  font-size: 0.82rem;
}
.field {
  display: grid;
  gap: 0.2rem;
}
.field small {
  margin-left: 0.4rem;
}
dl {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0.2rem 1rem;
  margin: 0;
}
dt {
  color: var(--dim);
}
dd {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin: 0;
}
p a {
  white-space: nowrap;
}
</style>
