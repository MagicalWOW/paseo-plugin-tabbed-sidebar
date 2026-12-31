import type { PluginServerContext } from "@getpaseo/plugin/server";
import { tabbedSidebarSettings } from "./shared/settings";

export default function contribute(server: PluginServerContext) {
  server.registerSettings(tabbedSidebarSettings);
  return () => {};
}
