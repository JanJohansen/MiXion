# Energinet, Home Assistant and cameras

A part of the [design](../DESIGN.md), which tells where each section is.

### 14.4 Energinet

The connector `energinet` shares public data about electricity in Denmark from [Energi Data Service](https://www.energidataservice.dk). It needs no account and has no settings.

| Type | Objects | Outputs |
|---|---|---|
| `energinet.PriceArea@1` | `DK1`, west of the Great Belt, and `DK2`, east of it | `price` and `co2` now, and the known `prices` and `co2Forecast` per quarter of an hour |
| `energinet.PowerSystem@1` | `power-system` | power from the sun, from wind on land and at sea, and from power stations, `imported`, and `co2` |

- **The price** is the spot price in DKK per kWh, without tariffs, taxes and VAT. It changes every 15 minutes, by a clock in the connector, and prices for the next day come at about 13.
- **Energinet's rules are followed:** data is asked for as often as it is updated and not more, and the connector waits as long as it is told to if that is too often. Prices are asked for only when those of the next day are missing.
- **It answers for the history** (6.4) of `price`, `co2` and the power system, for at most 7 days. The first question covers the last 26 hours, and what has been read is kept, so a graph of a day asks for nothing. Energinet refuses to tell about the same data twice in a minute.
- **Old data does not look new.** If nothing newer arrives, values are marked stale, and a price that is not known is `null`.

### 14.5 Home Assistant

The connector `homeassistant` makes the devices in [Home Assistant](https://www.home-assistant.io) available as ordinary MiXion objects, and lets flows and apps control them.

**Settings:** the address, such as `http://192.168.1.10:8123`, and a long-lived access token, which is made in Home Assistant under the user's profile. The connector can do what that user can, so a user without administrator rights is enough. Three more settings include locks, alarms and cameras.

**Each entity is one object**, with the entity's id as its key, such as `plugin-homeassistant/light.kitchen`. It has the name from Home Assistant, the area of the entity, or else of its device, as the label `room`, and the name of its device as the label `device`. If one of these is changed in Home Assistant, the object follows at once and keeps its links.

| In Home Assistant | Type |
|---|---|
| lights that can be dimmed | `Lamp`, or `homeassistant.WhiteLamp`, `ColorLamp` or `WhiteAndColorLamp`, which extend it with `colorTemperature` and `color` |
| other lights, switches and input booleans | `Switchable` |
| sensors for temperature | `TemperatureSensor`, always in °C |
| other sensors with numbers | types for what is common, such as `homeassistant.HumiditySensor` and `homeassistant.PowerSensor`, with the unit in the type, and `homeassistant.NumberSensor` for the rest |
| sensors with text or a time | `homeassistant.TextSensor` and `homeassistant.TimeSensor` |
| binary sensors | `homeassistant.MotionSensor`, `homeassistant.ContactSensor` for doors and windows, and `homeassistant.BinarySensor` |
| buttons on the wall, remote controls and door bells, which are `event` entities | `homeassistant.ButtonSensor`, with the events `single`, `double` and `long` |
| other `event` entities | `homeassistant.EventSensor` |
| buttons and button helpers in Home Assistant itself | `homeassistant.Button`, with the event `pressed` and the call `press` |
| covers | `homeassistant.Cover`, or `homeassistant.PositionCover` if the position can be set |
| thermostats | `homeassistant.Thermostat`, which extends `TemperatureSensor` |
| locks and alarms, if chosen | `homeassistant.Lock` and `homeassistant.Alarm`. They only show the state |
| cameras, if chosen | `homeassistant.Camera`, with the output `video` |

- **Left out:** entities that are hidden, or that Home Assistant marks as configuration or diagnostics, and other kinds of entities.
- **Each press is one event,** whatever the maker of the button calls it. The event `happened` has the original name, for everything else that a button can tell. Presses from a time without a connection are not told later.
- **Matter buttons can also tell whether they are held down,** in the outputs `down` and `position`. Home Assistant has this in an entity of its own, "Current switch position", which must be enabled there. It is not an object itself.
- **Some remote controls have no entity** in Home Assistant, only triggers for its automations. They are not included.
- **What a sensor measures** is the label `kind`, such as `smoke` or `precipitation`, if it has no type of its own.
- **Nothing changes when the connector starts,** unless a link asks for something else. The inputs get the values that the devices have. If something is changed in Home Assistant or on the wall, the input follows, since it would otherwise show a request that no longer holds. This also happens if a device has not done what it was asked to after 10 seconds.
- **Brightness and colour that are set while a lamp is off** are used when MiXion turns it on.
- **A lamp that is off has the brightness 0** in its output, also in its history. The input keeps the brightness that it had, or that was set since.
- **A link sends only what is new.** Home Assistant gets a command when the wanted value differs from the actual one, and only the newest if several wait.
- **New and removed entities** are noticed while it runs. An object is removed when its entity has been gone for 10 minutes, so that links survive a restart of Home Assistant. If the id of an entity is changed, that is a new object.
- **Without a connection,** or if a device is unavailable, the values are stale and calls fail. The connector tries again by itself, but not if the token is refused, because Home Assistant can block addresses with many failed attempts.
- **It answers for the history of its entities** (6.4), with what Home Assistant has, which is 10 days if nothing else is set up there. A time when a device could not be reached is a gap. Events have no history.
- **Cameras give single JPEG pictures,** which are asked for one at a time, and only while somebody watches. There are at most 5 each second, and fewer if the camera needs longer. If one fails, the output `error` tells why, and it is tried again after 1 second, then 2, 4 and so on, up to 30. If Home Assistant refuses the token for a picture, it is not tried again until somebody else begins to watch, since it can block the address. Only the picture is shared, and not its address or the token.
- **A camera needs no approval of its own,** only the setting. `homeassistant.Camera@1` extends the standard type `VideoSource@1`, so the connector has permission to share both.
- `homeassistant.Connection@1` shows whether it works, and why not. It also counts the entities that are left out, by kind.

### 14.15 Cameras

The connector `cameras` gets video and audio straight from cameras on the network, with RTSP. The doorbell from Reolink was the first. Cameras can also be in Home Assistant (14.5), which gives single pictures but needs no password for each camera.

**Settings:** a list of cameras, as with model providers. Each has a name, an address such as `rtsp://192.168.1.20/h264Preview_01_sub`, a user and a password. Each camera is shared as `cameras.Camera@1`, with the outputs `video`, `audio` and `error`. The type extends the standard types `VideoSource@1` and `AudioSource@1`. It tells the format of the video in a description and not with `formats`, since a type cannot change that of an inherited port (4.3). Each frame also tells its own format.

- **Only while somebody watches or listens,** it is connected to the camera. Video and audio come over the same TCP connection, which also passes through Wi-Fi without lost packets.
- **H.264 only,** passed on as the camera sends it, so the hub and the connector do little work. A camera that sends H.265 has an `error` that tells to choose H.264 in its settings, or another stream. The small stream of a camera comes first. The large one is another address, and becomes a choice of quality when routes and formats can be asked for (10).
- **Audio becomes samples of 16 bits,** so that flows and audio models can use it. AAC is decoded with FAAD2, which has the licence GPL-2.0, and G.711 is also understood. Talking through a doorbell comes later.
- **The password is only sent to the camera,** with Digest if the camera asks for it, else Basic. Only the video and the audio are shared. If the camera refuses the password, it is not tried again until somebody else begins to watch, since cameras can lock the user after a few failed attempts. Other problems are tried again after 1 second, then 2, 4 and so on, up to 30.
- **Frames that miss a part are left out,** and the video goes on at the next picture that does not need the ones before.
- **Reolink:** RTSP must be turned on in its app, under the settings for the network. The small stream is `h264Preview_01_sub`, about 640 × 480, and the large one `h264Preview_01_main`.
- The time of a frame is when it came, so audio and pictures can be a little apart.
