// Nodes that show video. How they look is in controls/.

import { defineNodeType } from "@mixion/sdk/node-type";

const VideoPlayer = defineNodeType(
  {
    name: "video.VideoPlayer",
    version: 1,
    description: "Shows what a camera sees, and plays its audio. The camera only works while the node is on and somebody can see it",
    icon: "monitor-play",
    ins: {
      video: { type: "video", formats: ["jpeg"], description: "From a camera" },
      audio: { type: "audio", description: "Heard in a page where somebody has turned the audio on" },
      on: { type: "boolean", default: true, control: true, label: "On", description: "Such as for a minute after somebody has rung at the door" },
    },
  },
  // The page receives the pictures and the audio itself. If this did, the camera would always run.
  { label: "Video player", category: "Display", run: () => {} },
);

export default [VideoPlayer];
