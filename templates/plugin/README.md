# Example

A plugin for MiXion.

- `server/` is the background program. The Host starts it, and restarts it if it fails.
- `web/` is the web app, at `/apps/example/`. The Host builds it when something has changed.

Restart MiXion (`bun mixion start`) after a change.

What the plugin may do is under `mixion.permissions` in `package.json`. If you ask for more there,
approve it with `bun mixion plugin approve example`.
