// MiXion in Vue components: import { useHub, useValue } from "@mixion/sdk/vue"

import {
  type App,
  defineComponent,
  h,
  inject,
  type InjectionKey,
  onScopeDispose,
  readonly,
  type Ref,
  ref,
  type ShallowRef,
  shallowRef,
  toValue,
  watch,
} from "vue";
import type { Hub } from "./hub";
import type { Approval, Descriptor, DefinitionOf, Permissions, Readable, RemoteObject, Status } from "./index";
import type { TypeName } from "./typed";

const key: InjectionKey<Hub> = Symbol("mixion");

/** Makes a hub available to all components: `app.use(mixion(createHub()))` */
export function mixion(hub: Hub): { install(app: App): void } {
  return { install: (app) => void app.provide(key, hub) };
}

export function useHub(): Hub {
  const hub = inject(key);
  if (!hub) throw new Error("No hub; call app.use(mixion(createHub())) first");
  return hub;
}

export function useStatus(hub = useHub()): Readonly<Ref<Status>> {
  const status = ref(hub.status);
  onScopeDispose(hub.onStatus((value) => (status.value = value)));
  return readonly(status);
}

/** The code to show while an administrator must approve this browser, or null. */
export function useApproval(hub = useHub()): Readonly<ShallowRef<Approval | null>> {
  const approval = shallowRef(hub.approval);
  onScopeDispose(hub.onStatus(() => (approval.value = hub.approval)));
  return approval;
}

/** What this browser may do. */
export function usePermissions(hub = useHub()): Readonly<ShallowRef<Permissions>> {
  const permissions = shallowRef(hub.permissions);
  onScopeDispose(hub.onStatus(() => (permissions.value = hub.permissions)));
  return permissions;
}

const GATE_STYLE = "display: grid; gap: 1rem; max-width: 32rem; margin: 15vh auto; padding: 0 1rem";

/**
 * Put it around an app. Until the browser has been approved, it shows what to do instead:
 * the code to compare, or a field for the hub's setup code if there is no administrator yet.
 */
export const ApprovalGate = defineComponent({
  name: "ApprovalGate",
  setup(_, { slots }) {
    const hub = useHub();
    const approval = useApproval(hub);
    const setupCode = ref("");
    const problem = ref("");

    const setUp = async (event: Event) => {
      event.preventDefault();
      problem.value = "";
      try {
        await hub.setUp(setupCode.value);
      } catch (error) {
        problem.value = (error as Error).message;
      }
    };
    const setupForm = () =>
      h("form", { onSubmit: setUp, style: "display: grid; gap: 1rem; justify-items: start" }, [
        h("p", "This hub has no administrator yet. Enter the setup code that it printed when it started."),
        h("label", [
          "Setup code ",
          h("input", {
            value: setupCode.value,
            onInput: (event: Event) => (setupCode.value = (event.target as HTMLInputElement).value),
            autocomplete: "off",
            autocapitalize: "characters",
            spellcheck: false,
            placeholder: "ABCD-EFGH",
            style: "font-family: monospace; font-size: 1.1em; width: 9em",
          }),
        ]),
        h("button", { type: "submit", disabled: !setupCode.value.trim() }, "Continue"),
        problem.value && h("p", { role: "alert", class: "problem" }, problem.value),
      ]);

    return () => {
      if (!approval.value) return slots.default?.();
      const { code, canSetUp } = approval.value;
      return h("main", { class: "mixion-approval", style: GATE_STYLE }, [
        h("h1", canSetUp ? "Welcome to MiXion" : "Waiting for approval"),
        canSetUp && setupForm(),
        h(
          "p",
          canSetUp
            ? "If somebody else is the administrator, they can approve this browser when this code is the same on both sides:"
            : "An administrator must approve this browser. They find it in MiXion, in Administration under Clients, with this code:",
        ),
        h("p", { class: "mixion-code", style: "font-size: 2.2rem; letter-spacing: 0.1em; margin: 0" }, code),
      ]);
    };
  },
});

export interface FoundObject<D = unknown> {
  id: string;
  object: RemoteObject<D>;
  /** Replaced when something changes, so that Vue sees it. */
  descriptor: Descriptor;
}

/** The objects of a type, kept up to date. */
export function useDiscover<const T extends TypeName>(
  type: T,
  query: Parameters<Hub["discover"]>[1] = {},
  hub = useHub(),
): Readonly<ShallowRef<FoundObject<DefinitionOf<T>>[]>> {
  const found = shallowRef<FoundObject<DefinitionOf<T>>[]>([]);
  const discovery = hub.discover(type, query);
  const update = () => {
    found.value = discovery.objects.map((object) => ({
      id: object.id,
      object,
      descriptor: object.descriptor,
    }));
  };
  discovery.on("added", update).on("changed", update).on("removed", update);
  onScopeDispose(() => discovery.stop());
  return found;
}

/**
 * The value of an input or output, for as long as the component exists. Pass a function if the port
 * can be another one later, for example because it comes from a prop.
 */
export function useValue<T>(
  port: Readable<T> | (() => Readable<T> | undefined),
  options?: { maxHz?: number },
): { value: Readonly<ShallowRef<T | null>>; stale: Readonly<Ref<boolean>> } {
  const value = shallowRef<T | null>(null);
  const stale = ref(false);
  watch(
    () => toValue(port),
    (port, _, onCleanup) => {
      value.value = null;
      stale.value = false;
      if (!port) return;
      const stop = port.subscribe((newValue, info) => {
        value.value = newValue;
        stale.value = info.stale;
      }, options);
      onCleanup(stop);
    },
    { immediate: true },
  );
  return { value, stale: readonly(stale) };
}
