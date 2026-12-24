import type { PluginProjectSnapshot } from "@getpaseo/plugin";
import {
  type PluginSidebarViewProps,
  type ProjectRef,
  useProject,
  useWorkspaces,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { Icon, ProjectIcon } from "@getpaseo/plugin/client/ui";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type GestureResponderEvent,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  reorderKeyList,
  sortByCustomOrder,
  type TabbedWorkspacesSettings,
} from "../shared/settings";
import { measureAnchor, type MenuAnchor } from "./context-menu";
import {
  attachWebContextMenu,
  attachWebDraggable,
  attachWebReorderDropTarget,
  type DropEdge,
  isWebDragActiveOrRecent,
} from "./web";
import { WorkspaceRow } from "./workspace-row";
import { compareWorkspaces } from "./workspace-sort";

const staticStyles = StyleSheet.create({
  blockExpanded: {
    paddingBottom: 12,
  },
  blockCollapsed: {
    paddingBottom: 0,
  },
  blockDragging: {
    opacity: 0.45,
  },
  dropLine: {
    height: 2,
    marginHorizontal: 8,
    marginVertical: 2,
    borderRadius: 1,
  },
  projectRow: {
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 8,
    marginBottom: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  rowCompact: {
    minHeight: 44,
  },
  rowDefault: {
    minHeight: 36,
  },
  projectMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minWidth: 0,
  },
  projectTitle: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "400",
  },
  menuButton: {
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  menuButtonCompact: {
    width: 28,
    height: 28,
  },
  menuButtonDefault: {
    width: 24,
    height: 24,
  },
  newWorkspaceRow: {
    marginBottom: 2,
    paddingVertical: 8,
    paddingLeft: 16,
    paddingRight: 12,
    borderRadius: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  newWorkspaceText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "400",
  },
});

function selectProjectHeader(project: PluginProjectSnapshot) {
  return {
    displayName: project.displayName,
    rootPath: project.rootPath,
  };
}

interface WorkspaceTreeProps {
  reference: WorkspaceRef;
  projectKey: string;
  theme: PluginSidebarViewProps["theme"];
  compact: boolean;
  activeWorkspaceKey: string | null;
  showStatusText: boolean;
  showBranch: boolean;
  showDiffStat: boolean;
  showLabels: boolean;
  allVisibleKeys: ReadonlySet<string>;
  childrenByParentKey: ReadonlyMap<string, readonly WorkspaceRef[]>;
  depth: number;
  renamingWorkspaceKey?: string | null;
  onOpenWorkspace: (reference: WorkspaceRef) => void;
  onFinishWorkspaceRename?: () => void;
  onDragStart?: () => void;
  onOpenWorkspaceMenu: (reference: WorkspaceRef, anchor: MenuAnchor) => void;
  onReorderWorkspace: (draggedKey: string, targetKey: string, edge: DropEdge) => void;
}

function WorkspaceTree({
  reference,
  projectKey,
  theme,
  compact,
  activeWorkspaceKey,
  showStatusText,
  showBranch,
  showDiffStat,
  showLabels,
  allVisibleKeys,
  childrenByParentKey,
  depth,
  renamingWorkspaceKey,
  onOpenWorkspace,
  onFinishWorkspaceRename,
  onDragStart,
  onOpenWorkspaceMenu,
  onReorderWorkspace,
}: WorkspaceTreeProps) {
  const children = childrenByParentKey.get(reference.key) ?? [];
  return (
    <View>
      <WorkspaceRow
        reference={reference}
        projectKey={projectKey}
        theme={theme}
        compact={compact}
        isSelected={activeWorkspaceKey === reference.key}
        showStatusText={showStatusText}
        showBranch={showBranch}
        showDiffStat={showDiffStat}
        showLabels={showLabels}
        indent={depth * 14}
        draggable={depth === 0}
        isRenaming={renamingWorkspaceKey === reference.key}
        onOpenWorkspace={onOpenWorkspace}
        onFinishRename={onFinishWorkspaceRename}
        onDragStart={onDragStart}
        onOpenMenu={onOpenWorkspaceMenu}
        onReorderWorkspace={onReorderWorkspace}
      />
      {depth < 3
        ? children
            .filter((child) => allVisibleKeys.has(child.key))
            .map((child) => (
              <WorkspaceTree
                key={child.key}
                reference={child}
                projectKey={projectKey}
                theme={theme}
                compact={compact}
                activeWorkspaceKey={activeWorkspaceKey}
                showStatusText={showStatusText}
                showBranch={showBranch}
                showDiffStat={showDiffStat}
                showLabels={showLabels}
                allVisibleKeys={allVisibleKeys}
                childrenByParentKey={childrenByParentKey}
                depth={depth + 1}
                renamingWorkspaceKey={renamingWorkspaceKey}
                onOpenWorkspace={onOpenWorkspace}
                onFinishWorkspaceRename={onFinishWorkspaceRename}
                onDragStart={onDragStart}
                onOpenWorkspaceMenu={onOpenWorkspaceMenu}
                onReorderWorkspace={onReorderWorkspace}
              />
            ))
        : null}
    </View>
  );
}

interface NestedProjectWorkspacesProps {
  projectKey: string;
  orderedWorkspaces: readonly WorkspaceRef[];
  sortWorkspacesBy: TabbedWorkspacesSettings["sortWorkspacesBy"];
  showBackgroundWorkspaces: boolean;
  showPinnedSection: boolean;
  theme: PluginSidebarViewProps["theme"];
  compact: boolean;
  activeWorkspaceKey: string | null;
  showStatusText: boolean;
  showBranch: boolean;
  showDiffStat: boolean;
  showLabels: boolean;
  renamingWorkspaceKey?: string | null;
  onOpenWorkspace: (reference: WorkspaceRef) => void;
  onFinishWorkspaceRename?: () => void;
  onDragStart?: () => void;
  onOpenWorkspaceMenu: (reference: WorkspaceRef, anchor: MenuAnchor) => void;
  onReorderWorkspace: (draggedKey: string, targetKey: string, edge: DropEdge) => void;
}

function NestedProjectWorkspaces({
  projectKey,
  orderedWorkspaces,
  sortWorkspacesBy,
  showBackgroundWorkspaces,
  showPinnedSection,
  theme,
  compact,
  activeWorkspaceKey,
  showStatusText,
  showBranch,
  showDiffStat,
  showLabels,
  renamingWorkspaceKey,
  onOpenWorkspace,
  onFinishWorkspaceRename,
  onDragStart,
  onOpenWorkspaceMenu,
  onReorderWorkspace,
}: NestedProjectWorkspacesProps) {
  const childGroups = useWorkspaces({
    where: (item) => {
      if (item.project?.key !== projectKey) return false;
      if (item.archivingAt) return false;
      if (!showBackgroundWorkspaces && item.background) return false;
      if (showPinnedSection && item.pinnedAt) return false;
      return item.parentWorkspace !== null;
    },
    orderBy: (a, b) => compareWorkspaces(a, b, sortWorkspacesBy),
    groupBy: (item) => (item.parentWorkspace ? item.parentWorkspace.key : []),
  });

  const { visibleKeys, rootWorkspaces, childrenByParentKey } = useMemo(() => {
    const keys = new Set(orderedWorkspaces.map((ref) => ref.key));
    const childMap = new Map<string, readonly WorkspaceRef[]>();
    const childKeySet = new Set<string>();
    for (const group of childGroups) {
      if (keys.has(group.key)) {
        const filteredChildren = group.items.filter((child) => keys.has(child.key));
        if (filteredChildren.length > 0) {
          childMap.set(group.key, filteredChildren);
          for (const child of filteredChildren) {
            childKeySet.add(child.key);
          }
        }
      }
    }

    const roots = orderedWorkspaces.filter((ref) => !childKeySet.has(ref.key));
    return {
      visibleKeys: keys,
      rootWorkspaces: roots,
      childrenByParentKey: childMap,
    };
  }, [childGroups, orderedWorkspaces]);

  return (
    <>
      {rootWorkspaces.map((workspaceRef) => (
        <WorkspaceTree
          key={workspaceRef.key}
          reference={workspaceRef}
          projectKey={projectKey}
          theme={theme}
          compact={compact}
          activeWorkspaceKey={activeWorkspaceKey}
          showStatusText={showStatusText}
          showBranch={showBranch}
          showDiffStat={showDiffStat}
          showLabels={showLabels}
          allVisibleKeys={visibleKeys}
          childrenByParentKey={childrenByParentKey}
          depth={0}
          renamingWorkspaceKey={renamingWorkspaceKey}
          onOpenWorkspace={onOpenWorkspace}
          onFinishWorkspaceRename={onFinishWorkspaceRename}
          onDragStart={onDragStart}
          onOpenWorkspaceMenu={onOpenWorkspaceMenu}
          onReorderWorkspace={onReorderWorkspace}
        />
      ))}
    </>
  );
}

interface ProjectWorkspacesBodyProps {
  projectRef: ProjectRef;
  projectDisplayName: string;
  theme: PluginSidebarViewProps["theme"];
  compact: boolean;
  activeWorkspaceKey: string | null;
  sortWorkspacesBy: TabbedWorkspacesSettings["sortWorkspacesBy"];
  workspaceOrder: readonly string[] | undefined;
  nestChildWorkspaces: boolean;
  showPinnedSection: boolean;
  showBackgroundWorkspaces: boolean;
  showStatusText: boolean;
  showBranch: boolean;
  showDiffStat: boolean;
  showLabels: boolean;
  renamingWorkspaceKey?: string | null;
  onOpenWorkspace: (reference: WorkspaceRef) => void;
  onOpenProject: (reference: ProjectRef) => void;
  onFinishWorkspaceRename?: () => void;
  onDragStart?: () => void;
  onOpenWorkspaceMenu: (workspaceRef: WorkspaceRef, anchor: MenuAnchor) => void;
  onReorderWorkspaces: (projectKey: string, orderedWorkspaceKeys: readonly string[]) => void;
}

function ProjectWorkspacesBody({
  projectRef,
  projectDisplayName,
  theme,
  compact,
  activeWorkspaceKey,
  sortWorkspacesBy,
  workspaceOrder,
  nestChildWorkspaces,
  showPinnedSection,
  showBackgroundWorkspaces,
  showStatusText,
  showBranch,
  showDiffStat,
  showLabels,
  renamingWorkspaceKey,
  onOpenWorkspace,
  onOpenProject,
  onFinishWorkspaceRename,
  onDragStart,
  onOpenWorkspaceMenu,
  onReorderWorkspaces,
}: ProjectWorkspacesBodyProps) {
  const rawWorkspaces = useWorkspaces({
    where: (item) => {
      if (item.project?.key !== projectRef.key) return false;
      if (item.archivingAt) return false;
      if (!showBackgroundWorkspaces && item.background) return false;
      if (showPinnedSection && item.pinnedAt) return false;
      return true;
    },
    orderBy: (a, b) => compareWorkspaces(a, b, sortWorkspacesBy),
  });

  const orderedWorkspaces = useMemo(() => {
    if (sortWorkspacesBy !== "custom") {
      return rawWorkspaces;
    }
    if (!workspaceOrder || workspaceOrder.length === 0) {
      return rawWorkspaces;
    }
    return sortByCustomOrder(rawWorkspaces, (ref) => ref.key, workspaceOrder);
  }, [rawWorkspaces, sortWorkspacesBy, workspaceOrder]);

  const handleReorderWorkspace = useCallback(
    (draggedKey: string, targetKey: string, edge: DropEdge) => {
      const currentKeys = orderedWorkspaces.map((ref) => ref.key);
      const nextOrder = reorderKeyList(currentKeys, draggedKey, targetKey, edge);
      if (nextOrder) {
        onReorderWorkspaces(projectRef.key, nextOrder);
      }
    },
    [onReorderWorkspaces, orderedWorkspaces, projectRef.key],
  );

  return (
    <View>
      {nestChildWorkspaces ? (
        <NestedProjectWorkspaces
          projectKey={projectRef.key}
          orderedWorkspaces={orderedWorkspaces}
          sortWorkspacesBy={sortWorkspacesBy}
          showBackgroundWorkspaces={showBackgroundWorkspaces}
          showPinnedSection={showPinnedSection}
          theme={theme}
          compact={compact}
          activeWorkspaceKey={activeWorkspaceKey}
          showStatusText={showStatusText}
          showBranch={showBranch}
          showDiffStat={showDiffStat}
          showLabels={showLabels}
          renamingWorkspaceKey={renamingWorkspaceKey}
          onOpenWorkspace={onOpenWorkspace}
          onFinishWorkspaceRename={onFinishWorkspaceRename}
          onDragStart={onDragStart}
          onOpenWorkspaceMenu={onOpenWorkspaceMenu}
          onReorderWorkspace={handleReorderWorkspace}
        />
      ) : (
        orderedWorkspaces.map((workspaceRef) => (
          <WorkspaceRow
            key={workspaceRef.key}
            reference={workspaceRef}
            projectKey={projectRef.key}
            theme={theme}
            compact={compact}
            isSelected={activeWorkspaceKey === workspaceRef.key}
            showStatusText={showStatusText}
            showBranch={showBranch}
            showDiffStat={showDiffStat}
            showLabels={showLabels}
            draggable
            isRenaming={renamingWorkspaceKey === workspaceRef.key}
            onOpenWorkspace={onOpenWorkspace}
            onFinishRename={onFinishWorkspaceRename}
            onDragStart={onDragStart}
            onOpenMenu={onOpenWorkspaceMenu}
            onReorderWorkspace={handleReorderWorkspace}
          />
        ))
      )}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`New workspace in ${projectDisplayName}`}
        onPress={() => onOpenProject(projectRef)}
        style={[
          staticStyles.newWorkspaceRow,
          compact ? staticStyles.rowCompact : staticStyles.rowDefault,
        ]}
      >
        <Icon name="Plus" size={14} color={theme.colors.foregroundMuted} />
        <Text
          numberOfLines={1}
          style={[staticStyles.newWorkspaceText, { color: theme.colors.foregroundMuted }]}
        >
          New workspace
        </Text>
      </Pressable>
    </View>
  );
}

export interface ProjectSectionProps {
  projectRef: ProjectRef;
  tabId: string;
  theme: PluginSidebarViewProps["theme"];
  compact: boolean;
  activeWorkspaceKey: string | null;
  sortWorkspacesBy: TabbedWorkspacesSettings["sortWorkspacesBy"];
  workspaceOrder: readonly string[] | undefined;
  nestChildWorkspaces: boolean;
  showPinnedSection: boolean;
  showBackgroundWorkspaces: boolean;
  showStatusText: boolean;
  showBranch: boolean;
  showDiffStat: boolean;
  showLabels: boolean;
  collapsed: boolean;
  renamingWorkspaceKey?: string | null;
  onOpenWorkspace: (reference: WorkspaceRef) => void;
  onOpenProject: (reference: ProjectRef) => void;
  onFinishWorkspaceRename?: () => void;
  onDragStart?: () => void;
  onToggleCollapse: (projectKey: string) => void;
  onOpenProjectMenu: (
    projectRef: ProjectRef,
    projectName: string,
    projectPath: string,
    anchor: MenuAnchor,
  ) => void;
  onOpenWorkspaceMenu: (workspaceRef: WorkspaceRef, anchor: MenuAnchor) => void;
  onReorderProject: (draggedProjectKey: string, targetProjectKey: string, edge: DropEdge) => void;
  onReorderWorkspaces: (projectKey: string, orderedWorkspaceKeys: readonly string[]) => void;
  onDragProjectChange: (projectKey: string | null) => void;
}

export const ProjectSection = memo(function ProjectSection({
  projectRef,
  tabId,
  theme,
  compact,
  activeWorkspaceKey,
  sortWorkspacesBy,
  workspaceOrder,
  nestChildWorkspaces,
  showPinnedSection,
  showBackgroundWorkspaces,
  showStatusText,
  showBranch,
  showDiffStat,
  showLabels,
  collapsed,
  renamingWorkspaceKey,
  onOpenWorkspace,
  onOpenProject,
  onFinishWorkspaceRename,
  onDragStart,
  onToggleCollapse,
  onOpenProjectMenu,
  onOpenWorkspaceMenu,
  onReorderProject,
  onReorderWorkspaces,
  onDragProjectChange,
}: ProjectSectionProps) {
  const project = useProject(projectRef, selectProjectHeader);
  const headerRef = useRef<View>(null);
  const menuButtonRef = useRef<View>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dropEdge, setDropEdge] = useState<DropEdge | null>(null);

  const handleOpenProjectMenuAt = useCallback(
    (anchor: MenuAnchor) => {
      if (!project) return;
      onOpenProjectMenu(projectRef, project.displayName, project.rootPath, anchor);
    },
    [onOpenProjectMenu, project, projectRef],
  );

  const callbacksRef = useRef({
    handleOpenProjectMenuAt,
    onDragProjectChange,
    onDragStart,
    onReorderProject,
  });
  callbacksRef.current = {
    handleOpenProjectMenuAt,
    onDragProjectChange,
    onDragStart,
    onReorderProject,
  };

  const handleLongPressProjectMenu = useCallback(
    (event: GestureResponderEvent) => {
      handleOpenProjectMenuAt({
        rect: {
          x: event.nativeEvent.pageX,
          y: event.nativeEvent.pageY,
          width: 0,
          height: 0,
        },
        align: "start",
        offset: 0,
      });
    },
    [handleOpenProjectMenuAt],
  );

  const hasProject = Boolean(project);

  useEffect(() => {
    if (!hasProject) return;
    const cleanups: (() => void)[] = [];
    cleanups.push(
      attachWebDraggable(
        headerRef.current,
        { kind: "project", key: projectRef.key, scopeKey: tabId },
        {
          onDragStart: () => {
            setIsDragging(true);
            callbacksRef.current.onDragProjectChange(projectRef.key);
            callbacksRef.current.onDragStart?.();
          },
          onDragEnd: () => {
            setIsDragging(false);
            callbacksRef.current.onDragProjectChange(null);
          },
        },
      ),
    );
    cleanups.push(
      attachWebReorderDropTarget(headerRef.current, {
        acceptKind: "project",
        selfKey: projectRef.key,
        scopeKey: tabId,
        axis: "vertical",
        onEdgeChange: setDropEdge,
        onDrop: (draggedKey, edge) =>
          callbacksRef.current.onReorderProject(draggedKey, projectRef.key, edge),
      }),
    );
    cleanups.push(
      attachWebContextMenu(headerRef.current, (rect) => {
        callbacksRef.current.handleOpenProjectMenuAt({ rect, align: "start", offset: 0 });
      }),
    );

    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [hasProject, projectRef.key, tabId]);

  if (!project) return null;

  const iconSize = compact ? 20 : 16;

  return (
    <View
      style={[
        collapsed ? staticStyles.blockCollapsed : staticStyles.blockExpanded,
        isDragging ? staticStyles.blockDragging : null,
      ]}
    >
      {dropEdge === "before" ? (
        <View style={[staticStyles.dropLine, { backgroundColor: theme.colors.accent }]} />
      ) : null}
      <View
        ref={headerRef}
        style={[
          staticStyles.projectRow,
          compact ? staticStyles.rowCompact : staticStyles.rowDefault,
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${collapsed ? "Expand" : "Collapse"} project ${project.displayName}`}
          onPress={() => {
            if (isWebDragActiveOrRecent()) return;
            onToggleCollapse(projectRef.key);
          }}
          onLongPress={Platform.OS === "web" ? undefined : handleLongPressProjectMenu}
          style={staticStyles.projectMain}
        >
          <ProjectIcon project={projectRef} displayName={project.displayName} size={iconSize} />
          <Text
            numberOfLines={1}
            style={[staticStyles.projectTitle, { color: theme.colors.foregroundMuted }]}
          >
            {project.displayName}
          </Text>
          <Icon
            name={collapsed ? "ChevronRight" : "ChevronDown"}
            size={12}
            color={theme.colors.foregroundMuted}
          />
        </Pressable>

        <View ref={menuButtonRef} collapsable={false}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Menu for project ${project.displayName}`}
            hitSlop={4}
            onPress={(event) => {
              event.stopPropagation?.();
              void measureAnchor(menuButtonRef.current, event).then((rect) => {
                handleOpenProjectMenuAt({ rect, align: "end", offset: 4 });
              });
            }}
            style={(state) => {
              const hovered = (state as { pressed: boolean; hovered?: boolean }).hovered;
              return [
                staticStyles.menuButton,
                compact ? staticStyles.menuButtonCompact : staticStyles.menuButtonDefault,
                state.pressed || hovered ? { backgroundColor: theme.colors.surface2 } : null,
              ];
            }}
          >
            <Icon name="MoreVertical" size={14} color={theme.colors.foregroundMuted} />
          </Pressable>
        </View>
      </View>

      {!collapsed ? (
        <ProjectWorkspacesBody
          projectRef={projectRef}
          projectDisplayName={project.displayName}
          theme={theme}
          compact={compact}
          activeWorkspaceKey={activeWorkspaceKey}
          sortWorkspacesBy={sortWorkspacesBy}
          workspaceOrder={workspaceOrder}
          nestChildWorkspaces={nestChildWorkspaces}
          showPinnedSection={showPinnedSection}
          showBackgroundWorkspaces={showBackgroundWorkspaces}
          showStatusText={showStatusText}
          showBranch={showBranch}
          showDiffStat={showDiffStat}
          showLabels={showLabels}
          renamingWorkspaceKey={renamingWorkspaceKey}
          onOpenWorkspace={onOpenWorkspace}
          onOpenProject={onOpenProject}
          onFinishWorkspaceRename={onFinishWorkspaceRename}
          onDragStart={onDragStart}
          onOpenWorkspaceMenu={onOpenWorkspaceMenu}
          onReorderWorkspaces={onReorderWorkspaces}
        />
      ) : null}
      {dropEdge === "after" ? (
        <View style={[staticStyles.dropLine, { backgroundColor: theme.colors.accent }]} />
      ) : null}
    </View>
  );
});
