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
  "Home",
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

export const tabbedWorkspacesSettingsSchema = z.object({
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
  settings: Pick<TabbedWorkspacesSettings, "tabs" | "assignments">,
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
  for (let i = 0; i < customOrder.length; i += 1) {
    rank.set(customOrder[i]!, i);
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
  list.splice(position === "before" ? targetIndex : targetIndex + 1, 0, draggedKey);
  const unchanged =
    list.length === currentVisibleKeys.length &&
    list.every((key, idx) => key === currentVisibleKeys[idx]);
  return unchanged ? null : list;
}

function moveItemAtIndex<T>(items: readonly T[], index: number, direction: -1 | 1): T[] | null {
  const targetIndex = index + direction;
  if (index === -1 || targetIndex < 0 || targetIndex >= items.length) return null;
  const next = [...items];
  const [moved] = next.splice(index, 1);
  if (moved === undefined) return null;
  next.splice(targetIndex, 0, moved);
  return next;
}

export function moveKeyInList(
  currentKeys: readonly string[],
  key: string,
  direction: -1 | 1,
): string[] | null {
  return moveItemAtIndex(currentKeys, currentKeys.indexOf(key), direction);
}

function withOrderBucket(
  map: Readonly<Record<string, string[]>>,
  key: string,
  orderedKeys: readonly string[],
): Record<string, string[]> {
  const next = { ...map };
  if (orderedKeys.length > 0) next[key] = [...orderedKeys];
  else delete next[key];
  return next;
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
  if (resolvedTargetTabId === UNASSIGNED_TAB_ID) delete nextAssignments[projectKey];
  else nextAssignments[projectKey] = resolvedTargetTabId;

  let nextProjectOrder = settings.projectOrderByTab;
  if (nextProjectOrder[previousTabId]) {
    nextProjectOrder = withOrderBucket(
      nextProjectOrder,
      previousTabId,
      nextProjectOrder[previousTabId]!.filter((key) => key !== projectKey),
    );
  }
  const destOrder = (nextProjectOrder[resolvedTargetTabId] ?? []).filter(
    (key) => key !== projectKey,
  );
  nextProjectOrder = withOrderBucket(nextProjectOrder, resolvedTargetTabId, [
    ...destOrder,
    projectKey,
  ]);

  return { ...settings, assignments: nextAssignments, projectOrderByTab: nextProjectOrder };
}

export function setProjectOrderForTab(
  settings: TabbedWorkspacesSettings,
  tabId: string,
  orderedProjectKeys: readonly string[],
): TabbedWorkspacesSettings {
  return {
    ...settings,
    projectOrderByTab: withOrderBucket(settings.projectOrderByTab, tabId, orderedProjectKeys),
  };
}

export function setWorkspaceOrderForProject(
  settings: TabbedWorkspacesSettings,
  projectKey: string,
  orderedWorkspaceKeys: readonly string[],
): TabbedWorkspacesSettings {
  return {
    ...settings,
    sortWorkspacesBy: "custom",
    workspaceOrderByProject: withOrderBucket(
      settings.workspaceOrderByProject,
      projectKey,
      orderedWorkspaceKeys,
    ),
  };
}

export function addWorkspaceTab(
  settings: TabbedWorkspacesSettings,
  rawName: string,
  appearance?: WorkspaceTabAppearance,
): { next: TabbedWorkspacesSettings; tab: WorkspaceTab } | null {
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
  settings: TabbedWorkspacesSettings,
  tabId: string,
  patch: { name?: string } & WorkspaceTabAppearance,
): TabbedWorkspacesSettings | null {
  const existing = settings.tabs.find((tab) => tab.id === tabId);
  if (!existing) return null;

  const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
  if (!nextName) return null;

  const hasEmojiUpdate = "emoji" in patch;
  const hasIconUpdate = "icon" in patch;
  const nextTab: WorkspaceTab = {
    id: existing.id,
    name: nextName,
    ...normalizeTabAppearance({
      emoji: hasEmojiUpdate ? patch.emoji : hasIconUpdate && patch.icon ? null : existing.emoji,
      icon: hasIconUpdate ? patch.icon : hasEmojiUpdate && patch.emoji ? null : existing.icon,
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
  settings: TabbedWorkspacesSettings,
  tabId: string,
  rawName: string,
): TabbedWorkspacesSettings | null {
  const name = rawName.trim();
  if (!name || !settings.tabs.some((tab) => tab.id === tabId)) return null;
  return { ...settings, tabs: settings.tabs.map((tab) => (tab.id === tabId ? { ...tab, name } : tab)) };
}

export function moveWorkspaceTab(
  settings: TabbedWorkspacesSettings,
  tabId: string,
  direction: -1 | 1,
): TabbedWorkspacesSettings | null {
  const nextTabs = moveItemAtIndex(
    settings.tabs,
    settings.tabs.findIndex((tab) => tab.id === tabId),
    direction,
  );
  return nextTabs ? { ...settings, tabs: nextTabs } : null;
}

export function reorderWorkspaceTabs(
  settings: TabbedWorkspacesSettings,
  draggedTabId: string,
  targetTabId: string,
  position: "before" | "after",
): TabbedWorkspacesSettings | null {
  const reorderedIds = reorderKeyList(
    settings.tabs.map((tab) => tab.id),
    draggedTabId,
    targetTabId,
    position,
  );
  if (!reorderedIds) return null;
  const byId = new Map(settings.tabs.map((tab) => [tab.id, tab]));
  return {
    ...settings,
    tabs: reorderedIds.map((id) => byId.get(id)).filter((tab): tab is WorkspaceTab => Boolean(tab)),
  };
}

export function deleteWorkspaceTab(
  settings: TabbedWorkspacesSettings,
  tabId: string,
): TabbedWorkspacesSettings {
  const nextAssignments: Record<string, string> = {};
  for (const [projectKey, assignedTabId] of Object.entries(settings.assignments)) {
    if (assignedTabId !== tabId) nextAssignments[projectKey] = assignedTabId;
  }
  const nextProjectOrder = { ...settings.projectOrderByTab };
  delete nextProjectOrder[tabId];
  return {
    ...settings,
    tabs: settings.tabs.filter((tab) => tab.id !== tabId),
    assignments: nextAssignments,
    projectOrderByTab: nextProjectOrder,
  };
}
