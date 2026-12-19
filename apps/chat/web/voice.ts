// Talking with an agent in Chat. There is one microphone and one voice for the whole page, so that the
// answer goes on while another conversation is shown.

import { useHub } from "@mixion/sdk/vue";
import { useLists } from "@mixion/ui/lists";
import { createVoice, type Voice } from "@mixion/ui/voice";

export type { Ask } from "@mixion/ui/voice";

let voice: Voice | null = null;
export const useVoice = (): Voice => (voice ??= createVoice(useHub(), useLists(), () => "Chat"));
