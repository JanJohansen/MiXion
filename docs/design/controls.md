# Controls on nodes

A part of the [design](../DESIGN.md), which tells where each section is.

### 11.7 Controls on nodes

A flow can be tried and used in the editor, without opening the Inspector. A type marks the ports that a node should have a control for with `control: true` (4.1), and the editor chooses the control from the kind of port and its type:

| Port | Control |
|---|---|
| a call without arguments | a button |
| a call with one text | a field, where Enter makes the call |
| a call with other arguments | a field for each, and a button |
| an input | the same control as in the Explorer. It is set at once, and is not a change of the draft |
| an output | its value, with room for a long text. A time to come is a countdown |

- **A control only uses the ports of its object.** What somebody presses can also be done by a link, a program or another browser, and everybody sees the same. The flow goes on with it when the page is closed, so nothing that a flow depends on is kept in the page.
- **Every type can do this,** also those from plugins, without any code for the browser.
- **They work when the flow runs.** What is only in the draft has no object yet.

Some node types are made for it:

| Node type | On the node |
|---|---|
| Text box | a field. What is written becomes its output `text`, and is sent as the event `entered` |
| Start, Send, Text | a button that sends the event now |
| Show | the value that it passes on, also a long text |
| Log | the latest values |
| Timer | the time that is left, and buttons to start and stop it |

### 11.8 How a plugin shows its own nodes

Standard controls are enough for most nodes. A graph, a dial or a picture needs code in the page. A plugin has it in its part `controls` (14.1), which exports what it has made for each of its types:

```ts
export default defineControls({
  "acme.Dial@1": {
    body: {
      height: 120,
      show({ area, node }) {
        node.watch("outs.level", (level) => (area.textContent = `${level} %`));
      },
    },
  },
});
```

- **`body` is an area below the ports and the standard controls.** The plugin gets an empty element, and can fill it with any library, or none. Standard controls stay, so a port that the area has a control for is not marked with `control`.
- **The size is known before anything is drawn,** since the editor places nodes and links by it. `height` and `width` are the least that it needs, and people can make a node larger (11.2).
- **`node` has only the ports of its own object:** `watch` for inputs and outputs, `on` for events, `set` for inputs, `call`, and `listen` for streams. Watching and listening end when the area goes away.
- **A stream runs while somebody listens,** so a control should only do so while it can be seen. `showVideo` draws the pictures of a `video` stream in an element, and `Speaker` plays the frames of an `audio` stream. As in 11.7, nothing that a flow depends on is kept in the page.
- **The ports come from the type, and never from the page.** Links and flows also work when no browser is open.
- **The same code is used in the Explorer,** where the area is wider, and later on dashboards.
- **A mistake is shown in the area.** The rest of the node and the editor go on. Code that never ends can still stop the page.
- **It is not in a sandbox.** It runs in the page once the plugin has been approved, and can do what the browser may do. Administration says so before the approval.
- The Host makes it into one file with everything that it uses, so a plugin needs no build. An editor that is open uses a new version within 10 seconds.

The node **Graph** is made in this way, with D3. It draws what is linked to three inputs:

- **`numbers` gives one line for each link,** such as from five sensors. The line is called what the object is called, or the port if all lines are from one object. With several lines, their names, colours and latest values are above them.
- **`points`** is a list with the time of each value, such as from Collect, and is drawn as a line too.
- **`values`** is a list without times, and is drawn if there is nothing else.

**The lines of `numbers` begin with what happened earlier.** The node asks for the history (6.4) of what is linked to it, for the last 24 hours or what is chosen in `hours`. The Recorder answers if it records the port, and otherwise the owner, such as Home Assistant or Energinet. If nobody knows, the line begins now.

- The history is read when somebody looks at the graph for the first time. If it cannot be read, it is tried again for a few minutes, since the Recorder may start later than the flow.
- A value is true until the next one, so a line goes on until now. There is a hole where nobody knows what the value was.
- The lines are in the output `lines`, which pages draw. It has at most 600 points for each line. Where there are more values, the lowest and the highest of each short period are kept. It is only worked out while somebody receives it, and at most once each second.
- A line keeps its colour when others are added or removed. There are eight colours, and lines after that are grey.
- All lines have the same axis. Values with different units, such as °C and W, should have a graph each.

The node **Video player** (`video.VideoPlayer@1`) shows the `video` that is linked to it, with the time of the picture. It receives only while its input `on` is true and the node can be seen in a page, so a camera rests otherwise. A flow can turn it on, such as when somebody rings at the door.

**Video player also plays the `audio` that is linked to it,** in the page that shows it, so it does not take the speaker that a voice uses. The audio is off in each page until somebody presses "Audio off" on the node, since browsers allow none before that, and several pages can show the same node. It comes only while the picture does. If it falls more than half a second behind, some of it is left out.

Later, a plugin may change more of a node than the `body`, with a template for the whole node. The editor will still draw the ends of links.
