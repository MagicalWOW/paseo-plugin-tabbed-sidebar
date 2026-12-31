import type { PluginWorkspaceSnapshot, WorkspaceIndicator } from "@getpaseo/plugin";
import type { ProjectRef, WorkspaceRef } from "@getpaseo/plugin/client";
import {
  NO_PROJECT_SECTION_KEY,
  resolveAssignedTabIdFromSet,
  sortByCustomOrder,
  UNASSIGNED_TAB_ID,
} from "../shared/settings";

export interface ArchivableWorkspaceCandidate {
  readonly ref: WorkspaceRef;
  readonly project: ProjectRef | null | undefined;
  readonly archivingAt: string | null;
  readonly background: boolean;
  readonly pinnedAt: string | null;
  readonly indicator: WorkspaceIndicator;
  readonly title?: string | null;
  readonly name?: string;
  readonly branch?: string | null;
}

export interface AttentionWorkspaceCandidate {
  readonly ref: WorkspaceRef;
  readonly project: ProjectRef | null | undefined;
  readonly archivingAt: string | null;
  readonly background: boolean;
  readonly indicator: WorkspaceIndicator;
  readonly lastPromptAt: string | null;
  readonly createdAt: string | null;
}

export const ATTENTION_PRIORITY: Partial<Record<WorkspaceIndicator, number>> = {
  failed: 3,
  needs_input: 2,
  attention: 1,
};

export function isStandaloneWorkspace(
  workspace: Pick<PluginWorkspaceSnapshot, "project">,
  knownProjectKeys: ReadonlySet<string>,
): boolean {
  const projectKey = workspace.project?.key;
  return !projectKey || !knownProjectKeys.has(projectKey);
}

export function resolveWorkspaceLocation(
  workspace: Pick<PluginWorkspaceSnapshot, "project">,
  knownProjectKeys: ReadonlySet<string>,
  assignments: Readonly<Record<string, string>>,
  validTabIds: ReadonlySet<string>,
): { tabId: string; sectionKey: string } {
  if (isStandaloneWorkspace(workspace, knownProjectKeys)) {
    return { tabId: UNASSIGNED_TAB_ID, sectionKey: NO_PROJECT_SECTION_KEY };
  }
  const projectKey = workspace.project.key;
  return {
    tabId: resolveAssignedTabIdFromSet(projectKey, assignments, validTabIds),
    sectionKey: projectKey,
  };
}

export function isArchivableDoneWorkspace(
  item: ArchivableWorkspaceCandidate,
  options: {
    projectKey: string;
    activeWorkspaceKey: string | null;
    showBackgroundWorkspaces: boolean;
  },
): boolean {
  return (
    item.project?.key === options.projectKey &&
    !item.archivingAt &&
    (options.showBackgroundWorkspaces || !item.background) &&
    item.indicator === "done" &&
    !item.pinnedAt &&
    item.ref.key !== options.activeWorkspaceKey
  );
}

export function selectArchivableDoneWorkspaces<T extends ArchivableWorkspaceCandidate>(
  workspaces: readonly T[],
  options: {
    projectKey: string;
    activeWorkspaceKey: string | null;
    showBackgroundWorkspaces: boolean;
  },
): T[] {
  return workspaces.filter((item) => isArchivableDoneWorkspace(item, options));
}

export function compareAttentionWorkspaces(
  a: Pick<AttentionWorkspaceCandidate, "indicator" | "lastPromptAt" | "createdAt" | "ref">,
  b: Pick<AttentionWorkspaceCandidate, "indicator" | "lastPromptAt" | "createdAt" | "ref">,
): number {
  const priorityDiff =
    (ATTENTION_PRIORITY[b.indicator] ?? 0) - (ATTENTION_PRIORITY[a.indicator] ?? 0);
  if (priorityDiff !== 0) return priorityDiff;
  const aTime = a.lastPromptAt ?? a.createdAt ?? "";
  const bTime = b.lastPromptAt ?? b.createdAt ?? "";
  if (aTime !== bTime) return aTime < bTime ? 1 : -1;
  return a.ref.key.localeCompare(b.ref.key);
}

export function selectNextAttentionWorkspace<T extends AttentionWorkspaceCandidate>(
  workspaces: readonly T[],
  options: {
    activeWorkspaceKey: string | null;
    showBackgroundWorkspaces: boolean;
  },
): T | null {
  const candidates = workspaces
    .filter(
      (item) =>
        !item.archivingAt &&
        (options.showBackgroundWorkspaces || !item.background) &&
        Boolean(ATTENTION_PRIORITY[item.indicator]),
    )
    .sort(compareAttentionWorkspaces);
  if (candidates.length === 0) return null;

  if (options.activeWorkspaceKey && candidates.length > 1) {
    const idx = candidates.findIndex((item) => item.ref.key === options.activeWorkspaceKey);
    if (idx !== -1) return candidates[(idx + 1) % candidates.length] ?? null;
  }
  return candidates[0] ?? null;
}

export function getVisibleTabIds(options: {
  tabs: readonly { id: string }[];
  showUnassigned: boolean;
}): string[] {
  const ids = options.tabs.map((tab) => tab.id);
  return options.showUnassigned ? [UNASSIGNED_TAB_ID, ...ids] : ids;
}

export function cycleVisibleTabId(
  visibleTabIds: readonly string[],
  activeTabId: string,
  delta: -1 | 1,
): string | null {
  if (visibleTabIds.length === 0) return null;
  const idx = visibleTabIds.indexOf(activeTabId);
  return idx === -1
    ? (visibleTabIds[0] ?? null)
    : (visibleTabIds[(idx + delta + visibleTabIds.length) % visibleTabIds.length] ?? null);
}

export function groupProjectsByHost(
  projects: readonly ProjectRef[],
  hostLabels: ReadonlyMap<string, string>,
  hostOrder: readonly string[],
): { hostId: string; label: string; projects: ProjectRef[] }[] {
  const byHost = new Map<string, ProjectRef[]>();
  for (const project of projects) {
    const list = byHost.get(project.hostId);
    if (list) list.push(project);
    else byHost.set(project.hostId, [project]);
  }
  const groups = Array.from(byHost.entries(), ([hostId, list]) => ({
    hostId,
    label: hostLabels.get(hostId) || hostId,
    projects: list,
  }));
  return sortByCustomOrder(groups, (group) => group.hostId, hostOrder, (a, b) =>
    a.label.toLowerCase().localeCompare(b.label.toLowerCase()),
  );
}

export function shouldAutoFollowWorkspace(input: {
  hostSettingsStatus: string;
  deviceSettingsStatus: string;
  followActiveWorkspace: boolean;
  activeWorkspaceKey: string | null;
  lastFollowedWorkspaceKey: string | null;
  hasLocation: boolean;
}): boolean {
  return (
    input.hostSettingsStatus === "ready" &&
    input.deviceSettingsStatus !== "loading" &&
    input.followActiveWorkspace &&
    Boolean(input.activeWorkspaceKey) &&
    input.hasLocation &&
    input.lastFollowedWorkspaceKey !== input.activeWorkspaceKey
  );
}

export function getProjectReorderGroupKeys(options: {
  projectKey: string;
  activeProjects: readonly ProjectRef[];
  groupedProjects: readonly { hostId: string; projects: readonly ProjectRef[] }[] | null;
}): string[] {
  const list = options.groupedProjects
    ? (options.groupedProjects.find((g) => g.projects.some((p) => p.key === options.projectKey))
        ?.projects ?? [])
    : options.activeProjects;
  return list.map((p) => p.key);
}

export function applyScopedProjectOrder(options: {
  allTabProjectKeys: readonly string[];
  scopedGroupKeys: readonly string[];
  reorderedGroupKeys: readonly string[];
}): string[] {
  if (options.scopedGroupKeys.length === options.allTabProjectKeys.length) {
    return [...options.reorderedGroupKeys];
  }
  const groupSet = new Set(options.scopedGroupKeys);
  let nextIdx = 0;
  return options.allTabProjectKeys.map((key) =>
    groupSet.has(key) ? (options.reorderedGroupKeys[nextIdx++] ?? key) : key,
  );
}

export function shouldShowEmptyState(input: {
  activeProjectCount: number;
  showNoProjectSection: boolean;
  pinnedCount: number;
}): boolean {
  return input.activeProjectCount === 0 && !input.showNoProjectSection && input.pinnedCount === 0;
}

export function buildVisibleWorkspaceForest<T extends { readonly key: string }>(
  orderedWorkspaces: readonly T[],
  childrenByParentKey: ReadonlyMap<string, readonly T[]>,
): { roots: T[]; childrenByParent: Map<string, T[]> } {
  if (childrenByParentKey.size === 0) {
    return { roots: [...orderedWorkspaces], childrenByParent: new Map() };
  }
  const rankByKey = new Map<string, number>();
  for (let i = 0; i < orderedWorkspaces.length; i += 1) rankByKey.set(orderedWorkspaces[i]!.key, i);

  const rawChildrenByParent = new Map<string, T[]>();
  const childKeys = new Set<string>();

  for (const parent of orderedWorkspaces) {
    const rawChildren = childrenByParentKey.get(parent.key);
    if (!rawChildren?.length) continue;
    const visibleChildren = rawChildren
      .filter((child) => child.key !== parent.key && rankByKey.has(child.key))
      .sort((a, b) => rankByKey.get(a.key)! - rankByKey.get(b.key)!);
    if (visibleChildren.length > 0) {
      rawChildrenByParent.set(parent.key, visibleChildren);
      for (const child of visibleChildren) childKeys.add(child.key);
    }
  }

  const visited = new Set<string>();
  const childrenByParent = new Map<string, T[]>();
  const roots: T[] = [];

  const traverse = (node: T) => {
    const candidates = rawChildrenByParent.get(node.key);
    if (!candidates?.length) return;
    const accepted: T[] = [];
    for (const child of candidates) {
      if (visited.has(child.key)) continue;
      visited.add(child.key);
      accepted.push(child);
      traverse(child);
    }
    if (accepted.length > 0) childrenByParent.set(node.key, accepted);
  };

  const visitRoot = (item: T) => {
    visited.add(item.key);
    roots.push(item);
    traverse(item);
  };

  for (const item of orderedWorkspaces) {
    if (!childKeys.has(item.key) && !visited.has(item.key)) visitRoot(item);
  }
  // Promote any unvisited nodes from disconnected parent cycles so nothing ever disappears.
  for (const item of orderedWorkspaces) {
    if (!visited.has(item.key)) visitRoot(item);
  }

  return { roots, childrenByParent };
}

export function shallowEqualRecord<T extends Record<string, unknown>>(
  left: T | null,
  right: T | null,
): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  let leftKeys = 0;
  for (const key in left) {
    leftKeys += 1;
    if (!(key in right) || !Object.is(left[key], right[key])) return false;
  }
  let rightKeys = 0;
  for (const _ in right) rightKeys += 1;
  return leftKeys === rightKeys;
}
