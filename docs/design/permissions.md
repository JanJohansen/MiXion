# Identity and permissions

A part of the [design](../DESIGN.md), which tells where each section is.

## 12. Identity and permissions

### 12.1 UID and key

- The **UID** says who a client claims to be. It can be a MAC address or another fixed number. Browsers cannot read their MAC address, so they generate a random UID and store it.
- The **key** proves it. It is a random secret that the hub gives to the client once, when it is approved.

UIDs are not secret. They are part of object ids, and other clients can see them.

A random key is used instead of a JWT because permissions are then looked up in the hub on each connection. They can be changed or withdrawn at once, while a JWT is valid until it expires. The hub stores only a hash of each key.

Browsers keep their key in localStorage. Other programs keep it in a file in `~/.mixion/keys`, or in the folder that `MIXION_KEYS` names. A program that the Host starts gets its key from there.

### 12.2 Approval

1. A client connects with an unknown UID and says which types it wants to share and use.
2. The hub shows it as waiting, with a short code that the client also displays or logs.
3. The administrator compares the code, chooses a profile for a browser (12.4) or adjusts the permissions, and approves.
4. The hub sends the key. The client stores it and uses it from then on.

A known UID with a missing or wrong key must be approved again. A reflashed lamp gets its links back this way, but nobody can take over its identity.

The first administrator is the browser that enters the setup code printed by the hub on its first start. If that browser is lost, `bun mixion start --setup` gives a new code.

The administrator sees and approves clients through an object of the hub, `hub/clients`, with the standard type `Clients@1`. Only identities with `admin` can see or use it, so `read: ["*"]` does not include it.

- A refused client is not listed again for an hour. It would otherwise ask again at once, each time it reconnects.
- The last client with `admin` can neither be removed nor lose that permission.
- When a client is removed, the links that it made stop working, because it no longer has the permissions they need. They stay listed and show why.

### 12.3 Types are free, sharing is approved

A type definition is only a description and needs no approval. But a type name is also a claim: without a check, anything on the network could share a `ChatService` and receive people's prompts, or share a fake `DoorLock`. Permissions are therefore given per client and type:

```json
{
  "uid": "esp32-a1b2c3",
  "name": "Kitchen controller",
  "share":   ["Lamp"],
  "read":    [],
  "use":     [],
  "create":  []
}
```

| Permission | Allows |
|---|---|
| `share` | share objects of a type, or offer it |
| `read` | discover objects, read values, events, streams and history |
| `use` | set inputs, make calls |
| `edit` | set the inputs and make the calls that change what an object is, see below |
| `create` | create objects from an offer |
| `act` | do the same with objects of a type as somebody who has asked for it, see below |
| `record` | answer history requests for the ports of others |
| `code` | see, change and import the code of functions and scripts (11.4), save those that an agent has written (11.10), and change the skills of AI agents (14.7) |
| `system` | let an AI agent change files and run commands on the machine (14.7) |
| `admin` | approve clients and plugins, change permissions; includes `code` and `system` |

- If a client later wants to share another type, that request waits for approval. Compatible additions to an approved type do not.
- Patterns such as `homeassistant.*` can be used for connectors with many types.
- A link needs `read` on the source and `use` on the target, also a link from a call output. Links are checked again when permissions change.
- Objects without `read` permission do not appear in discovery.
- `record` is a permission of its own because a client that has it could present false history. It also needs `read` for what it records.
- Permission for a type includes the types that extend it. If a type has several parents, **every** type in its lineage must be related to a permitted one. Otherwise, a client allowed to share `Lamp` could define a type extending both `Lamp` and `DoorLock`, and get in that way.
- **Sharing is stricter.** Anybody can define a type, so `share: ["acme.*"]` is not enough for an `acme.Thing` that extends `DoorLock`: each parent must be permitted as well. The exception is a parent that comes with a permitted standard type, since nobody can change those. Permission for `Lamp` therefore includes `Switchable`.
- Removing an object that was made from an offer needs `create`. Removing another offline object or a link needs `use`, for a link on its target. With `admin`, any offline object can be removed.
- The hub checks all values, arguments and message sizes. Owners can rely on what they receive matching the type.
- **Owners are told what a caller may do.** The hub cannot know what a call leads to. With each call, the owner therefore gets `may`: which of `record`, `code`, `system` and `admin` the caller has. A harness uses this to decide who may say yes to a command.

**To use and to edit are two things.** Somebody may press the buttons of a dashboard without being allowed to change its tiles. A type marks such an input or call with `edit: true`, and it then needs `edit` instead of `use`. Examples are the tiles of a dashboard, the nodes of a flow, the scenes and members of a group, the settings of an agent, and what the Recorder keeps. To start and stop a flow is use, and to deploy it is to edit.

- A type that extends another cannot take the mark away. To add or remove it on a port that exists is not a compatible change.
- A link to such an input or call needs `edit` too.
- A stored identity without `edit` has none. `bun mixion convert` (13.7) writes `edit` out for identities from before `edit` existed, with what they could use then.

**Acting for somebody.** An agent acts on behalf of whoever asks it. The hub checks this, so that it does not depend on the harness or the model:

1. When somebody calls an object of a client that has `act`, the hub adds a `pass` to the call. The pass represents the one who called.
2. The client sends the pass along when it sets, calls, creates or removes something. The hub then permits it only if the one who asked may do it, **and** `act` includes the type.
3. The pass ends with the answer to the call, unless the client says that it needs it for longer. It then ends when the client says so, or when its connection does.

- **The permissions are looked up each time.** If somebody loses one, it counts at once.
- **A client cannot act for somebody who has not asked it,** since it has no pass.
- **What a harness may do by itself** is still decided by `use`, which is only model providers for Pi. `act` is the limit for all of its agents: it can include lamps but not locks. Within that, each agent has rules of its own (14.7).
- **The owner sees who is behind it.** `by` is the one who asked, and `through` the client that acted. The log has both.
- **An object cannot pass it on.** An object that is called with a pass does not get one itself, unless its owner also has `act`.
- **To read** is not checked in this way. The harness asks the hub what the one who asked may see, with the op `may`, and leaves out the rest.
- **The permissions that an owner is told about,** such as `system`, are those that both the one who asked and the client have.

**Mandates.** A flow goes on when nobody asks any more, also after a restart, so it needs something that lasts. While somebody asks a client for something, the client can turn their pass into a mandate for one of its own objects, such as a flow. It can then do things for them in the name of that object.

- **Only whoever asks can give one,** and only to an object of the client that they ask. A new one replaces the one before.
- **The permissions are looked up each time,** as with a pass, and `act` of the client is the limit.
- **Links that are made with a mandate** belong to the one who gave it. When it is replaced, they belong to the new one, and are checked again. When it ends, they stop.
- **What is inside the object can always be used.** The nodes of a flow have the flow as their parent, and whoever deployed the flow needs no other permission to link them.
- **It ends** when the object is removed, or when an administrator ends it. The object then has no permissions, until somebody gives it a new mandate.

**An agent with permissions of its own.** An administrator can decide that an agent does not have the permissions of whoever asks it, but a set of its own, which can be smaller or larger. It is chosen from the same profiles as for people (12.4).

- **The harness tells the hub which agent it is,** together with the pass. The hub then uses the permissions of that agent. Somebody must still have asked, and `act` of the harness is still the limit. The harness is trusted to tell the truth about this, as it is trusted to follow the rules of the agent.
- **It is a part of who is behind an action:** `by` is still the one who asked, with the agent next to it.
- **It can never have `admin`, `share`, `record` or `act`.**
- **When this is ended,** the agent acts for whoever asks it again. What it did in the meantime, such as a flow that it deployed, has no permissions any more, so that ending it never gives something more than it had.

Administration shows all mandates and all agents with permissions of their own, and can end each of them.

### 12.4 Users

Version 1 has one person, the administrator. Several users come later, and these rules make sure nothing has to be rebuilt:

- **Permissions belong to an identity, not to a client.** In version 1 every identity is a client. A user becomes another kind of identity, with the same permissions.
- **Code never asks "is this the administrator?"** It asks whether the identity has a certain permission. Roles such as family and guest are then just named sets of permissions.
- **Every action carries the identity behind it.** An object can see who set an input or made a call, and the hub's log records it (13.5).
- **`hello` has room for a user** next to the client, because several people may share one tablet. How the permissions of the user and the client are combined is decided when users are added.
- **Links, flows and recording rules store who created them.**

**Profiles** are named sets of permissions. The administrator chooses one when a browser is approved, and can still change the details. Users get the same ones when they come.

| Profile | May |
|---|---|
| User | `read` and `use` everything, and so also ask agents. It may also `create` the two node types for speech, so that it can talk with them (14.11) |
| Developer | also `edit` and `create` everything, and `code` |
| Administrator | everything |

A profile only fills in the permissions. The hub does not store its name, and nothing asks for it.

### 12.5 Internet gateway

- The LAN hub connects out to a public hub, so no port has to be opened in the firewall.
- Nothing is passed on by default. An owner can request `scope: "public"`, but the administrator must also approve the object.
- Internet clients get `read` only, unless `use` is granted for a specific object.
- Only the relay route works from outside, since direct URLs point to the LAN.
