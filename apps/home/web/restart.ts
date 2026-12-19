// Restarts all of MiXion, and loads this page again when it is back.

import { ref } from "vue";
import { useStore } from "./store";

/** Changes when the Host starts. Null while nobody answers. */
async function startedAt(): Promise<number | null> {
  try {
    return (await (await fetch("/mixion.json", { cache: "no-store" })).json()).started;
  } catch {
    return null;
  }
}

export function useRestart() {
  const { pluginCalls } = useStore();
  const problem = ref("");
  const isRestarting = ref(false);
  /** Without asking, for what has been agreed on already. */
  async function restartNow(): Promise<void> {
    problem.value = "";
    isRestarting.value = true;
    try {
      const before = await startedAt();
      await pluginCalls.restartAll();
      for (let now = before; now === null || now === before; now = await startedAt()) {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      // This page can have been changed too.
      location.reload();
    } catch (error) {
      problem.value = (error as Error).message;
      isRestarting.value = false;
    }
  }
  async function restart(): Promise<void> {
    if (confirm("Restart MiXion? Flows and plugins stop for a moment.")) await restartNow();
  }
  return { problem, isRestarting, restart, restartNow };
}
