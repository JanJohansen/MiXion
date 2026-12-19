<script setup lang="ts">
// Approves devices, and changes what they may do.
import { joinPermissions, type Permissions } from "@mixion/core";
import { computed, ref } from "vue";
import { formatTime } from "@mixion/ui/text";
import { describePermissions } from "../logic";
import { type DeviceRequest, useStore } from "../store";
import PermissionForm from "./PermissionForm.vue";

const { hub, lists, devices, requests, mandates, deviceCalls } = useStore();
const problem = ref("");
/** The uid of the device whose permissions are being changed. */
const edited = ref("");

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
function remove(uid: string, name: string) {
  const flows = Object.entries(mandates.value).filter(([, { device }]) => device === uid).map(([id]) => lists.objects.value.get(id)?.descriptor.name ?? id);
  const stops = flows.length > 0 ? ` These flows, which it has deployed, stop too, until somebody deploys them again: ${flows.join(", ")}.` : "";
  const question = `Remove ${name}? It must be approved again before it can connect, and the links it has made stop working.${stops}`;
  if (confirm(question)) void attempt(() => deviceCalls.remove({ uid }));
}
</script>

<template>
  <div class="view">
    <h1>Devices</h1>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

    <section v-if="sortedRequests.length > 0" aria-label="Waiting for approval">
      <h2>Waiting for approval</h2>
      <div v-for="[id, request] in sortedRequests" :key="id" class="panel request" :data-request="request.uid">
        <div class="head">
          <div>
            <b>{{ request.name }}</b> <code class="dim">{{ request.uid }}</code>
            <p>{{ REASONS[request.reason] }}</p>
            <small class="dim">{{ formatTime(request.time) }}, from {{ request.address }}</small>
          </div>
          <div v-if="request.code" class="code">
            <span>{{ request.code }}</span>
            <small class="dim">The device must show the same code</small>
          </div>
          <span v-else>{{ describePermissions(request.wants) }}</span>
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
      <h2>Approved</h2>
      <div class="panel">
        <div v-for="[uid, device] in sortedDevices" :key="uid" class="device" :data-device="uid">
          <div class="head">
            <div>
              <b>{{ device.name }}</b> <code class="dim">{{ uid }}</code>
              <span v-if="uid === hub.uid" class="chip own">this browser</span>
              <p class="dim">{{ describePermissions(device.permissions) }}</p>
              <small class="dim">{{
                device.online ? "Connected" : `Last seen ${formatTime(device.seen)}`
              }}</small>
            </div>
            <div v-if="edited !== uid" class="chips">
              <button type="button" class="quiet" @click="edited = uid">Change…</button>
              <button type="button" class="quiet" @click="remove(uid, device.name)">Remove…</button>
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
.request {
  padding: 1rem;
  border-color: var(--warn);
}
.device {
  padding: 0.8rem 1rem;
}
.device + .device {
  border-top: 1px solid var(--line);
}
.head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0.5rem 2rem;
}
.head > :first-child {
  flex: 1 1 20rem;
}
.head + form {
  margin-top: 0.9rem;
}
.code {
  display: grid;
  justify-items: end;
}
.code span {
  font-size: 1.6rem;
  letter-spacing: 0.08em;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}
</style>
