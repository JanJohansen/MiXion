// The entities of Home Assistant and where they are, kept up to date.

export interface EntityState {
  state: string;
  attributes: Record<string, any>;
}

/** What `subscribe_entities` sends: what is new, what has changed, and what is gone. */
interface EntityEvent {
  a?: Record<string, { s: string; a?: Record<string, unknown> }>;
  c?: Record<string, { "+"?: { s?: string; a?: Record<string, unknown> }; "-"?: { a?: string[] } }>;
  r?: string[];
}

/** Changes `states`, and returns the ids of the entities that are different now. */
export function applyEvent(states: Map<string, EntityState>, { a = {}, c = {}, r = [] }: EntityEvent): string[] {
  for (const [id, { s, a: attributes = {} }] of Object.entries(a)) states.set(id, { state: s, attributes });
  for (const [id, { "+": added = {}, "-": removed = {} }] of Object.entries(c)) {
    const before = states.get(id);
    if (!before) continue;
    const attributes = { ...before.attributes, ...added.a };
    for (const name of removed.a ?? []) delete attributes[name];
    states.set(id, { state: added.s ?? before.state, attributes });
  }
  for (const id of r) states.delete(id);
  return [...Object.keys(a), ...Object.keys(c), ...r];
}

export interface Place {
  /** The name of the area, if there is one. */
  room?: string;
  /** It is hidden, or only there to configure or diagnose a device. */
  isLeftOut: boolean;
}

interface Registries {
  entities: { entities: { ei: string; ai?: string; di?: string; hb?: boolean; ec?: number }[] };
  devices: { id: string; area_id: string | null; parent_device_id?: string | null }[];
  areas: { area_id: string; name: string }[];
}

/** By entity. Entities that Home Assistant cannot configure are not there, and are not left out. */
export function readPlaces({ entities, devices, areas }: Registries): Map<string, Place> {
  const areaNames = new Map(areas.map(({ area_id, name }) => [area_id, name]));
  const devicesById = new Map(devices.map((device) => [device.id, device]));
  const areaOf = (deviceId: string | null | undefined): string | null | undefined => {
    const device = devicesById.get(deviceId ?? "");
    // A part of a device is where the device is, unless it has a place of its own.
    return device?.area_id ?? devicesById.get(device?.parent_device_id ?? "")?.area_id;
  };
  return new Map(
    entities.entities.map(({ ei, ai, di, hb, ec }) => {
      const room = areaNames.get(ai ?? areaOf(di) ?? "");
      return [ei, { ...(room && { room }), isLeftOut: hb === true || ec !== undefined }];
    }),
  );
}
