<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRestart } from "../restart";
import { useStore } from "../store";

const { hub, needsRestart } = useStore();
const { problem, isRestarting, restart } = useRestart();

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
</script>

<template>
  <div class="view">
    <h1>System</h1>
    <section class="panel">
      <div>
        <h2>Restart MiXion</h2>
        <p class="dim">
          The hub, the Host and all plugins start again. Use it after an update, for example. Devices connect again by
          themselves.
        </p>
        <p v-if="needsRestart" class="warn">There is a new version, which is used when MiXion has been restarted.</p>
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      </div>
      <button type="button" :disabled="isRestarting || hub.status !== 'online'" @click="restart">
        {{ isRestarting ? "Restarting…" : "Restart" }}
      </button>
    </section>
    <section v-if="outside" class="panel" aria-labelledby="others">
      <div>
        <h2 id="others">Tablets and phones</h2>
        <p v-if="outside.addresses.length === 0" class="dim">
          Only this computer can use MiXion now. Run <code>bun mixion certificate</code> where MiXion is installed, and
          restart, to let other devices at home use it.
        </p>
        <template v-else>
          <p class="dim">Other devices open MiXion here, and must be approved under Devices:</p>
          <ul>
            <li v-for="address in outside.addresses" :key="address">
              <code>{{ address }}</code>
            </li>
          </ul>
          <template v-if="outside.fingerprint">
            <p class="dim">
              A new device must trust MiXion's certificate first. Open <code>{{ outside.addresses[0] }}/certificate</code> on
              it, and follow what it says. This is the fingerprint to compare with:
            </p>
            <pre>{{ linesOf(outside.fingerprint) }}</pre>
            <p class="dim">Compare with this page on the computer where MiXion runs, and not on another tablet.</p>
          </template>
          <p v-else-if="outside.ends && outside.isLate" class="warn">
            The certificate ends on {{ dayOf(outside.ends) }}, and should have been renewed by now. After that day, other
            devices cannot use MiXion. MiXion prints the reason where it runs, also when it is restarted,
            unless another program renews it.
          </p>
          <p v-else-if="outside.ends" class="dim">
            They need no file, since every device trusts the certificate. It is good until {{ dayOf(outside.ends) }}. A
            new one is used without a restart.
          </p>
        </template>
      </div>
    </section>
  </div>
</template>

<style scoped>
section {
  display: flex;
  flex-wrap: wrap;
  gap: 0.8rem 2rem;
  align-items: center;
  justify-content: space-between;
  padding: 1rem;
}
ul {
  margin: 0.4rem 0;
  padding-left: 1.2rem;
}
code,
pre {
  overflow-wrap: anywhere;
  user-select: text;
}
pre {
  margin: 0.6rem 0;
}
.warn {
  color: var(--warn);
}
section > div {
  flex: 1 1 20rem;
}
</style>
