<script setup lang="ts">
// Which other devices at home can use MiXion, and the certificate that they must trust.
import { computed, onMounted, ref } from "vue";
import { useRestart } from "../restart";
import { useStore } from "../store";

const { hub, network, networkCalls } = useStore();
const { problem, isRestarting, restartNow } = useRestart();

/** How other devices reach MiXion, as the Host tells at /certificate.json. */
interface Outside {
  addresses: string[];
  /** Of MiXion's own certificate. Null if it is from an authority that everybody trusts. */
  fingerprint: string | null;
  /** When such a certificate ends, and if it should have been renewed by now. */
  ends?: string;
  isLate?: boolean;
}
const outside = ref<Outside | null>(null);
onMounted(async () => {
  try {
    const answer = await fetch("/certificate.json", { cache: "no-store" });
    if (answer.ok) outside.value = await answer.json();
  } catch {
    // The Host is restarting, or is older than this page.
  }
});
const dayOf = (time: string) => new Date(time).toLocaleDateString(undefined, { dateStyle: "long" });
/** In four lines, as on the page that tablets open. */
const linesOf = (fingerprint: string) => fingerprint.match(/.{1,24}/g)!.map((line) => line.replaceAll(":", " ").trim()).join("\n");

const isOpen = computed(() => (outside.value?.addresses.length ?? 0) > 0);
/** With a certificate from somewhere else, it is decided where that came from. */
const mayChange = computed(() => network.value && (network.value.certificate === "none" || network.value.certificate === "own"));
const suggested = computed(() => network.value?.suggested.join(", ") ?? "");

const isChanging = ref(false);
const typed = ref<string | null>(null);
const text = computed({
  get: () => {
    const { names = [], lost = [] } = network.value ?? {};
    return typed.value ?? (names.length > 0 && lost.length === 0 ? names.join(", ") : suggested.value);
  },
  set: (value) => (typed.value = value),
});
const names = computed(() => text.value.toLowerCase().split(/[\s,]+/).filter(Boolean));

const isBusy = ref(false);
async function attempt(action: () => Promise<boolean>) {
  problem.value = "";
  isBusy.value = true;
  try {
    if (await action()) await restartNow();
  } catch (error) {
    problem.value = (error as Error).message;
  } finally {
    isBusy.value = false;
  }
}
/** This page may be open on another device, which would then lose it. */
const { hostname } = location;
const isHere = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);

const letIn = () =>
  attempt(async () => {
    if (!isHere && !names.value.includes(hostname) && !confirm(`This device uses ${hostname}, which is not among them. It must then open another address. Continue?`)) return false;
    const { outside: others } = await networkCalls.allow({ names: names.value });
    if (others.length === 0) return true;
    const question = `The file that is installed on your devices is not for ${others.join(" and ")}. Make a new one? It must then be installed on all of them again.`;
    if (!confirm(question)) return false;
    await networkCalls.allow({ names: names.value, isNew: true });
    return true;
  });
const close = () =>
  attempt(async () => {
    const also = isHere ? "" : " This device cannot use it either.";
    if (!confirm(`Let only the computer where MiXion runs use it?${also} MiXion restarts.`)) return false;
    await networkCalls.close();
    return true;
  });
</script>

<template>
  <section v-if="outside" class="panel" aria-labelledby="others">
    <h2 id="others">Tablets and phones</h2>
    <template v-if="isOpen">
      <p class="dim">Other devices open MiXion here, and must be approved under Devices:</p>
      <ul>
        <li v-for="address in outside.addresses" :key="address">
          <code>{{ address }}</code>
        </li>
      </ul>
      <p v-if="network && network.lost.length > 0" class="warn">
        This computer no longer has the address {{ network.lost.join(" and ") }}. Change the addresses below, and reserve
        the new one in your router. The file on other devices still works.
      </p>
      <template v-if="outside.fingerprint">
        <p class="dim">A new device must trust MiXion's certificate first:</p>
        <ol class="dim">
          <li>
            Open <code>{{ outside.addresses[0] }}/certificate</code> on it. The browser warns this first time, so continue
            anyway.
          </li>
          <li>Install the file, as that page tells.</li>
          <li>Compare the fingerprint there with this one, on the computer where MiXion runs:</li>
        </ol>
        <pre>{{ linesOf(outside.fingerprint) }}</pre>
      </template>
      <p v-else-if="outside.ends && outside.isLate" class="warn">
        The certificate ends on {{ dayOf(outside.ends) }}, and should have been renewed by now. After that day, other
        devices cannot use MiXion. MiXion prints the reason where it runs, also when it is restarted, unless another
        program renews it.
      </p>
      <p v-else-if="outside.ends" class="dim">
        They need no file, since every device trusts the certificate. It is good until {{ dayOf(outside.ends) }}. A new one
        is used without a restart.
      </p>
    </template>
    <p v-else class="dim">
      Only this computer can use MiXion now. To let other devices at home in, MiXion makes a certificate, so that the
      connection is encrypted and they can use the microphone. One file is then installed on each device.
    </p>

    <p v-if="network?.needsRestart" class="warn">Something was changed, which is used when MiXion has been restarted.</p>
    <template v-if="mayChange">
      <form v-if="!isOpen || isChanging" @submit.prevent="letIn">
        <label>
          Addresses and names of this computer
          <input v-model="text" type="text" spellcheck="false" autocomplete="off" />
        </label>
        <p class="dim">
          Found now: <code>{{ suggested || "none, so it does not seem to be on a network" }}</code
          >. Reserve the address in your router, so that it stays the same. If Windows asks, let Bun use private networks.
        </p>
        <div class="buttons">
          <button type="submit" class="main" :disabled="isBusy || isRestarting || names.length === 0 || hub.status !== 'online'">
            {{ isRestarting ? "Restarting…" : isOpen ? "Use these, and restart" : "Let other devices in, and restart" }}
          </button>
          <button v-if="isOpen" type="button" @click="((isChanging = false), (typed = null))">Cancel</button>
        </div>
      </form>
      <div v-else class="buttons">
        <button type="button" @click="isChanging = true">Change the addresses</button>
        <button type="button" :disabled="isBusy || isRestarting" @click="close">
          {{ isRestarting ? "Restarting…" : "Close to other devices" }}
        </button>
      </div>
    </template>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
  </section>
</template>

<style scoped>
section {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.6rem;
  padding: 1rem;
}
ul,
ol {
  margin: 0;
  padding-left: 1.4rem;
}
code,
pre {
  overflow-wrap: anywhere;
  user-select: text;
}
pre {
  margin: 0;
}
form,
label {
  display: grid;
  gap: 0.4rem;
}
input {
  width: min(32rem, 100%);
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
}
.warn {
  color: var(--warn);
}
</style>
