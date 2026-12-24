import type { PluginClientContext } from "@getpaseo/plugin/client";
import { TabbedWorkspacesSettingsScreen } from "./client/settings-screen";
import { TabbedSidebarView } from "./client/tabbed-sidebar-view";

export default function contribute(client: PluginClientContext) {
  client.addSidebarView({
    id: "tabbed-workspaces",
    title: "Tabbed workspaces",
    description: "Organize projects across all connected hosts into custom tabs.",
    Component: TabbedSidebarView,
  });

  client.addSettingsScreen({
    id: "general",
    title: "General",
    icon: "FolderKanban",
    Component: TabbedWorkspacesSettingsScreen,
  });

  return () => {};
}
