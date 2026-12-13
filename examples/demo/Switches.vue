<script setup lang="ts">
import { useDiscover } from "@mixion/sdk/vue";
import SwitchRow from "./SwitchRow.vue";

const found = useDiscover("Switchable@1");
</script>

<template>
  <p v-if="found.length === 0">Nothing yet.</p>
  <table v-else>
    <tbody>
      <SwitchRow v-for="{ id, object, descriptor } in found" :key="id" :object :descriptor />
    </tbody>
  </table>
</template>

<style scoped>
table {
  border-collapse: collapse;
}
</style>
