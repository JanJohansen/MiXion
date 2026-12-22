// The type of a camera (DESIGN 14.15).

import type { TypeDef } from "@mixion/sdk";

export const CAMERA = {
  name: "cameras.Camera",
  version: 1,
  extends: ["VideoSource@1", "AudioSource@1"],
  description: "A camera on the network, with video and sound. It is only connected while somebody watches or listens",
  icon: "video-camera",
  tags: ["camera", "video"],
  outs: {
    video: { type: "video", description: "As H.264" },
    audio: { type: "audio", description: "What its microphone hears, if it has one" },
    error: { type: "string", default: "", persist: false, description: "Why there are no pictures or no sound" },
  },
} as const satisfies TypeDef;
