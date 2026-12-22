// The microphone and the speaker of this browser as an object, while MiXion is open in it (DESIGN 14.11).

import type { Hub } from "@mixion/sdk";
import { browserName } from "@mixion/ui/connect";
import { hasAudio, stationName, audioVolume } from "@mixion/ui/frame";
import { openMicrophone } from "@mixion/ui/audio";
import { shareStation, type Station } from "@mixion/ui/station";
import { computed, ref, shallowRef, watch } from "vue";

/** Flows know it by this, so it must not be changed. */
const KEY = "station";
/** After a reload, the page before may still be known for a moment. */
const SOON_MS = 500;
const SOON_TRIES = 6;
const LATER_MS = 3000;

export const nameOfStation = computed(() => stationName.value || browserName());

export function createAudio(hub: Hub) {
  const station = shallowRef<Station | null>(null);
  const problem = ref("");
  /** Counts, so that what was begun before it was turned off does not go on. */
  let turn = 0;

  async function start(): Promise<void> {
    const mine = ++turn;
    for (let tries = 0; mine === turn; tries++) {
      try {
        const shared = await shareStation(hub, { key: KEY, name: nameOfStation.value, ins: { volume: audioVolume.value } });
        if (mine !== turn) return void shared.close();
        // A flow can change it too.
        shared.object.ins.volume.onChange((volume) => (audioVolume.value = volume ?? 100));
        station.value = shared;
        problem.value = "";
        return;
      } catch (error) {
        if (mine !== turn) return;
        const { code, message } = error as Error & { code?: string };
        if (tries >= SOON_TRIES) {
          const isElsewhere = code === "object_exists";
          problem.value = isElsewhere ? "Flows use the tab or window of this browser where MiXion was opened first" : message;
        }
        // The other tab may be closed, and somebody may give this browser the permission.
        await new Promise((resolve) => setTimeout(resolve, tries < SOON_TRIES ? SOON_MS : LATER_MS));
      }
    }
  }
  function stop(): void {
    turn++;
    problem.value = "";
    void station.value?.close();
    station.value = null;
  }
  // Nothing can be shared before the hub has let this browser in. After that, the SDK shares it again
  // by itself when the connection has been away.
  const isIn = ref(hub.status === "online");
  hub.onStatus((status) => (isIn.value ||= status === "online"));
  watch(
    () => isIn.value && hasAudio.value,
    (isWanted) => {
      stop();
      if (isWanted) void start();
    },
    { immediate: true },
  );
  watch(nameOfStation, (name) => void station.value?.object.rename({ name }));
  watch(audioVolume, (volume) => {
    const { ins } = station.value?.object ?? {};
    if (ins && ins.volume.value !== volume) void ins.volume.set(volume);
  });

  return {
    station,
    problem,
    /** Browsers are silent until somebody has pressed something, here or in an app. */
    allow: () => void station.value?.allowAudio(),
    /** Asks the browser now, so that it does not ask when somebody begins to speak. */
    async ask(): Promise<void> {
      const microphone = await openMicrophone(
        () => {},
        () => {},
      );
      microphone.stop();
    },
  };
}
