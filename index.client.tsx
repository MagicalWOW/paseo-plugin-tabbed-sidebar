import type { PluginClientContext } from "@getpaseo/plugin/client";
import { TabbedSidebarSettingsScreen } from "./client/settings-screen";
import {
  ACTION_IDS,
  COMMAND_CENTER_ITEM_IDS,
  clearPendingSidebarAction,
  dispatchSidebarAction,
  SIDEBAR_VIEW_ID,
  type SidebarActionCommand,
  TAB_SELECT_NUMBERS,
} from "./client/sidebar-actions";
import { TabbedSidebarView } from "./client/tabbed-sidebar-view";
import { messages } from "./client/translations";

export default function contribute(client: PluginClientContext) {
  const ensureSidebarActive = () => client.sidebarView.select(SIDEBAR_VIEW_ID);
  const runCommand = (cmd: SidebarActionCommand) => () => dispatchSidebarAction(cmd, ensureSidebarActive);

  const actions = [
    {
      id: ACTION_IDS.nextTab,
      commandCenterItemId: COMMAND_CENTER_ITEM_IDS.nextTab,
      title: messages.message("actions.nextTab"),
      icon: "ChevronRight",
      combo: "Alt+Shift+]",
      keywords: ["tab", "next", "sidebar", "workspace"],
      run: runCommand({ type: "tab.next" }),
    },
    {
      id: ACTION_IDS.previousTab,
      commandCenterItemId: COMMAND_CENTER_ITEM_IDS.previousTab,
      title: messages.message("actions.previousTab"),
      icon: "ChevronLeft",
      combo: "Alt+Shift+[",
      keywords: ["tab", "previous", "prev", "sidebar", "workspace"],
      run: runCommand({ type: "tab.previous" }),
    },
    ...TAB_SELECT_NUMBERS.map((number) => ({
      id: ACTION_IDS.selectTab(number),
      commandCenterItemId: COMMAND_CENTER_ITEM_IDS.selectTab(number),
      title: messages.message("actions.selectTab", { number }),
      icon: "Folder",
      combo: `Alt+Shift+${number}`,
      keywords: ["tab", "switch", "jump", String(number), "sidebar"],
      run: runCommand({ type: "tab.select", index: number - 1 }),
    })),
    {
      id: ACTION_IDS.nextAttention,
      commandCenterItemId: COMMAND_CENTER_ITEM_IDS.nextAttention,
      title: messages.message("actions.nextAttention"),
      icon: "Bell",
      combo: "Alt+Shift+A",
      keywords: ["attention", "needs input", "failed", "unread", "tab", "workspace"],
      run: runCommand({ type: "attention.next" }),
    },
    {
      id: ACTION_IDS.createTab,
      commandCenterItemId: COMMAND_CENTER_ITEM_IDS.createTab,
      title: messages.message("actions.createTab"),
      icon: "FolderPlus",
      combo: "Alt+Shift+N",
      keywords: ["tab", "create", "new", "sidebar"],
      run: runCommand({ type: "tab.create" }),
    },
    {
      id: ACTION_IDS.toggleSidebar,
      commandCenterItemId: COMMAND_CENTER_ITEM_IDS.toggleSidebar,
      title: messages.message("actions.toggleSidebar"),
      icon: "PanelLeft",
      combo: "Alt+Shift+S",
      keywords: ["sidebar", "toggle", "default", "tabbed", "view"],
      run: () => client.sidebarView.toggle(SIDEBAR_VIEW_ID),
    },
  ];

  const cleanups = [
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
      Component: TabbedSidebarSettingsScreen,
    }),
    ...actions.flatMap(({ id, commandCenterItemId, title, icon, combo, keywords, run }) => [
      client.addAction({ id, title, icon, context: "global", run }),
      client.addKeybinding({ action: id, combo }),
      client.addCommandCenterItem({ id: commandCenterItemId, action: id, keywords }),
    ]),
  ];

  return () => {
    clearPendingSidebarAction();
    for (let i = cleanups.length - 1; i >= 0; i -= 1) void cleanups[i]?.();
  };
}
