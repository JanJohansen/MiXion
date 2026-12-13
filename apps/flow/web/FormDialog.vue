<script setup lang="ts">
// A dialog with a form, and what all of them share: the title, a problem and the buttons.
import { onMounted, ref, useId, useTemplateRef } from "vue";

const props = defineProps<{
  title: string;
  button: string;
  isDisabled?: boolean;
  /** False if something would be lost, and the user wants to keep it. */
  mayClose?: () => boolean;
  /** What the main button does. If it fails, the dialog stays and shows why. */
  submit: () => Promise<unknown>;
}>();
const emit = defineEmits<{ close: [] }>();

const id = useId();
const dialog = useTemplateRef("dialog");
onMounted(() => dialog.value!.showModal());
function cancel(event: Event) {
  if (props.mayClose?.() ?? true) emit("close");
  else event.preventDefault();
}

const problem = ref("");
const isBusy = ref(false);
async function run(action: () => Promise<unknown>) {
  problem.value = "";
  isBusy.value = true;
  try {
    await action();
    emit("close");
  } catch (error) {
    problem.value = (error as Error).message;
  } finally {
    isBusy.value = false;
  }
}
</script>

<template>
  <dialog ref="dialog" :aria-labelledby="id" @cancel.self="cancel" @close="emit('close')">
    <form @submit.prevent="run(submit)">
      <h2 :id>{{ title }}</h2>
      <slot />
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <footer>
        <!-- For other actions, which are run in the same way. -->
        <slot name="other" :run :is-busy />
        <span />
        <button type="button" @click="cancel">Cancel</button>
        <button type="submit" class="main" :disabled="isBusy || isDisabled">{{ button }}</button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
dialog {
  width: min(46rem, calc(100vw - 2rem));
  padding: 1.2rem;
  color: inherit;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 0.7rem;
}
dialog::backdrop {
  background: rgb(0 0 0 / 45%);
}
form {
  display: grid;
  /* Not wider than the dialog, also with long lines of code. */
  grid-template-columns: minmax(0, 1fr);
  gap: 1rem;
}
footer {
  display: flex;
  gap: 0.5rem;
}
footer span {
  flex: 1;
}
</style>
