import type { PluginProjectSnapshot } from "@getpaseo/plugin";
import { type ProjectRef, useProject, type WorkspaceRef } from "@getpaseo/plugin/client";
import { Icon, ProjectIcon } from "@getpaseo/plugin/client/ui";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { reorderKeyList, sortByCustomOrder } from "../shared/settings";
import type { MenuAnchor } from "./context-menu";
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

function selectProjectHeader(project: PluginProjectSnapshot) {
  return { displayName: project.displayName, rootPath: project.rootPath };
}

function WorkspaceTree({
  reference,
  projectKey,
  activeWorkspaceKey,
  renamingWorkspaceKey,
  nowMs,
  allVisibleKeys,
  childrenByParentKey,
  rootReorderContext,
  depth,
  onReorderWorkspace,
}: {
  reference: WorkspaceRef;
  projectKey: string;
  activeWorkspaceKey: string | null;
  renamingWorkspaceKey: string | null;
  nowMs?: number;
  allVisibleKeys: ReadonlySet<string>;
  childrenByParentKey: ReadonlyMap<string, readonly WorkspaceRef[]>;
  rootReorderContext?: WorkspaceReorderContext;
  depth: number;
  onReorderWorkspace: (draggedKey: string, targetKey: string, edge: DropEdge) => void;
}) {
  const children = depth < 3 ? childrenByParentKey.get(reference.key) : undefined;
  return (
    <View>
      <WorkspaceRow
        reference={reference}
        projectKey={projectKey}
        isSelected={activeWorkspaceKey === reference.key}
        nowMs={nowMs}
        indent={depth * 14}
        draggable={depth === 0}
        reorderContext={depth === 0 ? rootReorderContext : undefined}
        isRenaming={renamingWorkspaceKey === reference.key}
        onReorderWorkspace={onReorderWorkspace}
      />
      {children
        ? children
            .filter((child) => allVisibleKeys.has(child.key))
            .map((child) => (
              <WorkspaceTree
                key={child.key}
                reference={child}
                projectKey={projectKey}
                activeWorkspaceKey={activeWorkspaceKey}
                renamingWorkspaceKey={renamingWorkspaceKey}
                nowMs={nowMs}
                allVisibleKeys={allVisibleKeys}
                childrenByParentKey={childrenByParentKey}
                depth={depth + 1}
                onReorderWorkspace={onReorderWorkspace}
              />
            ))
        : null}
    </View>
  );
}

const ProjectHeader = memo(function ProjectHeader({
  projectRef,
  tabId,
  displayName,
  rootPath,
  hostLabel,
  showHostBadge,
  collapsed,
  onDraggingChange,
  onDropEdgeChange,
}: {
  projectRef: ProjectRef;
  tabId: string;
  displayName: string;
  rootPath: string;
  hostLabel?: string | null;
  showHostBadge: boolean;
  collapsed: boolean;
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

  const openMenuAt = (anchor: MenuAnchor) =>
    onOpenProjectMenu(projectRef, displayName, rootPath, anchor);

  const callbacksRef = useRef({
    openMenuAt,
    onDragProjectChange,
    onDragStart,
    onReorderProject,
    onDraggingChange,
    onDropEdgeChange,
  });
  callbacksRef.current = {
    openMenuAt,
    onDragProjectChange,
    onDragStart,
    onReorderProject,
    onDraggingChange,
    onDropEdgeChange,
  };

  const enableDesktopHover = Platform.OS === "web" && !compact;

  useEffect(() => {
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
        onDrop: (draggedKey, edge) =>
          callbacksRef.current.onReorderProject(draggedKey, projectRef.key, edge),
      }),
      attachWebContextMenu(headerRef.current, (rect) =>
        callbacksRef.current.openMenuAt({ rect, align: "start", offset: 0 }),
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
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(
          collapsed ? "sidebar.expandProjectA11y" : "sidebar.collapseProjectA11y",
          { name: displayName },
        )}
        onPress={() => {
          if (!isWebDragActiveOrRecent()) onToggleCollapse(projectRef.key);
        }}
        onLongPress={Platform.OS === "web" ? undefined : (event) => openMenuAt(eventAnchor(event))}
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
          icon="MoreVertical"
          iconSize={metrics.iconSize}
          accessibilityLabel={t("sidebar.projectMenuA11y", { name: displayName })}
          onPressAnchor={(rect) => openMenuAt({ rect, align: "end", offset: 4 })}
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
  nowMs?: number;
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
  nowMs,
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
  const project = useProject(projectRef, selectProjectHeader);
  const [isDragging, setIsDragging] = useState(false);
  const [dropEdge, setDropEdge] = useState<DropEdge | null>(null);

  const orderedWorkspaces = useMemo(() => {
    if (sortWorkspacesBy !== "custom" || !workspaceOrder?.length) return workspaces;
    return sortByCustomOrder(workspaces, (ref) => ref.key, workspaceOrder);
  }, [sortWorkspacesBy, workspaceOrder, workspaces]);

  const nestedData = useMemo(() => {
    if (!nestChildWorkspaces) return null;
    const visibleKeys = new Set(orderedWorkspaces.map((ref) => ref.key));
    const childKeySet = new Set<string>();
    for (const ref of orderedWorkspaces) {
      const children = childrenByParentKey.get(ref.key);
      if (!children) continue;
      for (const child of children) {
        if (visibleKeys.has(child.key)) childKeySet.add(child.key);
      }
    }
    const roots = orderedWorkspaces.filter((ref) => !childKeySet.has(ref.key));
    return {
      visibleKeys,
      roots,
      rootReorderContext:
        sortWorkspacesBy === "custom"
          ? { projectKey: projectRef.key, orderedKeys: roots.map((ref) => ref.key) }
          : undefined,
    };
  }, [childrenByParentKey, nestChildWorkspaces, orderedWorkspaces, projectRef.key, sortWorkspacesBy]);

  const flatReorderContext = useMemo<WorkspaceReorderContext | undefined>(
    () =>
      sortWorkspacesBy === "custom" && !nestChildWorkspaces
        ? { projectKey: projectRef.key, orderedKeys: orderedWorkspaces.map((ref) => ref.key) }
        : undefined,
    [nestChildWorkspaces, orderedWorkspaces, projectRef.key, sortWorkspacesBy],
  );

  const handleReorderWorkspace = useCallback(
    (draggedKey: string, targetKey: string, edge: DropEdge) => {
      const nextOrder = reorderKeyList(
        orderedWorkspaces.map((ref) => ref.key),
        draggedKey,
        targetKey,
        edge,
      );
      if (nextOrder) onReorderWorkspaces(projectRef.key, nextOrder);
    },
    [onReorderWorkspaces, orderedWorkspaces, projectRef.key],
  );

  if (!project) return null;

  return (
    <View
      style={[
        collapsed
          ? staticStyles.blockCollapsed
          : { paddingBottom: metrics.projectBlockPaddingBottom },
        isDragging ? staticStyles.blockDragging : null,
      ]}
    >
      {dropEdge === "before" ? <DropLine color={theme.colors.accent} spaced /> : null}
      <ProjectHeader
        projectRef={projectRef}
        tabId={tabId}
        displayName={project.displayName}
        rootPath={project.rootPath}
        hostLabel={hostLabel}
        showHostBadge={showHostBadge}
        collapsed={collapsed}
        onDraggingChange={setIsDragging}
        onDropEdgeChange={setDropEdge}
      />

      {!collapsed ? (
        <View>
          {nestedData
            ? nestedData.roots.map((workspaceRef) => (
                <WorkspaceTree
                  key={workspaceRef.key}
                  reference={workspaceRef}
                  projectKey={projectRef.key}
                  activeWorkspaceKey={activeWorkspaceKey}
                  renamingWorkspaceKey={renamingWorkspaceKey}
                  nowMs={nowMs}
                  allVisibleKeys={nestedData.visibleKeys}
                  childrenByParentKey={childrenByParentKey}
                  rootReorderContext={nestedData.rootReorderContext}
                  depth={0}
                  onReorderWorkspace={handleReorderWorkspace}
                />
              ))
            : orderedWorkspaces.map((workspaceRef) => (
                <WorkspaceRow
                  key={workspaceRef.key}
                  reference={workspaceRef}
                  projectKey={projectRef.key}
                  isSelected={activeWorkspaceKey === workspaceRef.key}
                  nowMs={nowMs}
                  draggable
                  reorderContext={flatReorderContext}
                  isRenaming={renamingWorkspaceKey === workspaceRef.key}
                  onReorderWorkspace={handleReorderWorkspace}
                />
              ))}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("sidebar.newWorkspaceInProjectA11y", { name: project.displayName })}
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
      {dropEdge === "after" ? <DropLine color={theme.colors.accent} spaced /> : null}
    </View>
  );
});
