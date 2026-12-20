<script setup lang="ts">
// Approves devices, and changes what they may do (DESIGN 12.1, 14.18).
import { joinPermissions, type Permissions } from "@mixion/core";
import { formatTime } from "@mixion/ui/text";
import { computed, nextTick, ref } from "vue";
import { describePermissions } from "../logic";
import { type DeviceRequest, useStore } from "../store";
import PermissionForm from "./PermissionForm.vue";

const { hub, lists, devices, requests, mandates, deviceCalls } = useStore();
const problem = ref("");
/** The uid of the device whose permissions are being changed. */
const edited = ref("");
const pendingRemove = ref<{ uid: string; name: string; message: string } | null>(null);
const confirmDialog = ref<HTMLDialogElement>();

const REASONS = {
  new: "wants to use the hub for the first time.",
  "no key":
    "is known, but did not bring its key. That is normal if it has been installed again or its data has been cleared. Otherwise somebody else may be using its name.",
  more: "is approved, and asks for more:",
};

const sortedRequests = computed(() => Object.entries(requests.value).sort(([, a], [, b]) => a.time - b.time));
const sortedDevices = computed(() =>
  Object.entries(devices.value).sort(([, a], [, b]) => a.name.localeCompare(b.name)),
);
/** What it has already is kept, unless the administrator changes that. */
const suggestion = ({ uid, wants }: DeviceRequest) => {
  const device = devices.value[uid];
  // A hub from before has fewer kinds, and must not be sent the others.
  return device && "edit" in wants ? joinPermissions(device.permissions, wants) : wants;
};

async function attempt(action: () => Promise<unknown>) {
  problem.value = "";
  try {
    await action();
    edited.value = "";
  } catch (error) {
    problem.value = (error as Error).message;
  }
}
const approve = (id: string, permissions: Permissions) =>
  attempt(() => deviceCalls.approve({ id, permissions }));
const refuse = (id: string) => attempt(() => deviceCalls.refuse({ id }));
const change = (uid: string, permissions: Permissions) =>
  attempt(() => deviceCalls.change({ uid, permissions }));
async function askRemove(uid: string, name: string) {
  const flows = Object.entries(mandates.value)
    .filter(([, { device }]) => device === uid)
    .map(([id]) => lists.objects.value.get(id)?.descriptor.name ?? id);
  const stops =
    flows.length > 0
      ? ` These flows, which it has deployed, stop too, until somebody deploys them again: ${flows.join(", ")}.`
      : "";
  pendingRemove.value = {
    uid,
    name,
    message: `Remove ${name}? It must be approved again before it can connect, and the links it has made stop working.${stops}`,
  };
  await nextTick();
  confirmDialog.value?.showModal();
}
function confirmRemove() {
  const target = pendingRemove.value;
  confirmDialog.value?.close();
  pendingRemove.value = null;
  if (target) void attempt(() => deviceCalls.remove({ uid: target.uid }));
}
</script>

<template>
  <div class="view">
    <header class="top">
      <h1>Devices</h1>
      <span v-if="sortedRequests.length > 0" class="chip warn">{{ sortedRequests.length }} waiting</span>
      <span class="chip">{{ sortedDevices.length }} approved</span>
    </header>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

    <section v-if="sortedRequests.length > 0" aria-label="Waiting for approval">
      <h2 class="sec-heading">Waiting for approval</h2>
      <div v-for="[id, request] in sortedRequests" :key="id" class="panel request" :data-request="request.uid">
        <div class="head">
          <div class="info">
            <div class="title-line">
              <b>{{ request.name }}</b>
              <code class="code-pill">{{ request.uid }}</code>
            </div>
            <p class="dim">{{ REASONS[request.reason] }}</p>
            <small class="muted">{{ formatTime(request.time) }}, from {{ request.address }}</small>
          </div>
          <div v-if="request.code" class="code">
            <span class="mono">{{ request.code }}</span>
            <small class="muted">The device must show the same code</small>
          </div>
          <span v-else class="dim">{{ describePermissions(request.wants) }}</span>
        </div>
        <PermissionForm
          :permissions="suggestion(request)"
          button="Approve"
          @submit="approve(id, $event)"
          @cancel="refuse(id)"
        >
          <template #cancel>Refuse</template>
        </PermissionForm>
      </div>
    </section>

    <section>
      <h2 class="sec-heading">Approved</h2>
      <div class="panel">
        <div v-for="[uid, device] in sortedDevices" :key="uid" class="device" :data-device="uid">
          <div class="head">
            <div class="info">
              <div class="title-line">
                <span class="dot" :style="{ color: device.online ? 'var(--good)' : 'var(--text-muted)' }" />
                <b>{{ device.name }}</b>
                <code class="code-pill">{{ uid }}</code>
                <span v-if="uid === hub.uid" class="chip accent">this browser</span>
              </div>
              <p class="dim perms">{{ describePermissions(device.permissions) }}</p>
              <small class="muted">{{
                device.online ? "Connected" : `Last seen ${formatTime(device.seen)}`
              }}</small>
            </div>
            <div v-if="edited !== uid" class="chips">
              <button type="button" class="quiet" @click="edited = uid">Change…</button>
              <button type="button" class="quiet remove-btn" @click="askRemove(uid, device.name)">Remove…</button>
            </div>
          </div>
          <PermissionForm
            v-if="edited === uid"
            :permissions="device.permissions"
            button="Save"
            @submit="change(uid, $event)"
            @cancel="edited = ''"
          />
        </div>
      </div>
    </section>

    <dialog v-if="pendingRemove" ref="confirmDialog" class="panel confirm" aria-labelledby="remove-title" @close="pendingRemove = null">
      <h2 id="remove-title">Remove {{ pendingRemove.name }}?</h2>
      <p class="dim">{{ pendingRemove.message }}</p>
      <div class="dialog-actions">
        <button type="button" class="quiet" @click="confirmDialog?.close()">Cancel</button>
        <button type="button" class="danger" @click="confirmRemove">Remove</button>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.top {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding-bottom: 0.6rem;
  border-bottom: 1px solid var(--border-subtle);
}
section {
  display: grid;
  gap: 0.45rem;
}
.request {
  padding: 0.85rem 1rem;
  border-color: color-mix(in srgb, var(--warn) 45%, transparent);
}
.device {
  padding: 0.65rem 0.9rem;
}
.device + .device {
  border-top: 1px solid var(--border-subtle);
}
.head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: start;
  gap: 0.5rem 1.5rem;
}
.info {
  flex: 1 1 20rem;
  display: grid;
  gap: 0.15rem;
}
.title-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
}
.perms {
  font-size: 0.76rem;
}
.head + form {
  margin-top: 0.75rem;
  padding-top: 0.75rem;
  border-top: 1px solid var(--border-subtle);
}
.code {
  display: grid;
  justify-items: end;
  gap: 0.15rem;
}
.code span {
  font-size: 1.25rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  font-variant-numeric: tabular-nums;
  padding: 0.15rem 0.5rem;
  border-radius: var(--radius-sm);
  background: var(--bg-canvas);
  border: 1px solid var(--border-default);
}
.remove-btn {
  color: var(--bad);
}
.confirm {
  width: min(28rem, calc(100vw - 2rem));
  padding: 1rem 1.15rem;
  color: inherit;
  box-shadow: var(--shadow-pop);
}
.confirm[open] {
  display: grid;
  gap: 0.75rem;
}
.confirm::backdrop {
  background: rgb(0 0 0 / 0.55);
}
.dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}
</style>
