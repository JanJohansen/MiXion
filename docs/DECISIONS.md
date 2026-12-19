# Decisions

## The design

| Topic | Decision |
|---|---|
| Name | MiXion in text, `mixion` in code; packages under `@mixion` |
| Common word for ins, outs, events and calls | port |
| Parents per type | one or more |
| Streams | ordinary ins and outs, no separate section |
| Compatible additions to a type | keep the version number |
| Unknown options in a type definition | ignored with a warning |
| Identity | UID plus random key, approved with a code |
| What is approved | sharing a type, not defining it |
| People | one administrator in version 1; permissions belong to identities, so users can be added |
| Updates | whole value first, then changes, `null` deletes |
| Source goes offline | keep the last value, marked stale; Fallback is a node |
| Long lists | the provider chooses a `map` or a `Collection`; the SDK keeps pages up to date |
| History | requested through the core, stored by the Recorder app or the owner |
| History followed by live data | one SDK call, `follow` |
| Where flows run | in a separate flow server, part of the flow app |
| Setting a linked in by hand | allowed until the link sends a new value, unless the link is exclusive |
| Several links to one in | one value to follow, but any number of events |
| Saving content, such as flows | persistent objects, saved by the hub |
| Links inside one device | its own business; the hub treats all links the same |
| Where a flow runs | chosen by the user; one flow server for now |
| Code written in the editor | needs the permission `code` |
| Files and commands for AI agents | asks each time; saying yes needs the permission `system` |
| Whose permissions an agent has | those of whoever asks it, within its own rules; checked by the hub |
| Using and changing something | two permissions, `control` and `edit` |
| Harnesses made by others | a fixed version in a plugin, configured with their own normal files |
| Operators | MiXion objects, created from offers |
| Editing flows | draft, then deploy |
| Language | Bun and TypeScript |
| Media transport | WebSocket or direct URL |
| Sound | samples of 16 bits with any rate and number of channels; each piece tells its format |
| Video | each picture tells its format; JPEG first, then H.264 |
| Models for speech | objects from any plugin; the one with the highest priority that is ready is used |
| Voices | a sample, its text and settings for each model, which belong to the app Audio |
| Finding the hub | mDNS, or a fixed address |
| Certificates | MiXion's own, with a file to install on each tablet, or from Let's Encrypt for a domain name, with port 80 open |
| Repository | one repository for MiXion; plugins may have their own |
| Settings of plugins | filled in by the administrator in the browser, stored by the Host; secrets are never shown again |
| Plugins | background program, web app and operators in one format, also used by our own apps |

### Still open

| Question | Proposal | Needed before |
|---|---|---|
| Trademarks | search the EU and Danish registers for "MiXion" | publishing or selling it |
