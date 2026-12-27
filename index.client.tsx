import type { PluginClientContext } from "@getpaseo/plugin/client";
import { TabbedWorkspacesSettingsScreen } from "./client/settings-screen";
import {
  ACTION_IDS,
  clearPendingSidebarAction,
  dispatchSidebarAction,
  SIDEBAR_VIEW_ID,
  TAB_SELECT_NUMBERS,
} from "./client/sidebar-actions";
import { TabbedSidebarView } from "./client/tabbed-sidebar-view";
import { messages } from "./client/translations";

export default function contribute(client: PluginClientContext) {
  const ensureSidebarActive = () => client.sidebarView.select(SIDEBAR_VIEW_ID);

  const actions = [
    {
      id: ACTION_IDS.nextTab,
      title: messages.message("actions.nextTab"),
      icon: "ChevronRight",
      combo: "Alt+Shift+]",
      keywords: ["tab", "next", "sidebar", "workspace"],
      run: () => dispatchSidebarAction({ type: "tab.next" }, ensureSidebarActive),
    },
    {
      id: ACTION_IDS.previousTab,
      title: messages.message("actions.previousTab"),
      icon: "ChevronLeft",
      combo: "Alt+Shift+[",
      keywords: ["tab", "previous", "prev", "sidebar", "workspace"],
      run: () => dispatchSidebarAction({ type: "tab.previous" }, ensureSidebarActive),
    },
    ...TAB_SELECT_NUMBERS.map((number) => ({
      id: ACTION_IDS.selectTab(number),
      title: messages.message("actions.selectTab", { number }),
      icon: "Folder",
      combo: `Alt+Shift+${number}`,
      keywords: ["tab", "switch", "jump", String(number), "sidebar"],
      run: () =>
        dispatchSidebarAction({ type: "tab.select", index: number - 1 }, ensureSidebarActive),
    })),
    {
      id: ACTION_IDS.nextAttention,
      title: messages.message("actions.nextAttention"),
      icon: "Bell",
      combo: "Alt+Shift+A",
      keywords: ["attention", "needs input", "failed", "unread", "tab", "workspace"],
      run: () => dispatchSidebarAction({ type: "attention.next" }, ensureSidebarActive),
    },
    {
      id: ACTION_IDS.createTab,
      title: messages.message("actions.createTab"),
      icon: "FolderPlus",
      combo: "Alt+Shift+N",
      keywords: ["tab", "create", "new", "sidebar"],
      run: () => dispatchSidebarAction({ type: "tab.create" }, ensureSidebarActive),
    },
    {
      id: ACTION_IDS.toggleSidebar,
      title: messages.message("actions.toggleSidebar"),
      icon: "PanelLeft",
      combo: "Alt+Shift+S",
      keywords: ["sidebar", "toggle", "default", "tabbed", "view"],
      run: () => client.sidebarView.toggle(SIDEBAR_VIEW_ID),
    },
  ];

  const cleanups: (() => void | Promise<void>)[] = [
    client.addSidebarView({
      id: SIDEBAR_VIEW_ID,
      title: messages.message("sidebarView.title"),
      description: messages.message("sidebarView.description"),
      Component: TabbedSidebarView,
    }),
    client.addSettingsScreen({
      id: "general",
      title: messages.message("settings.screenTitle"),
      icon: "FolderKanban",
      Component: TabbedWorkspacesSettingsScreen,
    }),
    ...actions.flatMap(({ id, title, icon, combo, keywords, run }) => [
      client.addAction({ id, title, icon, context: "global", run }),
      client.addKeybinding({ action: id, combo }),
      client.addCommandCenterItem({ id, action: id, keywords }),
    ]),
  ];

  return () => {
    clearPendingSidebarAction();
    for (let i = cleanups.length - 1; i >= 0; i -= 1) void cleanups[i]?.();
  };
}
