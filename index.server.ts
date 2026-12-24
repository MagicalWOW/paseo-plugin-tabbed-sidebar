import type { PluginServerContext } from "@getpaseo/plugin/server";
import { tabbedWorkspacesSettings } from "./shared/settings";

export default function contribute(server: PluginServerContext) {
  server.registerSettings(tabbedWorkspacesSettings);
  return () => {};
}
