import {
  type PluginSidebarViewProps,
  type ProjectRef,
  type SettingsState,
  useProjects,
  useSettings,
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
  moveWorkspaceTab,
  renameWorkspaceTab,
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
  type WorkspaceTab,
} from "../shared/settings";
import type { MenuAnchor } from "./context-menu";
import { CreateTabModal, ManageTabModal, RenameWorkspaceModal } from "./modals";
import { ProjectSection } from "./project-section";
import {
  ProjectContextMenu,
  type ProjectMenuTarget,
  WorkspaceContextMenu,
  type WorkspaceMenuTarget,
} from "./sidebar-menus";
import { type TabActivityTone, TabBar } from "./tab-bar";
import type { DropEdge } from "./web";
import { WorkspaceRow } from "./workspace-row";
import { compareWorkspaces } from "./workspace-sort";

const DEFAULT_SETTINGS: TabbedWorkspacesSettings = tabbedWorkspacesSettingsSchema.parse({});
const EMPTY_COLLAPSED_PROJECTS: readonly string[] = [];

const ACTIVITY_PRIORITY: Record<Exclude<TabActivityTone, null>, number> = {
  running: 1,
  warning: 2,
  danger: 3,
};

const staticStyles = StyleSheet.create({
  root: {
    flex: 1,
    minHeight: 0,
  },
  centeredRoot: {
    flex: 1,
    minHeight: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  listScroll: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 8,
    paddingTop: 2,
    paddingBottom: 16,
  },
  pinnedSection: {
    paddingBottom: 8,
  },
  pinnedHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: 8,
    paddingRight: 4,
  },
  pinnedHeaderCompact: {
    minHeight: 44,
  },
  pinnedHeaderDefault: {
    minHeight: 36,
  },
  pinnedTitle: {
    fontSize: 12,
    fontWeight: "400",
  },
  emptyBox: {
    paddingHorizontal: 16,
    paddingVertical: 28,
    alignItems: "center",
    gap: 8,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: "600",
    textAlign: "center",
  },
  emptyHint: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
  },
  errorBox: {
    padding: 14,
    gap: 10,
  },
  errorText: {
    fontSize: 13,
  },
  errorActionsRow: {
    flexDirection: "row",
    gap: 8,
  },
  retryButton: {
    alignSelf: "flex-start",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 7,
  },
  retryButtonText: {
    fontSize: 13,
    fontWeight: "500",
  },
});

interface QueuedSaveEntry<T> {
  updater: (current: T) => T | null;
  resolve: (ok: boolean) => void;
}

function useSerializedSettingsSave<Schema extends ZodType>(
  state: SettingsState<Schema>,
  onSaveFailed?: () => void,
) {
  type Value = ZodOutput<Schema>;
  const stateRef = useRef(state);
  stateRef.current = state;
  const onSaveFailedRef = useRef(onSaveFailed);
  onSaveFailedRef.current = onSaveFailed;

  const queueRef = useRef<QueuedSaveEntry<Value>[]>([]);
  const inFlightRef = useRef(false);
  const awaitingRevisionRef = useRef<string | null>(null);
  const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const clearFallbackTimer = useCallback(() => {
    if (fallbackTimerRef.current !== null) {
      clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  }, []);

  const flushRef = useRef<() => void>(() => {});

  const ensureFallbackTimer = useCallback(() => {
    if (fallbackTimerRef.current !== null) return;
    fallbackTimerRef.current = setTimeout(() => {
      fallbackTimerRef.current = null;
      awaitingRevisionRef.current = null;
      flushRef.current();
    }, 250);
  }, []);

  const flush = useCallback(() => {
    if (!mountedRef.current || inFlightRef.current || queueRef.current.length === 0) {
      return;
    }

    const currentState = stateRef.current;
    if (currentState.status !== "ready") {
      const pending = queueRef.current.splice(0, queueRef.current.length);
      for (const item of pending) item.resolve(false);
      return;
    }

    if (currentState.saving) {
      return;
    }

    if (
      awaitingRevisionRef.current !== null &&
      currentState.revision === awaitingRevisionRef.current
    ) {
      ensureFallbackTimer();
      return;
    }

    awaitingRevisionRef.current = null;
    clearFallbackTimer();

    const batch = queueRef.current.splice(0, queueRef.current.length);
    let nextValues = currentState.values;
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
      if (mountedRef.current) {
        onSaveFailedRef.current?.();
        if (queueRef.current.length > 0) {
          void Promise.resolve().then(() => flushRef.current());
        }
      }
      return;
    }

    if (!changed) {
      for (const entry of batch) entry.resolve(true);
      if (queueRef.current.length > 0) {
        void Promise.resolve().then(() => flushRef.current());
      }
      return;
    }

    const revisionUsed = currentState.revision;
    inFlightRef.current = true;

    void currentState
      .save(nextValues, revisionUsed)
      .then((ok) => {
        inFlightRef.current = false;
        for (const entry of batch) entry.resolve(ok);

        if (!mountedRef.current) return;

        if (!ok) {
          awaitingRevisionRef.current = null;
          clearFallbackTimer();
          onSaveFailedRef.current?.();
          if (queueRef.current.length > 0) {
            void Promise.resolve().then(() => flushRef.current());
          }
          return;
        }

        const latest = stateRef.current;
        if (latest.status === "ready" && latest.revision !== revisionUsed) {
          awaitingRevisionRef.current = null;
          clearFallbackTimer();
          if (queueRef.current.length > 0) {
            void Promise.resolve().then(() => flushRef.current());
          }
        } else {
          awaitingRevisionRef.current = revisionUsed;
          if (queueRef.current.length > 0) {
            ensureFallbackTimer();
          }
        }
      })
      .catch(() => {
        inFlightRef.current = false;
        awaitingRevisionRef.current = null;
        clearFallbackTimer();
        for (const entry of batch) entry.resolve(false);
        if (mountedRef.current) {
          onSaveFailedRef.current?.();
          if (queueRef.current.length > 0) {
            void Promise.resolve().then(() => flushRef.current());
          }
        }
      });
  }, [clearFallbackTimer, ensureFallbackTimer]);

  flushRef.current = flush;

  const readyRevision = state.status === "ready" ? state.revision : null;

  useEffect(() => {
    if (
      state.status === "ready" &&
      !state.saving &&
      (awaitingRevisionRef.current === null || state.revision !== awaitingRevisionRef.current)
    ) {
      awaitingRevisionRef.current = null;
      clearFallbackTimer();
      flush();
    }
  }, [clearFallbackTimer, flush, readyRevision, state.saving, state.status]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearFallbackTimer();
      const pending = queueRef.current.splice(0, queueRef.current.length);
      for (const item of pending) item.resolve(false);
    };
  }, [clearFallbackTimer]);

  return useCallback(
    (updater: (current: Value) => Value | null): Promise<boolean> => {
      if (stateRef.current.status !== "ready") {
        return Promise.resolve(false);
      }
      return new Promise<boolean>((resolve) => {
        queueRef.current.push({ updater, resolve });
        flush();
      });
    },
    [flush],
  );
}

export function TabbedSidebarView(view: PluginSidebarViewProps) {
  const { theme, layout, navigation, active } = view;
  const toast = useToast();

  const hostSettings = useSettings(tabbedWorkspacesSettings);
  const deviceSettings = useSettings(tabbedWorkspacesDeviceState);

  const settings = hostSettings.status === "ready" ? hostSettings.values : DEFAULT_SETTINGS;
  const collapsedProjects =
    deviceSettings.status === "ready"
      ? deviceSettings.values.collapsedProjects
      : EMPTY_COLLAPSED_PROJECTS;
  const savedActiveTabId =
    deviceSettings.status === "ready" ? deviceSettings.values.activeTabId : UNASSIGNED_TAB_ID;

  const activeWorkspaceKey = active.workspace?.key ?? null;

  const navigationRef = useRef(navigation);
  navigationRef.current = navigation;

  const handleOpenWorkspace = useCallback((reference: WorkspaceRef) => {
    navigationRef.current.openWorkspace(reference);
  }, []);

  const handleOpenProject = useCallback((reference: ProjectRef) => {
    navigationRef.current.openProject(reference);
  }, []);

  const [localActiveTabId, setLocalActiveTabId] = useState<string | null>(null);
  const [draggingProjectKey, setDraggingProjectKey] = useState<string | null>(null);
  const [createTabOpen, setCreateTabOpen] = useState(false);
  const [createTabForProject, setCreateTabForProject] = useState<{
    ref: ProjectRef;
    name: string;
  } | null>(null);
  const [managingTabId, setManagingTabId] = useState<string | null>(null);
  const [projectMenuTarget, setProjectMenuTarget] = useState<ProjectMenuTarget | null>(null);
  const [workspaceMenuTarget, setWorkspaceMenuTarget] = useState<WorkspaceMenuTarget | null>(null);
  const [renamingWorkspaceKey, setRenamingWorkspaceKey] = useState<string | null>(null);
  const [renameModalWorkspaceRef, setRenameModalWorkspaceRef] = useState<WorkspaceRef | null>(null);

  // Track host settings save failures without reading stale hook closures.
  const hostSaveErrorRef = useRef<string | null>(hostSettings.saveError);
  hostSaveErrorRef.current = hostSettings.saveError;
  const pendingHostErrorFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const awaitingHostSaveErrorRef = useRef(false);

  const clearPendingHostErrorFallback = useCallback(() => {
    if (pendingHostErrorFallbackRef.current !== null) {
      clearTimeout(pendingHostErrorFallbackRef.current);
      pendingHostErrorFallbackRef.current = null;
    }
  }, []);

  const handleHostSaveFailed = useCallback(() => {
    const currentError = hostSaveErrorRef.current;
    if (currentError) {
      awaitingHostSaveErrorRef.current = false;
      clearPendingHostErrorFallback();
      toast.error(currentError);
      return;
    }
    awaitingHostSaveErrorRef.current = true;
    clearPendingHostErrorFallback();
    pendingHostErrorFallbackRef.current = setTimeout(() => {
      pendingHostErrorFallbackRef.current = null;
      if (!awaitingHostSaveErrorRef.current) return;
      awaitingHostSaveErrorRef.current = false;
      toast.error(hostSaveErrorRef.current ?? "Could not save tab settings.");
    }, 50);
  }, [clearPendingHostErrorFallback, toast]);

  useEffect(() => {
    if (awaitingHostSaveErrorRef.current && hostSettings.saveError) {
      awaitingHostSaveErrorRef.current = false;
      clearPendingHostErrorFallback();
      toast.error(hostSettings.saveError);
    }
  }, [clearPendingHostErrorFallback, hostSettings.saveError, toast]);

  useEffect(() => {
    return () => {
      clearPendingHostErrorFallback();
    };
  }, [clearPendingHostErrorFallback]);

  const enqueueHostSave = useSerializedSettingsSave(hostSettings, handleHostSaveFailed);
  const enqueueDeviceSave = useSerializedSettingsSave(deviceSettings);

  const projects = useProjects({ orderBy: "displayName" });

  const validTabIds = useMemo(
    () => new Set(settings.tabs.map((tab) => tab.id)),
    [settings.tabs],
  );

  const collapsedProjectSet = useMemo(
    () => new Set(collapsedProjects),
    [collapsedProjects],
  );

  const { unassignedProjects, projectsByTab } = useMemo(() => {
    const byTab = new Map<string, ProjectRef[]>();
    for (const tab of settings.tabs) {
      byTab.set(tab.id, []);
    }
    const unassigned: ProjectRef[] = [];

    for (const projectRef of projects) {
      const tabId = resolveAssignedTabIdFromSet(projectRef.key, settings.assignments, validTabIds);
      if (tabId === UNASSIGNED_TAB_ID) {
        unassigned.push(projectRef);
      } else {
        const list = byTab.get(tabId);
        if (list) {
          list.push(projectRef);
        } else {
          unassigned.push(projectRef);
        }
      }
    }

    const sortedUnassigned = sortByCustomOrder(
      unassigned,
      (ref) => ref.key,
      settings.projectOrderByTab[UNASSIGNED_TAB_ID],
    );

    const sortedByTab = new Map<string, ProjectRef[]>();
    for (const [tabId, list] of byTab.entries()) {
      sortedByTab.set(
        tabId,
        sortByCustomOrder(list, (ref) => ref.key, settings.projectOrderByTab[tabId]),
      );
    }

    return {
      unassignedProjects: sortedUnassigned,
      projectsByTab: sortedByTab,
    };
  }, [projects, settings.assignments, settings.projectOrderByTab, settings.tabs, validTabIds]);

  const requestedTabId = localActiveTabId ?? savedActiveTabId;
  const effectiveActiveTabId = useMemo(() => {
    if (requestedTabId === UNASSIGNED_TAB_ID) {
      if (unassignedProjects.length > 0) return UNASSIGNED_TAB_ID;
      if (settings.tabs.length > 0) return settings.tabs[0]!.id;
      return UNASSIGNED_TAB_ID;
    }
    if (validTabIds.has(requestedTabId)) {
      return requestedTabId;
    }
    if (unassignedProjects.length > 0) return UNASSIGNED_TAB_ID;
    if (settings.tabs.length > 0) return settings.tabs[0]!.id;
    return UNASSIGNED_TAB_ID;
  }, [requestedTabId, settings.tabs, unassignedProjects.length, validTabIds]);

  const activeProjects = useMemo(() => {
    if (effectiveActiveTabId === UNASSIGNED_TAB_ID) {
      return unassignedProjects;
    }
    return projectsByTab.get(effectiveActiveTabId) ?? [];
  }, [effectiveActiveTabId, projectsByTab, unassignedProjects]);

  const activeProjectKeySet = useMemo(
    () => new Set(activeProjects.map((project) => project.key)),
    [activeProjects],
  );

  const pinnedWorkspaces = useWorkspaces({
    where: (item) => {
      if (!settings.showPinnedSection) return false;
      if (!item.pinnedAt || item.archivingAt) return false;
      if (!settings.showBackgroundWorkspaces && item.background) return false;
      return item.project ? activeProjectKeySet.has(item.project.key) : false;
    },
    orderBy: (a, b) => compareWorkspaces(a, b, settings.sortWorkspacesBy),
  });

  const tabActivityGroups = useWorkspaces({
    where: (item) =>
      settings.showTabActivityDots &&
      !item.archivingAt &&
      (settings.showBackgroundWorkspaces || !item.background) &&
      (item.indicator === "failed" ||
        item.indicator === "needs_input" ||
        item.indicator === "running"),
    groupBy: (item) => {
      if (!item.project) return [];
      const tabId = resolveAssignedTabIdFromSet(
        item.project.key,
        settings.assignments,
        validTabIds,
      );
      return `${item.indicator}\0${tabId}`;
    },
  });

  const tabActivity = useMemo(() => {
    const map: Record<string, TabActivityTone> = {};
    if (!settings.showTabActivityDots) return map;
    for (const group of tabActivityGroups) {
      if (group.items.length === 0) continue;
      const sep = group.key.indexOf("\0");
      if (sep === -1) continue;
      const indicator = group.key.slice(0, sep);
      const tabId = group.key.slice(sep + 1);
      const tone: Exclude<TabActivityTone, null> | null =
        indicator === "failed"
          ? "danger"
          : indicator === "needs_input"
            ? "warning"
            : indicator === "running"
              ? "running"
              : null;
      if (!tone) continue;
      const current = map[tabId];
      if (!current || ACTIVITY_PRIORITY[tone] > ACTIVITY_PRIORITY[current]) {
        map[tabId] = tone;
      }
    }
    return map;
  }, [settings.showTabActivityDots, tabActivityGroups]);

  const persistActiveTab = useCallback(
    (tabId: string) => {
      setLocalActiveTabId(tabId);
      void enqueueDeviceSave((current) =>
        current.activeTabId === tabId ? null : { ...current, activeTabId: tabId },
      );
    },
    [enqueueDeviceSave],
  );

  const toggleProjectCollapse = useCallback(
    (projectKey: string) => {
      void enqueueDeviceSave((current) => {
        const exists = current.collapsedProjects.includes(projectKey);
        const nextCollapsed = exists
          ? current.collapsedProjects.filter((key) => key !== projectKey)
          : [...current.collapsedProjects, projectKey];
        return { ...current, collapsedProjects: nextCollapsed };
      });
    },
    [enqueueDeviceSave],
  );

  const handleOpenCreateTab = useCallback(() => {
    setCreateTabForProject(null);
    setCreateTabOpen(true);
  }, []);

  const handleCreateTabOpenChange = useCallback((nextOpen: boolean) => {
    setCreateTabOpen(nextOpen);
    if (!nextOpen) {
      setCreateTabForProject(null);
    }
  }, []);

  const handleCreateTab = useCallback(
    async (name: string) => {
      const targetProject = createTabForProject;
      let createdTab: WorkspaceTab | null = null;
      const ok = await enqueueHostSave((current) => {
        const created = addWorkspaceTab(current, name);
        if (!created) return null;
        createdTab = created.tab;
        return targetProject
          ? assignProjectToTab(created.next, targetProject.ref.key, created.tab.id)
          : created.next;
      });
      if (ok && createdTab) {
        const resolvedTab = createdTab as WorkspaceTab;
        setCreateTabOpen(false);
        setCreateTabForProject(null);
        persistActiveTab(resolvedTab.id);
        if (targetProject) {
          toast.show(`Moved project to ${resolvedTab.name}`, { variant: "success" });
        }
      }
    },
    [createTabForProject, enqueueHostSave, persistActiveTab, toast],
  );

  const handleRenameTab = useCallback(
    async (tabId: string, nextName: string) => {
      const ok = await enqueueHostSave((current) => renameWorkspaceTab(current, tabId, nextName));
      if (ok) {
        setManagingTabId(null);
      }
    },
    [enqueueHostSave],
  );

  const handleMoveTab = useCallback(
    async (tabId: string, direction: -1 | 1) => {
      await enqueueHostSave((current) => moveWorkspaceTab(current, tabId, direction));
    },
    [enqueueHostSave],
  );

  const handleReorderTab = useCallback(
    (draggedTabId: string, targetTabId: string, edge: DropEdge) => {
      void enqueueHostSave((current) =>
        reorderWorkspaceTabs(current, draggedTabId, targetTabId, edge),
      );
    },
    [enqueueHostSave],
  );

  const handleDeleteTab = useCallback(
    async (tabId: string) => {
      const ok = await enqueueHostSave((current) => deleteWorkspaceTab(current, tabId));
      if (ok) {
        setManagingTabId(null);
        if (effectiveActiveTabId === tabId) {
          persistActiveTab(UNASSIGNED_TAB_ID);
        }
      }
    },
    [effectiveActiveTabId, enqueueHostSave, persistActiveTab],
  );

  const handleAssignProject = useCallback(
    async (projectKey: string, tabId: string) => {
      let destinationName = tabId === UNASSIGNED_TAB_ID ? "Unassigned" : "tab";
      let moved = false;
      const ok = await enqueueHostSave((current) => {
        const currentTabId = resolveAssignedTabId(projectKey, current);
        if (currentTabId === tabId) {
          return null;
        }
        moved = true;
        if (tabId !== UNASSIGNED_TAB_ID) {
          destinationName = current.tabs.find((tab) => tab.id === tabId)?.name ?? "tab";
        }
        return assignProjectToTab(current, projectKey, tabId);
      });
      if (ok && moved) {
        toast.show(`Moved project to ${destinationName}`, { variant: "success" });
        if (
          effectiveActiveTabId === UNASSIGNED_TAB_ID &&
          unassignedProjects.length === 1 &&
          tabId !== UNASSIGNED_TAB_ID
        ) {
          persistActiveTab(tabId);
        }
      }
    },
    [effectiveActiveTabId, enqueueHostSave, persistActiveTab, toast, unassignedProjects.length],
  );

  const handleDropProjectOnTab = useCallback(
    (projectKey: string, tabId: string) => {
      setDraggingProjectKey(null);
      void handleAssignProject(projectKey, tabId);
    },
    [handleAssignProject],
  );

  const handleReorderProject = useCallback(
    (draggedProjectKey: string, targetProjectKey: string, edge: DropEdge) => {
      setDraggingProjectKey(null);
      const currentKeys = activeProjects.map((ref) => ref.key);
      const nextOrder = reorderKeyList(currentKeys, draggedProjectKey, targetProjectKey, edge);
      if (!nextOrder) return;
      void enqueueHostSave((current) =>
        setProjectOrderForTab(current, effectiveActiveTabId, nextOrder),
      );
    },
    [activeProjects, effectiveActiveTabId, enqueueHostSave],
  );

  const handleMoveProjectPosition = useCallback(
    async (projectKey: string, direction: -1 | 1) => {
      const currentKeys = activeProjects.map((ref) => ref.key);
      const index = currentKeys.indexOf(projectKey);
      if (index === -1) return;
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= currentKeys.length) return;
      const nextOrder = [...currentKeys];
      const [moved] = nextOrder.splice(index, 1);
      if (!moved) return;
      nextOrder.splice(targetIndex, 0, moved);
      await enqueueHostSave((current) =>
        setProjectOrderForTab(current, effectiveActiveTabId, nextOrder),
      );
    },
    [activeProjects, effectiveActiveTabId, enqueueHostSave],
  );

  const handleReorderWorkspaces = useCallback(
    (projectKey: string, orderedWorkspaceKeys: readonly string[]) => {
      void enqueueHostSave((current) =>
        setWorkspaceOrderForProject(current, projectKey, orderedWorkspaceKeys),
      );
    },
    [enqueueHostSave],
  );

  const closeMenus = useCallback(() => {
    setProjectMenuTarget(null);
    setWorkspaceMenuTarget(null);
  }, []);

  const handleCloseProjectMenu = useCallback(() => setProjectMenuTarget(null), []);
  const handleCloseWorkspaceMenu = useCallback(() => setWorkspaceMenuTarget(null), []);
  const handleCloseManageTab = useCallback(() => setManagingTabId(null), []);
  const handleCloseRenameModal = useCallback(() => setRenameModalWorkspaceRef(null), []);

  const handleCreateTabForProject = useCallback((project: { ref: ProjectRef; name: string }) => {
    setCreateTabForProject(project);
    setCreateTabOpen(true);
  }, []);

  const handleOpenProjectMenu = useCallback(
    (projectRef: ProjectRef, projectName: string, projectPath: string, anchor: MenuAnchor) => {
      setWorkspaceMenuTarget(null);
      setProjectMenuTarget({ ref: projectRef, name: projectName, path: projectPath, anchor });
    },
    [],
  );

  const handleOpenWorkspaceMenu = useCallback((reference: WorkspaceRef, anchor: MenuAnchor) => {
    setProjectMenuTarget(null);
    setWorkspaceMenuTarget({ ref: reference, anchor });
  }, []);

  const handleStartWorkspaceRename = useCallback(
    (reference: WorkspaceRef) => {
      if (Platform.OS === "web" && !layout.compact) {
        setRenamingWorkspaceKey(reference.key);
      } else {
        setRenameModalWorkspaceRef(reference);
      }
    },
    [layout.compact],
  );

  const handleFinishWorkspaceRename = useCallback(() => {
    setRenamingWorkspaceKey(null);
  }, []);

  const managingTabIndex = useMemo(
    () => (managingTabId ? settings.tabs.findIndex((tab) => tab.id === managingTabId) : -1),
    [managingTabId, settings.tabs],
  );
  const managingTab = managingTabIndex >= 0 ? settings.tabs[managingTabIndex] ?? null : null;

  const projectMenuIndex = useMemo(
    () =>
      projectMenuTarget
        ? activeProjects.findIndex((ref) => ref.key === projectMenuTarget.ref.key)
        : -1,
    [activeProjects, projectMenuTarget],
  );

  const activeCustomTab = useMemo(
    () => settings.tabs.find((tab) => tab.id === effectiveActiveTabId) ?? null,
    [effectiveActiveTabId, settings.tabs],
  );

  if (hostSettings.status === "loading") {
    return (
      <View style={staticStyles.centeredRoot}>
        <ActivityIndicator color={theme.colors.accent} />
        <Text style={[staticStyles.emptyHint, { color: theme.colors.foregroundMuted }]}>
          Loading tabs…
        </Text>
      </View>
    );
  }

  if (hostSettings.status === "error" || hostSettings.status === "invalid") {
    return (
      <View style={staticStyles.errorBox}>
        <Text style={[staticStyles.errorText, { color: theme.colors.statusDanger }]}>
          Could not load tabs: {hostSettings.error}
        </Text>
        <View style={staticStyles.errorActionsRow}>
          <Pressable
            accessibilityRole="button"
            style={[staticStyles.retryButton, { backgroundColor: theme.colors.surface2 }]}
            onPress={() => void hostSettings.reload()}
          >
            <Text style={[staticStyles.retryButtonText, { color: theme.colors.foreground }]}>
              Retry
            </Text>
          </Pressable>
          {hostSettings.status === "invalid" ? (
            <Pressable
              accessibilityRole="button"
              style={[staticStyles.retryButton, { backgroundColor: theme.colors.surface2 }]}
              onPress={() => void hostSettings.reset()}
            >
              <Text style={[staticStyles.retryButtonText, { color: theme.colors.foreground }]}>
                Reset tabs
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  }

  return (
    <View style={staticStyles.root}>
      <TabBar
        theme={theme}
        compact={layout.compact}
        tabs={settings.tabs}
        activeTabId={effectiveActiveTabId}
        unassignedCount={unassignedProjects.length}
        isDraggingProject={draggingProjectKey !== null}
        tabActivity={tabActivity}
        onSelectTab={persistActiveTab}
        onCreateTab={handleOpenCreateTab}
        onManageTab={setManagingTabId}
        onDragStart={closeMenus}
        onDropProjectOnTab={handleDropProjectOnTab}
        onReorderTab={handleReorderTab}
      />

      <ScrollView style={staticStyles.listScroll} contentContainerStyle={staticStyles.listContent}>
        {pinnedWorkspaces.length > 0 ? (
          <View style={staticStyles.pinnedSection}>
            <View
              style={[
                staticStyles.pinnedHeader,
                layout.compact
                  ? staticStyles.pinnedHeaderCompact
                  : staticStyles.pinnedHeaderDefault,
              ]}
            >
              <Text
                accessibilityRole="header"
                style={[staticStyles.pinnedTitle, { color: theme.colors.foregroundMuted }]}
              >
                Pinned
              </Text>
            </View>
            {pinnedWorkspaces.map((workspaceRef) => (
              <WorkspaceRow
                key={workspaceRef.key}
                reference={workspaceRef}
                theme={theme}
                compact={layout.compact}
                isSelected={activeWorkspaceKey === workspaceRef.key}
                showStatusText={settings.showStatusText}
                showBranch={settings.showBranch}
                showDiffStat={settings.showDiffStat}
                showLabels={settings.showLabels}
                isRenaming={renamingWorkspaceKey === workspaceRef.key}
                onOpenWorkspace={handleOpenWorkspace}
                onFinishRename={handleFinishWorkspaceRename}
                onDragStart={closeMenus}
                onOpenMenu={handleOpenWorkspaceMenu}
              />
            ))}
          </View>
        ) : null}

        {activeProjects.length > 0 ? (
          activeProjects.map((projectRef) => (
            <ProjectSection
              key={projectRef.key}
              projectRef={projectRef}
              tabId={effectiveActiveTabId}
              theme={theme}
              compact={layout.compact}
              activeWorkspaceKey={activeWorkspaceKey}
              sortWorkspacesBy={settings.sortWorkspacesBy}
              workspaceOrder={settings.workspaceOrderByProject[projectRef.key]}
              nestChildWorkspaces={settings.nestChildWorkspaces}
              showPinnedSection={settings.showPinnedSection}
              showBackgroundWorkspaces={settings.showBackgroundWorkspaces}
              showStatusText={settings.showStatusText}
              showBranch={settings.showBranch}
              showDiffStat={settings.showDiffStat}
              showLabels={settings.showLabels}
              collapsed={collapsedProjectSet.has(projectRef.key)}
              renamingWorkspaceKey={renamingWorkspaceKey}
              onOpenWorkspace={handleOpenWorkspace}
              onOpenProject={handleOpenProject}
              onFinishWorkspaceRename={handleFinishWorkspaceRename}
              onDragStart={closeMenus}
              onToggleCollapse={toggleProjectCollapse}
              onOpenProjectMenu={handleOpenProjectMenu}
              onOpenWorkspaceMenu={handleOpenWorkspaceMenu}
              onReorderProject={handleReorderProject}
              onReorderWorkspaces={handleReorderWorkspaces}
              onDragProjectChange={setDraggingProjectKey}
            />
          ))
        ) : (
          <View style={staticStyles.emptyBox}>
            <Icon name="FolderOpen" size={20} color={theme.colors.foregroundMuted} />
            <Text style={[staticStyles.emptyTitle, { color: theme.colors.foreground }]}>
              {activeCustomTab ? `"${activeCustomTab.name}" is empty` : "No projects yet"}
            </Text>
            <Text style={[staticStyles.emptyHint, { color: theme.colors.foregroundMuted }]}>
              {activeCustomTab
                ? "Drag a project onto this tab, or open a project’s menu to move it here."
                : "Add a project in Paseo and it will appear in Unassigned."}
            </Text>
          </View>
        )}
      </ScrollView>

      <CreateTabModal
        open={createTabOpen}
        targetProjectName={createTabForProject?.name ?? null}
        theme={theme}
        saving={hostSettings.saving}
        onOpenChange={handleCreateTabOpenChange}
        onCreate={handleCreateTab}
      />

      <ManageTabModal
        tab={managingTab}
        tabIndex={managingTabIndex}
        tabCount={settings.tabs.length}
        theme={theme}
        saving={hostSettings.saving}
        onClose={handleCloseManageTab}
        onRename={handleRenameTab}
        onMove={handleMoveTab}
        onDelete={handleDeleteTab}
      />

      <ProjectContextMenu
        target={projectMenuTarget}
        currentTabId={
          projectMenuTarget
            ? resolveAssignedTabIdFromSet(
                projectMenuTarget.ref.key,
                settings.assignments,
                validTabIds,
              )
            : UNASSIGNED_TAB_ID
        }
        tabs={settings.tabs}
        projectIndex={projectMenuIndex}
        projectCount={activeProjects.length}
        theme={theme}
        compact={layout.compact}
        saving={hostSettings.saving}
        onClose={handleCloseProjectMenu}
        onNewWorkspace={handleOpenProject}
        onAssignTab={handleAssignProject}
        onCreateTabForProject={handleCreateTabForProject}
        onMovePosition={handleMoveProjectPosition}
      />

      <WorkspaceContextMenu
        target={workspaceMenuTarget}
        theme={theme}
        compact={layout.compact}
        onClose={handleCloseWorkspaceMenu}
        onStartRename={handleStartWorkspaceRename}
      />

      <RenameWorkspaceModal
        reference={renameModalWorkspaceRef}
        theme={theme}
        onClose={handleCloseRenameModal}
      />
    </View>
  );
}
