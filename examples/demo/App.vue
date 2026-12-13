<script setup lang="ts">
import { useHub, useStatus } from "@mixion/sdk/vue";
import { ref } from "vue";
import LampCard from "./LampCard.vue";
import Switches from "./Switches.vue";

const hub = useHub();
const status = useStatus();
// Two pages in one browser have the same uid, so the second needs other keys.
const page = new URLSearchParams(location.search).get("page") ?? "page";
const lamps = ref(["Ceiling", "Desk"]);
</script>

<template>
  <main>
    <header>
      <h1>MiXion demo</h1>
      <p>
        Connection: <b>{{ status }}</b> as <code>{{ hub.uid }}</code>
      </p>
    </header>
    <section>
      <h2>Lamps shared by this page</h2>
      <div class="row">
        <LampCard v-for="name in lamps" :key="name" :name="name" :id="`${page}.${name.replaceAll(' ', '-')}`" />
        <button @click="lamps.push(`Lamp ${lamps.length + 1}`)">Add a lamp</button>
      </div>
    </section>
    <section>
      <h2>Everything that can be switched</h2>
      <Switches />
    </section>
  </main>
</template>

<style>
:root {
  color-scheme: light dark;
  font-family: system-ui, sans-serif;
  line-height: 1.5;
}
main {
  max-width: 50rem;
  margin: 2rem auto;
  padding: 0 1rem;
}
.row {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  align-items: center;
}
button {
  font: inherit;
  padding: 0.4rem 0.9rem;
}
</style>
