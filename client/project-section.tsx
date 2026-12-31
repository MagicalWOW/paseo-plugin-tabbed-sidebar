import type { PluginProjectSnapshot } from "@getpaseo/plugin";
import { type ProjectRef, useProject, type WorkspaceRef } from "@getpaseo/plugin/client";
import { Icon, ProjectIcon } from "@getpaseo/plugin/client/ui";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { reorderKeyList, sortByCustomOrder } from "../shared/settings";
import { applyScopedProjectOrder, buildVisibleWorkspaceForest } from "./sidebar-helpers";
import {
  DropLine,
  eventAnchor,
  IconActionButton,
  useSidebarContext,
  type WorkspaceReorderContext,
} from "./sidebar-ui";
import {
  attachWebContextMenu,
  attachWebDraggable,
  attachWebHover,
  attachWebReorderDropTarget,
  combineCleanups,
  type DropEdge,
  isWebDragActiveOrRecent,
} from "./web";
import { WorkspaceRow } from "./workspace-row";

const EMPTY_WORKSPACES: readonly WorkspaceRef[] = [];
const EMPTY_TREE = {
  roots: EMPTY_WORKSPACES,
  childrenByParent: null as ReadonlyMap<string, readonly WorkspaceRef[]> | null,
  reorderContext: undefined as WorkspaceReorderContext | undefined,
};

const staticStyles = StyleSheet.create({
  blockCollapsed: { paddingBottom: 0 },
  blockDragging: { opacity: 0.45 },
  projectRow: {
    paddingHorizontal: 8,
    borderRadius: 8,
    marginBottom: 2,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  projectMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0 },
  projectTitle: { flexShrink: 1, fontWeight: "400" },
  hostBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
    maxWidth: 92,
    flexShrink: 0,
  },
  trailingActions: { flexDirection: "row", alignItems: "center", gap: 2, flexShrink: 0 },
  newWorkspaceRow: {
    marginBottom: 2,
    paddingLeft: 16,
    paddingRight: 12,
    borderRadius: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  newWorkspaceText: { fontWeight: "400" },
});

const selectProjectDisplayName = (project: PluginProjectSnapshot) => project.displayName;

function WorkspaceTree({
  reference,
  projectKey,
  activeWorkspaceKey,
  renamingWorkspaceKey,
  childrenByParent,
  rootReorderContext,
  depth,
  onReorderWorkspace,
}: {
  reference: WorkspaceRef;
  projectKey: string;
  activeWorkspaceKey: string | null;
  renamingWorkspaceKey: string | null;
  childrenByParent: ReadonlyMap<string, readonly WorkspaceRef[]>;
  rootReorderContext?: WorkspaceReorderContext;
  depth: number;
  onReorderWorkspace: (draggedKey: string, targetKey: string, edge: DropEdge) => void;
}) {
  const visibleChildren = childrenByParent.get(reference.key);
  const row = (
    <WorkspaceRow
      reference={reference}
      projectKey={projectKey}
      isSelected={activeWorkspaceKey === reference.key}
      indent={Math.min(depth, 3) * 14}
      draggable={depth === 0}
      reorderContext={depth === 0 ? rootReorderContext : undefined}
      isRenaming={renamingWorkspaceKey === reference.key}
      onReorderWorkspace={onReorderWorkspace}
    />
  );

  if (!visibleChildren?.length) return row;

  return (
    <View>
      {row}
      {visibleChildren.map((child) => (
        <WorkspaceTree
          key={child.key}
          reference={child}
          projectKey={projectKey}
          activeWorkspaceKey={activeWorkspaceKey}
          renamingWorkspaceKey={renamingWorkspaceKey}
          childrenByParent={childrenByParent}
          depth={depth + 1}
          onReorderWorkspace={onReorderWorkspace}
        />
      ))}
    </View>
  );
}

const ProjectHeader = memo(function ProjectHeader({
  projectRef,
  tabId,
  displayName,
  hostLabel,
  showHostBadge,
  collapsed,
  dropEdge,
  onDraggingChange,
  onDropEdgeChange,
}: {
  projectRef: ProjectRef;
  tabId: string;
  displayName: string;
  hostLabel?: string | null;
  showHostBadge: boolean;
  collapsed: boolean;
  dropEdge: DropEdge | null;
  onDraggingChange: (dragging: boolean) => void;
  onDropEdgeChange: (edge: DropEdge | null) => void;
}) {
  const {
    theme,
    compact,
    metrics,
    text,
    t,
    onOpenProject,
    onDragStart,
    onToggleCollapse,
    onOpenProjectMenu,
    onReorderProject,
    onDragProjectChange,
  } = useSidebarContext();
  const headerRef = useRef<View>(null);
  const [isHeaderHovered, setIsHeaderHovered] = useState(false);

  const cb = {
    projectRef,
    onOpenProjectMenu,
    onDragProjectChange,
    onDragStart,
    onReorderProject,
    onDraggingChange,
    onDropEdgeChange,
  };
  const callbacksRef = useRef(cb);
  callbacksRef.current = cb;

  const enableDesktopHover = Platform.OS === "web" && !compact;

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const cleanups = [
      attachWebDraggable(
        headerRef.current,
        { kind: "project", key: projectRef.key, scopeKey: tabId },
        {
          onDragStart: () => {
            callbacksRef.current.onDraggingChange(true);
            callbacksRef.current.onDragProjectChange(projectRef.key);
            callbacksRef.current.onDragStart();
          },
          onDragEnd: () => {
            callbacksRef.current.onDraggingChange(false);
            callbacksRef.current.onDragProjectChange(null);
          },
        },
      ),
      attachWebReorderDropTarget(headerRef.current, {
        acceptKind: "project",
        selfKey: projectRef.key,
        scopeKey: tabId,
        axis: "vertical",
        onEdgeChange: (edge) => callbacksRef.current.onDropEdgeChange(edge),
        onDrop: (draggedKey, edge) => callbacksRef.current.onReorderProject(draggedKey, projectRef.key, edge),
      }),
      attachWebContextMenu(headerRef.current, (rect) =>
        callbacksRef.current.onOpenProjectMenu(callbacksRef.current.projectRef, { rect, align: "start", offset: 0 }),
      ),
    ];
    if (enableDesktopHover) cleanups.push(attachWebHover(headerRef.current, setIsHeaderHovered));
    else setIsHeaderHovered(false);

    return combineCleanups(...cleanups);
  }, [enableDesktopHover, projectRef.key, tabId]);

  const showQuickAdd = enableDesktopHover && isHeaderHovered;
  const quickAddLabel = showQuickAdd
    ? t("sidebar.newWorkspaceInProjectA11y", { name: displayName })
    : "";

  return (
    <View
      ref={headerRef}
      style={[
        staticStyles.projectRow,
        { minHeight: metrics.headerMinHeight, paddingVertical: metrics.projectPaddingVertical },
      ]}
    >
      {dropEdge ? <DropLine color={theme.colors.accent} edge={dropEdge} /> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(
          collapsed ? "sidebar.expandProjectA11y" : "sidebar.collapseProjectA11y",
          { name: displayName },
        )}
        onPress={() => {
          if (!isWebDragActiveOrRecent()) onToggleCollapse(projectRef.key);
        }}
        onLongPress={Platform.OS === "web" ? undefined : (event) => onOpenProjectMenu(projectRef, eventAnchor(event))}
        style={staticStyles.projectMain}
      >
        <ProjectIcon project={projectRef} displayName={displayName} size={metrics.projectIconSize} />
        <Text numberOfLines={1} style={[staticStyles.projectTitle, text.baseMuted]}>
          {displayName}
        </Text>
        {showHostBadge && hostLabel ? (
          <View
            style={[
              staticStyles.hostBadge,
              { backgroundColor: theme.colors.surface1, borderColor: theme.colors.border },
            ]}
          >
            <Text numberOfLines={1} style={text.xsMuted}>{hostLabel}</Text>
          </View>
        ) : null}
        <Icon
          name={collapsed ? "ChevronRight" : "ChevronDown"}
          size={metrics.smallIconSize}
          color={theme.colors.foregroundMuted}
        />
      </Pressable>

      <View style={staticStyles.trailingActions}>
        {showQuickAdd ? (
          <IconActionButton
            icon="Plus"
            iconSize={metrics.iconSize}
            accessibilityLabel={quickAddLabel}
            tooltip={quickAddLabel}
            onPress={() => onOpenProject(projectRef)}
          />
        ) : null}
        <IconActionButton
          icon="EllipsisVertical"
          iconSize={metrics.iconSize}
          accessibilityLabel={t("sidebar.projectMenuA11y", { name: displayName })}
          onPressAnchor={(rect) => onOpenProjectMenu(projectRef, { rect, align: "end", offset: 4 })}
        />
      </View>
    </View>
  );
});

export interface ProjectSectionProps {
  projectRef: ProjectRef;
  tabId: string;
  hostLabel?: string | null;
  showHostBadge: boolean;
  workspaces: readonly WorkspaceRef[];
  childrenByParentKey: ReadonlyMap<string, readonly WorkspaceRef[]>;
  workspaceOrder: readonly string[] | undefined;
  activeWorkspaceKey: string | null;
  renamingWorkspaceKey: string | null;
  collapsed: boolean;
}

export const ProjectSection = memo(function ProjectSection({
  projectRef,
  tabId,
  hostLabel,
  showHostBadge,
  workspaces,
  childrenByParentKey,
  workspaceOrder,
  activeWorkspaceKey,
  renamingWorkspaceKey,
  collapsed,
}: ProjectSectionProps) {
  const {
    theme,
    metrics,
    text,
    t,
    sortWorkspacesBy,
    nestChildWorkspaces,
    onOpenProject,
    onReorderWorkspaces,
  } = useSidebarContext();
  const displayName = useProject(projectRef, selectProjectDisplayName);
  const [isDragging, setIsDragging] = useState(false);
  const [dropEdge, setDropEdge] = useState<DropEdge | null>(null);

  const orderedWorkspaces = useMemo(() => {
    if (collapsed || workspaces.length === 0) return EMPTY_WORKSPACES;
    if (sortWorkspacesBy !== "custom" || !workspaceOrder?.length) return workspaces;
    return sortByCustomOrder(workspaces, (ref) => ref.key, workspaceOrder);
  }, [collapsed, sortWorkspacesBy, workspaceOrder, workspaces]);

  const { roots, childrenByParent, reorderContext } = useMemo(() => {
    if (collapsed || orderedWorkspaces.length === 0) return EMPTY_TREE;
    if (!nestChildWorkspaces || childrenByParentKey.size === 0) {
      return {
        roots: orderedWorkspaces,
        childrenByParent: null,
        reorderContext:
          sortWorkspacesBy === "custom"
            ? { projectKey: projectRef.key, orderedKeys: orderedWorkspaces.map((ref) => ref.key) }
            : undefined,
      };
    }
    const forest = buildVisibleWorkspaceForest(orderedWorkspaces, childrenByParentKey);
    return {
      roots: forest.roots,
      childrenByParent: forest.childrenByParent.size > 0 ? forest.childrenByParent : null,
      reorderContext:
        sortWorkspacesBy === "custom"
          ? { projectKey: projectRef.key, orderedKeys: forest.roots.map((ref) => ref.key) }
          : undefined,
    };
  }, [childrenByParentKey, collapsed, nestChildWorkspaces, orderedWorkspaces, projectRef.key, sortWorkspacesBy]);

  const handleReorderWorkspace = useCallback(
    (draggedKey: string, targetKey: string, edge: DropEdge) => {
      const rootKeys = roots.map((ref) => ref.key);
      const reorderedRoots = reorderKeyList(rootKeys, draggedKey, targetKey, edge);
      if (!reorderedRoots) return;
      const nextOrder = childrenByParent
        ? applyScopedProjectOrder({
            allTabProjectKeys: orderedWorkspaces.map((ref) => ref.key),
            scopedGroupKeys: rootKeys,
            reorderedGroupKeys: reorderedRoots,
          })
        : reorderedRoots;
      onReorderWorkspaces(projectRef.key, nextOrder);
    },
    [childrenByParent, onReorderWorkspaces, orderedWorkspaces, projectRef.key, roots],
  );

  if (displayName === null) return null;

  return (
    <View
      style={[
        collapsed ? staticStyles.blockCollapsed : { paddingBottom: metrics.projectBlockPaddingBottom },
        isDragging ? staticStyles.blockDragging : null,
      ]}
    >
      <ProjectHeader
        projectRef={projectRef}
        tabId={tabId}
        displayName={displayName}
        hostLabel={hostLabel}
        showHostBadge={showHostBadge}
        collapsed={collapsed}
        dropEdge={dropEdge}
        onDraggingChange={setIsDragging}
        onDropEdgeChange={setDropEdge}
      />

      {!collapsed ? (
        <View>
          {childrenByParent
            ? roots.map((workspaceRef) => (
                <WorkspaceTree
                  key={workspaceRef.key}
                  reference={workspaceRef}
                  projectKey={projectRef.key}
                  activeWorkspaceKey={activeWorkspaceKey}
                  renamingWorkspaceKey={renamingWorkspaceKey}
                  childrenByParent={childrenByParent}
                  rootReorderContext={reorderContext}
                  depth={0}
                  onReorderWorkspace={handleReorderWorkspace}
                />
              ))
            : roots.map((workspaceRef) => (
                <WorkspaceRow
                  key={workspaceRef.key}
                  reference={workspaceRef}
                  projectKey={projectRef.key}
                  isSelected={activeWorkspaceKey === workspaceRef.key}
                  draggable
                  reorderContext={reorderContext}
                  isRenaming={renamingWorkspaceKey === workspaceRef.key}
                  onReorderWorkspace={handleReorderWorkspace}
                />
              ))}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("sidebar.newWorkspaceInProjectA11y", { name: displayName })}
            onPress={() => onOpenProject(projectRef)}
            style={[
              staticStyles.newWorkspaceRow,
              { minHeight: metrics.rowMinHeight, paddingVertical: metrics.rowPaddingVertical },
            ]}
          >
            <Icon name="Plus" size={metrics.iconSize} color={theme.colors.foregroundMuted} />
            <Text numberOfLines={1} style={[staticStyles.newWorkspaceText, text.baseMuted]}>
              {t("sidebar.newWorkspace")}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
});
