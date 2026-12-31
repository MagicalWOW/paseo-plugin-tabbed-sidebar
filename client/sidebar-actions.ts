export const SIDEBAR_VIEW_ID = "tabbed-sidebar";

export const ACTION_IDS = {
  nextTab: "tab.next",
  previousTab: "tab.previous",
  nextAttention: "attention.next",
  createTab: "tab.create",
  toggleSidebar: "sidebar.toggle",
  selectTab: (index: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9) => `tab.select${index}` as const,
} as const;

export const COMMAND_CENTER_ITEM_IDS = {
  nextTab: "tab-next",
  previousTab: "tab-previous",
  nextAttention: "attention-next",
  createTab: "tab-create",
  toggleSidebar: "sidebar-toggle",
  selectTab: (index: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9) => `tab-select-${index}` as const,
} as const;

export const TAB_SELECT_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export type SidebarActionCommand =
  | { type: "tab.next" }
  | { type: "tab.previous" }
  | { type: "tab.select"; index: number }
  | { type: "attention.next" }
  | { type: "tab.create" };

type SidebarActionListener = (command: SidebarActionCommand) => void;

interface SidebarActionBridge {
  listeners: SidebarActionListener[];
  pendingCommand: { readonly command: SidebarActionCommand; readonly createdAt: number } | null;
}

const BRIDGE_SYMBOL = Symbol.for("@presswow/paseo-tabbed-sidebar/action-bridge");
const PENDING_COMMAND_TTL_MS = 15_000;
const fallbackBridge: SidebarActionBridge = { listeners: [], pendingCommand: null };

function getBridge(): SidebarActionBridge {
  const host = globalThis as Record<symbol, unknown>;
  const existing = host[BRIDGE_SYMBOL];
  if (existing && typeof existing === "object") return existing as SidebarActionBridge;
  try {
    return (host[BRIDGE_SYMBOL] = { listeners: [], pendingCommand: null });
  } catch {
    return fallbackBridge;
  }
}

function removeListener(bridge: SidebarActionBridge, listener: SidebarActionListener): void {
  const idx = bridge.listeners.indexOf(listener);
  if (idx !== -1) bridge.listeners.splice(idx, 1);
}

export function registerSidebarActionListener(listener: SidebarActionListener): () => void {
  const bridge = getBridge();
  removeListener(bridge, listener);
  bridge.listeners.push(listener);

  if (bridge.pendingCommand) {
    void Promise.resolve().then(() => {
      if (bridge.listeners[bridge.listeners.length - 1] !== listener) return;
      const queued = bridge.pendingCommand;
      if (!queued) return;
      bridge.pendingCommand = null;
      if (Date.now() - queued.createdAt <= PENDING_COMMAND_TTL_MS) listener(queued.command);
    });
  }

  return () => removeListener(bridge, listener);
}

export function dispatchSidebarAction(
  command: SidebarActionCommand,
  ensureViewActive?: () => void | Promise<void>,
): void {
  const bridge = getBridge();
  const activeListener = bridge.listeners[bridge.listeners.length - 1];
  if (activeListener) {
    activeListener(command);
    return;
  }
  const pending = { command, createdAt: Date.now() };
  bridge.pendingCommand = pending;
  if (!ensureViewActive) return;

  const clearIfCurrent = () => {
    if (bridge.pendingCommand === pending) bridge.pendingCommand = null;
  };
  try {
    const result = ensureViewActive();
    if (result && typeof (result as Promise<void>).then === "function") {
      void (result as Promise<void>).catch(clearIfCurrent);
    }
  } catch {
    clearIfCurrent();
  }
}

export function clearPendingSidebarAction(): void {
  getBridge().pendingCommand = null;
}
