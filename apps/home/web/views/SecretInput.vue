<script setup lang="ts">
// A secret can be replaced or removed, but what is stored is never shown.
defineProps<{ label: string; /** What was typed, or null if it will be removed. */ value: string | null | undefined; isStored: boolean; disabled: boolean }>();
const emit = defineEmits<{ change: [value: string | null] }>();
</script>

<template>
  <input
    type="password"
    autocomplete="new-password"
    spellcheck="false"
    :aria-label="label"
    :placeholder="value === null ? 'will be removed' : isStored ? 'filled in, and not shown' : ''"
    :value="value ?? ''"
    :disabled
    @input="emit('change', ($event.target as HTMLInputElement).value)"
  />
  <button v-if="isStored && value !== null" type="button" :aria-label="`Remove ${label}`" :disabled @click="emit('change', null)">
    Remove
  </button>
</template>
