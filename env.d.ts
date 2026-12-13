// Used by tsc, which does not read Vue components. `vue-tsc` checks those.
declare module "*.vue" {
  import type { DefineComponent } from "vue";
  const component: DefineComponent;
  export default component;
}
