// Nodes that show video. How they look is in controls/.

import { defineOperator } from "@mixion/sdk/operator";

const Screen = defineOperator(
  {
    name: "video.Screen",
    version: 1,
    description: "Shows what a camera sees. The camera only works while the node is on and somebody can see it",
    ins: {
      video: { type: "video", formats: ["jpeg"] },
      on: { type: "boolean", default: true, control: true, label: "On", description: "Such as for a minute after somebody has rung at the door" },
    },
  },
  // The page receives the pictures itself. If this did, the camera would always run.
  { label: "Screen", category: "Show", run: () => {} },
);

export default [Screen];
