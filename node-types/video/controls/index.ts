import { defineControls, type Picture, type AudioFrame, Speaker, showVideo, whileSeen } from "@mixion/sdk/controls";

/** In seconds. A camera that was slow for a moment sends much at once, and would be late from then on. */
const MOST_BEHIND = 0.5;

const STYLE = `
  .mx-player-text { position: absolute; inset: 0; display: grid; place-content: center; padding: 0 1rem; font-size: 13px;
    text-align: center; color: var(--dim); }
  .mx-player-time { position: absolute; right: 6px; bottom: 6px; padding: 1px 6px; font-size: 12px; border-radius: 5px;
    font-variant-numeric: tabular-nums; color: #fff; background: rgb(0 0 0 / 60%); }
  .mx-player-audio { position: absolute; left: 6px; bottom: 6px; padding: 1px 8px; font: inherit; font-size: 12px; cursor: pointer;
    border: 0; border-radius: 5px; color: #fff; background: rgb(0 0 0 / 60%); }
  .mx-player-audio[aria-pressed="true"] { background: var(--accent); color: var(--back); }
`;

export default defineControls({
  "video.VideoPlayer@1": {
    body: {
      height: 240,
      width: 380,
      show({ area, node }) {
        const add = (tag: string, className: string) => {
          const element = area.ownerDocument.createElement(tag);
          element.className = className;
          area.append(element);
          return element;
        };
        add("style", "").textContent = STYLE;
        const text = add("div", "mx-player-text");
        const time = add("div", "mx-player-time");
        let taken = 0;
        const view = showVideo(
          area,
          `Picture on ${node.name}`,
          () => {
            text.textContent = "";
            time.textContent = new Date(taken).toLocaleTimeString();
            time.hidden = false;
          },
          (why) => (text.textContent = why),
        );
        area.append(time);
        const button = add("button", "mx-player-audio") as HTMLButtonElement;
        button.type = "button";

        let [isOn, isSeen] = [false, false];
        let stop: (() => void) | null = null;
        // An old picture must not look like what happens now.
        const clear = (why: string) => {
          view.clear();
          time.hidden = true;
          text.textContent = why;
        };
        const update = () => {
          updateAudio();
          if ((isOn && isSeen) === (stop !== null)) return;
          stop?.();
          stop = null;
          clear(isOn ? "" : "Off");
          if (!isOn || !isSeen) return;
          clear("Waiting for a picture");
          stop = node.listen<Picture>(
            "ins.video",
            (picture, info) => {
              taken = info.time;
              view.show(picture);
            },
            { onClose: () => clear("Nobody sends a picture now") },
          );
        };

        // Audio only comes with the picture, and only in a page where somebody has asked for it.
        const speaker = new Speaker(() => {}, () => {});
        let hasAudio = false;
        let stopAudio: (() => void) | null = null;
        function updateAudio() {
          button.textContent = hasAudio ? "Audio on" : "Audio off";
          button.setAttribute("aria-pressed", String(hasAudio));
          if ((isOn && isSeen && hasAudio) === (stopAudio !== null)) return;
          if (stopAudio) {
            stopAudio();
            stopAudio = null;
            return speaker.silence();
          }
          stopAudio = node.listen<AudioFrame>("ins.audio", (frame) => {
            if (speaker.ahead < MOST_BEHIND) speaker.play(frame);
          });
        }
        button.addEventListener("click", () => {
          hasAudio = !hasAudio;
          // Browsers allow it only while somebody presses something.
          if (hasAudio) void speaker.allow();
          updateAudio();
        });
        updateAudio();

        clear("Off");
        const stopSeeing = whileSeen(area, (seen) => ((isSeen = seen), update()));
        node.watch<boolean>("ins.on", (on) => ((isOn = on === true), update()));
        return () => {
          stopSeeing();
          view.stop();
          speaker.close();
        };
      },
    },
  },
});
