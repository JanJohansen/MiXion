# Plugins and the Host

A part of the [design](../DESIGN.md), which tells where each section is.

## 14. Plugins and the Host

Connectors and apps are packaged as **plugins**. The Explorer, the flow app and the Recorder use the same format, so the format is tested by our own apps.

### 14.1 What a plugin contains

| Part | What it is | Where it runs |
|---|---|---|
| `server` | a background program, such as a connector | its own process, with its own UID and key |
| `web` | a web app | the browser, served by the Host |
| `nodeTypes` | node types for the flow editor | the flow server |
| `controls` | how its nodes look, if the standard is not enough (11.8) | the flow editor and the Explorer |

The name of the plugin's folder is its id. It is a part of the address of its web app, `/apps/example/`, and of the UID of its `server` part, `plugin-example`. All parts are optional. They are described in the plugin's `package.json`:

```json
{
  "name": "mixion-plugin-example",
  "version": "0.1.0",
  "description": "Lamps from Example Ltd.",
  "homepage": "https://example.com/mixion",
  "license": "MIT",
  "peerDependencies": { "@mixion/sdk": "^0.1.0" },
  "peerDependenciesMeta": { "@mixion/sdk": { "optional": true } },
  "mixion": {
    "api": 1,
    "title": "Example",
    "icon": "./icon.svg",
    "server": "./server/index.ts",
    "detect": "./server/detect.ts",
    "web": "./web/dist",
    "nodeTypes": "./node-types/index.ts",
    "controls": "./controls/index.ts",
    "permissions": { "share": ["example.*"], "read": ["Switchable"] },
    "settings": {
      "url": "string",
      "apiKey": { "type": "string", "secret": true }
    }
  }
}
```

Administration shows what each plugin is and offers: its description, author, licence, homepage and repository from the normal fields of `package.json`, and its icon, parts, types and permissions. The icon is a file in the plugin, or the name of one that MiXion has, such as `"icon": "flow-arrow"` (14.2). No other server is contacted for it, and it is only shown once the plugin has been approved. The Host tells all this in the output `about` of its object, for those who may read `mixion.Host`. The node types of a plugin are found by their names, so they must be named after the plugin's id, such as `time.Delay`.

### 14.2 The Host

The Host installs plugins, starts and restarts their background programs, and serves all web apps from one address, such as `/apps/flow/`. One command starts both the hub and the Host, but they are separate programs, so a faulty plugin cannot stop the hub.

- **The administrator approves plugins in the browser.** All plugins that are there are listed, with their parts and the permissions they ask for. An approved plugin starts at once, and its `server` part gets its key without a code. If a plugin has changed since the administrator saw it, the approval is refused, and a version that asks for more permissions must be approved again. `bun mixion plugin approve <name>` does the same at the terminal, for the next start.
- **Plugins can be turned off and on again,** and their programs can be restarted. If its node types have changed, the flow server restarts too.
- **`bun run dev` uses changes while MiXion runs,** and does as little as possible. It is the same as `bun mixion start --dev`:

  | What has changed | What happens |
  |---|---|
  | a web app, or what web apps share | it is built again, and open pages load it |
  | a plugin's program, or a package that only some plugins use | only those programs restart |
  | node types | the flow server restarts |
  | how nodes look (`controls`) | open pages load it |
  | `core`, the SDK, the hub or the Host | nothing, until an administrator presses "New version: restart". Almost everything uses them, so later changes wait too |

  It uses each new commit, and not each saved file. Somebody may be working in the same folder, and half-finished code must not control a house. With `--every-save`, it uses files as they are saved, for those who write a plugin. In both cases the files are read from the folder, so a program that restarts for another reason also gets what has been saved there.
- **This needs `admin`,** since a plugin can do everything that its user account on the machine can. The Host therefore has three objects: `host/host`, which tells what is there, `host/plugins`, with the standard type `Plugins@1`, and `host/network`, with `Network@1`, which lets other devices in (12.6). Only identities with `admin` can see and use the last two.
- Our own apps and node types need no approval, and cannot be turned off. The connectors in `connectors/` come with MiXion, but contact other systems, so they are approved in the same way as plugins and do nothing until then.
- **All web apps in one browser share the browser's key**, because they come from the same address. A browser is therefore approved once, not once per app. It also means that the web apps in a browser all have the same permissions. Among the clients it is called "Browser on" and the name of the system.
- **A separate process is not a sandbox.** A plugin's key limits what it can do in MiXion, but its code can still reach files and the network on the machine. Only install plugins you trust.

**Settings** are what the `server` part must know, such as an address and a token. The plugin lists them in its `package.json` with the normal value types, and the administrator fills them in where the plugin is approved.

- A setting without a default is needed. The program does not start until it has been filled in.
- The Host stores the settings in a file of its own, and gives them to the program as JSON in `MIXION_SETTINGS` when it starts. When they are changed, the program restarts.
- **Secrets**, marked with `"secret": true`, are text. They can be replaced or removed, but are never shown again, sent back to a browser or shared as ports. They are stored unencrypted, like the keys of the plugins, so whoever can read the data folder can read them.
- **A setting can have several entries with the same fields,** such as servers that each have a name, an address and a key. It is a `map` of a `struct`, where fields can have `"secret": true`. Each entry has an id that never changes, which is made from its `name` when it is added. A secret is kept until it is replaced or removed, or its entry is. If such a setting has no default, at least one entry is needed.
- If a new version of a plugin no longer accepts a value, the setting must be filled in again.

**Finding values for settings.** Nobody should have to type what a program can find by itself, such as the path of a file. A plugin can therefore have a `detect` file, which exports a function that gets the settings and returns what it has found:

```ts
export default async function detect(settings) {
  return { model: [{ value: "D:/models/qwen.gguf", label: "Qwen", detail: "20 GB" }] };
}
```

- **When it runs:** after the plugin has been approved, if a setting that it needs is empty. After that, it runs when an administrator asks for it with a button, and when the settings are changed after it has looked. It is never used before the approval, since it is code like the rest of the plugin.
- **It fills in only what is empty,** and only if there is one choice. Otherwise the administrator chooses from a list, and can still type something else. What somebody has typed or chosen is never changed.
- **Of several entries with the same fields, all are filled in,** since they do not exclude each other. Each choice is an entry, and those that are not there can be added with a button. This only happens the first time, so what somebody has removed does not come back.
- **A choice with a `warning`** is shown with it, and is never filled in by itself.
- **It runs in a process of its own** for at most 20 seconds, without a connection to the hub. The Host checks what it returns against the types of the settings, and shows at most 100 choices for each. Secrets can be used by it, but not found by it.
- The Host knows nothing about what is looked for. If `detect` fails, the administrator is told why, and can fill in the settings as usual.

**One page for all apps.** The address of the Host shows the icons of all web apps in a slim activity rail to the far left (with instant tooltips), and the chosen app beside them, in a frame. Voice, Administration and Settings are at the bottom of the rail, and a slim status bar below tells how the connection is, what waits for an administrator, and offers a quick theme toggle and **Command Palette (`Ctrl+K`)** to jump straight to any app, object, type, offer or admin page. On a narrow page, such as on a phone, the icons are at the bottom. A plugin needs nothing special for this. An app that has been opened stays open while others are shown, so nothing is lost. The address has the app and what it shows, such as `#/flow/plugin-flow/hall`, so it can be bookmarked. Each app can also be opened alone, at `/apps/flow/`. After an update, pages that are open load the new version by themselves. Other web sites cannot show the apps in a frame. See [look.md](look.md) (14.18) for the shared dark-first visual system, IDE density and UI primitives.

**MiXion can be installed as an app** (agreed on 2026-12-19), from the menu of the browser. It then has an icon of its own, and opens without the address bar, which suits a tablet. The page around the apps has a manifest for this, with its name, colours and icons, in `apps/home/web/public`.

- **It is the same browser.** In Chrome, the app and a tab share the key and the settings, so it need not be approved again, and only one of them has the microphone and the speaker for flows (14.11).
- **It needs the connection as before.** There is no service worker that keeps pages, since an old copy of MiXion without the hub could do nothing.
- **Its bars have the colours of the page.** Android takes the colour of the bar at the bottom from the manifest, which can have only one, also in its dark mode. So there is a light and a dark manifest, and the page offers the one that fits the look it has when it is installed. If the look is changed later, the bar follows when Chrome updates the app, or when it is installed again.
- **It belongs to one address.** If the address of the computer changes, it must be installed again.
- **Google is told about it** when Chrome on Android installs an app, since Google's server makes the package. Chrome sends the name, the icons, and the address of MiXion at home, but no cookies. A shortcut should not need this. The [source of Chromium](https://raw.githubusercontent.com/chromium/chromium/main/components/webapps/browser/android/webapk/webapk_proto_builder.cc) tells what is sent.

**Each app has a side bar of its own,** with what can be chosen in it. It comes from `packages/ui`, so that all look and work the same. It can be made wider, and hidden with Ctrl+B, with its own button, or by choosing the icon of the app that is already shown. The page around tells the app with the event `mixion-side` in its window. All apps have the same width, which the browser remembers. On a narrow page, the side bar slides in over the app. An app from a plugin can use it too, and one that does not works as before.

**Icons come from [Phosphor](https://phosphoricons.com),** with the licence MIT. The Host has all of them, at `/icons/timer.svg` and, filled, at `/icons/timer-fill.svg`, so no page asks the internet. An outline is for what is off, and a filled one for what is on. At `/icons/names.json` it has the names, with the words that each can be found by.

**Each kind of node has a colour:** devices, time, logic, AI, display, shared values and own code. It comes from the category that a type is offered with, and from what it extends, such as `Agent`. An object that nobody offers to make counts as a device here, and a category that only a plugin has counts as logic. It is the same in all apps. The colour is never alone, since the icon and the name say the same. A type without an icon is shown with one for its kind.

**Settings** are for one browser, and everybody has them: light, dark or as the machine has it, which app to begin with, and its microphone and speaker (14.11).

**Administration** is a part of this page, for those with `admin`: plugins, clients, how tablets and phones reach MiXion (12.6), and a button that restarts all of it, for example after an update. The hub, the Host and all programs then start again, and web apps that have changed are built.

The Host is a convenience. A connector can also be started by hand or on another machine, and is then approved like any other client.

### 14.3 Plugins in their own repositories

The main repository has a `plugins/` folder that Git ignores. Each plugin in it is a repository of its own:

```
bun mixion plugin add https://example.com/my-plugin.git
bun mixion plugin new my-plugin        (copies the template)
```

- `plugin add` downloads a fixed version, installs its dependencies and asks for approval.
- Each plugin has its own lockfile. It finds the SDK in the main repository, because Bun looks for packages in the folders above.
- **Plugins are not Bun workspaces.** This was tested with Bun 1.4.2: a workspace in an ignored folder changes the main lockfile, and installing with `--frozen-lockfile` then fails.
- **The SDK is an optional peer dependency** until it has been published. Otherwise Bun tries to download it and the installation fails. This was also tested.
