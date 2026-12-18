<script setup lang="ts">
// Asks if the code of functions and scripts should be in the file. Other flows need no question.
import { computed, ref } from "vue";
import { codeType } from "./files";
import FormDialog from "@mixion/ui/FormDialog.vue";
import { useStore } from "./store";

const props = defineProps<{ name: string; types: string[]; save: (withCode: boolean) => Promise<unknown> }>();
const emit = defineEmits<{ close: [] }>();

const { functions } = useStore();
const canCode = computed(() => functions.object.value !== undefined);
const withCode = ref(canCode.value);
const names = [...new Set(props.types.map((type) => codeType(type)!.name))];
</script>

<template>
  <FormDialog :title="`Export ${name}`" button="Export" :submit="() => save(withCode && canCode)" @close="emit('close')">
    <p>The flow uses {{ names.join(", ") }}, with code that was written in this editor.</p>
    <label v-if="canCode"><input v-model="withCode" type="checkbox" /> Put the code in the file</label>
    <p v-if="canCode" class="dim">
      Without it, the flow only works where the same functions and scripts are already. Check that there are no passwords
      in the code before you give the file to somebody.
    </p>
    <p v-else class="dim">
      This browser does not have the permission to see code, so the file will not have it. The flow then only works where the
      same functions and scripts are already.
    </p>
  </FormDialog>
</template>
