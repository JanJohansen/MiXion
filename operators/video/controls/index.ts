import { defineControls, type Picture, type Sound, Speaker, showVideo } from "@mixion/sdk/controls";
import { whileSeen } from "./seen";

/** In seconds. A camera that was slow for a moment sends much at once, and would be late from then on. */
const MOST_BEHIND = 0.5;

const STYLE = `
  .mx-screen-text { position: absolute; inset: 0; display: grid; place-content: center; padding: 0 1rem; font-size: 13px;
    text-align: center; color: var(--dim); }
  .mx-screen-time { position: absolute; right: 6px; bottom: 6px; padding: 1px 6px; font-size: 12px; border-radius: 5px;
    font-variant-numeric: tabular-nums; color: #fff; background: rgb(0 0 0 / 60%); }
  .mx-screen-sound { position: absolute; left: 6px; bottom: 6px; padding: 1px 8px; font: inherit; font-size: 12px; cursor: pointer;
    border: 0; border-radius: 5px; color: #fff; background: rgb(0 0 0 / 60%); }
  .mx-screen-sound[aria-pressed="true"] { background: var(--accent); color: var(--back); }
`;

export default defineControls({
  "video.Screen@1": {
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
        const text = add("div", "mx-screen-text");
        const time = add("div", "mx-screen-time");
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
        const button = add("button", "mx-screen-sound") as HTMLButtonElement;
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
          updateSound();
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

        // Sound only comes with the picture, and only in a page where somebody has asked for it.
        const speaker = new Speaker(() => {}, () => {});
        let hasSound = false;
        let stopSound: (() => void) | null = null;
        function updateSound() {
          button.textContent = hasSound ? "Sound on" : "Sound off";
          button.setAttribute("aria-pressed", String(hasSound));
          if ((isOn && isSeen && hasSound) === (stopSound !== null)) return;
          if (stopSound) {
            stopSound();
            stopSound = null;
            return speaker.silence();
          }
          stopSound = node.listen<Sound>("ins.audio", (sound) => {
            if (speaker.ahead < MOST_BEHIND) speaker.play(sound);
          });
        }
        button.addEventListener("click", () => {
          hasSound = !hasSound;
          // Browsers allow it only while somebody presses something.
          if (hasSound) void speaker.allow();
          updateSound();
        });
        updateSound();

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
