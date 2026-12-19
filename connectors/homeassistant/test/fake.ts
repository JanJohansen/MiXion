// A small Home Assistant, with the messages that 2026.11 sends. It also runs by itself, to look at
// the connector without a real one: bun connectors/homeassistant/test/fake.ts [port] [more]

import type { ServerWebSocket } from "bun";
import { PICTURES } from "./pictures";

export interface FakeState {
  state: string;
  attributes: Record<string, any>;
}
export interface Call {
  domain: string;
  service: string;
  entity: string;
  data: Record<string, any>;
}
type Message = Record<string, any>;
interface Client {
  isKnown: boolean;
  isLost?: boolean;
  entities?: number;
  events: Map<string, number>;
}

export const TOKEN = "a-token-for-tests";

const light = (name: string, modes: string[], attributes = {}) => ({
  state: "off",
  attributes: { friendly_name: name, supported_color_modes: modes, supported_features: 8, color_mode: null, ...attributes },
});
const sensor = (name: string, state: string, attributes = {}) => ({ state, attributes: { friendly_name: name, ...attributes } });

const HOME: Record<string, FakeState> = {
  "light.kitchen": light("Kitchen ceiling", ["color_temp", "xy"], {
    min_color_temp_kelvin: 2202,
    max_color_temp_kelvin: 6535,
  }),
  "light.hall": light("Hall", ["brightness"]),
  "light.cellar": light("Cellar", ["onoff"]),
  "switch.pump": sensor("Pump", "on", { device_class: "outlet" }),
  "switch.pump_led": sensor("Pump LED", "on"),
  "sensor.outside": sensor("Outside", "50", { device_class: "temperature", unit_of_measurement: "°F", state_class: "measurement" }),
  "sensor.washer": sensor("Washer power", "1.2345", { device_class: "power", unit_of_measurement: "kW" }),
  "sensor.rain": sensor("Rain", "3.5", { device_class: "precipitation", unit_of_measurement: "mm" }),
  "sensor.washer_program": sensor("Washer program", "Cotton", { device_class: "enum", options: ["Cotton", "Wool"] }),
  "sensor.sunrise": sensor("Sunrise", "2026-12-14T07:31:00+00:00", { device_class: "timestamp" }),
  "sensor.washer_signal": sensor("Washer signal", "-60", { device_class: "signal_strength", unit_of_measurement: "dBm" }),
  "binary_sensor.hall": sensor("Hall motion", "off", { device_class: "motion" }),
  "binary_sensor.door": sensor("Front door", "off", { device_class: "door" }),
  "binary_sensor.smoke": sensor("Smoke", "off", { device_class: "smoke" }),
  "cover.blind": sensor("Blind", "open", { current_position: 100, supported_features: 15 }),
  "cover.gate": sensor("Gate", "closed", { supported_features: 3 }),
  "climate.living": sensor("Living room", "heat", {
    current_temperature: 20.5,
    temperature: 21,
    hvac_action: "heating",
    hvac_modes: ["off", "heat"],
  }),
  "event.remote": sensor("Remote", "2026-12-13T10:00:00.000+00:00", {
    device_class: "button",
    event_types: ["initial_press", "repeat", "short_release", "long_press", "long_release"],
    event_type: "short_release",
  }),
  "event.desk_1": sensor("BILRESA dual button Button (1)", "unknown", {
    device_class: "button",
    event_types: ["multi_press_1", "multi_press_2", "long_press", "long_release"],
  }),
  "event.desk_2": sensor("BILRESA dual button Button (2)", "unknown", {
    device_class: "button",
    event_types: ["multi_press_1", "multi_press_2", "long_press", "long_release"],
  }),
  "sensor.desk_position_1": sensor("BILRESA dual button Current switch position (1)", "0", { state_class: "measurement" }),
  "input_button.party": sensor("Party", "unknown"),
  "button.restart_router": sensor("Restart router", "2026-12-13T10:00:00.000+00:00"),
  "lock.door": sensor("Front door lock", "locked"),
  "alarm_control_panel.home": sensor("Alarm", "disarmed"),
  "sun.sun": sensor("Sun", "above_horizon"),
};

export class FakeHome {
  readonly states = new Map(Object.entries(structuredClone(HOME)));
  readonly calls: Call[] = [];
  readonly areas = [
    { area_id: "kitchen", name: "Kitchen" },
    { area_id: "hall", name: "Hall" },
  ];
  readonly devices: Message[] = [
    { id: "d1", area_id: "kitchen", parent_device_id: null },
    { id: "d2", area_id: null, parent_device_id: "d1" },
    { id: "d3", area_id: null, parent_device_id: null, name: "BILRESA dual button", name_by_user: null },
  ];
  entities: Message[] = [
    { ei: "light.kitchen", pl: "hue", di: "d1" },
    { ei: "light.hall", pl: "hue", di: "d1", ai: "hall" },
    { ei: "switch.pump", pl: "zha", di: "d2" },
    { ei: "switch.pump_led", pl: "zha", di: "d2", ec: 0 },
    { ei: "sensor.washer", pl: "miele", di: "d1" },
    { ei: "sensor.washer_signal", pl: "miele", di: "d1", ec: 1 },
    { ei: "sensor.rain", pl: "miele", hb: true },
    { ei: "event.desk_1", pl: "matter", di: "d3", tk: "button" },
    { ei: "event.desk_2", pl: "matter", di: "d3", tk: "button" },
    { ei: "sensor.desk_position_1", pl: "matter", di: "d3", tk: "switch_current_position", ec: 1 },
    { ei: "button.restart_router", pl: "unifi", ec: 0 },
  ];
  token = TOKEN;
  /** How many have tried to connect. */
  attempts = 0;
  /** What an entity was earlier, oldest first. */
  readonly past = new Map<string, { time: number; state: string; attributes?: Record<string, any> }[]>();
  historyAsked = 0;
  /** Services answer, but nothing happens, as for a lamp without power. */
  isDeaf = false;
  /** What a service takes before it answers. */
  delayMs = 0;
  /** Nothing is heard. As in a network, what a connection has lost does not come later, so it stays silent. */
  isSilent = false;
  /** How many messages it was silent about. */
  ignored = 0;
  /** How a camera answers, if not with a picture, and how often it was asked. */
  pictureStatus = 200;
  pictures = 0;
  /** What a camera takes for a picture. */
  pictureMs = 0;
  readonly #server;
  readonly #clients = new Set<ServerWebSocket<Client>>();

  constructor(port = 0) {
    const home = this;
    this.#server = Bun.serve<Client, never>({
      port,
      hostname: "127.0.0.1",
      fetch: async (request, server) => {
        if (new URL(request.url).pathname.startsWith("/api/camera_proxy/")) return home.#picture(request);
        if (new URL(request.url).pathname === "/pictures") return new Response(String(home.pictures));
        const data = { isKnown: false, events: new Map() };
        if (new URL(request.url).pathname === "/api/websocket" && server.upgrade(request, { data })) return;
        return new Response("Not found", { status: 404 });
      },
      websocket: {
        open: (client) => {
          home.attempts++;
          client.send(JSON.stringify({ type: "auth_required", ha_version: "2026.11.0" }));
        },
        message: (client, text) => void home.#receive(client, JSON.parse(String(text))),
        close: (client) => void home.#clients.delete(client),
      },
    });
  }

  get url(): string {
    return `http://127.0.0.1:${this.#server.port}`;
  }

  async #picture(request: Request): Promise<Response> {
    const entity = new URL(request.url).pathname.split("/").at(-1)!;
    const isKnown = request.headers.get("Authorization") === `Bearer ${this.token}`;
    this.pictures++;
    if (this.pictureMs) await Bun.sleep(this.pictureMs);
    const status = isKnown ? (this.states.has(entity) ? this.pictureStatus : 404) : 401;
    const body = this.pictures % 2 === 0 ? PICTURES.red : PICTURES.blue;
    return status === 200 ? new Response(body, { headers: { "Content-Type": "image/jpeg" } }) : new Response("", { status });
  }

  /** Like somebody who uses a switch on the wall, or a sensor. */
  set(entity: string, state: string, attributes: Record<string, any> = {}): void {
    const before = this.states.get(entity);
    if (!before) {
      this.states.set(entity, { state, attributes });
      return this.#tell({ a: { [entity]: { s: state, a: attributes, c: "x", lc: 1 } } });
    }
    const now = { state, attributes: { ...before.attributes, ...attributes } };
    this.states.set(entity, now);
    const added: Message = { lc: 2, c: "y" };
    if (state !== before.state) added.s = state;
    if (Object.keys(attributes).length > 0) added.a = attributes;
    this.#tell({ c: { [entity]: { "+": added } } });
  }

  /** Like somebody who presses a button that is connected to Home Assistant. */
  press(entity: string, event_type: string, more: Record<string, any> = {}, time = Date.now()): void {
    this.set(entity, new Date(time).toISOString(), { event_type, ...more });
  }

  forget(entity: string, attribute: string): void {
    delete this.states.get(entity)!.attributes[attribute];
    this.#tell({ c: { [entity]: { "+": { lu: 3 }, "-": { a: [attribute] } } } });
  }

  remove(entity: string): void {
    this.states.delete(entity);
    this.#tell({ r: [entity] });
  }

  registryChanged(): void {
    for (const client of this.#clients) {
      const id = client.data.events.get("entity_registry_updated");
      if (id) client.send(JSON.stringify({ id, type: "event", event: { event_type: "entity_registry_updated", data: {} } }));
    }
  }

  /** As in the settings of a device in Home Assistant. */
  renameDevice(id: string, name: string): void {
    const device = this.devices.find((other) => other.id === id)!;
    const before = device.name_by_user ?? device.name;
    device.name_by_user = name;
    for (const { ei, di } of this.entities) {
      const state = this.states.get(ei);
      if (di !== id || !state) continue;
      this.set(ei, state.state, { friendly_name: state.attributes.friendly_name.replace(before, name) });
    }
    this.registryChanged();
  }

  disconnect(): void {
    for (const client of this.#clients) client.close();
  }

  stop(): void {
    this.#server.stop(true);
  }

  #tell(event: Message): void {
    for (const client of this.#clients) {
      const id = client.data.entities;
      if (id) client.send(JSON.stringify({ id, type: "event", event }));
    }
  }

  async #receive(client: ServerWebSocket<Client>, message: Message): Promise<void> {
    if (!client.data.isKnown) {
      if (message.type !== "auth" || message.access_token !== this.token) {
        client.send(JSON.stringify({ type: "auth_invalid", message: "Invalid access token or password" }));
        return client.close();
      }
      client.data.isKnown = true;
      this.#clients.add(client);
      client.send(JSON.stringify({ type: "auth_ok", ha_version: "2026.11.0" }));
      return;
    }
    client.data.isLost ||= this.isSilent;
    if (client.data.isLost) return void this.ignored++;
    const { id, type } = message;
    const result = (value: unknown = null) =>
      client.send(JSON.stringify({ id, type: "result", success: true, result: value }));
    const refuse = (code: string, text: string) =>
      client.send(JSON.stringify({ id, type: "result", success: false, error: { code, message: text } }));
    switch (type) {
      case "ping":
        client.send(JSON.stringify({ id, type: "pong" }));
        return;
      case "get_config":
        return void result({ unit_system: { temperature: "°C" }, state: "RUNNING" });
      case "config/entity_registry/list_for_display":
        return void result({ entity_categories: { "0": "config", "1": "diagnostic" }, entities: this.entities });
      case "config/entity_registry/get_entries": {
        const keys: Record<string, string> = {
          "event.desk_1": "A1B2-0000000000000007-1-GenericSwitch-59-1",
          "event.desk_2": "A1B2-0000000000000007-2-GenericSwitch-59-1",
          "sensor.desk_position_1": "A1B2-0000000000000007-1-SwitchCurrentPosition-59-1",
        };
        const entries = message.entity_ids.map((entity: string) => [entity, keys[entity] ? { unique_id: keys[entity] } : null]);
        return void result(Object.fromEntries(entries));
      }
      case "config/device_registry/list":
        return void result(this.devices);
      case "config/area_registry/list":
        return void result(this.areas);
      case "history/history_during_period": {
        this.historyAsked++;
        const [from, to] = [Date.parse(message.start_time), Date.parse(message.end_time)];
        const of = (entity: string) => {
          const all = this.past.get(entity) ?? [];
          const before = all.findLast(({ time }) => time <= from);
          return [...(before ? [{ ...before, time: from }] : []), ...all.filter(({ time }) => time > from && time < to)];
        };
        const write = (entity: string) =>
          of(entity).map(({ time, state, attributes = this.states.get(entity)!.attributes }) => ({
            ...{ s: state, a: message.no_attributes ? {} : attributes, lu: time / 1000 + 0.0001 },
          }));
        const found = message.entity_ids.map((entity: string) => [entity, write(entity)]).filter(([, all]: any) => all.length > 0);
        return void result(Object.fromEntries(found));
      }
      case "subscribe_events":
        client.data.events.set(message.event_type, id);
        return void result();
      case "subscribe_entities": {
        client.data.entities = id;
        result();
        const all = [...this.states].map(([entity, { state, attributes }]) => [entity, { s: state, a: attributes, c: "x", lc: 1 }]);
        client.send(JSON.stringify({ id, type: "event", event: { a: Object.fromEntries(all) } }));
        return;
      }
      case "call_service": {
        const { domain, service, service_data: data = {}, target } = message;
        const entity = target.entity_id as string;
        this.calls.push({ domain, service, entity, data });
        if (this.delayMs) await Bun.sleep(this.delayMs);
        const problem = this.isDeaf ? null : this.#serve(service, entity, data);
        return void (problem ? refuse("home_assistant_error", problem) : result({ context: {} }));
      }
      default:
        refuse("unknown_command", "Unknown command.");
    }
  }

  /** Returns why it cannot be done. */
  #serve(service: string, entity: string, data: Message): string | null {
    const now = this.states.get(entity)!;
    if (entity.startsWith("light.") && service === "turn_on") {
      if (data.rgb_color && data.color_temp_kelvin) return "two or more values in the same group of exclusion";
      const { color_mode, brightness } = now.attributes;
      const attributes: Message = { color_mode: color_mode ?? now.attributes.supported_color_modes[0] };
      if (!now.attributes.supported_color_modes.includes("onoff")) attributes.brightness = data.brightness ?? brightness ?? 255;
      if (data.rgb_color) Object.assign(attributes, { color_mode: "xy", rgb_color: data.rgb_color, color_temp_kelvin: null });
      if (data.color_temp_kelvin) {
        Object.assign(attributes, {
          color_mode: "color_temp",
          color_temp_kelvin: data.color_temp_kelvin,
          rgb_color: [255, 200, 120],
        });
      }
      this.set(entity, "on", attributes);
    } else if (entity.startsWith("light.") && service === "turn_off") {
      const unknown = { brightness: null, color_mode: null, rgb_color: null, color_temp_kelvin: null };
      this.set(entity, "off", unknown);
    } else if (service === "turn_on" || service === "turn_off") {
      this.set(entity, service.slice(5));
    } else if (service === "set_cover_position") {
      this.set(entity, data.position > 0 ? "open" : "closed", { current_position: data.position });
    } else if (service === "open_cover" || service === "close_cover") {
      this.set(entity, service === "open_cover" ? "open" : "closed");
    } else if (service === "press") {
      this.set(entity, new Date().toISOString());
    } else if (service === "set_hvac_mode") {
      this.set(entity, data.hvac_mode);
    } else if (service === "set_temperature") {
      if (data.temperature > 30) return "Provided temperature 35.0 is not valid. Accepted range is 5 to 30";
      this.set(entity, now.state, { temperature: data.temperature });
    } else {
      return `Entity ${entity} does not support this service.`;
    }
    return null;
  }
}

if (import.meta.main) {
  const home = new FakeHome(Number(process.argv[2] ?? 8123));
  console.log(`A pretended Home Assistant at ${home.url}. The token is ${TOKEN}`);
  for (let index = 0; index < Number(process.argv[3] ?? 0); index++) {
    const attributes = { friendly_name: `Sensor ${index}`, device_class: "temperature", unit_of_measurement: "°C" };
    home.set(`sensor.more_${index}`, String(index % 40), attributes);
  }
  // The last day of some sensors, for a graph.
  const temperatures = { outside: 46, living: 69, freezer: 1 };
  for (const [index, [name, degrees]] of Object.entries(temperatures).entries()) {
    const id = name === "outside" ? "sensor.outside" : `sensor.${name}_temperature`;
    const words = { friendly_name: name[0]!.toUpperCase() + name.slice(1), device_class: "temperature", unit_of_measurement: "°F" };
    const at = (quarter: number) => String(Math.round((degrees + (9 - 3 * index) * Math.sin(quarter / 15)) * 10) / 10);
    const start = Date.now() - 96 * 900_000;
    const quarters = Array.from({ length: 96 }, (_, quarter) => ({ time: start + quarter * 900_000, state: at(quarter) }));
    if (name === "freezer") for (const quarter of quarters.slice(40, 52)) quarter.state = "unavailable";
    home.past.set(id, quarters);
    home.set(id, at(95), words);
  }
  // Somebody rings every 20 seconds.
  home.set("camera.doorbell_fluent", "idle", { friendly_name: "Doorbell fluent" });
  home.set("binary_sensor.doorbell_visitor", "off", { friendly_name: "Doorbell visitor" });
  setInterval(() => {
    home.set("binary_sensor.doorbell_visitor", "on");
    setTimeout(() => home.set("binary_sensor.doorbell_visitor", "off"), 2000);
  }, 20_000);
  setInterval(() => home.press("event.remote", "short_release"), 7000);
  let degrees = 50;
  setInterval(() => home.set("sensor.outside", String(46 + (++degrees % 8))), 5000);
}
