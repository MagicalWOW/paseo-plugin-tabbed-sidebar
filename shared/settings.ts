import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const UNASSIGNED_TAB_ID = "__unassigned__";

export const workspaceTabSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
});

export type WorkspaceTab = z.infer<typeof workspaceTabSchema>;

export const tabbedWorkspacesSettingsSchema = z.object({
  tabs: z.array(workspaceTabSchema).default([]),
  /** Maps deterministic ProjectRef.key -> tab id. */
  assignments: z.record(z.string(), z.string()).default({}),
  /** Custom project key order per tab id (including UNASSIGNED_TAB_ID). */
  projectOrderByTab: z.record(z.string(), z.array(z.string())).default({}),
  /** Custom workspace key order per project key when sortWorkspacesBy === "custom". */
  workspaceOrderByProject: z.record(z.string(), z.array(z.string())).default({}),
  sortWorkspacesBy: z.enum(["custom", "recent", "name"]).default("custom"),
  nestChildWorkspaces: z.boolean().default(false),
  showPinnedSection: z.boolean().default(true),
  showStatusText: z.boolean().default(true),
  showBranch: z.boolean().default(true),
  showDiffStat: z.boolean().default(true),
  showLabels: z.boolean().default(true),
  showBackgroundWorkspaces: z.boolean().default(false),
  showTabActivityDots: z.boolean().default(true),
});

export type TabbedWorkspacesSettings = z.infer<typeof tabbedWorkspacesSettingsSchema>;

export const tabbedWorkspacesSettings = defineSettings({
  id: "tabbed-workspaces",
  scope: "host",
  version: 1,
  schema: tabbedWorkspacesSettingsSchema,
});

export const tabbedWorkspacesDeviceStateSchema = z.object({
  activeTabId: z.string().default(UNASSIGNED_TAB_ID),
  collapsedProjects: z.array(z.string()).default([]),
});

export type TabbedWorkspacesDeviceState = z.infer<typeof tabbedWorkspacesDeviceStateSchema>;

export const tabbedWorkspacesDeviceState = defineSettings({
  id: "tabbed-workspaces-ui",
  scope: "device",
  version: 1,
  schema: tabbedWorkspacesDeviceStateSchema,
});

export function createTabId(name: string, existingTabs: readonly WorkspaceTab[]): string {
  const baseSlug =
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "tab";

  const existingIds = new Set(existingTabs.map((tab) => tab.id));
  if (!existingIds.has(baseSlug) && baseSlug !== UNASSIGNED_TAB_ID) {
    return baseSlug;
  }

  let suffix = 2;
  while (existingIds.has(`${baseSlug}-${suffix}`)) {
    suffix += 1;
  }
  return `${baseSlug}-${suffix}`;
}

export function resolveAssignedTabIdFromSet(
  projectKey: string,
  assignments: Readonly<Record<string, string>>,
  validTabIds: ReadonlySet<string>,
): string {
  const assigned = assignments[projectKey];
  if (!assigned) return UNASSIGNED_TAB_ID;
  return validTabIds.has(assigned) ? assigned : UNASSIGNED_TAB_ID;
}

export function resolveAssignedTabId(
  projectKey: string,
  settings: Pick<TabbedWorkspacesSettings, "tabs" | "assignments">,
): string {
  const assigned = settings.assignments[projectKey];
  if (!assigned) return UNASSIGNED_TAB_ID;
  return settings.tabs.some((tab) => tab.id === assigned) ? assigned : UNASSIGNED_TAB_ID;
}

export function sortByCustomOrder<T>(
  items: readonly T[],
  getKey: (item: T) => string,
  customOrder: readonly string[] | undefined,
  fallbackCompare?: (a: T, b: T) => number,
): T[] {
  const rank = new Map<string, number>();
  if (customOrder) {
    for (let i = 0; i < customOrder.length; i += 1) {
      rank.set(customOrder[i]!, i);
    }
  }
  return [...items].sort((a, b) => {
    const aRank = rank.get(getKey(a));
    const bRank = rank.get(getKey(b));
    if (aRank !== undefined && bRank !== undefined) return aRank - bRank;
    if (aRank !== undefined) return -1;
    if (bRank !== undefined) return 1;
    return fallbackCompare ? fallbackCompare(a, b) : 0;
  });
}

export function reorderKeyList(
  currentVisibleKeys: readonly string[],
  draggedKey: string,
  targetKey: string,
  position: "before" | "after",
): string[] | null {
  if (draggedKey === targetKey) return null;
  const list = currentVisibleKeys.filter((key) => key !== draggedKey);
  const targetIndex = list.indexOf(targetKey);
  if (targetIndex === -1) return null;
  const insertAt = position === "before" ? targetIndex : targetIndex + 1;
  list.splice(insertAt, 0, draggedKey);
  const unchanged =
    list.length === currentVisibleKeys.length &&
    list.every((key, idx) => key === currentVisibleKeys[idx]);
  return unchanged ? null : list;
}

export function assignProjectToTab(
  settings: TabbedWorkspacesSettings,
  projectKey: string,
  tabId: string,
): TabbedWorkspacesSettings {
  const previousTabId = resolveAssignedTabId(projectKey, settings);
  const resolvedTargetTabId =
    tabId === UNASSIGNED_TAB_ID || !settings.tabs.some((tab) => tab.id === tabId)
      ? UNASSIGNED_TAB_ID
      : tabId;

  const nextAssignments = { ...settings.assignments };
  if (resolvedTargetTabId === UNASSIGNED_TAB_ID) {
    delete nextAssignments[projectKey];
  } else {
    nextAssignments[projectKey] = resolvedTargetTabId;
  }

  const nextProjectOrder = { ...settings.projectOrderByTab };
  if (nextProjectOrder[previousTabId]) {
    const remaining = nextProjectOrder[previousTabId]!.filter((key) => key !== projectKey);
    if (remaining.length > 0) {
      nextProjectOrder[previousTabId] = remaining;
    } else {
      delete nextProjectOrder[previousTabId];
    }
  }
  const destOrder = (nextProjectOrder[resolvedTargetTabId] ?? []).filter(
    (key) => key !== projectKey,
  );
  nextProjectOrder[resolvedTargetTabId] = [...destOrder, projectKey];

  return {
    ...settings,
    assignments: nextAssignments,
    projectOrderByTab: nextProjectOrder,
  };
}

export function setProjectOrderForTab(
  settings: TabbedWorkspacesSettings,
  tabId: string,
  orderedProjectKeys: readonly string[],
): TabbedWorkspacesSettings {
  const nextProjectOrder = { ...settings.projectOrderByTab };
  if (orderedProjectKeys.length > 0) {
    nextProjectOrder[tabId] = [...orderedProjectKeys];
  } else {
    delete nextProjectOrder[tabId];
  }
  return {
    ...settings,
    projectOrderByTab: nextProjectOrder,
  };
}

export function setWorkspaceOrderForProject(
  settings: TabbedWorkspacesSettings,
  projectKey: string,
  orderedWorkspaceKeys: readonly string[],
): TabbedWorkspacesSettings {
  const nextWorkspaceOrder = { ...settings.workspaceOrderByProject };
  if (orderedWorkspaceKeys.length > 0) {
    nextWorkspaceOrder[projectKey] = [...orderedWorkspaceKeys];
  } else {
    delete nextWorkspaceOrder[projectKey];
  }
  return {
    ...settings,
    sortWorkspacesBy: "custom",
    workspaceOrderByProject: nextWorkspaceOrder,
  };
}

export function addWorkspaceTab(
  settings: TabbedWorkspacesSettings,
  rawName: string,
): { next: TabbedWorkspacesSettings; tab: WorkspaceTab } | null {
  const name = rawName.trim();
  if (!name) return null;
  const tab: WorkspaceTab = {
    id: createTabId(name, settings.tabs),
    name,
  };
  return {
    tab,
    next: {
      ...settings,
      tabs: [...settings.tabs, tab],
    },
  };
}

export function renameWorkspaceTab(
  settings: TabbedWorkspacesSettings,
  tabId: string,
  rawName: string,
): TabbedWorkspacesSettings | null {
  const name = rawName.trim();
  if (!name) return null;
  if (!settings.tabs.some((tab) => tab.id === tabId)) return null;
  return {
    ...settings,
    tabs: settings.tabs.map((tab) => (tab.id === tabId ? { ...tab, name } : tab)),
  };
}

export function moveWorkspaceTab(
  settings: TabbedWorkspacesSettings,
  tabId: string,
  direction: -1 | 1,
): TabbedWorkspacesSettings | null {
  const index = settings.tabs.findIndex((tab) => tab.id === tabId);
  if (index === -1) return null;
  const targetIndex = index + direction;
  if (targetIndex < 0 || targetIndex >= settings.tabs.length) return null;
  const nextTabs = [...settings.tabs];
  const [moved] = nextTabs.splice(index, 1);
  if (!moved) return null;
  nextTabs.splice(targetIndex, 0, moved);
  return {
    ...settings,
    tabs: nextTabs,
  };
}

export function reorderWorkspaceTabs(
  settings: TabbedWorkspacesSettings,
  draggedTabId: string,
  targetTabId: string,
  position: "before" | "after",
): TabbedWorkspacesSettings | null {
  const ids = settings.tabs.map((tab) => tab.id);
  const reorderedIds = reorderKeyList(ids, draggedTabId, targetTabId, position);
  if (!reorderedIds) return null;
  const byId = new Map(settings.tabs.map((tab) => [tab.id, tab]));
  const nextTabs = reorderedIds
    .map((id) => byId.get(id))
    .filter((tab): tab is WorkspaceTab => Boolean(tab));
  return {
    ...settings,
    tabs: nextTabs,
  };
}

export function deleteWorkspaceTab(
  settings: TabbedWorkspacesSettings,
  tabId: string,
): TabbedWorkspacesSettings {
  const nextTabs = settings.tabs.filter((tab) => tab.id !== tabId);
  const nextAssignments: Record<string, string> = {};
  for (const [projectKey, assignedTabId] of Object.entries(settings.assignments)) {
    if (assignedTabId !== tabId) {
      nextAssignments[projectKey] = assignedTabId;
    }
  }
  const nextProjectOrder = { ...settings.projectOrderByTab };
  delete nextProjectOrder[tabId];
  return {
    ...settings,
    tabs: nextTabs,
    assignments: nextAssignments,
    projectOrderByTab: nextProjectOrder,
  };
}
