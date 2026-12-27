export const SIDEBAR_VIEW_ID = "tabbed-workspaces";

export const ACTION_IDS = {
  nextTab: "tab.next",
  previousTab: "tab.previous",
  nextAttention: "attention.next",
  createTab: "tab.create",
  toggleSidebar: "sidebar.toggle",
  selectTab: (index: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9) => `tab.select.${index}` as const,
} as const;

export const TAB_SELECT_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export type SidebarActionCommand =
  | { type: "tab.next" }
  | { type: "tab.previous" }
  | { type: "tab.select"; index: number }
  | { type: "attention.next" }
  | { type: "tab.create" };

type SidebarActionListener = (command: SidebarActionCommand) => void;

let activeListener: SidebarActionListener | null = null;
let pendingCommand: SidebarActionCommand | null = null;

export function registerSidebarActionListener(listener: SidebarActionListener): () => void {
  activeListener = listener;
  if (pendingCommand) {
    const queued = pendingCommand;
    pendingCommand = null;
    void Promise.resolve().then(() => {
      if (activeListener === listener) {
        listener(queued);
      }
    });
  }
  return () => {
    if (activeListener === listener) {
      activeListener = null;
    }
  };
}

export function dispatchSidebarAction(
  command: SidebarActionCommand,
  ensureViewActive?: () => void | Promise<void>,
): void {
  if (activeListener) {
    activeListener(command);
    return;
  }
  pendingCommand = command;
  if (ensureViewActive) {
    void ensureViewActive();
  }
}

export function clearPendingSidebarAction(): void {
  pendingCommand = null;
}
