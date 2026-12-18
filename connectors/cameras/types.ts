// The type of a camera (DESIGN 14.15). It has no standard type above it, as the cameras in Home Assistant.

import type { TypeDef } from "@mixion/sdk";

export const CAMERA = {
  name: "cameras.Camera",
  version: 1,
  description: "A camera on the network, with video and sound. It is only connected while somebody watches or listens",
  icon: "video-camera",
  tags: ["camera", "video"],
  outs: {
    video: { type: "video", formats: ["h264"] },
    audio: { type: "audio", description: "What its microphone hears, if it has one" },
    problem: { type: "string", default: "", persist: false, description: "Why there are no pictures or no sound" },
  },
} as const satisfies TypeDef;
