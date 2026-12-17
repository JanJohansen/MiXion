import { defineControls, type Picture, showVideo } from "@mixion/sdk/controls";
import { whileSeen } from "./seen";

const STYLE = `
  .mx-screen-text { position: absolute; inset: 0; display: grid; place-content: center; padding: 0 1rem; font-size: 13px;
    text-align: center; color: var(--dim); }
  .mx-screen-time { position: absolute; right: 6px; bottom: 6px; padding: 1px 6px; font-size: 12px; border-radius: 5px;
    font-variant-numeric: tabular-nums; color: #fff; background: rgb(0 0 0 / 60%); }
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

        let [isOn, isSeen] = [false, false];
        let stop: (() => void) | null = null;
        // An old picture must not look like what happens now.
        const clear = (why: string) => {
          view.clear();
          time.hidden = true;
          text.textContent = why;
        };
        const update = () => {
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
        clear("Off");
        const stopSeeing = whileSeen(area, (seen) => ((isSeen = seen), update()));
        node.watch<boolean>("ins.on", (on) => ((isOn = on === true), update()));
        return () => {
          stopSeeing();
          view.stop();
        };
      },
    },
  },
});
