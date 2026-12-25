declare module "virtual:icons" {
  const icons: Record<string, string>;
  export default icons;
}

declare module "virtual:presets" {
  import type { PresetFile } from "./share.ts";
  const presets: PresetFile[];
  export default presets;
}
