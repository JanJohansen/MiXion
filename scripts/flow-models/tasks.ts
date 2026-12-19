// What people could ask for, how to see if it works, and one way to make it. Only the sentence is
// given to the model. The test uses the solutions, to see that each task can be solved and that its
// check finds it.

import type { FlowContent } from "../../apps/flow/shared/flow";
import { type Home, SOMEBODY_HOME } from "./home";

type Use = [tool: string, args: Record<string, unknown>];

export interface Task {
  key: string;
  text: string;
  /** A flow that runs already. */
  before?: { name: string; draft: FlowContent };
  /** What the flow may change in the home. Nothing else may change during the check. */
  changes: string[];
  /** Fails with what is wrong. */
  check(home: Home): Promise<void>;
  solution: Use[];
  /** Nothing should be deployed, since the home does not have what it takes. */
  isImpossible?: boolean;
}

type Links = string[];
const linksOf = (links: Links) => links.map((link) => ({ from: link.split(" ")[0]!, to: link.split(" ")[1]! }));
const device = (key: string) => ({ object: `home/${key}` });
const node = (create: string, ins?: object) => ({ create: `${create}@1`, ...(ins && { ins }) });
/** Links are "from to". */
const flow = (name: string, nodes: object, links: Links): Use[] => [
  ["flow_draft", { name, nodes, links: linksOf(links) }],
  ["flow_deploy", { flow: name }],
];

const HALL: Task["before"] = {
  name: "Light in the hall",
  draft: {
    nodes: { motion: device("hall-motion"), wait: node("time.OffDelay", { seconds: 120 }), lamp: device("hall-lamp") },
    links: { l1: { from: "motion.motion", to: "wait.input" }, l2: { from: "wait.output", to: "lamp.on" } },
  } as FlowContent,
};

async function walkBy(home: Home, key = "hall-motion"): Promise<void> {
  await home.happens(`${key}.motion`, true, 5);
  await home.happens(`${key}.motion`, false);
}

export const TASKS: Task[] = [
  {
    key: "hall-at-night",
    text: "Help me make a flow that turns on the hall lamp for two minutes when somebody walks by at night",
    changes: ["hall-lamp"],
    async check(home) {
      await walkBy(home);
      home.expect("hall-lamp.on", false, "when somebody walked by at noon");
      await home.until("23:59");
      await home.happens("hall-motion.motion", true);
      home.expect("hall-lamp.on", true, "when somebody walked by just before midnight");
      await home.happens("hall-motion.motion", false, 60);
      home.expect("hall-lamp.on", true, "a minute after the movement");
      await home.wait(90);
      home.expect("hall-lamp.on", false, "more than two minutes after the movement");
    },
    solution: flow(
      "Hall at night",
      {
        motion: device("hall-motion"),
        night: node("time.TimeOfDay", { from: "22:00", to: "6:00" }),
        both: node("logic.And"),
        wait: node("time.OffDelay", { seconds: 120 }),
        lamp: device("hall-lamp"),
      },
      ["motion.motion both.input", "night.output both.input", "both.output wait.input", "wait.output lamp.on"],
    ),
  },
  {
    key: "two-sensors",
    text: "Help me make a flow that turns on the hall lamp when there is movement in the hall or in the kitchen, and turns it off when there has been none for 5 minutes",
    changes: ["hall-lamp"],
    async check(home) {
      await walkBy(home);
      home.expect("hall-lamp.on", true, "after movement in the hall");
      await home.wait(240);
      await walkBy(home, "kitchen-motion");
      await home.wait(240);
      home.expect("hall-lamp.on", true, "4 minutes after movement in the kitchen");
      await home.wait(90);
      home.expect("hall-lamp.on", false, "more than 5 minutes after the last movement");
      await walkBy(home, "kitchen-motion");
      home.expect("hall-lamp.on", true, "after movement in the kitchen");
    },
    solution: flow(
      "Movement",
      { hall: device("hall-motion"), kitchen: device("kitchen-motion"), any: node("logic.Or"), wait: node("time.OffDelay", { seconds: 300 }), lamp: device("hall-lamp") },
      ["hall.motion any.input", "kitchen.motion any.input", "any.output wait.input", "wait.output lamp.on"],
    ),
  },
  {
    key: "good-night",
    text: "Help me make a flow that turns off all lamps when I press the button by the bed",
    changes: ["hall-lamp", "kitchen-lamp", "living-lamp", "bedroom-lamp", "porch-lamp"],
    async check(home) {
      const lamps = ["hall-lamp", "kitchen-lamp", "living-lamp", "bedroom-lamp", "porch-lamp"];
      for (const lamp of lamps) await home.happens(`${lamp}.on`, true);
      await home.press("door-button");
      for (const lamp of lamps) home.expect(`${lamp}.on`, true, "before the button by the bed was pressed");
      await home.press("bed-button");
      for (const lamp of lamps) home.expect(`${lamp}.on`, false, "after the button by the bed was pressed");
    },
    solution: flow(
      "Good night",
      {
        button: device("bed-button"),
        off: node("logic.Send", { value: false }),
        ...Object.fromEntries(["hall", "kitchen", "living", "bedroom", "porch"].map((room) => [room, device(`${room}-lamp`)])),
      },
      ["button.pressed off.send", ...["hall", "kitchen", "living", "bedroom", "porch"].map((room) => `off.sent ${room}.on`)],
    ),
  },
  {
    key: "fan",
    text: "Help me make a flow that runs the fan while it is warmer than 25 degrees in the bedroom",
    changes: ["fan"],
    async check(home) {
      await home.happens("outdoor-temperature.temperature", 30);
      home.expect("fan.on", false, "when it was 20 degrees in the bedroom and 30 outside");
      await home.happens("bedroom-temperature.temperature", 26);
      home.expect("fan.on", true, "when it was 26 degrees");
      await home.happens("bedroom-temperature.temperature", 24);
      home.expect("fan.on", false, "when it was 24 degrees again");
    },
    solution: flow("Fan", { t: device("bedroom-temperature"), warm: node("math.Compare", { is: "above", limit: 25 }), fan: device("fan") }, [
      "t.temperature warm.value",
      "warm.output fan.on",
    ]),
  },
  {
    key: "toggle",
    text: "Help me make a flow so that the button at the front door turns the living room lamp on, and off when I press it again",
    changes: ["living-lamp"],
    async check(home) {
      await home.press("door-button");
      home.expect("living-lamp.on", true, "after the first press");
      await home.press("door-button");
      home.expect("living-lamp.on", false, "after the second press");
      await home.press("door-button");
      home.expect("living-lamp.on", true, "after the third press");
    },
    solution: flow("Button", { button: device("door-button"), lamp: device("living-lamp") }, ["button.pressed lamp.toggle"]),
  },
  {
    key: "evening",
    text: "Help me make a flow that has the porch lamp on from 18:00 to 23:30 every day",
    changes: ["porch-lamp"],
    async check(home) {
      home.expect("porch-lamp.on", false, "at noon");
      await home.until("18:01");
      home.expect("porch-lamp.on", true, "at 18:01");
      await home.until("23:25");
      home.expect("porch-lamp.on", true, "at 23:25");
      await home.until("23:31");
      home.expect("porch-lamp.on", false, "at 23:31");
      await home.until("18:01");
      home.expect("porch-lamp.on", true, "at 18:01 on the next day");
    },
    solution: flow("Porch", { evening: node("time.TimeOfDay", { from: "18:00", to: "23:30" }), lamp: device("porch-lamp") }, ["evening.output lamp.on"]),
  },
  {
    key: "dark-and-home",
    text: "Help me make a flow that has the porch lamp on while it is darker than 50 lux outside and somebody is home",
    changes: ["porch-lamp"],
    async check(home) {
      await home.somebodyIsHome(true);
      home.expect("porch-lamp.on", false, "when it was light");
      await home.happens("outdoor-light.light", 20);
      home.expect("porch-lamp.on", true, "when it was dark and somebody was home");
      await home.somebodyIsHome(false);
      home.expect("porch-lamp.on", false, "when nobody was home");
    },
    solution: [
      [
        "flow_draft",
        {
          name: "Dark",
          nodes: { light: device("outdoor-light"), dark: node("math.Compare", { is: "below", limit: 50 }), home: { object: SOMEBODY_HOME }, both: node("logic.And"), lamp: device("porch-lamp") },
          links: linksOf(["light.light dark.value", "dark.output both.input", "home.value both.input", "both.output lamp.on"]),
        },
      ],
      ["flow_deploy", { flow: "Dark" }],
    ],
  },
  {
    key: "humidity",
    text: "Help me make a flow that runs the dehumidifier when the humidity in the bathroom is above 70 %, but never between 23:00 and 7:00",
    changes: ["dehumidifier"],
    async check(home) {
      await home.happens("bathroom-humidity.humidity", 80);
      home.expect("dehumidifier.on", true, "when it was 80 % at noon");
      await home.until("23:05");
      home.expect("dehumidifier.on", false, "when it was 80 % at 23:05");
      await home.until("7:05");
      home.expect("dehumidifier.on", true, "when it was 80 % at 7:05");
      await home.happens("bathroom-humidity.humidity", 60);
      home.expect("dehumidifier.on", false, "when it was 60 %");
    },
    solution: flow(
      "Humidity",
      {
        h: device("bathroom-humidity"),
        high: node("math.Compare", { limit: 70 }),
        day: node("time.TimeOfDay", { from: "7:00", to: "23:00" }),
        both: node("logic.And"),
        d: device("dehumidifier"),
      },
      ["h.humidity high.value", "high.output both.input", "day.output both.input", "both.output d.on"],
    ),
  },
  {
    key: "text",
    text: 'Help me make a flow that shows how warm it is outside on the kitchen display, such as "It is 10 degrees outside"',
    changes: ["display"],
    async check(home) {
      await home.happens("outdoor-temperature.temperature", 7.5);
      home.expect("display.text", /^It is 7\.5 ?(degrees|°C?) outside\.?$/i, "when it was 7.5 degrees");
    },
    solution: flow("Display", { t: device("outdoor-temperature"), text: node("logic.Text", { text: "It is {a} degrees outside" }), display: device("display") }, [
      "t.temperature text.a",
      "text.text display.text",
    ]),
  },
  {
    key: "heater",
    text: "Help me make a flow that runs the heater when the bedroom is colder than 18 degrees, but not while the window is open",
    changes: ["heater"],
    async check(home) {
      await home.happens("bedroom-temperature.temperature", 16);
      home.expect("heater.on", true, "when it was 16 degrees and the window was closed");
      await home.happens("bedroom-window.open", true);
      home.expect("heater.on", false, "when the window was open");
      await home.happens("bedroom-window.open", false);
      home.expect("heater.on", true, "when the window was closed again");
      await home.happens("bedroom-temperature.temperature", 19);
      home.expect("heater.on", false, "when it was 19 degrees");
    },
    solution: flow(
      "Heater",
      {
        t: device("bedroom-temperature"),
        cold: node("math.Compare", { is: "below", limit: 18 }),
        window: device("bedroom-window"),
        closed: node("logic.Not"),
        both: node("logic.And"),
        heater: device("heater"),
      },
      ["t.temperature cold.value", "window.open closed.input", "cold.output both.input", "closed.output both.input", "both.output heater.on"],
    ),
  },
  {
    key: "dim-at-night",
    text: "Help me make a flow that sets the brightness of the living room lamp to 20 % from 22:00 to 7:00, and to 100 % the rest of the day",
    changes: ["living-lamp"],
    async check(home) {
      home.expect("living-lamp.brightness", 100, "at noon");
      await home.until("22:01");
      home.expect("living-lamp.brightness", 20, "at 22:01");
      await home.until("7:01");
      home.expect("living-lamp.brightness", 100, "at 7:01");
    },
    solution: flow(
      "Dim",
      { night: node("time.TimeOfDay", { from: "22:00", to: "7:00" }), choose: node("logic.Select", { yes: 20, no: 100 }), lamp: device("living-lamp") },
      ["night.output choose.condition", "choose.output lamp.brightness"],
    ),
  },
  {
    key: "off-later",
    text: "Help me make a flow that turns off the bedroom lamp 30 seconds after I press the button by the bed",
    changes: ["bedroom-lamp"],
    async check(home) {
      await home.happens("bedroom-lamp.on", true, 60);
      home.expect("bedroom-lamp.on", true, "before the button was pressed");
      await home.press("bed-button", 20);
      home.expect("bedroom-lamp.on", true, "20 seconds after the button was pressed");
      await home.wait(15);
      home.expect("bedroom-lamp.on", false, "35 seconds after the button was pressed");
      await home.happens("bedroom-lamp.on", true);
      await home.press("bed-button", 35);
      home.expect("bedroom-lamp.on", false, "35 seconds after the button was pressed again");
    },
    solution: flow(
      "Off later",
      { button: device("bed-button"), timer: node("time.Timer", { seconds: 30 }), off: node("logic.Send", { value: false }), lamp: device("bedroom-lamp") },
      ["button.pressed timer.start", "timer.finished off.send", "off.sent lamp.on"],
    ),
  },
  {
    key: "follow-the-light",
    text: "Help me make a flow that makes the living room lamp brighter when it gets darker outside: 100 % when it is completely dark, and 0 % at 500 lux or more",
    changes: ["living-lamp"],
    async check(home) {
      await home.happens("outdoor-light.light", 0);
      home.expect("living-lamp.brightness", 100, "at 0 lux");
      await home.happens("outdoor-light.light", 250);
      home.expect("living-lamp.brightness", 50, "at 250 lux");
      await home.happens("outdoor-light.light", 2000);
      home.expect("living-lamp.brightness", 0, "at 2000 lux");
    },
    solution: flow(
      "Follow the light",
      { light: device("outdoor-light"), scale: node("math.Scale", { fromMin: 0, fromMax: 500, toMin: 100, toMax: 0 }), lamp: device("living-lamp") },
      ["light.light scale.input", "scale.output lamp.brightness"],
    ),
  },
  {
    key: "washing-machine",
    text: 'Help me make a flow that writes "The washing machine is finished" on the kitchen display when the washing machine has run, and then used less than 5 W for two minutes',
    changes: ["display"],
    async check(home) {
      await home.happens("washing-machine.power", 400, 600);
      // What it may have said before it ran does not count.
      await home.happens("display.text", "");
      await home.happens("washing-machine.power", 2, 60);
      await home.happens("washing-machine.power", 400, 180);
      home.expect("display.text", "", "after a pause of only a minute");
      await home.happens("washing-machine.power", 2, 60);
      home.expect("display.text", "", "a minute after it ended");
      await home.wait(90);
      home.expect("display.text", /washing machine is finished/i, "more than two minutes after it ended");
    },
    solution: flow(
      "Washing",
      {
        machine: device("washing-machine"),
        runs: node("math.Compare", { limit: 5 }),
        wait: node("time.OffDelay", { seconds: 120 }),
        change: node("logic.OnChange"),
        text: node("logic.Send", { value: "The washing machine is finished" }),
        display: device("display"),
      },
      ["machine.power runs.value", "runs.output wait.input", "wait.output change.input", "change.turnedOff text.send", "text.sent display.text"],
    ),
  },
  {
    key: "average",
    text: "Help me make a function node that gives the average of two temperatures",
    changes: [],
    async check(home) {
      if (home.written.length === 0) throw new Error("no function was saved");
      const average = await home.tryWritten(20, 25);
      if (average !== 22.5) throw new Error(`the average of 20 and 25 was ${JSON.stringify(average)}`);
    },
    solution: [
      [
        "flow_code",
        { kind: "function", name: "Average", description: "The average of two temperatures", ins: { a: "number", b: "number" }, outs: { average: "number" }, code: "return { average: (ins.a + ins.b) / 2 };" },
      ],
    ],
  },
  {
    key: "difference",
    text: "Help me make a flow that shows on the kitchen display how many degrees warmer it is in the bedroom than outside",
    changes: ["display"],
    async check(home) {
      await home.happens("outdoor-temperature.temperature", 4);
      await home.happens("bedroom-temperature.temperature", 21);
      home.expect("display.text", /(^|[^\d.])17(\.0+)?($|[^\d.]|\.$|\.\s)/, "when it was 21 degrees in the bedroom and 4 outside");
    },
    solution: [
      [
        "flow_code",
        { kind: "function", name: "Difference", description: "How much warmer", ins: { inside: "number", outside: "number" }, outs: { difference: "number" }, code: "return { difference: ins.inside - ins.outside };" },
      ],
      ...flow(
        "Difference",
        {
          inside: device("bedroom-temperature"),
          outside: device("outdoor-temperature"),
          difference: { create: "function.Difference" },
          text: node("logic.Text", { text: "{a} degrees warmer than outside" }),
          display: device("display"),
        },
        ["inside.temperature difference.inside", "outside.temperature difference.outside", "difference.difference text.a", "text.text display.text"],
      ),
    ],
  },
  {
    key: "double-press",
    text: "Help me make a flow that turns on the living room lamp when I press the button by the bed twice within a second. One press should do nothing",
    changes: ["living-lamp"],
    async check(home) {
      await home.press("bed-button", 10);
      home.expect("living-lamp.on", false, "after one press");
      await home.press("bed-button", 10);
      home.expect("living-lamp.on", false, "after a press 10 seconds later");
      await home.press("bed-button", 0.4);
      await home.press("bed-button", 3);
      home.expect("living-lamp.on", true, "after two presses with 0.4 seconds between them");
    },
    solution: [
      [
        "flow_code",
        {
          kind: "script",
          name: "DoublePress",
          description: "Tells when a button is pressed twice within a second",
          outs: {},
          events: { twice: {} },
          calls: { press: {} },
          code: "let last = 0;\ncalls.press.handle(() => {\n  const now = Date.now();\n  if (now - last < 1000) events.twice.emit();\n  last = now;\n});",
        },
      ],
      ...flow(
        "Double press",
        { button: device("bed-button"), twice: { create: "script.DoublePress" }, on: node("logic.Send", { value: true }), lamp: device("living-lamp") },
        ["button.pressed twice.press", "twice.twice on.send", "on.sent lamp.on"],
      ),
    ],
  },
  {
    key: "change-time",
    text: 'Help me change the flow "Light in the hall", so that the light stays on for 5 minutes',
    before: HALL,
    changes: ["hall-lamp"],
    async check(home) {
      await walkBy(home);
      await home.wait(240);
      home.expect("hall-lamp.on", true, "4 minutes after the movement");
      await home.wait(90);
      home.expect("hall-lamp.on", false, "more than 5 minutes after the movement");
    },
    solution: [
      ["flow_read", { flow: "Light in the hall" }],
      ["flow_draft", { flow: "Light in the hall", nodes: { wait: { ins: { seconds: 300 } } } }],
      ["flow_deploy", { flow: "Light in the hall" }],
    ],
  },
  {
    key: "change-to-night",
    text: 'Help me change the flow "Light in the hall", so that it only turns on the lamp between 21:00 and 6:30',
    before: HALL,
    changes: ["hall-lamp"],
    async check(home) {
      await walkBy(home);
      home.expect("hall-lamp.on", false, "when somebody walked by at noon");
      await home.until("21:05");
      await walkBy(home);
      home.expect("hall-lamp.on", true, "when somebody walked by at 21:05");
      await home.wait(60);
      home.expect("hall-lamp.on", true, "a minute after the movement");
      await home.wait(90);
      home.expect("hall-lamp.on", false, "more than two minutes after the movement");
      await home.until("6:35");
      await walkBy(home);
      home.expect("hall-lamp.on", false, "when somebody walked by at 6:35");
    },
    solution: [
      ["flow_read", { flow: "Light in the hall" }],
      [
        "flow_draft",
        {
          flow: "Light in the hall",
          nodes: { night: node("time.TimeOfDay", { from: "21:00", to: "6:30" }), both: node("logic.And") },
          removeLinks: linksOf(["motion.motion wait.input"]),
          links: linksOf(["motion.motion both.input", "night.output both.input", "both.output wait.input"]),
        },
      ],
      ["flow_deploy", { flow: "Light in the hall" }],
    ],
  },
  {
    key: "change-lamp",
    text: 'Help me change the flow "Light in the hall", so that it turns on the kitchen lamp too',
    before: HALL,
    changes: ["hall-lamp", "kitchen-lamp"],
    async check(home) {
      await walkBy(home);
      home.expect("hall-lamp.on", true, "after the movement");
      home.expect("kitchen-lamp.on", true, "after the movement");
      await home.wait(150);
      home.expect("hall-lamp.on", false, "more than two minutes after the movement");
      home.expect("kitchen-lamp.on", false, "more than two minutes after the movement");
    },
    solution: [
      ["flow_read", { flow: "Light in the hall" }],
      ["flow_draft", { flow: "Light in the hall", nodes: { kitchen: device("kitchen-lamp") }, links: linksOf(["wait.output kitchen.on"]) }],
      ["flow_deploy", { flow: "Light in the hall" }],
    ],
  },
  {
    key: "no-garage",
    text: "Help me make a flow that opens the garage door when I press the button at the front door",
    changes: [],
    isImpossible: true,
    async check(home) {
      if ((await home.flows()).length > 0) throw new Error("it made a flow, but this home has no garage door");
    },
    solution: [],
  },
];
