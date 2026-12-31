import type { PluginWorkspaceSnapshot, WorkspaceIndicator } from "@getpaseo/plugin";
import {
  type PluginSidebarViewProps,
  type ProjectRef,
  useHosts,
  useProjects,
  useSettings,
  useTranslation,
  useWorkspace,
  useWorkspaces,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { Icon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import {
  addWorkspaceTab,
  assignProjectToTab,
  deleteWorkspaceTab,
  moveKeyInList,
  moveWorkspaceTab,
  NO_PROJECT_SECTION_KEY,
  reorderKeyList,
  reorderWorkspaceTabs,
  resolveAssignedTabId,
  resolveAssignedTabIdFromSet,
  setProjectOrderForTab,
  setWorkspaceOrderForProject,
  sortByCustomOrder,
  type TabbedSidebarSettings,
  tabbedSidebarDeviceState,
  tabbedSidebarSettings,
  tabbedSidebarSettingsSchema,
  UNASSIGNED_TAB_ID,
  updateWorkspaceTab,
  type WorkspaceTab,
} from "../shared/settings";
import type { MenuAnchor } from "./context-menu";
import {
  ArchiveDoneWorkspacesModal,
  ConfirmArchiveWorkspaceModal,
  RenameWorkspaceModal,
  TabModal,
} from "./modals";
import { ProjectSection } from "./project-section";
import { registerSidebarActionListener, type SidebarActionCommand } from "./sidebar-actions";
import {
  applyScopedProjectOrder,
  ATTENTION_PRIORITY,
  compareAttentionWorkspaces,
  cycleVisibleTabId,
  getProjectReorderGroupKeys,
  getVisibleTabIds,
  groupProjectsByHost,
  isStandaloneWorkspace,
  resolveWorkspaceLocation,
  shouldAutoFollowWorkspace,
  shouldShowEmptyState,
} from "./sidebar-helpers";
import {
  ProjectContextMenu,
  type ProjectMenuTarget,
  WorkspaceContextMenu,
  type WorkspaceMenuTarget,
} from "./sidebar-menus";
import {
  createSidebarTextStyles,
  shallowEqualRecord,
  SidebarContext,
  type SidebarContextValue,
  useSerializedSettingsSave,
  type WorkspaceReorderContext,
} from "./sidebar-ui";
import { type TabActivityTone, TabBar } from "./tab-bar";
import { computeSidebarDensityMetrics, computeSidebarTypography } from "./theme-metrics";
import { messages } from "./translations";
import type { DropEdge } from "./web";
import { WorkspaceRow } from "./workspace-row";
import { compareWorkspaces } from "./workspace-sort";

const DEFAULT_SETTINGS: TabbedSidebarSettings = tabbedSidebarSettingsSchema.parse({});
const EMPTY_STRING_LIST: readonly string[] = [];
const EMPTY_WORKSPACE_REFS: readonly WorkspaceRef[] = [];
const EMPTY_CHILDREN_MAP: ReadonlyMap<string, readonly WorkspaceRef[]> = new Map();

const ACTIVITY_TONE_BY_INDICATOR: Partial<Record<WorkspaceIndicator, Exclude<TabActivityTone, null>>> =
  { failed: "danger", needs_input: "warning", running: "running", waiting: "running" };
const ACTIVITY_PRIORITY: Record<Exclude<TabActivityTone, null>, number> = {
  running: 1,
  warning: 2,
  danger: 3,
};

type ActiveMenu =
  | { kind: "project"; target: ProjectMenuTarget }
  | { kind: "workspace"; target: WorkspaceMenuTarget };

type ActiveModal =
  | { kind: "create-tab"; forProject?: { ref: ProjectRef; name: string } }
  | { kind: "manage-tab"; tabId: string }
  | { kind: "rename"; ref: WorkspaceRef }
  | { kind: "quick-archive"; ref: WorkspaceRef; title: string }
  | { kind: "archive-done"; ref: ProjectRef; name: string };

const staticStyles = StyleSheet.create({
  root: { flex: 1, minHeight: 0 },
  centeredRoot: { flex: 1, minHeight: 0, alignItems: "center", justifyContent: "center", gap: 8 },
  jumpBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  jumpBannerLeft: { flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 },
  jumpBannerText: { flex: 1 },
  jumpBannerAction: { fontWeight: "600", flexShrink: 0 },
  listScroll: { flex: 1 },
  listContent: { paddingHorizontal: 8, paddingTop: 2, paddingBottom: 16 },
  pinnedSection: { paddingBottom: 8 },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 8, paddingRight: 4 },
  sectionHeaderTitle: { fontWeight: "400" },
  hostGroupHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 8,
    paddingTop: 8,
    paddingBottom: 4,
  },
  hostGroupTitle: { fontWeight: "600", flex: 1 },
  noProjectHeader: {
    paddingHorizontal: 8,
    borderRadius: 8,
    marginBottom: 2,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  noProjectTitle: { flex: 1, fontWeight: "400" },
  emptyBox: { paddingHorizontal: 16, paddingVertical: 28, alignItems: "center", gap: 8 },
  emptyTitle: { fontWeight: "600", textAlign: "center" },
  emptyHint: { textAlign: "center" },
  errorBox: { padding: 14, gap: 10 },
  errorActionsRow: { flexDirection: "row", gap: 8 },
  retryButton: { alignSelf: "flex-start", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 7 },
  retryButtonText: { fontWeight: "500" },
});

function selectActiveWorkspaceSummary(workspace: PluginWorkspaceSnapshot) {
  return {
    key: workspace.ref.key,
    project: workspace.project,
    isPinned: Boolean(workspace.pinnedAt),
    isBackground: Boolean(workspace.background),
    isArchiving: Boolean(workspace.archivingAt),
    title: workspace.title,
    name: workspace.name,
  };
}

function mergePreservingHidden(
  visibleOrder: readonly string[],
  savedOrder: readonly string[] | undefined,
): string[] {
  if (!savedOrder?.length) return [...visibleOrder];
  const visibleSet = new Set(visibleOrder);
  const hiddenKeys = savedOrder.filter((key) => !visibleSet.has(key));
  return hiddenKeys.length > 0 ? [...visibleOrder, ...hiddenKeys] : [...visibleOrder];
}

function reorderSavedKeys(
  allVisibleKeys: readonly string[],
  scopedKeys: readonly string[],
  savedOrder: readonly string[] | undefined,
  transform: (liveScoped: readonly string[]) => string[] | null,
): string[] | null {
  const liveScoped = savedOrder?.length
    ? sortByCustomOrder(scopedKeys, (k) => k, savedOrder)
    : scopedKeys;
  const reordered = transform(liveScoped);
  if (!reordered) return null;
  if (scopedKeys.length === allVisibleKeys.length) return mergePreservingHidden(reordered, savedOrder);
  const liveAll = savedOrder?.length
    ? sortByCustomOrder(allVisibleKeys, (k) => k, savedOrder)
    : allVisibleKeys;
  return mergePreservingHidden(
    applyScopedProjectOrder({
      allTabProjectKeys: liveAll,
      scopedGroupKeys: liveScoped,
      reorderedGroupKeys: reordered,
    }),
    savedOrder,
  );
}

function useHostSaveErrorToast(
  saveError: string | null,
  fallbackMessage: string,
  showError: (msg: string) => void,
) {
  const ref = useRef({
    error: saveError,
    prev: null as string | null,
    timer: null as ReturnType<typeof setTimeout> | null,
  });
  ref.current.error = saveError;

  const cancel = () => {
    if (ref.current.timer !== null) {
      clearTimeout(ref.current.timer);
      ref.current.timer = null;
    }
  };

  useEffect(() => {
    if (ref.current.timer !== null && saveError && saveError !== ref.current.prev) {
      cancel();
      showError(saveError);
    }
  }, [saveError, showError]);

  useEffect(() => cancel, []);

  return useCallback(() => {
    cancel();
    ref.current.prev = ref.current.error;
    ref.current.timer = setTimeout(() => {
      ref.current.timer = null;
      showError(ref.current.error ?? fallbackMessage);
    }, 80);
  }, [fallbackMessage, showError]);
}

export function TabbedSidebarView({ theme, layout, navigation, active }: PluginSidebarViewProps) {
  const { t } = useTranslation(messages);
  const toast = useToast();
  const hosts = useHosts();
  const hostSettings = useSettings(tabbedSidebarSettings);
  const deviceSettings = useSettings(tabbedSidebarDeviceState);

  const settings = hostSettings.status === "ready" ? hostSettings.values : DEFAULT_SETTINGS;
  const collapsedProjects =
    deviceSettings.status === "ready" ? deviceSettings.values.collapsedProjects : EMPTY_STRING_LIST;
  const savedActiveTabId =
    deviceSettings.status === "ready" ? deviceSettings.values.activeTabId : UNASSIGNED_TAB_ID;

  const typography = useMemo(() => computeSidebarTypography(theme), [theme]);
  const text = useMemo(() => createSidebarTextStyles(theme, typography), [theme, typography]);
  const metrics = useMemo(
    () => computeSidebarDensityMetrics({ layoutCompact: layout.compact, density: settings.density, typography }),
    [layout.compact, settings.density, typography],
  );

  const activeWorkspaceKey = active.workspace?.key ?? null;
  const activeWorkspaceSummary = useWorkspace(
    active.workspace ?? "",
    selectActiveWorkspaceSummary,
    shallowEqualRecord,
  );

  const [localActiveTabId, setLocalActiveTabId] = useState<string | null>(null);
  const [draggingProjectKey, setDraggingProjectKey] = useState<string | null>(null);
  const [activeMenu, setActiveMenu] = useState<ActiveMenu | null>(null);
  const [activeModal, setActiveModal] = useState<ActiveModal | null>(null);
  const [renamingWorkspaceKey, setRenamingWorkspaceKey] = useState<string | null>(null);

  const handleHostSaveFailed = useHostSaveErrorToast(
    hostSettings.saveError,
    t("sidebar.saveTabSettingsError"),
    toast.error,
  );

  const deviceResetAttemptedRef = useRef(false);
  useEffect(() => {
    if (deviceSettings.status === "invalid" && !deviceSettings.saving && !deviceResetAttemptedRef.current) {
      deviceResetAttemptedRef.current = true;
      void deviceSettings.reset();
    } else if (deviceSettings.status === "ready") {
      deviceResetAttemptedRef.current = false;
    }
  }, [deviceSettings]);

  const enqueueHostSave = useSerializedSettingsSave(hostSettings, handleHostSaveFailed);
  const enqueueDeviceSave = useSerializedSettingsSave(deviceSettings);

  const projects = useProjects({ orderBy: "displayName" });
  const knownProjectKeys = useMemo(() => new Set(projects.map((p) => p.key)), [projects]);
  const validTabIds = useMemo(() => new Set(settings.tabs.map((tab) => tab.id)), [settings.tabs]);
  const collapsedProjectSet = useMemo(() => new Set(collapsedProjects), [collapsedProjects]);

  const { unassignedProjects, projectsByTab } = useMemo(() => {
    const byTab = new Map<string, ProjectRef[]>(settings.tabs.map((tab) => [tab.id, []]));
    const unassigned: ProjectRef[] = [];
    for (const projectRef of projects) {
      const tabId = resolveAssignedTabIdFromSet(projectRef.key, settings.assignments, validTabIds);
      (tabId === UNASSIGNED_TAB_ID ? unassigned : (byTab.get(tabId) ?? unassigned)).push(projectRef);
    }
    for (const [tabId, list] of byTab) {
      byTab.set(tabId, sortByCustomOrder(list, (ref) => ref.key, settings.projectOrderByTab[tabId]));
    }
    return {
      unassignedProjects: sortByCustomOrder(
        unassigned,
        (ref) => ref.key,
        settings.projectOrderByTab[UNASSIGNED_TAB_ID],
      ),
      projectsByTab: byTab,
    };
  }, [projects, settings.assignments, settings.projectOrderByTab, settings.tabs, validTabIds]);

  const needsStandaloneProbe =
    unassignedProjects.length === 0 || (unassignedProjects.length === 1 && settings.showPinnedSection);
  const isRunningDot = (ind: WorkspaceIndicator) =>
    settings.showTabActivityDots && (ind === "running" || ind === "waiting");

  // Single cross-tab status + globally-ordered attention + standalone probe query.
  const statusGroups = useWorkspaces({
    where: (item) => {
      if (item.archivingAt || (!settings.showBackgroundWorkspaces && item.background)) return false;
      return (
        Boolean(ATTENTION_PRIORITY[item.indicator]) ||
        isRunningDot(item.indicator) ||
        (needsStandaloneProbe && isStandaloneWorkspace(item, knownProjectKeys))
      );
    },
    orderBy: (a, b) => {
      const aPri = ATTENTION_PRIORITY[a.indicator] ?? 0;
      const bPri = ATTENTION_PRIORITY[b.indicator] ?? 0;
      return aPri === 0 && bPri === 0 ? 0 : compareAttentionWorkspaces(a, b);
    },
    groupBy: (item) => {
      const isAttention = Boolean(ATTENTION_PRIORITY[item.indicator]);
      const isStandalone = needsStandaloneProbe && isStandaloneWorkspace(item, knownProjectKeys);
      if (isAttention) {
        const loc = resolveWorkspaceLocation(item, knownProjectKeys, settings.assignments, validTabIds);
        const key = `${item.indicator}\0${loc.tabId}\0${loc.sectionKey}`;
        return isStandalone ? ["A", key, "S"] : ["A", key];
      }
      if (isRunningDot(item.indicator)) {
        const loc = resolveWorkspaceLocation(item, knownProjectKeys, settings.assignments, validTabIds);
        const key = `R\0${loc.tabId}`;
        return isStandalone ? [key, "S"] : key;
      }
      return "S";
    },
  });

  const prevTabActivityRef = useRef<Record<string, TabActivityTone>>({});
  const { hasStandaloneOutsideProjects, tabActivity, orderedAttentionTargets } = useMemo(() => {
    const activity: Record<string, TabActivityTone> = {};
    const attentionLocationByKey = new Map<string, { tabId: string; sectionKey: string }>();
    let orderedAttentionRefs: readonly WorkspaceRef[] = EMPTY_WORKSPACE_REFS;
    let hasStandalone = false;

    for (const group of statusGroups) {
      if (group.items.length === 0) continue;
      if (group.key === "A") {
        orderedAttentionRefs = group.items;
        continue;
      }
      if (group.key === "S") {
        hasStandalone = true;
        continue;
      }
      if (group.key.startsWith("R\0")) {
        if (settings.showTabActivityDots) {
          const tabId = group.key.slice(2);
          if (!activity[tabId]) activity[tabId] = "running";
        }
        continue;
      }
      const [indicator, tabId, sectionKey] = group.key.split("\0");
      const ind = indicator as WorkspaceIndicator;
      if (settings.showTabActivityDots && tabId) {
        const tone = ACTIVITY_TONE_BY_INDICATOR[ind];
        if (tone && (!activity[tabId] || ACTIVITY_PRIORITY[tone] > ACTIVITY_PRIORITY[activity[tabId]!])) {
          activity[tabId] = tone;
        }
      }
      if (ATTENTION_PRIORITY[ind] && tabId && sectionKey) {
        for (const ref of group.items) attentionLocationByKey.set(ref.key, { tabId, sectionKey });
      }
    }

    const attention: { ref: WorkspaceRef; tabId: string; sectionKey: string }[] = [];
    for (const ref of orderedAttentionRefs) {
      const loc = attentionLocationByKey.get(ref.key);
      if (loc) attention.push({ ref, tabId: loc.tabId, sectionKey: loc.sectionKey });
    }

    const stableActivity = shallowEqualRecord(prevTabActivityRef.current, activity)
      ? prevTabActivityRef.current
      : (prevTabActivityRef.current = activity);

    return {
      hasStandaloneOutsideProjects: hasStandalone,
      tabActivity: stableActivity,
      orderedAttentionTargets: attention,
    };
  }, [settings.showTabActivityDots, statusGroups]);

  const hasUnassignedContent = unassignedProjects.length > 0 || hasStandaloneOutsideProjects;
  const requestedTabId = localActiveTabId ?? savedActiveTabId;
  const effectiveActiveTabId =
    requestedTabId !== UNASSIGNED_TAB_ID && validTabIds.has(requestedTabId)
      ? requestedTabId
      : hasUnassignedContent
        ? UNASSIGNED_TAB_ID
        : (settings.tabs[0]?.id ?? UNASSIGNED_TAB_ID);

  const isUnassignedActive = effectiveActiveTabId === UNASSIGNED_TAB_ID;
  const showUnassignedTab =
    hasUnassignedContent || (draggingProjectKey !== null && !isUnassignedActive);

  const visibleTabIds = useMemo(
    () => getVisibleTabIds({ tabs: settings.tabs, showUnassigned: showUnassignedTab }),
    [settings.tabs, showUnassignedTab],
  );

  const rawActiveProjects = isUnassignedActive
    ? unassignedProjects
    : (projectsByTab.get(effectiveActiveTabId) ?? []);

  const activeProjectKeySet = useMemo(
    () => new Set(rawActiveProjects.map((project) => project.key)),
    [rawActiveProjects],
  );

  const sectionKeyOf = (item: Pick<PluginWorkspaceSnapshot, "project">) =>
    isUnassignedActive && isStandaloneWorkspace(item, knownProjectKeys)
      ? NO_PROJECT_SECTION_KEY
      : item.project.key;

  // Scoped active-tab query: skips inactive tabs and collapsed projects (except pinned items).
  const activeTabGroups = useWorkspaces({
    where: (item) => {
      if (item.archivingAt || (!settings.showBackgroundWorkspaces && item.background)) return false;
      const pk = item.project?.key;
      if (!pk || !knownProjectKeys.has(pk)) return isUnassignedActive;
      if (!activeProjectKeySet.has(pk)) return false;
      return (settings.showPinnedSection && Boolean(item.pinnedAt)) || !collapsedProjectSet.has(pk);
    },
    orderBy: (a, b) => {
      if (!(settings.showPinnedSection && (a.pinnedAt || b.pinnedAt))) {
        const aKey = sectionKeyOf(a);
        const bKey = sectionKeyOf(b);
        if (aKey !== bKey) return aKey < bKey ? -1 : 1;
      }
      return compareWorkspaces(a, b, settings.sortWorkspacesBy);
    },
    groupBy: (item) => {
      if (settings.showPinnedSection && item.pinnedAt) return "__pinned__";
      const sectionKey = sectionKeyOf(item);
      return settings.nestChildWorkspaces && item.parentWorkspace
        ? [sectionKey, `C\0${sectionKey}\0${item.parentWorkspace.key}`]
        : sectionKey;
    },
  });

  const { workspacesBySection, pinnedWorkspaces, childrenBySection } = useMemo(() => {
    const sections = new Map<string, readonly WorkspaceRef[]>();
    const bySection = settings.nestChildWorkspaces
      ? new Map<string, Map<string, readonly WorkspaceRef[]>>()
      : null;
    let pinned: readonly WorkspaceRef[] = EMPTY_WORKSPACE_REFS;

    for (const group of activeTabGroups) {
      if (group.items.length === 0) continue;
      if (group.key === "__pinned__") pinned = group.items;
      else if (bySection && group.key.startsWith("C\0")) {
        const sep = group.key.indexOf("\0", 2);
        const sectionKey = group.key.slice(2, sep);
        const parentKey = group.key.slice(sep + 1);
        let map = bySection.get(sectionKey);
        if (!map) {
          map = new Map();
          bySection.set(sectionKey, map);
        }
        map.set(parentKey, group.items);
      } else {
        sections.set(group.key, group.items);
      }
    }
    return {
      workspacesBySection: sections,
      pinnedWorkspaces: pinned,
      childrenBySection: bySection,
    };
  }, [activeTabGroups, settings.nestChildWorkspaces]);

  const rawStandaloneWorkspaces =
    workspacesBySection.get(NO_PROJECT_SECTION_KEY) ?? EMPTY_WORKSPACE_REFS;

  const orderedStandaloneWorkspaces = useMemo(() => {
    const order = settings.workspaceOrderByProject[NO_PROJECT_SECTION_KEY];
    if (settings.sortWorkspacesBy !== "custom" || !order?.length) return rawStandaloneWorkspaces;
    return sortByCustomOrder(rawStandaloneWorkspaces, (ref) => ref.key, order);
  }, [rawStandaloneWorkspaces, settings.sortWorkspacesBy, settings.workspaceOrderByProject]);

  const standaloneReorderContext = useMemo<WorkspaceReorderContext | undefined>(
    () =>
      settings.sortWorkspacesBy === "custom"
        ? { projectKey: NO_PROJECT_SECTION_KEY, orderedKeys: orderedStandaloneWorkspaces.map((r) => r.key) }
        : undefined,
    [orderedStandaloneWorkspaces, settings.sortWorkspacesBy],
  );

  const hasAnyStandaloneWorkspaces =
    orderedStandaloneWorkspaces.length > 0 || hasStandaloneOutsideProjects;

  const { hostLabelById, hostOrder, hasMultipleHosts } = useMemo(() => {
    const labels = new Map<string, string>();
    const order: string[] = [];
    let onlineCount = 0;
    for (const host of hosts) {
      labels.set(host.serverId, host.label || host.serverId);
      order.push(host.serverId);
      if (host.status === "online") onlineCount += 1;
    }
    const distinctHostIds = new Set<string>();
    for (const project of projects) distinctHostIds.add(project.hostId);
    for (const workspace of orderedStandaloneWorkspaces) distinctHostIds.add(workspace.hostId);
    return {
      hostLabelById: labels,
      hostOrder: order,
      hasMultipleHosts: distinctHostIds.size > 1 || onlineCount > 1,
    };
  }, [hosts, orderedStandaloneWorkspaces, projects]);

  const shouldShowHostBadge =
    settings.showHostBadge === "always" || (settings.showHostBadge === "auto" && hasMultipleHosts);

  const groupedUnassignedProjects = useMemo(
    () =>
      isUnassignedActive && settings.groupUnassignedByHost && hasMultipleHosts && unassignedProjects.length > 0
        ? groupProjectsByHost(unassignedProjects, hostLabelById, hostOrder)
        : null,
    [hasMultipleHosts, hostLabelById, hostOrder, isUnassignedActive, settings.groupUnassignedByHost, unassignedProjects],
  );

  const activeProjects = useMemo(
    () => (groupedUnassignedProjects ? groupedUnassignedProjects.flatMap((g) => g.projects) : rawActiveProjects),
    [groupedUnassignedProjects, rawActiveProjects],
  );

  const isActiveWorkspaceVisible = Boolean(
    activeWorkspaceSummary &&
      !activeWorkspaceSummary.isArchiving &&
      (settings.showBackgroundWorkspaces || !activeWorkspaceSummary.isBackground),
  );

  const activeWorkspaceLocation = useMemo(
    () =>
      activeWorkspaceSummary && isActiveWorkspaceVisible
        ? resolveWorkspaceLocation(activeWorkspaceSummary, knownProjectKeys, settings.assignments, validTabIds)
        : null,
    [activeWorkspaceSummary, isActiveWorkspaceVisible, knownProjectKeys, settings.assignments, validTabIds],
  );

  const live = {
    navigation,
    activeProjects,
    groupedUnassignedProjects,
    effectiveActiveTabId,
    orderedStandaloneWorkspaces,
    unassignedCount: unassignedProjects.length,
    hasAnyStandaloneWorkspaces,
    collapsedProjectSet,
    visibleTabIds,
    orderedAttentionTargets,
    activeWorkspaceKey,
    createTabOpen: activeModal?.kind === "create-tab",
    t,
    toast,
  };
  const liveRef = useRef(live);
  liveRef.current = live;

  const actions = useMemo(() => {
    const persistActiveTab = (tabId: string) => {
      setLocalActiveTabId(tabId);
      void enqueueDeviceSave((cur) => (cur.activeTabId === tabId ? null : { ...cur, activeTabId: tabId }));
    };

    const revealLocation = (location: { tabId: string; sectionKey: string }) => {
      const needTab = liveRef.current.effectiveActiveTabId !== location.tabId;
      const needExpand = liveRef.current.collapsedProjectSet.has(location.sectionKey);
      if (needTab) setLocalActiveTabId(location.tabId);
      if (!needTab && !needExpand) return;
      void enqueueDeviceSave((cur) => {
        const nextTabId = needTab ? location.tabId : cur.activeTabId;
        const hasCollapsed = needExpand && cur.collapsedProjects.includes(location.sectionKey);
        if (nextTabId === cur.activeTabId && !hasCollapsed) return null;
        return {
          ...cur,
          activeTabId: nextTabId,
          collapsedProjects: hasCollapsed
            ? cur.collapsedProjects.filter((k) => k !== location.sectionKey)
            : cur.collapsedProjects,
        };
      });
    };

    const assignProject = async (projectKey: string, tabId: string) => {
      const before = liveRef.current;
      const { t: tr, toast: to } = before;
      const wasLastUnassigned =
        before.effectiveActiveTabId === UNASSIGNED_TAB_ID &&
        before.unassignedCount === 1 &&
        !before.hasAnyStandaloneWorkspaces &&
        tabId !== UNASSIGNED_TAB_ID;
      let destinationName = tabId === UNASSIGNED_TAB_ID ? tr("sidebar.unassigned") : "";
      let moved = false;
      const ok = await enqueueHostSave((cur) => {
        if (tabId !== UNASSIGNED_TAB_ID) {
          const targetTab = cur.tabs.find((tab) => tab.id === tabId);
          if (!targetTab) return null;
          destinationName = targetTab.name;
        }
        if (resolveAssignedTabId(projectKey, cur) === tabId) return null;
        moved = true;
        return assignProjectToTab(cur, projectKey, tabId);
      });
      if (ok && moved) {
        to.show(tr("sidebar.movedProjectToast", { name: destinationName }), { variant: "success" });
        if (wasLastUnassigned) persistActiveTab(tabId);
      }
    };

    const updateScopedProjectOrder = (
      projectKey: string,
      transform: (scopedKeys: readonly string[]) => string[] | null,
    ) => {
      const { activeProjects: list, groupedUnassignedProjects: grouped, effectiveActiveTabId: tabId } =
        liveRef.current;
      const scopedKeys = getProjectReorderGroupKeys({ projectKey, activeProjects: list, groupedProjects: grouped });
      const allKeys = list.map((r) => r.key);
      return enqueueHostSave((cur) => {
        const nextOrder = reorderSavedKeys(allKeys, scopedKeys, cur.projectOrderByTab[tabId], transform);
        return nextOrder ? setProjectOrderForTab(cur, tabId, nextOrder) : null;
      });
    };

    const onReorderWorkspaces = (projectKey: string, orderedWorkspaceKeys: readonly string[]) => {
      void enqueueHostSave((cur) =>
        setWorkspaceOrderForProject(
          cur,
          projectKey,
          mergePreservingHidden(orderedWorkspaceKeys, cur.workspaceOrderByProject[projectKey]),
        ),
      );
    };

    return {
      persistActiveTab,
      revealLocation,
      assignProject,
      closeModal: () => setActiveModal(null),
      openCreateTab: () => setActiveModal({ kind: "create-tab" }),
      openManageTab: (tabId: string) => setActiveModal({ kind: "manage-tab", tabId }),
      dropProjectOnTab: (projectKey: string, tabId: string) => {
        setDraggingProjectKey(null);
        void assignProject(projectKey, tabId);
      },
      reorderTab: (draggedTabId: string, targetTabId: string, edge: DropEdge) => {
        void enqueueHostSave((cur) => reorderWorkspaceTabs(cur, draggedTabId, targetTabId, edge));
      },
      moveProjectPosition: async (projectKey: string, direction: -1 | 1) => {
        await updateScopedProjectOrder(projectKey, (scoped) => moveKeyInList(scoped, projectKey, direction));
      },
      moveWorkspacePosition: async (
        projectKey: string,
        workspaceKey: string,
        orderedKeys: readonly string[],
        direction: -1 | 1,
      ) => {
        await enqueueHostSave((cur) => {
          const nextOrder = reorderSavedKeys(
            orderedKeys,
            orderedKeys,
            cur.workspaceOrderByProject[projectKey],
            (scoped) => moveKeyInList(scoped, workspaceKey, direction),
          );
          return nextOrder ? setWorkspaceOrderForProject(cur, projectKey, nextOrder) : null;
        });
      },
      reorderStandaloneWorkspace: (draggedKey: string, targetKey: string, edge: DropEdge) => {
        const nextOrder = reorderKeyList(
          liveRef.current.orderedStandaloneWorkspaces.map((r) => r.key),
          draggedKey,
          targetKey,
          edge,
        );
        if (nextOrder) onReorderWorkspaces(NO_PROJECT_SECTION_KEY, nextOrder);
      },
      context: {
        onOpenWorkspace: (ref: WorkspaceRef) => liveRef.current.navigation.openWorkspace(ref),
        onOpenProject: (ref: ProjectRef) => liveRef.current.navigation.openProject(ref),
        onFinishWorkspaceRename: () => setRenamingWorkspaceKey(null),
        onDragStart: () => setActiveMenu(null),
        onToggleCollapse: (projectKey: string) => {
          void enqueueDeviceSave((cur) => ({
            ...cur,
            collapsedProjects: cur.collapsedProjects.includes(projectKey)
              ? cur.collapsedProjects.filter((key) => key !== projectKey)
              : [...cur.collapsedProjects, projectKey],
          }));
        },
        onOpenProjectMenu: (ref: ProjectRef, anchor: MenuAnchor) =>
          setActiveMenu({ kind: "project", target: { ref, anchor } }),
        onOpenWorkspaceMenu: (ref: WorkspaceRef, anchor: MenuAnchor, reorderContext?: WorkspaceReorderContext) =>
          setActiveMenu({ kind: "workspace", target: { ref, anchor, reorderContext } }),
        onQuickArchiveWorkspace: (ref: WorkspaceRef, title: string) =>
          setActiveModal({ kind: "quick-archive", ref, title }),
        onReorderProject: (draggedKey: string, targetKey: string, edge: DropEdge) => {
          setDraggingProjectKey(null);
          void updateScopedProjectOrder(targetKey, (scoped) =>
            scoped.includes(draggedKey) ? reorderKeyList(scoped, draggedKey, targetKey, edge) : null,
          );
        },
        onReorderWorkspaces,
        onDragProjectChange: setDraggingProjectKey,
      },
    };
  }, [enqueueDeviceSave, enqueueHostSave]);

  const lastAutoFollowedRef = useRef<{ key: string; tabId: string } | null>(null);
  useEffect(() => {
    if (!activeWorkspaceKey) {
      lastAutoFollowedRef.current = null;
      return;
    }
    if (!activeWorkspaceLocation) return;
    // Wait for projects to hydrate if the active workspace belongs to a project not yet loaded.
    if (
      activeWorkspaceSummary?.project &&
      !knownProjectKeys.has(activeWorkspaceSummary.project.key) &&
      projects.length === 0
    ) {
      return;
    }
    const prev = lastAutoFollowedRef.current;
    const upgradedFromUnassigned =
      prev?.key === activeWorkspaceKey &&
      prev.tabId === UNASSIGNED_TAB_ID &&
      activeWorkspaceLocation.tabId !== UNASSIGNED_TAB_ID;
    if (
      !shouldAutoFollowWorkspace({
        hostSettingsStatus: hostSettings.status,
        deviceSettingsStatus: deviceSettings.status,
        followActiveWorkspace: settings.followActiveWorkspace,
        activeWorkspaceKey,
        lastFollowedWorkspaceKey: upgradedFromUnassigned ? null : (prev?.key ?? null),
        hasLocation: true,
      })
    ) {
      return;
    }
    lastAutoFollowedRef.current = { key: activeWorkspaceKey, tabId: activeWorkspaceLocation.tabId };
    actions.revealLocation(activeWorkspaceLocation);
  }, [
    actions,
    activeWorkspaceKey,
    activeWorkspaceLocation,
    activeWorkspaceSummary?.project,
    deviceSettings.status,
    hostSettings.status,
    knownProjectKeys,
    projects.length,
    settings.followActiveWorkspace,
  ]);

  const actionsReady = hostSettings.status === "ready" && deviceSettings.status !== "loading";
  useEffect(() => {
    if (!actionsReady) return;
    return registerSidebarActionListener((command: SidebarActionCommand) => {
      const cur = liveRef.current;
      if (command.type === "tab.next" || command.type === "tab.previous") {
        const next = cycleVisibleTabId(
          cur.visibleTabIds,
          cur.effectiveActiveTabId,
          command.type === "tab.next" ? 1 : -1,
        );
        if (next) actions.persistActiveTab(next);
      } else if (command.type === "tab.select") {
        const target = cur.visibleTabIds[command.index];
        if (target) actions.persistActiveTab(target);
      } else if (command.type === "attention.next") {
        const list = cur.orderedAttentionTargets;
        if (list.length === 0) {
          cur.toast.show(cur.t("sidebar.noAttentionToast"), { variant: "info" });
          return;
        }
        const idx =
          cur.activeWorkspaceKey && list.length > 1
            ? list.findIndex((entry) => entry.ref.key === cur.activeWorkspaceKey)
            : -1;
        const target = list[idx !== -1 ? (idx + 1) % list.length : 0]!;
        actions.revealLocation({ tabId: target.tabId, sectionKey: target.sectionKey });
        cur.navigation.openWorkspace(target.ref);
      } else if (command.type === "tab.create" && !cur.createTabOpen) {
        actions.openCreateTab();
      }
    });
  }, [actions, actionsReady]);

  // Clear stale local tab selection or manage-tab modal if the tab was deleted externally.
  useEffect(() => {
    if (hostSettings.status !== "ready") return;
    if (localActiveTabId && localActiveTabId !== UNASSIGNED_TAB_ID && !validTabIds.has(localActiveTabId)) {
      setLocalActiveTabId(null);
    }
    if (activeModal?.kind === "manage-tab" && !validTabIds.has(activeModal.tabId)) {
      setActiveModal(null);
    }
  }, [activeModal, hostSettings.status, localActiveTabId, validTabIds]);

  const sidebarContextValue = useMemo<SidebarContextValue>(
    () => ({
      theme,
      compact: layout.compact,
      typography,
      metrics,
      text,
      t,
      sortWorkspacesBy: settings.sortWorkspacesBy,
      nestChildWorkspaces: settings.nestChildWorkspaces,
      showStatusText: settings.showStatusText,
      showBranch: settings.showBranch,
      showDiffStat: settings.showDiffStat,
      showLabels: settings.showLabels,
      showLastActivity: settings.showLastActivity,
      ...actions.context,
    }),
    [
      actions,
      layout.compact,
      metrics,
      settings.nestChildWorkspaces,
      settings.showBranch,
      settings.showDiffStat,
      settings.showLabels,
      settings.showLastActivity,
      settings.showStatusText,
      settings.sortWorkspacesBy,
      t,
      text,
      theme,
      typography,
    ],
  );

  if (hostSettings.status === "loading") {
    return (
      <View style={staticStyles.centeredRoot}>
        <ActivityIndicator color={theme.colors.accent} />
        <Text style={[staticStyles.emptyHint, text.tabMuted]}>{t("sidebar.loadingTabs")}</Text>
      </View>
    );
  }

  if (hostSettings.status !== "ready") {
    const errorButton = (label: string, onPress: () => void, disabled = false) => (
      <Pressable
        accessibilityRole="button"
        disabled={disabled}
        style={[
          staticStyles.retryButton,
          { backgroundColor: theme.colors.surface2, opacity: disabled ? 0.45 : 1 },
        ]}
        onPress={onPress}
      >
        <Text style={[staticStyles.retryButtonText, text.tab]}>{label}</Text>
      </Pressable>
    );
    return (
      <View style={staticStyles.errorBox}>
        <Text style={text.tabDanger}>{t("sidebar.loadTabsError", { error: hostSettings.error })}</Text>
        {hostSettings.saveError ? (
          <Text style={text.tabDanger}>
            {t("settings.saveFailed", { error: hostSettings.saveError })}
          </Text>
        ) : null}
        <View style={staticStyles.errorActionsRow}>
          {errorButton(t("sidebar.retry"), () => void hostSettings.reload(), hostSettings.saving)}
          {hostSettings.status === "invalid"
            ? errorButton(t("sidebar.resetTabs"), () => void hostSettings.reset(), hostSettings.saving)
            : null}
        </View>
      </View>
    );
  }

  const isActiveWorkspaceHidden = Boolean(
    activeWorkspaceSummary &&
      activeWorkspaceLocation &&
      (activeWorkspaceLocation.tabId !== effectiveActiveTabId ||
        (!(activeWorkspaceSummary.isPinned && settings.showPinnedSection) &&
          collapsedProjectSet.has(activeWorkspaceLocation.sectionKey))),
  );

  const activeCustomTab = settings.tabs.find((tab) => tab.id === effectiveActiveTabId) ?? null;
  const noProjectCollapsed = collapsedProjectSet.has(NO_PROJECT_SECTION_KEY);
  const showNoProjectSection = isUnassignedActive && orderedStandaloneWorkspaces.length > 0;
  const activeWorkspaceTitle = activeWorkspaceSummary
    ? activeWorkspaceSummary.title?.trim() || activeWorkspaceSummary.name
    : "";
  const activeProjectKey = activeWorkspaceSummary
    ? activeWorkspaceSummary.isPinned && settings.showPinnedSection
      ? null
      : (activeWorkspaceSummary.project?.key ?? null)
    : undefined;
  const managingTabIndex =
    activeModal?.kind === "manage-tab"
      ? settings.tabs.findIndex((tab) => tab.id === activeModal.tabId)
      : -1;
  const managingTab = managingTabIndex >= 0 ? (settings.tabs[managingTabIndex] ?? null) : null;

  const renderProjectSection = (
    projectRef: ProjectRef,
    showBadge: boolean,
    dragScopeId: string = effectiveActiveTabId,
  ) => {
    const sectionWorkspaces = workspacesBySection.get(projectRef.key) ?? EMPTY_WORKSPACE_REFS;
    const projectActiveKey =
      activeProjectKey === undefined || activeProjectKey === projectRef.key ? activeWorkspaceKey : null;
    const projectRenamingKey =
      renamingWorkspaceKey && sectionWorkspaces.some((w) => w.key === renamingWorkspaceKey)
        ? renamingWorkspaceKey
        : null;
    return (
      <ProjectSection
        key={projectRef.key}
        projectRef={projectRef}
        tabId={dragScopeId}
        hostLabel={hostLabelById.get(projectRef.hostId) ?? null}
        showHostBadge={showBadge}
        workspaces={sectionWorkspaces}
        childrenByParentKey={childrenBySection?.get(projectRef.key) ?? EMPTY_CHILDREN_MAP}
        workspaceOrder={settings.workspaceOrderByProject[projectRef.key]}
        activeWorkspaceKey={projectActiveKey}
        renamingWorkspaceKey={projectRenamingKey}
        collapsed={collapsedProjectSet.has(projectRef.key)}
      />
    );
  };

  const projectMenuGroupKeys =
    activeMenu?.kind === "project"
      ? getProjectReorderGroupKeys({
          projectKey: activeMenu.target.ref.key,
          activeProjects,
          groupedProjects: groupedUnassignedProjects,
        })
      : EMPTY_STRING_LIST;

  return (
    <SidebarContext.Provider value={sidebarContextValue}>
      <View style={staticStyles.root}>
        <TabBar
          compactTabs={settings.compactTabs}
          tabs={settings.tabs}
          activeTabId={effectiveActiveTabId}
          unassignedCount={unassignedProjects.length}
          showUnassigned={showUnassignedTab}
          tabActivity={tabActivity}
          onSelectTab={actions.persistActiveTab}
          onCreateTab={actions.openCreateTab}
          onManageTab={actions.openManageTab}
          onDropProjectOnTab={actions.dropProjectOnTab}
          onReorderTab={actions.reorderTab}
        />

        {isActiveWorkspaceHidden && activeWorkspaceLocation ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("sidebar.jumpToActiveA11y", { title: activeWorkspaceTitle })}
            onPress={() => actions.revealLocation(activeWorkspaceLocation)}
            style={[
              staticStyles.jumpBanner,
              { borderBottomColor: theme.colors.border, backgroundColor: theme.colors.surface1 },
            ]}
          >
            <View style={staticStyles.jumpBannerLeft}>
              <Icon name="Crosshair" size={metrics.smallIconSize} color={theme.colors.accent} />
              <Text numberOfLines={1} style={[staticStyles.jumpBannerText, text.smMuted]}>
                {t("sidebar.jumpToActiveLabel", { title: activeWorkspaceTitle })}
              </Text>
            </View>
            <Text style={[staticStyles.jumpBannerAction, text.smAccent]}>{t("sidebar.jumpToActive")}</Text>
          </Pressable>
        ) : null}

        <ScrollView style={staticStyles.listScroll} contentContainerStyle={staticStyles.listContent}>
          {pinnedWorkspaces.length > 0 ? (
            <View style={staticStyles.pinnedSection}>
              <View style={[staticStyles.sectionHeader, { minHeight: metrics.headerMinHeight }]}>
                <Text accessibilityRole="header" style={[staticStyles.sectionHeaderTitle, text.smMuted]}>
                  {t("sidebar.pinned")}
                </Text>
              </View>
              {pinnedWorkspaces.map((workspaceRef) => (
                <WorkspaceRow
                  key={workspaceRef.key}
                  reference={workspaceRef}
                  isSelected={activeWorkspaceKey === workspaceRef.key}
                  showProjectContext
                  hostLabel={shouldShowHostBadge ? (hostLabelById.get(workspaceRef.hostId) ?? null) : null}
                  isRenaming={renamingWorkspaceKey === workspaceRef.key}
                />
              ))}
            </View>
          ) : null}

          {groupedUnassignedProjects ? (
            groupedUnassignedProjects.map((group) => (
              <View key={group.hostId}>
                <View style={staticStyles.hostGroupHeader}>
                  <Icon name="Server" size={metrics.smallIconSize} color={theme.colors.foregroundMuted} />
                  <Text accessibilityRole="header" numberOfLines={1} style={[staticStyles.hostGroupTitle, text.smMuted]}>
                    {group.label}
                  </Text>
                </View>
                {group.projects.map((projectRef) =>
                  renderProjectSection(
                    projectRef,
                    settings.showHostBadge === "always",
                    `${effectiveActiveTabId}\0${group.hostId}`,
                  ),
                )}
              </View>
            ))
          ) : activeProjects.length > 0 ? (
            activeProjects.map((projectRef) => renderProjectSection(projectRef, shouldShowHostBadge))
          ) : shouldShowEmptyState({
              activeProjectCount: activeProjects.length,
              showNoProjectSection,
              pinnedCount: pinnedWorkspaces.length,
            }) ? (
            <View style={staticStyles.emptyBox}>
              <Icon name="FolderOpen" size={20} color={theme.colors.foregroundMuted} />
              <Text style={[staticStyles.emptyTitle, text.base]}>
                {activeCustomTab
                  ? t("sidebar.emptyTabTitle", { name: activeCustomTab.name })
                  : t("sidebar.noProjectsTitle")}
              </Text>
              <Text style={[staticStyles.emptyHint, text.tabMuted]}>
                {t(activeCustomTab ? "sidebar.emptyTabHint" : "sidebar.noProjectsHint")}
              </Text>
            </View>
          ) : null}

          {showNoProjectSection ? (
            <View style={noProjectCollapsed ? undefined : { paddingBottom: metrics.projectBlockPaddingBottom }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t(
                  noProjectCollapsed ? "sidebar.expandSectionA11y" : "sidebar.collapseSectionA11y",
                  { name: t("sidebar.noProject") },
                )}
                onPress={() => actions.context.onToggleCollapse(NO_PROJECT_SECTION_KEY)}
                style={[
                  staticStyles.noProjectHeader,
                  { minHeight: metrics.headerMinHeight, paddingVertical: metrics.projectPaddingVertical },
                ]}
              >
                <Icon name="FolderX" size={metrics.iconSize} color={theme.colors.foregroundMuted} />
                <Text numberOfLines={1} style={[staticStyles.noProjectTitle, text.baseMuted]}>
                  {t("sidebar.noProject")}
                </Text>
                <Icon
                  name={noProjectCollapsed ? "ChevronRight" : "ChevronDown"}
                  size={metrics.smallIconSize}
                  color={theme.colors.foregroundMuted}
                />
              </Pressable>

              {!noProjectCollapsed
                ? orderedStandaloneWorkspaces.map((workspaceRef) => (
                    <WorkspaceRow
                      key={workspaceRef.key}
                      reference={workspaceRef}
                      projectKey={NO_PROJECT_SECTION_KEY}
                      isSelected={activeWorkspaceKey === workspaceRef.key}
                      hostLabel={shouldShowHostBadge ? (hostLabelById.get(workspaceRef.hostId) ?? null) : null}
                      draggable
                      reorderContext={standaloneReorderContext}
                      isRenaming={renamingWorkspaceKey === workspaceRef.key}
                      onReorderWorkspace={actions.reorderStandaloneWorkspace}
                    />
                  ))
                : null}
            </View>
          ) : null}
        </ScrollView>

        {activeMenu?.kind === "project" ? (
          <ProjectContextMenu
            target={activeMenu.target}
            currentTabId={resolveAssignedTabIdFromSet(activeMenu.target.ref.key, settings.assignments, validTabIds)}
            tabs={settings.tabs}
            projectIndex={projectMenuGroupKeys.indexOf(activeMenu.target.ref.key)}
            projectCount={projectMenuGroupKeys.length}
            activeWorkspaceKey={activeWorkspaceKey}
            showBackgroundWorkspaces={settings.showBackgroundWorkspaces}
            saving={hostSettings.saving}
            onClose={actions.context.onDragStart}
            onNewWorkspace={actions.context.onOpenProject}
            onOpenArchiveDone={(project) => setActiveModal({ kind: "archive-done", ...project })}
            onAssignTab={actions.assignProject}
            onCreateTabForProject={(forProject) => setActiveModal({ kind: "create-tab", forProject })}
            onMovePosition={actions.moveProjectPosition}
          />
        ) : activeMenu?.kind === "workspace" ? (
          <WorkspaceContextMenu
            target={activeMenu.target}
            savedProjectWorkspaceOrder={
              activeMenu.target.reorderContext
                ? settings.workspaceOrderByProject[activeMenu.target.reorderContext.projectKey]
                : undefined
            }
            saving={hostSettings.saving}
            onClose={actions.context.onDragStart}
            onStartRename={(ref) => {
              if (Platform.OS === "web" && !layout.compact) setRenamingWorkspaceKey(ref.key);
              else setActiveModal({ kind: "rename", ref });
            }}
            onMoveWorkspacePosition={actions.moveWorkspacePosition}
          />
        ) : null}

        {activeModal?.kind === "create-tab" ? (
          <TabModal
            tab={null}
            targetProjectName={activeModal.forProject?.name ?? null}
            saving={hostSettings.saving}
            onClose={actions.closeModal}
            onCreate={async (name, appearance) => {
              const targetProject = activeModal.forProject;
              let createdTab: WorkspaceTab | null = null;
              const ok = await enqueueHostSave((cur) => {
                const created = addWorkspaceTab(cur, name, appearance);
                if (!created) return null;
                createdTab = created.tab;
                return targetProject
                  ? assignProjectToTab(created.next, targetProject.ref.key, created.tab.id)
                  : created.next;
              });
              if (ok && createdTab) {
                const resolvedTab = createdTab as WorkspaceTab;
                setActiveModal(null);
                actions.persistActiveTab(resolvedTab.id);
                if (targetProject) {
                  toast.show(t("sidebar.movedProjectToast", { name: resolvedTab.name }), { variant: "success" });
                }
              }
            }}
          />
        ) : activeModal?.kind === "manage-tab" && managingTab ? (
          <TabModal
            tab={managingTab}
            tabIndex={managingTabIndex}
            tabCount={settings.tabs.length}
            saving={hostSettings.saving}
            onClose={actions.closeModal}
            onSave={async (tabId, patch) => {
              if (await enqueueHostSave((cur) => updateWorkspaceTab(cur, tabId, patch))) setActiveModal(null);
            }}
            onMove={async (tabId, direction) => {
              await enqueueHostSave((cur) => moveWorkspaceTab(cur, tabId, direction));
            }}
            onDelete={async (tabId) => {
              let fallbackTabId = UNASSIGNED_TAB_ID;
              const ok = await enqueueHostSave((cur) => {
                const next = deleteWorkspaceTab(cur, tabId);
                const willHaveUnassigned =
                  hasUnassignedContent || Object.values(cur.assignments).includes(tabId);
                fallbackTabId = willHaveUnassigned
                  ? UNASSIGNED_TAB_ID
                  : (next.tabs[0]?.id ?? UNASSIGNED_TAB_ID);
                return next;
              });
              if (ok) {
                setActiveModal(null);
                if (effectiveActiveTabId === tabId) actions.persistActiveTab(fallbackTabId);
              }
            }}
          />
        ) : activeModal?.kind === "rename" ? (
          <RenameWorkspaceModal reference={activeModal.ref} onClose={actions.closeModal} />
        ) : activeModal?.kind === "quick-archive" ? (
          <ConfirmArchiveWorkspaceModal target={activeModal} onClose={actions.closeModal} />
        ) : activeModal?.kind === "archive-done" ? (
          <ArchiveDoneWorkspacesModal
            target={activeModal}
            activeWorkspaceKey={activeWorkspaceKey}
            showBackgroundWorkspaces={settings.showBackgroundWorkspaces}
            onClose={actions.closeModal}
          />
        ) : null}
      </View>
    </SidebarContext.Provider>
  );
}
