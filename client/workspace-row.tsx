import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { usePaseo, useWorkspace, type WorkspaceRef } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputKeyPressEvent,
  View,
} from "react-native";
import { formatError } from "../shared/errors";
import {
  DropLine,
  eventAnchor,
  handleEnterKey,
  IconActionButton,
  useSidebarContext,
  type WorkspaceReorderContext,
} from "./sidebar-ui";
import { getRelativeTimeParts } from "./time-utils";
import {
  attachWebContextMenu,
  attachWebDraggable,
  attachWebHover,
  attachWebReorderDropTarget,
  combineCleanups,
  type DropEdge,
  focusWebInputAndSelect,
  isWebDragActiveOrRecent,
} from "./web";

export type { WorkspaceReorderContext };

const staticStyles = StyleSheet.create({
  outerDragging: { opacity: 0.45 },
  row: {
    marginBottom: 2,
    paddingRight: 8,
    borderRadius: 8,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  dotSlot: { width: 16, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  dotDone: { opacity: 0.35 },
  body: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  title: { flex: 1 },
  titleSelected: { fontWeight: "500" },
  titleDefault: { fontWeight: "400" },
  activityTime: { flexShrink: 0 },
  metaRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 3, maxWidth: "100%" },
  labelPill: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4, borderWidth: 1 },
  trailingActions: { flexDirection: "row", alignItems: "center", gap: 2, flexShrink: 0 },
  inlineRenameInput: {
    flex: 1,
    minWidth: 0,
    margin: 0,
    paddingHorizontal: 4,
    paddingVertical: 0,
    borderRadius: 4,
    borderWidth: 1,
  },
});

function selectWorkspaceRow(workspace: PluginWorkspaceSnapshot) {
  return {
    isArchiving: Boolean(workspace.archivingAt),
    name: workspace.name,
    title: workspace.title,
    isPinned: Boolean(workspace.pinnedAt),
    indicator: workspace.indicator,
    indicatorLabel: workspace.indicatorLabel,
    branch: workspace.branch,
    projectDisplayName: workspace.projectDisplayName,
    lastActivityAt: workspace.lastPromptAt ?? workspace.statusEnteredAt ?? workspace.createdAt,
    diffAdditions: workspace.diffStat?.additions ?? 0,
    diffDeletions: workspace.diffStat?.deletions ?? 0,
    label0: workspace.labels[0] ?? null,
    label1: workspace.labels[1] ?? null,
    label2: workspace.labels[2] ?? null,
  };
}

function InlineWorkspaceRenameInput({
  reference,
  initialTitle,
  placeholder,
}: {
  reference: WorkspaceRef;
  initialTitle: string;
  placeholder: string;
}) {
  const { theme, typography, t, onFinishWorkspaceRename } = useSidebarContext();
  const paseo = usePaseo();
  const toast = useToast();
  const inputRef = useRef<TextInput>(null);
  const [draft, setDraft] = useState(initialTitle);
  const draftRef = useRef(initialTitle);
  const [saving, setSaving] = useState(false);
  const focusedRef = useRef(false);
  const settledRef = useRef(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input) return;
      if (Platform.OS === "web") focusWebInputAndSelect(input);
      else input.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const finishOnce = useCallback((action: () => void) => {
    if (settledRef.current) return;
    settledRef.current = true;
    action();
  }, []);

  const commit = useCallback(() => {
    finishOnce(() => {
      const trimmed = draftRef.current.trim();
      if (!trimmed || trimmed === initialTitle) {
        onFinishWorkspaceRename();
        return;
      }
      setSaving(true);
      void paseo.workspaces
        .ref(reference)
        .setTitle(trimmed)
        .then(() => {
          toast.show(t("menus.workspaceRenamed"), { variant: "success" });
          onFinishWorkspaceRename();
        })
        .catch((error) => {
          toast.error(formatError(error));
          onFinishWorkspaceRename();
        });
    });
  }, [finishOnce, initialTitle, onFinishWorkspaceRename, paseo, reference, t, toast]);

  const handleKeyPress = useCallback(
    (event: TextInputKeyPressEvent) => {
      if ((event.nativeEvent as { key?: string }).key === "Escape") {
        event.preventDefault?.();
        finishOnce(onFinishWorkspaceRename);
        return;
      }
      handleEnterKey(event, commit);
    },
    [commit, finishOnce, onFinishWorkspaceRename],
  );

  return (
    <TextInput
      ref={inputRef}
      editable={!saving}
      value={draft}
      onChangeText={(value) => {
        draftRef.current = value;
        setDraft(value);
      }}
      placeholder={placeholder}
      placeholderTextColor={theme.colors.foregroundMuted}
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      onFocus={() => {
        focusedRef.current = true;
      }}
      onBlur={() => {
        if (focusedRef.current) commit();
      }}
      onSubmitEditing={commit}
      onKeyPress={handleKeyPress}
      returnKeyType="done"
      accessibilityLabel={t("sidebar.renameWorkspaceA11y")}
      style={[
        staticStyles.inlineRenameInput,
        {
          height: typography.baseLineHeight,
          fontSize: typography.base,
          lineHeight: typography.baseLineHeight - 2,
          borderColor: theme.colors.accent,
          backgroundColor: theme.colors.surface1,
          color: theme.colors.foreground,
        },
      ]}
    />
  );
}

export interface WorkspaceRowProps {
  reference: WorkspaceRef;
  projectKey?: string;
  isSelected: boolean;
  nowMs?: number;
  showProjectContext?: boolean;
  hostLabel?: string | null;
  indent?: number;
  draggable?: boolean;
  isRenaming?: boolean;
  reorderContext?: WorkspaceReorderContext;
  onReorderWorkspace?: (draggedKey: string, targetKey: string, edge: DropEdge) => void;
}

export const WorkspaceRow = memo(function WorkspaceRow({
  reference,
  projectKey,
  isSelected,
  nowMs,
  showProjectContext = false,
  hostLabel,
  indent = 0,
  draggable = false,
  isRenaming = false,
  reorderContext,
  onReorderWorkspace,
}: WorkspaceRowProps) {
  const {
    theme,
    compact,
    typography,
    metrics,
    text,
    t,
    showStatusText,
    showBranch,
    showDiffStat,
    showLabels,
    showLastActivity,
    onOpenWorkspace,
    onDragStart,
    onOpenWorkspaceMenu,
    onQuickArchiveWorkspace,
  } = useSidebarContext();

  const workspace = useWorkspace(reference, selectWorkspaceRow);
  const rowRef = useRef<View>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dropEdge, setDropEdge] = useState<DropEdge | null>(null);
  const [isHovered, setIsHovered] = useState(false);

  const callbacksRef = useRef({ reference, reorderContext, onDragStart, onOpenWorkspaceMenu, onReorderWorkspace });
  callbacksRef.current = { reference, reorderContext, onDragStart, onOpenWorkspaceMenu, onReorderWorkspace };

  const canDrag = draggable && !isRenaming && Boolean(projectKey) && Boolean(onReorderWorkspace);
  const enableDesktopHover = Platform.OS === "web" && !compact && !isRenaming;
  const isVisible = Boolean(workspace && !workspace.isArchiving);

  useEffect(() => {
    if (!isVisible) return;
    const cleanups = [
      attachWebContextMenu(rowRef.current, (rect) =>
        callbacksRef.current.onOpenWorkspaceMenu(
          callbacksRef.current.reference,
          { rect, align: "start", offset: 0 },
          callbacksRef.current.reorderContext,
        ),
      ),
    ];

    if (enableDesktopHover) cleanups.push(attachWebHover(rowRef.current, setIsHovered));
    else setIsHovered(false);

    if (canDrag && projectKey) {
      cleanups.push(
        attachWebDraggable(
          rowRef.current,
          { kind: "workspace", key: reference.key, scopeKey: projectKey },
          {
            onDragStart: () => {
              setIsDragging(true);
              callbacksRef.current.onDragStart();
            },
            onDragEnd: () => setIsDragging(false),
          },
        ),
        attachWebReorderDropTarget(rowRef.current, {
          acceptKind: "workspace",
          selfKey: reference.key,
          scopeKey: projectKey,
          axis: "vertical",
          onEdgeChange: setDropEdge,
          onDrop: (draggedKey, edge) =>
            callbacksRef.current.onReorderWorkspace?.(draggedKey, reference.key, edge),
        }),
      );
    }

    return combineCleanups(...cleanups);
  }, [canDrag, enableDesktopHover, isVisible, projectKey, reference.key]);

  const formattedActivityTime = useMemo(() => {
    if (!showLastActivity || !workspace?.lastActivityAt) return null;
    const parts = getRelativeTimeParts(workspace.lastActivityAt, nowMs ?? Date.now());
    if (!parts) return null;
    return parts.unit === "now" ? t("time.now") : t(`time.${parts.unit}`, { count: parts.count });
  }, [nowMs, showLastActivity, t, workspace?.lastActivityAt]);

  if (!workspace || workspace.isArchiving) return null;

  const displayTitle = workspace.title?.trim() || workspace.name;
  const showQuickArchive = enableDesktopHover && isHovered;
  const archiveTooltip = showQuickArchive ? t("sidebar.quickArchiveA11y", { title: displayTitle }) : "";

  const dotColor =
    workspace.indicator === "failed"
      ? theme.colors.statusDanger
      : workspace.indicator === "needs_input"
        ? theme.colors.statusWarning
        : workspace.indicator === "running"
          ? theme.colors.accent
          : workspace.indicator === "attention"
            ? theme.colors.statusSuccess
            : theme.colors.foregroundMuted;

  const visibleLabels = showLabels
    ? [workspace.label0, workspace.label1, workspace.label2].filter((l): l is string => l !== null)
    : [];
  const projectContextLabel = showProjectContext
    ? workspace.projectDisplayName?.trim() || t("sidebar.noProject")
    : null;
  const projectContextText =
    projectContextLabel && hostLabel ? `${projectContextLabel} · ${hostLabel}` : projectContextLabel;

  const hasStatus = showStatusText && Boolean(workspace.indicatorLabel);
  const hasBranch = showBranch && Boolean(workspace.branch);
  const hasDiff = showDiffStat && (workspace.diffAdditions > 0 || workspace.diffDeletions > 0);
  const showMeta =
    Boolean(projectContextText) || hasStatus || hasBranch || hasDiff || visibleLabels.length > 0;

  const rowStyle = [
    staticStyles.row,
    {
      minHeight: metrics.rowMinHeight,
      paddingVertical: metrics.rowPaddingVertical,
      paddingLeft: 8 + indent,
      backgroundColor: isSelected ? theme.colors.surface2 : "transparent",
    },
  ];
  const metaIconSize = Math.max(10, metrics.smallIconSize - 1);

  const rowContent = (
    <>
      <View style={[staticStyles.dotSlot, { height: typography.baseLineHeight }]}>
        <View
          style={[
            staticStyles.dot,
            { backgroundColor: dotColor },
            workspace.indicator === "done" ? staticStyles.dotDone : null,
          ]}
        />
      </View>

      <View style={[staticStyles.body, { gap: metrics.bodyGap }]}>
        <View style={staticStyles.titleRow}>
          {isRenaming ? (
            <InlineWorkspaceRenameInput
              reference={reference}
              initialTitle={workspace.title ?? workspace.name}
              placeholder={workspace.name}
            />
          ) : (
            <Text
              numberOfLines={1}
              style={[
                staticStyles.title,
                isSelected ? staticStyles.titleSelected : staticStyles.titleDefault,
                text.base,
              ]}
            >
              {displayTitle}
            </Text>
          )}
          {formattedActivityTime && !isRenaming ? (
            <Text numberOfLines={1} style={[staticStyles.activityTime, text.xsMuted]}>
              {formattedActivityTime}
            </Text>
          ) : null}
          {workspace.isPinned ? (
            <Icon name="Pin" size={metrics.smallIconSize} color={theme.colors.foregroundMuted} />
          ) : null}
        </View>

        {showMeta ? (
          <View style={staticStyles.metaRow}>
            {projectContextText ? (
              <View style={staticStyles.metaItem}>
                <Icon name="Folder" size={metaIconSize} color={theme.colors.foregroundMuted} />
                <Text numberOfLines={1} style={text.smMuted}>{projectContextText}</Text>
              </View>
            ) : null}
            {hasStatus ? (
              <Text numberOfLines={1} style={text.smMuted}>{workspace.indicatorLabel}</Text>
            ) : null}
            {hasBranch && workspace.branch ? (
              <View style={staticStyles.metaItem}>
                <Icon name="GitBranch" size={metaIconSize} color={theme.colors.foregroundMuted} />
                <Text numberOfLines={1} style={text.smMuted}>{workspace.branch}</Text>
              </View>
            ) : null}
            {hasDiff ? (
              <View style={staticStyles.metaItem}>
                {workspace.diffAdditions > 0 ? (
                  <Text style={text.smSuccess}>+{workspace.diffAdditions}</Text>
                ) : null}
                {workspace.diffDeletions > 0 ? (
                  <Text style={text.smDanger}>-{workspace.diffDeletions}</Text>
                ) : null}
              </View>
            ) : null}
            {visibleLabels.map((label) => (
              <View
                key={label}
                style={[
                  staticStyles.labelPill,
                  { backgroundColor: theme.colors.surface1, borderColor: theme.colors.border },
                ]}
              >
                <Text numberOfLines={1} style={text.xsMuted}>{label}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>

      <View style={staticStyles.trailingActions}>
        {showQuickArchive ? (
          <IconActionButton
            icon="Archive"
            iconSize={metrics.smallIconSize}
            accessibilityLabel={archiveTooltip}
            tooltip={archiveTooltip}
            onPress={() => onQuickArchiveWorkspace(reference, displayTitle)}
          />
        ) : null}
        <IconActionButton
          icon="MoreVertical"
          iconSize={metrics.iconSize}
          accessibilityLabel={t("sidebar.workspaceMenuA11y", { title: displayTitle })}
          onPressAnchor={(rect) =>
            onOpenWorkspaceMenu(reference, { rect, align: "end", offset: 4 }, reorderContext)
          }
        />
      </View>
    </>
  );

  return (
    <View ref={rowRef} style={isDragging ? staticStyles.outerDragging : undefined}>
      {dropEdge === "before" ? <DropLine color={theme.colors.accent} /> : null}
      {isRenaming ? (
        <View style={rowStyle}>{rowContent}</View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("sidebar.openWorkspaceA11y", { title: displayTitle })}
          onPress={() => {
            if (!isWebDragActiveOrRecent()) onOpenWorkspace(reference);
          }}
          onLongPress={
            Platform.OS === "web"
              ? undefined
              : (event) => onOpenWorkspaceMenu(reference, eventAnchor(event), reorderContext)
          }
          style={rowStyle}
        >
          {rowContent}
        </Pressable>
      )}
      {dropEdge === "after" ? <DropLine color={theme.colors.accent} /> : null}
    </View>
  );
});
