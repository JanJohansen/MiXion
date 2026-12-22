# Streams

A part of the [design](../DESIGN.md), which tells where each section is.

## 10. Streams

**All streams are linked through the hub, but the data can take different routes:**

| Route | Data goes | Used for |
|---|---|---|
| **Relay** | source → hub → consumers | live microphones, cameras, AI tokens |
| **Direct** | the consumer fetches it from the source's URL | films, Plex, files |
| **Local** | inside one page or process | nodes that live together |

A film and a camera both have a `video` output, and a link looks the same for both. When a stream opens:

1. The consumer says which routes and formats it can use.
2. The source picks one and answers with a channel (relay) or a URL (direct).
3. If they have nothing in common, the link shows `no_common_format`. The hub does not convert media. A converter would be a node of its own.

With the direct route, the consumer can pause, seek and buffer. URLs must be temporary, because the hub's permissions no longer apply once a URL has been handed out. For a consumer in a browser, the URL must also be HTTPS.

**Only on demand:** the hub tells the owner when the first consumer appears and when the last one leaves, so a microphone or encoder runs only in between. However many consumers there are, the owner sends each relayed stream once per requested quality. A link alone is not a consumer: the source runs when the program with the linked input receives it.

**Nothing is kept.** The hub sends each frame on when it comes, and forgets it. Whoever comes later gets only what follows. What somebody must be able to see afterwards is therefore also a value or an event, such as the messages of a session. The Recorder can keep `records`. It is a consumer, so it keeps their source running.

**Too slow:** the hub sends nothing more to a client while more than 8 MB waits for it.
- Of `audio` and `video`, frames are also left out when the oldest one has waited for longer than `maxLatencyMs`, which is 500 ms if nothing else is asked for. Video goes on with a frame that has `start`.
- `text`, `records` and `bytes` would be wrong with a hole, so the stream ends for this client with `too_slow`. Its other streams, and its control connection, are not affected.

**Start and end:** a frame can tell that something begins or is complete, such as an answer or a sentence. The stream itself goes on.

Today only the relay route exists. Routes, formats and quality are not asked for yet. Audio has one format (13.3), which the source chooses the rate and the channels of, and whoever receives it converts it. Video is JPEG pictures or H.264. The direct route comes with step 11 of the plan. `follow`, which joins history and new entries, does not work for streams yet.

**Measured** with `bun scripts/load-test.ts` on one machine: 300 clients, 30 streams with 200 views, and 100 recorded ports. No frames were lost. At 0.4 Mbps per view, 99% of the frames arrived within 2 ms and the hub used 17% of one processor core. At 8 Mbps, it was 3 ms and 29%. The hub used about 70 MB of memory. A real network was not a part of this.

**Objects with a selection:** if a Plex object had one `title` in, two viewers would change the film for each other. Plex therefore *offers* a player type, and each viewer or flow creates its own.
