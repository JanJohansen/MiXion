// How nodes look in the flow editor and the Explorer. This runs in the page, so it can use the
// browser and any library. Without this, nodes still have their ports and standard controls.

import { defineControls } from "@mixion/sdk/controls";

export default defineControls({
  "example.Average@1": {
    body: {
      height: 40,
      show({ area, node }) {
        const text = document.createElement("strong");
        area.append(text);
        node.watch<number>("outs.output", (value) => {
          text.textContent = value === null ? "No numbers yet" : `⌀ ${value.toFixed(1)}`;
        });
      },
    },
  },
});
