# Example

A plugin for MiXion.

- `server/` is the background program. The Host starts it, and restarts it if it fails.
- `node-types/` has node types for the flow editor. Their nodes run in the flow server.
- `controls/` is how the nodes look, if their ports and standard controls are not enough. It runs in the flow
  editor and the Explorer, and needs no build of its own.
- `web/` is the web app, at `/apps/example/`. The Host builds it when something has changed.

Restart MiXion (`bun mixion start`) after a change.

MiXion shows the plugin in Administration, under Plugins, with `description`, `author`, `homepage`, `repository` and
`license` from `package.json`, and `icon.svg`.

A type can have an icon in lists and flows, such as `icon: "timer"`. The names are those of
[Phosphor](https://phosphoricons.com). `icon` in `package.json` can be such a name too.

Remove the parts that you do not need, here and under `mixion` in `package.json`.

If the program must know something, such as an address, list it under `mixion` in `package.json`. The
administrator fills it in under Plugins, and the program starts when nothing is missing:

```json
"settings": {
  "url": { "type": "string", "label": "Address" },
  "token": { "type": "string", "secret": true },
  "every": { "type": "integer", "unit": "s", "min": 1, "default": 60 }
}
```

```ts
const settings = JSON.parse(process.env.MIXION_SETTINGS ?? "{}");
```

If the program can find such a value by itself, add `"detect": "./server/detect.ts"` beside `settings`. It runs
after the plugin has been approved, and the administrator chooses from what it finds. If there is only one
choice, and nothing has been filled in, it is used at once:

```ts
export default async function detect(settings) {
  return { url: [{ value: "http://192.168.1.10", label: "Living room", detail: "found on the network" }] };
}
```

What the plugin may do is under `mixion.permissions` in `package.json`. If you ask for more there,
approve it again there, or with `bun mixion plugin approve example`.
