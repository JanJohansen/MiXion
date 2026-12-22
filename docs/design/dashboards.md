# Dashboards and scenes

A part of the [design](../DESIGN.md), which tells where each section is.

### 14.16 Dashboards

A dashboard is a page in MiXion with tiles that show and set objects. It is not made for one tablet: the same one works on a wall, on a computer and on a phone. The app Dashboards shows them, and has the editor.

**Each dashboard is an object** with the standard type `Dashboard@1`, which the hub saves. Its input `content` has the tiles and how they are placed, so everybody who has it open sees a change at once. Who may see and change it is decided by permissions, as for any other object: `content` needs `edit`, and what the tiles do needs `use` of the objects behind them. The app hides its button Edit from those who may not.

| Part of `content` | What it has |
|---|---|
| `look` | `grid` or `free` |
| `tiles` | by id: the kind of tile, its name and icon if they are not those of the object, the object that it shows, its settings, and the panel that it is in |
| `grid` | by id: column, row, width and height, in cells |
| `free` | by id: x, y, width and height, in pixels |

- **Both layouts are kept,** so changing between them loses nothing.
- **A tile uses objects directly,** with the permissions of the one who looks at the page. A dashboard never gives anybody more than they have. A tile with something that they may not see says so.

| Kind of tile | What it shows |
|---|---|
| `object` | an object: its controls (11.7), or its value. A lamp has its name, which turns it on and off, and a slider |
| `value` | one output, large, such as a temperature, or the picture of a camera |
| `scenes` | a button for each scene, with brightness and colour temperature (14.17) |
| `talk` | a button to talk with the agent that was chosen, and its latest answer (14.11) |
| `area` | what a plugin has made for its type (11.8) |
| `graph` | lines for any number of outputs, without a flow. They begin with what is known of earlier, as in the node Graph |
| `button`, `text` | what a flow decides, see below |
| `panel` | other tiles, which it shows and hides |

**The page is for the tiles.** The dashboards are tabs at the top, and there is no side bar. That is only there while a dashboard is being changed, or when there is none, with "New dashboard" and the groups with scenes.

**Only the dashboard.** A button at the top right hides the icons of the apps and the line at the bottom, such as on a tablet on a wall. A green dot then tells that there is a connection, and "No connection" is written if there is none. Each browser remembers the choice. The app asks the page around it for this with the event `mixion-alone`. That page shows everything again when another app is chosen, or when the app goes away, so nobody is left without the icons.

**How a tile looks** is in [look.md](look.md).

**On a narrow page,** the grid has fewer columns, and tiles keep their order from top to bottom. The last one in a row takes the room that is left. A free layout becomes a grid there, in the same order.

**A free layout begins as the grid looks** on the page where it is first chosen. On a page that is not as wide as where it was made, all of it is drawn smaller, so that nothing is outside. When a grid becomes free again, tiles keep the places that they had, and a new one that would cover them goes below all others.

**While a tile is dragged,** the page shows where it will land, and the others make room at once. It is only saved when it is put down. Everything can also be done with the keyboard: an arrow moves the tile, with Shift it changes the size, and Delete removes it. On a narrow page, tiles can be added and removed, but not moved.

**What a tile shows** is chosen from the type when the object is added: a button with its name for an input that is on or off, a slider for one with a range, buttons or a list for one with choices, a button for something that happens once, and otherwise its value. A value that was just set is shown for 3 seconds. If the object has not answered by then, the tile shows how it really is.

**A slider shows the output, and sets the input.** A lamp that is off tells the brightness 0, while its input still has what it will be when it is turned on (14.5). To move the slider of a lamp that is off turns it on, and to move it to 0 turns the lamp off.

**A panel holds other tiles,** such as one for each lamp. When it is closed, only its name is there. It opens and closes when somebody presses that, and the tiles below it move down while it is open.

- **Each browser remembers which are open,** so a tablet and a computer can differ. They are closed from the start. While a dashboard is being changed, all of them are open.
- **A tile is in a panel if its middle is put there,** by dragging or with the keyboard. It can also be chosen in the form of the tile.
- **The inside is always a grid,** also in a free layout, with as many columns as the panel is wide. The places of its tiles are counted from its corner, so they follow when it is moved.
- **What is saved is how the dashboard is when all panels are closed.** How high an open one is, and what it moves, is worked out by the page.
- **A panel cannot be in another.** If one is removed, its tiles are put on the page.
- **What is in a closed panel is not shown at all,** so a camera in it is not asked for pictures.

**A camera fills its tile,** so the edges of the picture are cut off if the tile has another shape. Pressing the picture shows all of it, and pressing again fills the tile. This is not saved.

**A camera is only asked for pictures while somebody can see its tile,** and not while the page is behind another one.

**What a flow decides.** A tile of the kind `button` or `text` is a port of the dashboard: a button is an event, and a text is an input that takes any value. The dashboard can then be put into a flow as a node, like any other object.

- **Each dashboard has a type of its own,** such as `dashboard.Office@1`, which extends `Dashboard@1`. Its name comes from the name that the dashboard had first, and does not change with it.
- **The server of the app makes the type** from the tiles, each time they change (7.4). A button that is added is a compatible addition. If one is removed or gets another label, the type gets a new version, and a link to what was removed shows a problem in the flow.
- **The tile has the name of its port** in `port`, such as `events.goodNight` or `ins.message`. It stays when the tile gets another name, so that no link is lost.
- **To press a button** is the call `press` with the name of the button, which anybody who may use the dashboard can make, also an agent.

**Dashboards that an agent makes.** Somebody writes "Help me make a dashboard for the kitchen" in Chat, and the agent makes it, or changes one that is there. An agent that may change objects (14.7) has two tools for this, if the one who asks may change dashboards:

| Tool | What it does |
|---|---|
| `dashboard_read` | lists the dashboards, or reads the tiles of one |
| `dashboard_change` | makes a dashboard, or adds, changes and removes tiles |

- **The agent says what, and our code decides how.** It gives the id of an object, and gets the tile that fits its type, in the first place with room. It can also choose one value, a graph, a button or a text for flows, and a place and a size in the grid.
- **A person is asked each time,** and sees which tiles are new, changed and removed. For a dashboard that exists, they can answer "always in this session".
- **Nothing more is needed than the rules it has.** It can only add objects that it may read, and change dashboards that it may change. A new dashboard needs the permission `create` of the one who asks, and a change needs `edit`. The hub checks both.
- **What somebody said yes to is what is saved.** If the dashboard has been changed since the agent read it, the agent must read it again.
- **A tile with an object that the agent may not see** stays, and the agent is told that it is there, but not what it is.
- **In a free layout,** an agent can add tiles below the others, but not move them. People place them.
- **It does not remove a dashboard,** choose between a grid and a free layout, make a panel, or move tiles in and out of one. It is told which panel a tile is in, and can change the tile there.

The object `Dashboards@1` of the app has the call `arrange`, which works out the tiles and their places, and changes nothing. It has the tag `system`, so agents only use it through the tools.

### 14.17 Scenes

A scene is a saved combination of settings for a group of objects, such as "Evening" in the kitchen. MiXion has its own, so they work for everything that has inputs, wherever it comes from. The server of the app Dashboards runs them.

**An object with the type `Scenes@1`** is a group, such as "Light in the kitchen". It knows its members, and what each of them does in each scene.

| Port | What it is for |
|---|---|
| call `choose` | use a scene, by its name. Both sliders then begin again |
| input `brightness` | for the whole group, in percent of what the scene says. 0 turns the lamps off |
| input `colorTemperature` | for all lamps that have it. Not set means as in the scene |
| call `save` | make a scene, or replace it, from how the members are now |
| call `forget` | remove a scene |
| call `adjusted` | tell that one member was changed by itself, so that the sliders go on from there. It sets nothing |
| input `showMembers` | whether the tile has a line for each member. Off from the start, and chosen in the editor for groups |
| output `scene` | the one that was chosen last, or empty |
| output `isChanged` | a slider has been moved, or a member changed in the tile, since |
| outputs `scenes`, `members` | the names of the scenes, and what belongs to the group |
| output `values` | a detail: what each scene says |

- **What a slider changes counts until a scene is chosen again.** `save` keeps it.
- **The sliders only change lamps that are on in the scene.** A blind in the same scene stays where it is.
- **The tile can have a line for each member,** with its name, which turns it on and off, and a slider for the brightness. What is not a lamp gets the control that it has in a tile of its own. The lines use the members directly, with the permissions of the one who looks at the page. If there is no room for all of it, the inside of the tile scrolls.
- **A member that is changed in its line keeps that.** A lamp follows the slider from its own level, and one that was turned off stays off, until a scene is chosen again. What is changed elsewhere, such as at the switch on the wall, is not noticed by the sliders.
- **Without a scene,** the sliders begin from how the lamps are when the first one is moved.
- **A member that is offline is left out,** and is not set when it is back. A lamp that returns in the night must not turn itself on.
- **Nothing is set after a restart.** The lamps may have been changed since.

**What belongs to a group is decided elsewhere,** by the object `ScenesMaker@1` with the calls `make` and `setMembers`. It has the tag `system`, so an agent cannot use it (14.7). Otherwise one that may choose a scene could put any object into the group, and control it that way.
