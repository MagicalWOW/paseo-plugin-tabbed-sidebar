import type { PluginWorkspaceSnapshot, WorkspaceIndicator } from "@getpaseo/plugin";
import {
  type PluginSidebarViewProps,
  type ProjectRef,
  type SettingsState,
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
import type { ZodType, output as ZodOutput } from "zod";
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
  type TabbedWorkspacesSettings,
  tabbedWorkspacesDeviceState,
  tabbedWorkspacesSettings,
  tabbedWorkspacesSettingsSchema,
  UNASSIGNED_TAB_ID,
  updateWorkspaceTab,
  type WorkspaceTab,
  type WorkspaceTabAppearance,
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
  SidebarContext,
  type SidebarContextValue,
  type WorkspaceReorderContext,
} from "./sidebar-ui";
import { type TabActivityTone, TabBar } from "./tab-bar";
import { computeSidebarDensityMetrics, computeSidebarTypography } from "./theme-metrics";
import { messages } from "./translations";
import type { DropEdge } from "./web";
import { WorkspaceRow } from "./workspace-row";
import { compareWorkspaces } from "./workspace-sort";

const DEFAULT_SETTINGS: TabbedWorkspacesSettings = tabbedWorkspacesSettingsSchema.parse({});
const EMPTY_STRING_LIST: readonly string[] = [];
const EMPTY_WORKSPACE_REFS: readonly WorkspaceRef[] = [];
const EMPTY_CHILDREN_MAP: ReadonlyMap<string, readonly WorkspaceRef[]> = new Map();

const ACTIVITY_TONE_BY_INDICATOR: Partial<Record<WorkspaceIndicator, Exclude<TabActivityTone, null>>> =
  { failed: "danger", needs_input: "warning", running: "running" };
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
    title: workspace.title,
    name: workspace.name,
  };
}

function useSerializedSettingsSave<Schema extends ZodType>(
  state: SettingsState<Schema>,
  onSaveFailed?: () => void,
) {
  type Value = ZodOutput<Schema>;
  const stateRef = useRef(state);
  stateRef.current = state;
  const onFailRef = useRef(onSaveFailed);
  onFailRef.current = onSaveFailed;

  const queueRef = useRef<{ updater: (current: Value) => Value | null; resolve: (ok: boolean) => void }[]>([]);
  const inFlightRef = useRef(false);
  const awaitingRevRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const flushRef = useRef<() => void>(() => {});

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const flush = useCallback(() => {
    if (!mountedRef.current || inFlightRef.current || queueRef.current.length === 0) return;

    const cur = stateRef.current;
    if (cur.status !== "ready") {
      for (const item of queueRef.current.splice(0)) item.resolve(false);
      return;
    }
    if (cur.saving) return;

    if (awaitingRevRef.current !== null && cur.revision === awaitingRevRef.current) {
      if (timerRef.current === null) {
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          awaitingRevRef.current = null;
          flushRef.current();
        }, 250);
      }
      return;
    }

    awaitingRevRef.current = null;
    clearTimer();

    const batch = queueRef.current.splice(0);
    let nextValues = cur.values;
    let changed = false;
    try {
      for (const entry of batch) {
        const updated = entry.updater(nextValues);
        if (updated !== null) {
          nextValues = updated;
          changed = true;
        }
      }
    } catch {
      for (const entry of batch) entry.resolve(false);
      if (mountedRef.current) onFailRef.current?.();
      if (mountedRef.current && queueRef.current.length > 0) void Promise.resolve().then(flushRef.current);
      return;
    }

    if (!changed) {
      for (const entry of batch) entry.resolve(true);
      if (mountedRef.current && queueRef.current.length > 0) void Promise.resolve().then(flushRef.current);
      return;
    }

    const revUsed = cur.revision;
    inFlightRef.current = true;
    void cur
      .save(nextValues, revUsed)
      .then((ok) => ok, () => false)
      .then((ok) => {
        inFlightRef.current = false;
        for (const entry of batch) entry.resolve(ok);
        if (!mountedRef.current) return;
        const latest = stateRef.current;
        if (!ok || (latest.status === "ready" && latest.revision !== revUsed)) {
          awaitingRevRef.current = null;
          clearTimer();
          if (!ok) onFailRef.current?.();
          if (queueRef.current.length > 0) void Promise.resolve().then(flushRef.current);
        } else {
          awaitingRevRef.current = revUsed;
          if (queueRef.current.length > 0 && timerRef.current === null) {
            timerRef.current = setTimeout(() => {
              timerRef.current = null;
              awaitingRevRef.current = null;
              flushRef.current();
            }, 250);
          }
        }
      });
  }, [clearTimer]);

  flushRef.current = flush;

  const readyRevision = state.status === "ready" ? state.revision : null;
  useEffect(() => {
    if (
      state.status === "ready" &&
      !state.saving &&
      (awaitingRevRef.current === null || state.revision !== awaitingRevRef.current)
    ) {
      awaitingRevRef.current = null;
      clearTimer();
      flush();
    }
  }, [clearTimer, flush, readyRevision, state.saving, state.status]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimer();
      for (const item of queueRef.current.splice(0)) item.resolve(false);
    };
  }, [clearTimer]);

  return useCallback(
    (updater: (current: Value) => Value | null): Promise<boolean> => {
      if (stateRef.current.status !== "ready") return Promise.resolve(false);
      return new Promise<boolean>((resolve) => {
        queueRef.current.push({ updater, resolve });
        flush();
      });
    },
    [flush],
  );
}

export function TabbedSidebarView({ theme, layout, navigation, active }: PluginSidebarViewProps) {
  const { t } = useTranslation(messages);
  const toast = useToast();
  const hosts = useHosts();
  const hostSettings = useSettings(tabbedWorkspacesSettings);
  const deviceSettings = useSettings(tabbedWorkspacesDeviceState);

  const settings = hostSettings.status === "ready" ? hostSettings.values : DEFAULT_SETTINGS;
  const collapsedProjects =
    deviceSettings.status === "ready" ? deviceSettings.values.collapsedProjects : EMPTY_STRING_LIST;
  const savedActiveTabId =
    deviceSettings.status === "ready" ? deviceSettings.values.activeTabId : UNASSIGNED_TAB_ID;

  const typography = useMemo(() => computeSidebarTypography(theme), [theme]);
  const text = useMemo(() => createSidebarTextStyles(theme, typography), [theme, typography]);
  const metrics = useMemo(
    () =>
      computeSidebarDensityMetrics({
        layoutCompact: layout.compact,
        density: settings.density,
        typography,
      }),
    [layout.compact, settings.density, typography],
  );

  const activeWorkspaceKey = active.workspace?.key ?? null;
  const activeWorkspaceSummary = useWorkspace(active.workspace ?? "", selectActiveWorkspaceSummary);

  const [localActiveTabId, setLocalActiveTabId] = useState<string | null>(null);
  const [draggingProjectKey, setDraggingProjectKey] = useState<string | null>(null);
  const [activeMenu, setActiveMenu] = useState<ActiveMenu | null>(null);
  const [activeModal, setActiveModal] = useState<ActiveModal | null>(null);
  const [renamingWorkspaceKey, setRenamingWorkspaceKey] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!settings.showLastActivity) return;
    setNowMs(Date.now());
    const interval = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(interval);
  }, [settings.showLastActivity]);

  const hostSaveErrorRef = useRef<string | null>(hostSettings.saveError);
  hostSaveErrorRef.current = hostSettings.saveError;
  const hostErrorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const awaitingHostErrorRef = useRef(false);

  const clearHostErrorTimer = useCallback(() => {
    if (hostErrorTimerRef.current !== null) {
      clearTimeout(hostErrorTimerRef.current);
      hostErrorTimerRef.current = null;
    }
  }, []);

  const handleHostSaveFailed = useCallback(() => {
    clearHostErrorTimer();
    if (hostSaveErrorRef.current) {
      awaitingHostErrorRef.current = false;
      toast.error(hostSaveErrorRef.current);
      return;
    }
    awaitingHostErrorRef.current = true;
    hostErrorTimerRef.current = setTimeout(() => {
      hostErrorTimerRef.current = null;
      if (!awaitingHostErrorRef.current) return;
      awaitingHostErrorRef.current = false;
      toast.error(hostSaveErrorRef.current ?? t("sidebar.saveTabSettingsError"));
    }, 50);
  }, [clearHostErrorTimer, t, toast]);

  useEffect(() => {
    if (awaitingHostErrorRef.current && hostSettings.saveError) {
      awaitingHostErrorRef.current = false;
      clearHostErrorTimer();
      toast.error(hostSettings.saveError);
    }
  }, [clearHostErrorTimer, hostSettings.saveError, toast]);

  useEffect(() => clearHostErrorTimer, [clearHostErrorTimer]);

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
    const sortedByTab = new Map<string, ProjectRef[]>();
    for (const [tabId, list] of byTab.entries()) {
      sortedByTab.set(tabId, sortByCustomOrder(list, (ref) => ref.key, settings.projectOrderByTab[tabId]));
    }
    return {
      unassignedProjects: sortByCustomOrder(
        unassigned,
        (ref) => ref.key,
        settings.projectOrderByTab[UNASSIGNED_TAB_ID],
      ),
      projectsByTab: sortedByTab,
    };
  }, [projects, settings.assignments, settings.projectOrderByTab, settings.tabs, validTabIds]);

  const hasStandaloneOutsideProjects =
    useWorkspaces({
      where: (item) =>
        (unassignedProjects.length === 0 ||
          (unassignedProjects.length === 1 && settings.showPinnedSection)) &&
        !item.archivingAt &&
        (settings.showBackgroundWorkspaces || !item.background) &&
        isStandaloneWorkspace(item, knownProjectKeys),
    }).length > 0;

  const hasUnassignedContent = unassignedProjects.length > 0 || hasStandaloneOutsideProjects;
  const requestedTabId = localActiveTabId ?? savedActiveTabId;
  const effectiveActiveTabId =
    requestedTabId !== UNASSIGNED_TAB_ID && validTabIds.has(requestedTabId)
      ? requestedTabId
      : hasUnassignedContent
        ? UNASSIGNED_TAB_ID
        : (settings.tabs[0]?.id ?? UNASSIGNED_TAB_ID);

  const showUnassignedTab =
    hasUnassignedContent ||
    (draggingProjectKey !== null && effectiveActiveTabId !== UNASSIGNED_TAB_ID);

  const visibleTabIds = useMemo(
    () => getVisibleTabIds({ tabs: settings.tabs, showUnassigned: showUnassignedTab }),
    [settings.tabs, showUnassignedTab],
  );

  const rawActiveProjects =
    effectiveActiveTabId === UNASSIGNED_TAB_ID
      ? unassignedProjects
      : (projectsByTab.get(effectiveActiveTabId) ?? []);

  const activeProjectKeySet = useMemo(
    () => new Set(rawActiveProjects.map((project) => project.key)),
    [rawActiveProjects],
  );

  // Scoped active-tab query: skips inactive tabs and collapsed projects (except pinned items).
  const activeTabGroups = useWorkspaces({
    where: (item) => {
      if (item.archivingAt || (!settings.showBackgroundWorkspaces && item.background)) return false;
      const standalone = isStandaloneWorkspace(item, knownProjectKeys);
      if (standalone) return effectiveActiveTabId === UNASSIGNED_TAB_ID;
      const pk = item.project.key;
      if (!activeProjectKeySet.has(pk)) return false;
      return (settings.showPinnedSection && Boolean(item.pinnedAt)) || !collapsedProjectSet.has(pk);
    },
    orderBy: (a, b) => {
      if (!(settings.showPinnedSection && (a.pinnedAt || b.pinnedAt))) {
        const aKey = isStandaloneWorkspace(a, knownProjectKeys) ? NO_PROJECT_SECTION_KEY : a.project.key;
        const bKey = isStandaloneWorkspace(b, knownProjectKeys) ? NO_PROJECT_SECTION_KEY : b.project.key;
        if (aKey !== bKey) return aKey < bKey ? -1 : 1;
      }
      return compareWorkspaces(a, b, settings.sortWorkspacesBy);
    },
    groupBy: (item) => {
      if (settings.showPinnedSection && item.pinnedAt) return "__pinned__";
      const sectionKey = isStandaloneWorkspace(item, knownProjectKeys)
        ? NO_PROJECT_SECTION_KEY
        : item.project.key;
      return settings.nestChildWorkspaces && item.parentWorkspace
        ? [sectionKey, `C\0${item.parentWorkspace.key}`]
        : sectionKey;
    },
  });

  const { workspacesBySection, pinnedWorkspaces, childrenByParentKey } = useMemo(() => {
    const sections = new Map<string, readonly WorkspaceRef[]>();
    const children = settings.nestChildWorkspaces
      ? new Map<string, readonly WorkspaceRef[]>()
      : null;
    let pinned: readonly WorkspaceRef[] = EMPTY_WORKSPACE_REFS;

    for (const group of activeTabGroups) {
      if (group.items.length === 0) continue;
      if (group.key === "__pinned__") pinned = group.items;
      else if (children && group.key.startsWith("C\0")) children.set(group.key.slice(2), group.items);
      else sections.set(group.key, group.items);
    }

    return {
      workspacesBySection: sections,
      pinnedWorkspaces: pinned,
      childrenByParentKey: children ?? EMPTY_CHILDREN_MAP,
    };
  }, [activeTabGroups, settings.nestChildWorkspaces]);

  // Combined lightweight status query: only scans/sorts active/attention indicators across tabs.
  const statusGroups = useWorkspaces({
    where: (item) => {
      if (item.archivingAt || (!settings.showBackgroundWorkspaces && item.background)) return false;
      return (
        Boolean(ATTENTION_PRIORITY[item.indicator]) ||
        (settings.showTabActivityDots && item.indicator === "running")
      );
    },
    orderBy: (a, b) => compareWorkspaces(a, b, "recent"),
    groupBy: (item) => {
      const location = resolveWorkspaceLocation(
        item,
        knownProjectKeys,
        settings.assignments,
        validTabIds,
      );
      return item.indicator === "running"
        ? `R\0${location.tabId}`
        : `${item.indicator}\0${location.tabId}\0${location.sectionKey}`;
    },
  });

  const { tabActivity, orderedAttentionTargets } = useMemo(() => {
    const activity: Record<string, TabActivityTone> = {};
    const attention: { ref: WorkspaceRef; priority: number; tabId: string; sectionKey: string }[] =
      [];

    for (const group of statusGroups) {
      if (group.items.length === 0) continue;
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
      const priority = ATTENTION_PRIORITY[ind] ?? 0;
      if (priority && tabId && sectionKey) {
        for (const ref of group.items) attention.push({ ref, priority, tabId, sectionKey });
      }
    }

    attention.sort((a, b) => b.priority - a.priority);
    return { tabActivity: activity, orderedAttentionTargets: attention };
  }, [settings.showTabActivityDots, statusGroups]);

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
        ? {
            projectKey: NO_PROJECT_SECTION_KEY,
            orderedKeys: orderedStandaloneWorkspaces.map((ref) => ref.key),
          }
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
      effectiveActiveTabId === UNASSIGNED_TAB_ID &&
      settings.groupUnassignedByHost &&
      hasMultipleHosts &&
      unassignedProjects.length > 0
        ? groupProjectsByHost(unassignedProjects, hostLabelById, hostOrder)
        : null,
    [
      effectiveActiveTabId,
      hasMultipleHosts,
      hostLabelById,
      hostOrder,
      settings.groupUnassignedByHost,
      unassignedProjects,
    ],
  );

  const activeProjects = useMemo(
    () =>
      groupedUnassignedProjects
        ? groupedUnassignedProjects.flatMap((group) => group.projects)
        : rawActiveProjects,
    [groupedUnassignedProjects, rawActiveProjects],
  );

  const activeWorkspaceLocation = useMemo(
    () =>
      activeWorkspaceSummary
        ? resolveWorkspaceLocation(
            activeWorkspaceSummary,
            knownProjectKeys,
            settings.assignments,
            validTabIds,
          )
        : null,
    [activeWorkspaceSummary, knownProjectKeys, settings.assignments, validTabIds],
  );

  // Single live state ref keeps all event handlers referentially stable across tab/project updates.
  const liveRef = useRef({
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
  });
  liveRef.current = {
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

  const actions = useMemo(() => {
    const persistActiveTab = (tabId: string) => {
      setLocalActiveTabId(tabId);
      void enqueueDeviceSave((cur) =>
        cur.activeTabId === tabId ? null : { ...cur, activeTabId: tabId },
      );
    };

    const revealLocation = (location: { tabId: string; sectionKey: string }) => {
      if (liveRef.current.effectiveActiveTabId !== location.tabId) persistActiveTab(location.tabId);
      if (liveRef.current.collapsedProjectSet.has(location.sectionKey)) {
        void enqueueDeviceSave((cur) =>
          cur.collapsedProjects.includes(location.sectionKey)
            ? {
                ...cur,
                collapsedProjects: cur.collapsedProjects.filter((k) => k !== location.sectionKey),
              }
            : null,
        );
      }
    };

    const assignProject = async (projectKey: string, tabId: string) => {
      const { t: tr, toast: to } = liveRef.current;
      let destinationName = tabId === UNASSIGNED_TAB_ID ? tr("sidebar.unassigned") : "tab";
      let moved = false;
      const ok = await enqueueHostSave((cur) => {
        if (resolveAssignedTabId(projectKey, cur) === tabId) return null;
        moved = true;
        if (tabId !== UNASSIGNED_TAB_ID) {
          destinationName = cur.tabs.find((tab) => tab.id === tabId)?.name ?? "tab";
        }
        return assignProjectToTab(cur, projectKey, tabId);
      });
      if (ok && moved) {
        to.show(tr("sidebar.movedProjectToast", { name: destinationName }), { variant: "success" });
        const cur = liveRef.current;
        if (
          cur.effectiveActiveTabId === UNASSIGNED_TAB_ID &&
          cur.unassignedCount === 1 &&
          !cur.hasAnyStandaloneWorkspaces &&
          tabId !== UNASSIGNED_TAB_ID
        ) {
          persistActiveTab(tabId);
        }
      }
    };

    const reorderWorkspaces = (projectKey: string, orderedWorkspaceKeys: readonly string[]) => {
      void enqueueHostSave((cur) => setWorkspaceOrderForProject(cur, projectKey, orderedWorkspaceKeys));
    };

    return {
      persistActiveTab,
      revealLocation,
      assignProject,
      openWorkspace: (ref: WorkspaceRef) => liveRef.current.navigation.openWorkspace(ref),
      openProject: (ref: ProjectRef) => liveRef.current.navigation.openProject(ref),
      finishWorkspaceRename: () => setRenamingWorkspaceKey(null),
      closeMenu: () => setActiveMenu(null),
      closeModal: () => setActiveModal(null),
      openCreateTab: () => setActiveModal({ kind: "create-tab" }),
      openManageTab: (tabId: string) => setActiveModal({ kind: "manage-tab", tabId }),
      toggleProjectCollapse: (projectKey: string) => {
        void enqueueDeviceSave((cur) => ({
          ...cur,
          collapsedProjects: cur.collapsedProjects.includes(projectKey)
            ? cur.collapsedProjects.filter((key) => key !== projectKey)
            : [...cur.collapsedProjects, projectKey],
        }));
      },
      openProjectMenu: (projectRef: ProjectRef, name: string, path: string, anchor: MenuAnchor) =>
        setActiveMenu({ kind: "project", target: { ref: projectRef, name, path, anchor } }),
      openWorkspaceMenu: (
        ref: WorkspaceRef,
        anchor: MenuAnchor,
        reorderContext?: WorkspaceReorderContext,
      ) => setActiveMenu({ kind: "workspace", target: { ref, anchor, reorderContext } }),
      openQuickArchive: (ref: WorkspaceRef, title: string) =>
        setActiveModal({ kind: "quick-archive", ref, title }),
      dropProjectOnTab: (projectKey: string, tabId: string) => {
        setDraggingProjectKey(null);
        void assignProject(projectKey, tabId);
      },
      reorderTab: (draggedTabId: string, targetTabId: string, edge: DropEdge) => {
        void enqueueHostSave((cur) => reorderWorkspaceTabs(cur, draggedTabId, targetTabId, edge));
      },
      reorderProject: (draggedKey: string, targetKey: string, edge: DropEdge) => {
        setDraggingProjectKey(null);
        const {
          activeProjects: list,
          groupedUnassignedProjects: grouped,
          effectiveActiveTabId: tabId,
        } = liveRef.current;
        const scopedKeys = getProjectReorderGroupKeys({
          projectKey: targetKey,
          activeProjects: list,
          groupedProjects: grouped,
        });
        if (!scopedKeys.includes(draggedKey)) return;
        const reorderedScoped = reorderKeyList(scopedKeys, draggedKey, targetKey, edge);
        if (!reorderedScoped) return;
        const nextOrder = applyScopedProjectOrder({
          allTabProjectKeys: list.map((r) => r.key),
          scopedGroupKeys: scopedKeys,
          reorderedGroupKeys: reorderedScoped,
        });
        void enqueueHostSave((cur) => setProjectOrderForTab(cur, tabId, nextOrder));
      },
      reorderWorkspaces,
      reorderStandaloneWorkspace: (draggedKey: string, targetKey: string, edge: DropEdge) => {
        const nextOrder = reorderKeyList(
          liveRef.current.orderedStandaloneWorkspaces.map((r) => r.key),
          draggedKey,
          targetKey,
          edge,
        );
        if (nextOrder) reorderWorkspaces(NO_PROJECT_SECTION_KEY, nextOrder);
      },
    };
  }, [enqueueDeviceSave, enqueueHostSave]);

  const lastAutoFollowedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeWorkspaceKey) {
      lastAutoFollowedKeyRef.current = null;
      return;
    }
    if (
      !shouldAutoFollowWorkspace({
        hostSettingsStatus: hostSettings.status,
        deviceSettingsStatus: deviceSettings.status,
        followActiveWorkspace: settings.followActiveWorkspace,
        activeWorkspaceKey,
        lastFollowedWorkspaceKey: lastAutoFollowedKeyRef.current,
        hasLocation: Boolean(activeWorkspaceLocation),
      }) ||
      !activeWorkspaceLocation
    ) {
      return;
    }
    lastAutoFollowedKeyRef.current = activeWorkspaceKey;
    actions.revealLocation(activeWorkspaceLocation);
  }, [
    actions,
    activeWorkspaceKey,
    activeWorkspaceLocation,
    deviceSettings.status,
    hostSettings.status,
    settings.followActiveWorkspace,
  ]);

  useEffect(() => {
    return registerSidebarActionListener((command: SidebarActionCommand) => {
      const cur = liveRef.current;
      switch (command.type) {
        case "tab.next":
        case "tab.previous": {
          const next = cycleVisibleTabId(
            cur.visibleTabIds,
            cur.effectiveActiveTabId,
            command.type === "tab.next" ? 1 : -1,
          );
          if (next) actions.persistActiveTab(next);
          break;
        }
        case "tab.select": {
          const target = cur.visibleTabIds[command.index];
          if (target) actions.persistActiveTab(target);
          break;
        }
        case "attention.next": {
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
          break;
        }
        case "tab.create":
          if (!cur.createTabOpen) actions.openCreateTab();
          break;
      }
    });
  }, [actions]);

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
      onOpenWorkspace: actions.openWorkspace,
      onOpenProject: actions.openProject,
      onFinishWorkspaceRename: actions.finishWorkspaceRename,
      onDragStart: actions.closeMenu,
      onToggleCollapse: actions.toggleProjectCollapse,
      onOpenProjectMenu: actions.openProjectMenu,
      onOpenWorkspaceMenu: actions.openWorkspaceMenu,
      onQuickArchiveWorkspace: actions.openQuickArchive,
      onReorderProject: actions.reorderProject,
      onReorderWorkspaces: actions.reorderWorkspaces,
      onDragProjectChange: setDraggingProjectKey,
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
    const renderErrorButton = (label: string, onPress: () => void) => (
      <Pressable
        accessibilityRole="button"
        style={[staticStyles.retryButton, { backgroundColor: theme.colors.surface2 }]}
        onPress={onPress}
      >
        <Text style={[staticStyles.retryButtonText, text.tab]}>{label}</Text>
      </Pressable>
    );
    return (
      <View style={staticStyles.errorBox}>
        <Text style={text.tabDanger}>
          {t("sidebar.loadTabsError", { error: hostSettings.error })}
        </Text>
        <View style={staticStyles.errorActionsRow}>
          {renderErrorButton(t("sidebar.retry"), () => void hostSettings.reload())}
          {hostSettings.status === "invalid"
            ? renderErrorButton(t("sidebar.resetTabs"), () => void hostSettings.reset())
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
  const activeNowMs = settings.showLastActivity ? nowMs : undefined;
  const noProjectCollapsed = collapsedProjectSet.has(NO_PROJECT_SECTION_KEY);
  const showNoProjectSection =
    effectiveActiveTabId === UNASSIGNED_TAB_ID && orderedStandaloneWorkspaces.length > 0;
  const activeWorkspaceTitle = activeWorkspaceSummary
    ? activeWorkspaceSummary.title?.trim() || activeWorkspaceSummary.name
    : "";
  const managingTabIndex =
    activeModal?.kind === "manage-tab"
      ? settings.tabs.findIndex((tab) => tab.id === activeModal.tabId)
      : -1;
  const managingTab = managingTabIndex >= 0 ? (settings.tabs[managingTabIndex] ?? null) : null;

  const renderProjectSection = (
    projectRef: ProjectRef,
    showBadge: boolean,
    dragScopeId: string = effectiveActiveTabId,
  ) => (
    <ProjectSection
      key={projectRef.key}
      projectRef={projectRef}
      tabId={dragScopeId}
      hostLabel={hostLabelById.get(projectRef.hostId) ?? null}
      showHostBadge={showBadge}
      workspaces={workspacesBySection.get(projectRef.key) ?? EMPTY_WORKSPACE_REFS}
      childrenByParentKey={childrenByParentKey}
      workspaceOrder={settings.workspaceOrderByProject[projectRef.key]}
      activeWorkspaceKey={activeWorkspaceKey}
      renamingWorkspaceKey={renamingWorkspaceKey}
      nowMs={activeNowMs}
      collapsed={collapsedProjectSet.has(projectRef.key)}
    />
  );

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
            <Text style={[staticStyles.jumpBannerAction, text.smAccent]}>
              {t("sidebar.jumpToActive")}
            </Text>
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
                  nowMs={activeNowMs}
                  showProjectContext
                  hostLabel={
                    shouldShowHostBadge ? (hostLabelById.get(workspaceRef.hostId) ?? null) : null
                  }
                  isRenaming={renamingWorkspaceKey === workspaceRef.key}
                />
              ))}
            </View>
          ) : null}

          {groupedUnassignedProjects ? (
            groupedUnassignedProjects.map((group) => (
              <View key={group.hostId}>
                <View style={staticStyles.hostGroupHeader}>
                  <Icon
                    name="Server"
                    size={metrics.smallIconSize}
                    color={theme.colors.foregroundMuted}
                  />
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
            <View
              style={
                noProjectCollapsed
                  ? undefined
                  : { paddingBottom: metrics.projectBlockPaddingBottom }
              }
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t(
                  noProjectCollapsed ? "sidebar.expandSectionA11y" : "sidebar.collapseSectionA11y",
                  { name: t("sidebar.noProject") },
                )}
                onPress={() => actions.toggleProjectCollapse(NO_PROJECT_SECTION_KEY)}
                style={[
                  staticStyles.noProjectHeader,
                  { minHeight: metrics.headerMinHeight, paddingVertical: metrics.projectPaddingVertical },
                ]}
              >
                <Icon name="FolderOff" size={metrics.iconSize} color={theme.colors.foregroundMuted} />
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
                      nowMs={activeNowMs}
                      hostLabel={
                        shouldShowHostBadge
                          ? (hostLabelById.get(workspaceRef.hostId) ?? null)
                          : null
                      }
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
            currentTabId={resolveAssignedTabIdFromSet(
              activeMenu.target.ref.key,
              settings.assignments,
              validTabIds,
            )}
            tabs={settings.tabs}
            projectIndex={projectMenuGroupKeys.indexOf(activeMenu.target.ref.key)}
            projectCount={projectMenuGroupKeys.length}
            activeWorkspaceKey={activeWorkspaceKey}
            showBackgroundWorkspaces={settings.showBackgroundWorkspaces}
            saving={hostSettings.saving}
            onClose={actions.closeMenu}
            onNewWorkspace={actions.openProject}
            onOpenArchiveDone={(project) => setActiveModal({ kind: "archive-done", ...project })}
            onAssignTab={actions.assignProject}
            onCreateTabForProject={(forProject) => setActiveModal({ kind: "create-tab", forProject })}
            onMovePosition={async (projectKey, direction) => {
              const scopedKeys = getProjectReorderGroupKeys({
                projectKey,
                activeProjects,
                groupedProjects: groupedUnassignedProjects,
              });
              const reorderedScoped = moveKeyInList(scopedKeys, projectKey, direction);
              if (reorderedScoped) {
                const nextOrder = applyScopedProjectOrder({
                  allTabProjectKeys: activeProjects.map((r) => r.key),
                  scopedGroupKeys: scopedKeys,
                  reorderedGroupKeys: reorderedScoped,
                });
                await enqueueHostSave((cur) =>
                  setProjectOrderForTab(cur, effectiveActiveTabId, nextOrder),
                );
              }
            }}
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
            onClose={actions.closeMenu}
            onStartRename={(ref) => {
              if (Platform.OS === "web" && !layout.compact) setRenamingWorkspaceKey(ref.key);
              else setActiveModal({ kind: "rename", ref });
            }}
            onMoveWorkspacePosition={async (projectKey, workspaceKey, orderedKeys, direction) => {
              const nextOrder = moveKeyInList(orderedKeys, workspaceKey, direction);
              if (nextOrder) {
                await enqueueHostSave((cur) =>
                  setWorkspaceOrderForProject(cur, projectKey, nextOrder),
                );
              }
            }}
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
                  toast.show(t("sidebar.movedProjectToast", { name: resolvedTab.name }), {
                    variant: "success",
                  });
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
              if (await enqueueHostSave((cur) => updateWorkspaceTab(cur, tabId, patch))) {
                setActiveModal(null);
              }
            }}
            onMove={async (tabId, direction) => {
              await enqueueHostSave((cur) => moveWorkspaceTab(cur, tabId, direction));
            }}
            onDelete={async (tabId) => {
              if (await enqueueHostSave((cur) => deleteWorkspaceTab(cur, tabId))) {
                setActiveModal(null);
                if (effectiveActiveTabId === tabId) actions.persistActiveTab(UNASSIGNED_TAB_ID);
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
