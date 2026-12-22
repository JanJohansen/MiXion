// The microphone and the speaker of this browser.

import type { AudioFrame } from "@mixion/core";

export { apart, Speaker, stereoOf } from "@mixion/sdk/controls";

const FRAME_SECONDS = 0.02;

/**
 * Runs beside the page, so a page that is busy makes no holes in the audio. It gives frames of
 * 20 ms, with the samples of all channels in turn.
 */
const CAPTURE = `
registerProcessor("capture", class extends AudioWorkletProcessor {
  #frame = null; #at = 0;
  process([input]) {
    const channels = input.length;
    if (channels === 0) return true;
    const size = Math.round(sampleRate * ${FRAME_SECONDS}) * channels;
    for (let index = 0; index < input[0].length; index++) {
      if (this.#frame?.length !== size) { this.#frame = new Int16Array(size); this.#at = 0; }
      for (let channel = 0; channel < channels; channel++) {
        this.#frame[this.#at++] = Math.max(-1, Math.min(1, input[channel][index])) * 32767;
      }
      if (this.#at === size) {
        this.port.postMessage({ channels, samples: this.#frame }, [this.#frame.buffer]);
        this.#frame = null;
      }
    }
    return true;
  }
});`;

export interface Microphone {
  stop(): void;
}

/** The browser asks the person the first time, and shows that the microphone is on. */
export async function openMicrophone(onAudio: (frame: AudioFrame) => void, onLost: () => void): Promise<Microphone> {
  if (!navigator.mediaDevices) throw new Error("The browser allows the microphone only with https, or on localhost");
  let media: MediaStream;
  try {
    media = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (error) {
    throw new Error(describe(error as DOMException));
  }
  const context = new AudioContext({ latencyHint: "interactive" });
  const stop = () => {
    for (const track of media.getTracks()) track.stop();
    if (context.state !== "closed") void context.close();
  };
  try {
    const address = URL.createObjectURL(new Blob([CAPTURE], { type: "text/javascript" }));
    await context.audioWorklet.addModule(address).finally(() => URL.revokeObjectURL(address));
    const capture = new AudioWorkletNode(context, "capture", { numberOfOutputs: 0 });
    const { sampleRate } = context;
    capture.port.onmessage = ({ data }) => onAudio({ sampleRate, ...data });
    context.createMediaStreamSource(media).connect(capture);
    await context.resume();
  } catch (error) {
    stop();
    throw error;
  }
  media.getTracks()[0]!.onended = onLost;
  return { stop };
}

function describe({ name, message }: DOMException): string {
  if (name === "NotAllowedError") return "The microphone is not allowed for this page. Change it in the browser, beside the address";
  if (name === "NotFoundError") return "No microphone was found";
  return name === "NotReadableError" ? "The microphone is used by another program" : message;
}

/** How loud a frame is, from 0 to 1, for a picture of it. */
export function loudness(samples: Int16Array): number {
  let sum = 0;
  for (const sample of samples) sum += (sample / 32_768) ** 2;
  const level = Math.sqrt(sum / Math.max(1, samples.length));
  // From -60 to 0 decibels, as people hear it.
  return level === 0 ? 0 : Math.max(0, Math.min(1, 1 + (20 * Math.log10(level)) / 60));
}
