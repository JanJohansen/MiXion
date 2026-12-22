# The look and workbench UI

A part of the [design](../DESIGN.md), which tells where each section is.

**Visual reference:** [../mockups/workbench-v2.html](../mockups/workbench-v2.html) (single-file offline mockup covering the Host shell, Administration, Settings, and Object Explorer in dark and light mode), and [../mockups/dashboards.html](../mockups/dashboards.html) for dashboards.

## 14.18 Workbench design philosophy, tokens and shared UI

Agreed and implemented on 2026-12-20, superseding the first visual pass of step 11C across `packages/ui`, `apps/home`, `apps/explorer`, `apps/recorder`, `apps/audio`, and `apps/chat` (while keeping `apps/dashboard` touch density decoupled and the `apps/flow` node canvas unchanged).

### Philosophy and scope

- **Function before looks.** Every element serves scannability, live state visibility, or direct action. Avoid decorative gradients, heavy blur, or marketing-style whitespace.
- **Dark-first, VS Code-inspired workbench.** Deep graphite/obsidian surfaces (`#0c0e12` through `#1d222c`) create tonal depth without opaque boxy borders. Light mode remains fully supported with matching semantic tokens.
- **Hairline translucent borders.** Separate regions and rows with subtle alpha dividers (`rgb(255 255 255 / 0.07)` / `0.11` in dark; `rgb(15 23 42 / 0.08)` / `0.13` in light) rather than solid high-contrast outlines.
- **Color means state or category, never decoration.** Keep the 7 semantic node-kind colors (`device`, `time`, `logic`, `ai`, `display`, `shared`, `own`) and Phosphor outline/filled icons, tuned for consistent contrast on dark surfaces, plus compact port-direction badges (`IN`, `OUT`, `EVT`, `CALL`).
- **Zero external network requests.** Icons (Phosphor) and any bundled fonts remain served locally by the Host.

### Coherence across apps vs. Dashboards

- **All workbench apps share this look and IDE density:** `apps/home` (Host shell, Administration, Settings), `apps/explorer`, `apps/recorder`, `apps/audio`, `apps/chat`, the sidebar/chrome of `apps/flow`, and future plugin workbench apps all inherit `packages/ui/src/style.css`, `Workbench.vue`, and the shared UI primitives (`13px` base font, `24–27px` tree rows, `26–27px` controls, `44px` sticky stage headers, `1px` hairline splitters).
- **Dashboards (`apps/dashboard`) are decoupled on density:** Dashboards run on room tablets and phones, and have a look of their own, see below. They share the same dark/light palette tokens, semantic node-kind colors, and Phosphor icons so MiXion feels like one product, but keep their own touch-friendly tile spacing and the size of switches and buttons, scoped to `apps/dashboard`.
- **Flow editor canvas (`apps/flow`):** The node-graph canvas itself is out of scope for the initial upgrade; only its shared shell/sidebar tokens update automatically through `packages/ui`.

---

### Design tokens (`packages/ui/src/style.css`)

Keep legacy CSS variable names (`--back`, `--panel`, `--bar`, `--text`, `--dim`, `--line`, `--accent`, `--accent-back`, `--good`, `--warn`, `--bad`) mapped to the new tokens so third-party plugins and untouched apps continue working without regressions.

#### Surfaces, borders, text and status

| Token | Legacy alias | Dark | Light | Role |
|---|---|---|---|---|
| `--bg-chrome` | `--bar` | `#0c0e12` | `#e9edf3` | Activity rail & 24px status bar (must match PWA manifest `theme_color`) |
| `--bg-canvas` | `--back` | `#101318` | `#f5f7fa` | Main stage background (must match PWA manifest `background_color`) |
| `--bg-sidebar` | — | `#13171e` | `#eef1f6` | Resizable app sidebar & sticky stage header |
| `--bg-surface` | `--panel` | `#171b23` | `#ffffff` | Panels, tables, inspector sections |
| `--bg-elevated` | — | `#1d222c` | `#f1f4f9` | Secondary buttons, hover fills, code pills, popovers |
| `--bg-active` | — | `#252c38` | `#e4e9f2` | Active press, slider tracks |
| `--border-subtle` | `--line` | `rgba(255,255,255,0.07)` | `rgba(15,23,42,0.08)` | Hairline dividers, panel outlines |
| `--border-default` | — | `rgba(255,255,255,0.11)` | `rgba(15,23,42,0.13)` | Input & button borders |
| `--border-strong` | — | `rgba(255,255,255,0.18)` | `rgba(15,23,42,0.22)` | Hover borders, switch borders |
| `--text-primary` | `--text` | `#e6eaf2` | `#141923` | Primary copy & headings |
| `--text-secondary` | `--dim` | `#98a2b3` | `#525e72` | Secondary labels, descriptions |
| `--text-muted` | — | `#667085` | `#7c879b` | Monospace metadata, counts, timestamps |
| `--accent` | `--accent` | `#5890ff` | `#2563eb` | Focus rings, active indicators, links |
| `--accent-subtle` | `--accent-back` | `rgba(88,144,255,0.14)` | `rgba(37,99,235,0.10)` | Selected tree rows, link pills |
| `--good` | `--good` | `#3dd68c` | `#15803d` | Online / connected / active boolean |
| `--warn` | `--warn` | `#f5b942` | `#b45309` | Offline, stale, waiting approval |
| `--bad` | `--bad` | `#f26d6d` | `#c62828` | Errors, destructive actions |
| `--lit` | — | `#f5b942` | `#f7bf45` | A lamp that is on, on dashboards. Only for surfaces |
| `--on-lit` | — | `#221803` | `#2a1d02` | Text and icons on `--lit` |

#### Node kinds and port badges

| Token | Dark | Light |
|---|---|---|
| `--device` | `#f5b942` | `#b45309` |
| `--logic` | `#6ca0ff` | `#2563eb` |
| `--time` | `#b088ff` | `#7c3aed` |
| `--ai` | `#3ecfb8` | `#0f766e` |
| `--display` | `#f47ab3` | `#be185d` |
| `--shared` | `#4cd98b` | `#15803d` |
| `--own` | `#9aa7bc` | `#475569` |
| `--port-in` / `--port-out` | `#6ca0ff` / `#3dd68c` | `#2563eb` / `#15803d` |
| `--port-state` / `--port-stream` / `--port-event` / `--port-call` | `#5890ff` / `#3ecfb8` / `#f5b942` / `#c08cff` | `#2563eb` / `#0f766e` / `#b45309` / `#7e22ce` |

`--port-in` and `--port-out` are for the badges in the Explorer, which tell the direction of a port. The other four tell its kind, and are also the colours of ports and links in the flow editor (11.11).

#### PWA manifest color parity rule

`scripts/agentScripts/look.mjs` verifies that `manifest.webmanifest`, `manifest-dark.webmanifest`, `meta[name=theme-color]`, and `apps/home/web/colours.ts` **exactly match** the computed background colors of `nav[aria-label=Apps]` (`--bg-chrome`) and `document.documentElement` (`--bg-canvas`). Always update all four files together:

- `packages/ui/src/style.css`
- `apps/home/web/colours.ts`
- `apps/home/web/public/manifest.webmanifest`
- `apps/home/web/public/manifest-dark.webmanifest`

---

### Shared parts (`packages/ui`)

| Part | What it does |
|---|---|
| `style.css` | the tokens, and classes for all apps: `.code-pill`, `.chip` (with `.good`, `.warn`, `.bad` or `.accent`, and perhaps a `.dot`), `.port-badge` (with `.ins`, `.outs`, `.events` or `.calls`), `.segmented`, `.search-box`, and buttons with `.main`, `.quiet`, `.danger` or `.icon-only` |
| `Workbench.vue` | the side bar and what is beside it. With `:has-side="false"` there is no side bar, as in Settings |
| `GroupTitle.vue` | the title of a group, which opens and closes it |
| `ValueView.vue` | a value. A list or map of structs has one line for each, which opens |
| `CallPort.vue` | a call. With `collapsible` it is one line until it is opened |
| `HistoryButton.vue` | the history of a port. With `compact` it is an icon |

### The page around the apps (`apps/home`)

- **The icons of the apps** tell their names when the mouse is on them. On a low page, such as on a phone that lies down, they scroll instead, since an element that scrolls cuts off the names.
- **Ctrl+K opens the Command Palette,** which finds apps, objects, types, offers and pages in Administration. An app tells the page around it with the event `mixion-palette`.
- **Plugins are one line each,** which opens to show permissions, settings and contents. Those that wait for approval or for settings are open from the start. A button in the line does the same for the keyboard.
- **Settings** has no side bar, since there is only one page.

### The Explorer (`apps/explorer`)

- **Without a chosen object** it shows how much there is, what was looked at last in this browser, and what is offline.
- **Names in the list have one line,** and the whole name is shown when the mouse is on it.
- **An object with more than 4 ports** can show only its inputs, outputs, events or calls. An output lights up for a moment when its value changes.
- **Links** are a table, which the search field filters.

### Dashboards (`apps/dashboard`)

Agreed on 2026-12-20. A dashboard is read from across a room, and used with a finger.

- **What can be pressed is at least 44 pixels high,** and usually 48 or 56. While a dashboard is being changed, the buttons on each tile are 40.
- **The name of a lamp is its button.** The circle with its icon is filled when it is on, and the line below tells how it is, such as "60 %" or "Off". There is no switch beside it.
- **A slider is a bar,** which is filled up to its value. The one for the colour temperature goes from warm to cold.
- **A value fills its tile.** Its size follows the tile and how many signs it has, so a larger tile can be read from further away.
- **The button to talk fills its tile** until there is something to read, and is then beside it, or below on a narrow tile.
- **A value that may not be true any more** has "Stale" beside its name, since nobody can hold a mouse over it on a tablet.
- **A lamp that is on is yellow,** in the light look too. `--lit` is that colour and `--on-lit` is what is written on it, both in `style.css`. The others, such as the tile behind a lamp that is on, are mixed from `--lit`, so it can be changed in one place. It is only used for surfaces and never for text, since it cannot be read on white.
- **What is on and is not a device** has the colour of its kind.
- **What the tiles share** is in `web/style.css` of the app: `.touch` for a button with a surface, and `.plain` for one without.

---

### Test and accessibility contracts to preserve

Changes must keep these selectors and behaviors working for unit tests and Playwright scripts in `scripts/agentScripts/`:

- **`look.mjs`:**
  - `nav[aria-label="Apps"]` links with `aria-current="page"` and exact accessible names (`Flows`, `Explorer`, `Chat`, `Recorder`, `Audio`, `Administration`, `Settings`).
  - `manifest.webmanifest`, `manifest-dark.webmanifest`, and `meta[name="theme-color"]` matching `--bg-chrome` and `--bg-canvas` RGB values.
  - `role="separator"` named `"Width of the side bar"`, resizable by drag and arrow keys, width shared across apps.
  - Active rail icon click and `Ctrl+B` toggle the sidebar (in Host and inside iframes).
  - Settings theme selector exposes checkable radio inputs labeled `"Light"`, `"Dark"`, `"System"` (`getByLabel("Dark", { exact: true }).check()`).
  - Settings `"Begin with"` `<select>` labeled `"Begin with"`.
  - Narrow viewport (`390×780`): `nav[aria-label="Apps"]` docked at bottom (`y > 700`, full width); sidebar closed by default and opens via header button.
- **`icons.mjs`:** `TypeIcon.vue` keeps `.type-icon` and `.kind-*` classes; all `/icons/*.svg` requests return `200 OK`.
- **Explorer & Admin tests (`apps/explorer/test/logic.test.ts`, `apps/home/test/home.test.ts`, `streams.mjs`, `camera.mjs`, `profiles.mjs`):**
  - Hash routes (`#/object/...`, `#/type/...`, `#/offer/...`, `#/link`) stay unchanged.
  - Keep `:data-port`, `:data-ref`, `:data-client`, `:data-request`, and `:data-plugin` attributes.
