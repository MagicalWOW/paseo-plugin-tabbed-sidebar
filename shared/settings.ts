import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const UNASSIGNED_TAB_ID = "__unassigned__";
export const NO_PROJECT_SECTION_KEY = "__no_project__";

export const TAB_COLOR_KEYS = [
  "blue",
  "teal",
  "green",
  "amber",
  "orange",
  "red",
  "pink",
  "purple",
] as const;

export type TabColorKey = (typeof TAB_COLOR_KEYS)[number];

export const TAB_ICON_NAMES = [
  "Folder",
  "Briefcase",
  "Code",
  "Terminal",
  "Rocket",
  "Sparkles",
  "Globe",
  "Server",
  "Database",
  "Cpu",
  "Layers",
  "Wrench",
  "BookOpen",
  "FlaskConical",
  "Shield",
  "Star",
  "Heart",
  "Flame",
  "Inbox",
  "House",
] as const;

export const QUICK_TAB_EMOJIS = [
  "🚀",
  "💼",
  "🔥",
  "✨",
  "🧪",
  "📦",
  "🛠️",
  "📚",
  "🌐",
  "⭐",
  "🏠",
  "🤖",
] as const;

export const workspaceTabSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  icon: z.string().trim().min(1).max(64).optional(),
  emoji: z.string().trim().min(1).max(16).optional(),
  color: z.enum(TAB_COLOR_KEYS).optional(),
});

export type WorkspaceTab = z.infer<typeof workspaceTabSchema>;

export interface WorkspaceTabAppearance {
  icon?: string | null;
  emoji?: string | null;
  color?: TabColorKey | null;
}

export const tabbedSidebarSettingsSchema = z.object({
  tabs: z.array(workspaceTabSchema).default([]),
  assignments: z.record(z.string(), z.string()).default({}),
  projectOrderByTab: z.record(z.string(), z.array(z.string())).default({}),
  workspaceOrderByProject: z.record(z.string(), z.array(z.string())).default({}),
  sortWorkspacesBy: z.enum(["custom", "recent", "name"]).default("custom"),
  nestChildWorkspaces: z.boolean().default(false),
  showPinnedSection: z.boolean().default(true),
  showStatusText: z.boolean().default(true),
  showBranch: z.boolean().default(true),
  showDiffStat: z.boolean().default(true),
  showLabels: z.boolean().default(true),
  showLastActivity: z.boolean().default(false),
  showBackgroundWorkspaces: z.boolean().default(false),
  showTabActivityDots: z.boolean().default(true),
  followActiveWorkspace: z.boolean().default(true),
  compactTabs: z.boolean().default(false),
  showHostBadge: z.enum(["off", "auto", "always"]).default("auto"),
  groupUnassignedByHost: z.boolean().default(false),
  density: z.enum(["compact", "comfortable"]).default("comfortable"),
});

export type TabbedSidebarSettings = z.infer<typeof tabbedSidebarSettingsSchema>;

export const tabbedSidebarSettings = defineSettings({
  id: "tabbed-sidebar",
  scope: "host",
  version: 1,
  schema: tabbedSidebarSettingsSchema,
});

export const tabbedSidebarDeviceStateSchema = z.object({
  activeTabId: z.string().default(UNASSIGNED_TAB_ID),
  collapsedProjects: z.array(z.string()).default([]),
});

export type TabbedSidebarDeviceState = z.infer<typeof tabbedSidebarDeviceStateSchema>;

export const tabbedSidebarDeviceState = defineSettings({
  id: "tabbed-sidebar-ui",
  scope: "device",
  version: 1,
  schema: tabbedSidebarDeviceStateSchema,
});

const TAB_COLOR_SET = new Set<string>(TAB_COLOR_KEYS);

export function truncateCodeUnitsSafely(value: string, maxCodeUnits: number): string {
  if (value.length <= maxCodeUnits) return value;
  let result = "";
  for (const cp of value) {
    if (result.length + cp.length > maxCodeUnits) break;
    result += cp;
  }
  return result;
}

export function normalizeTabAppearance(
  appearance?: WorkspaceTabAppearance,
): Pick<WorkspaceTab, "icon" | "emoji" | "color"> {
  if (!appearance) return {};
  const result: Pick<WorkspaceTab, "icon" | "emoji" | "color"> = {};
  const emoji =
    typeof appearance.emoji === "string" ? truncateCodeUnitsSafely(appearance.emoji.trim(), 16) : "";
  const icon =
    typeof appearance.icon === "string" ? truncateCodeUnitsSafely(appearance.icon.trim(), 64) : "";

  if (emoji) result.emoji = emoji;
  else if (icon) result.icon = icon;
  if (appearance.color && TAB_COLOR_SET.has(appearance.color)) result.color = appearance.color;
  return result;
}

export function createTabId(name: string, existingTabs: readonly WorkspaceTab[]): string {
  const baseSlug =
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "tab";

  const existingIds = new Set(existingTabs.map((tab) => tab.id));
  if (!existingIds.has(baseSlug) && baseSlug !== UNASSIGNED_TAB_ID) return baseSlug;

  let suffix = 2;
  while (existingIds.has(`${baseSlug}-${suffix}`)) suffix += 1;
  return `${baseSlug}-${suffix}`;
}

export function resolveAssignedTabIdFromSet(
  projectKey: string,
  assignments: Readonly<Record<string, string>>,
  validTabIds: ReadonlySet<string>,
): string {
  const assigned = assignments[projectKey];
  return assigned && validTabIds.has(assigned) ? assigned : UNASSIGNED_TAB_ID;
}

export function resolveAssignedTabId(
  projectKey: string,
  settings: Pick<TabbedSidebarSettings, "tabs" | "assignments">,
): string {
  const assigned = settings.assignments[projectKey];
  return assigned && settings.tabs.some((tab) => tab.id === assigned)
    ? assigned
    : UNASSIGNED_TAB_ID;
}

export function sortByCustomOrder<T>(
  items: readonly T[],
  getKey: (item: T) => string,
  customOrder: readonly string[] | undefined,
  fallbackCompare?: (a: T, b: T) => number,
): T[] {
  if (!customOrder?.length) {
    return fallbackCompare ? [...items].sort(fallbackCompare) : [...items];
  }
  const rank = new Map<string, number>();
  for (let i = 0; i < customOrder.length; i += 1) rank.set(customOrder[i]!, i);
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
  list.splice(position === "before" ? targetIndex : targetIndex + 1, 0, draggedKey);
  return list.length === currentVisibleKeys.length &&
    list.every((key, idx) => key === currentVisibleKeys[idx])
    ? null
    : list;
}

function swapAdjacent<T>(items: readonly T[], index: number, direction: -1 | 1): T[] | null {
  const targetIndex = index + direction;
  if (index === -1 || targetIndex < 0 || targetIndex >= items.length) return null;
  const next = [...items];
  [next[index], next[targetIndex]] = [next[targetIndex]!, next[index]!];
  return next;
}

export function moveKeyInList(
  currentKeys: readonly string[],
  key: string,
  direction: -1 | 1,
): string[] | null {
  return swapAdjacent(currentKeys, currentKeys.indexOf(key), direction);
}

function setOrderBucket(
  target: Record<string, string[]>,
  key: string,
  orderedKeys: readonly string[],
): void {
  if (orderedKeys.length > 0) target[key] = [...orderedKeys];
  else delete target[key];
}

export function assignProjectToTab(
  settings: TabbedSidebarSettings,
  projectKey: string,
  tabId: string,
): TabbedSidebarSettings {
  const previousTabId = resolveAssignedTabId(projectKey, settings);
  const resolvedTargetTabId =
    tabId !== UNASSIGNED_TAB_ID && settings.tabs.some((tab) => tab.id === tabId)
      ? tabId
      : UNASSIGNED_TAB_ID;

  const nextAssignments = { ...settings.assignments };
  if (resolvedTargetTabId === UNASSIGNED_TAB_ID) delete nextAssignments[projectKey];
  else nextAssignments[projectKey] = resolvedTargetTabId;

  const nextProjectOrder = { ...settings.projectOrderByTab };
  const prevBucket = nextProjectOrder[previousTabId];
  if (prevBucket) {
    setOrderBucket(nextProjectOrder, previousTabId, prevBucket.filter((key) => key !== projectKey));
  }
  const destBucket = nextProjectOrder[resolvedTargetTabId] ?? [];
  setOrderBucket(nextProjectOrder, resolvedTargetTabId, [
    ...destBucket.filter((key) => key !== projectKey),
    projectKey,
  ]);

  return { ...settings, assignments: nextAssignments, projectOrderByTab: nextProjectOrder };
}

export function setProjectOrderForTab(
  settings: TabbedSidebarSettings,
  tabId: string,
  orderedProjectKeys: readonly string[],
): TabbedSidebarSettings {
  const projectOrderByTab = { ...settings.projectOrderByTab };
  setOrderBucket(projectOrderByTab, tabId, orderedProjectKeys);
  return { ...settings, projectOrderByTab };
}

export function setWorkspaceOrderForProject(
  settings: TabbedSidebarSettings,
  projectKey: string,
  orderedWorkspaceKeys: readonly string[],
): TabbedSidebarSettings {
  const workspaceOrderByProject = { ...settings.workspaceOrderByProject };
  setOrderBucket(workspaceOrderByProject, projectKey, orderedWorkspaceKeys);
  return { ...settings, sortWorkspacesBy: "custom", workspaceOrderByProject };
}

export function addWorkspaceTab(
  settings: TabbedSidebarSettings,
  rawName: string,
  appearance?: WorkspaceTabAppearance,
): { next: TabbedSidebarSettings; tab: WorkspaceTab } | null {
  const name = rawName.trim();
  if (!name) return null;
  const tab: WorkspaceTab = {
    id: createTabId(name, settings.tabs),
    name,
    ...normalizeTabAppearance(appearance),
  };
  return { tab, next: { ...settings, tabs: [...settings.tabs, tab] } };
}

export function updateWorkspaceTab(
  settings: TabbedSidebarSettings,
  tabId: string,
  patch: { name?: string } & WorkspaceTabAppearance,
): TabbedSidebarSettings | null {
  const existing = settings.tabs.find((tab) => tab.id === tabId);
  if (!existing) return null;

  const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
  if (!nextName) return null;

  const nextTab: WorkspaceTab = {
    id: existing.id,
    name: nextName,
    ...normalizeTabAppearance({
      emoji: "emoji" in patch ? patch.emoji : "icon" in patch && patch.icon ? null : existing.emoji,
      icon: "icon" in patch ? patch.icon : "emoji" in patch && patch.emoji ? null : existing.icon,
      color: "color" in patch ? patch.color : existing.color,
    }),
  };

  if (
    nextTab.name === existing.name &&
    nextTab.icon === existing.icon &&
    nextTab.emoji === existing.emoji &&
    nextTab.color === existing.color
  ) {
    return null;
  }

  return { ...settings, tabs: settings.tabs.map((tab) => (tab.id === tabId ? nextTab : tab)) };
}

export function renameWorkspaceTab(
  settings: TabbedSidebarSettings,
  tabId: string,
  rawName: string,
): TabbedSidebarSettings | null {
  const name = rawName.trim();
  if (!name || !settings.tabs.some((tab) => tab.id === tabId)) return null;
  return { ...settings, tabs: settings.tabs.map((tab) => (tab.id === tabId ? { ...tab, name } : tab)) };
}

export function moveWorkspaceTab(
  settings: TabbedSidebarSettings,
  tabId: string,
  direction: -1 | 1,
): TabbedSidebarSettings | null {
  const nextTabs = swapAdjacent(
    settings.tabs,
    settings.tabs.findIndex((tab) => tab.id === tabId),
    direction,
  );
  return nextTabs ? { ...settings, tabs: nextTabs } : null;
}

export function reorderWorkspaceTabs(
  settings: TabbedSidebarSettings,
  draggedTabId: string,
  targetTabId: string,
  position: "before" | "after",
): TabbedSidebarSettings | null {
  const reorderedIds = reorderKeyList(
    settings.tabs.map((tab) => tab.id),
    draggedTabId,
    targetTabId,
    position,
  );
  if (!reorderedIds) return null;
  const byId = new Map<string, WorkspaceTab>();
  for (const tab of settings.tabs) byId.set(tab.id, tab);
  return { ...settings, tabs: reorderedIds.map((id) => byId.get(id)!) };
}

export function deleteWorkspaceTab(
  settings: TabbedSidebarSettings,
  tabId: string,
): TabbedSidebarSettings {
  const assignments: Record<string, string> = {};
  for (const [projectKey, assignedTabId] of Object.entries(settings.assignments)) {
    if (assignedTabId !== tabId) assignments[projectKey] = assignedTabId;
  }
  const projectOrderByTab = { ...settings.projectOrderByTab };
  delete projectOrderByTab[tabId];
  return {
    ...settings,
    tabs: settings.tabs.filter((tab) => tab.id !== tabId),
    assignments,
    projectOrderByTab,
  };
}
