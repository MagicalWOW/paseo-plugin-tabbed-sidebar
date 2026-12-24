import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import {
  type PluginSidebarViewProps,
  usePaseo,
  useWorkspace,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type GestureResponderEvent,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputKeyPressEvent,
  View,
} from "react-native";
import { formatError } from "../shared/errors";
import { measureAnchor, type MenuAnchor } from "./context-menu";
import { handleEnterKey } from "./ui-utils";
import {
  attachWebContextMenu,
  attachWebDraggable,
  attachWebReorderDropTarget,
  type DropEdge,
  focusWebInputAndSelect,
  isWebDragActiveOrRecent,
} from "./web";

const staticStyles = StyleSheet.create({
  outerDragging: {
    opacity: 0.45,
  },
  dropLine: {
    height: 2,
    marginHorizontal: 8,
    borderRadius: 1,
  },
  row: {
    marginBottom: 2,
    paddingRight: 8,
    paddingVertical: 8,
    borderRadius: 8,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  rowCompact: {
    minHeight: 44,
  },
  rowDefault: {
    minHeight: 36,
  },
  dotSlot: {
    width: 16,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  dotDone: {
    opacity: 0.35,
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  title: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
  },
  titleSelected: {
    fontWeight: "500",
  },
  titleDefault: {
    fontWeight: "400",
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  metaItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  metaText: {
    fontSize: 12,
    lineHeight: 16,
  },
  labelPill: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
  },
  labelText: {
    fontSize: 11,
    lineHeight: 14,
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
    width: 22,
    height: 20,
  },
  inlineRenameInput: {
    flex: 1,
    minWidth: 0,
    margin: 0,
    paddingHorizontal: 4,
    paddingVertical: 0,
    height: 20,
    borderRadius: 4,
    borderWidth: 1,
    fontSize: 14,
    lineHeight: 18,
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
  theme,
  onFinish,
}: {
  reference: WorkspaceRef;
  initialTitle: string;
  placeholder: string;
  theme: PluginSidebarViewProps["theme"];
  onFinish: () => void;
}) {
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
      if (Platform.OS === "web") {
        focusWebInputAndSelect(input);
      } else {
        input.focus();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const finishOnce = useCallback((action: () => void) => {
    if (settledRef.current) return;
    settledRef.current = true;
    action();
  }, []);

  const cancel = useCallback(() => {
    finishOnce(onFinish);
  }, [finishOnce, onFinish]);

  const commit = useCallback(() => {
    finishOnce(() => {
      const trimmed = draftRef.current.trim();
      if (!trimmed || trimmed === initialTitle) {
        onFinish();
        return;
      }
      setSaving(true);
      void paseo.workspaces
        .ref(reference)
        .setTitle(trimmed)
        .then(() => {
          toast.show("Workspace renamed", { variant: "success" });
          onFinish();
        })
        .catch((error) => {
          toast.error(formatError(error));
          onFinish();
        });
    });
  }, [finishOnce, initialTitle, onFinish, paseo, reference, toast]);

  const handleFocus = useCallback(() => {
    focusedRef.current = true;
  }, []);

  const handleBlur = useCallback(() => {
    // Ignore blur fired before the first focus while the context menu restores focus.
    if (!focusedRef.current) return;
    commit();
  }, [commit]);

  const handleKeyPress = useCallback(
    (event: TextInputKeyPressEvent) => {
      const native = event.nativeEvent as { key?: string };
      if (native.key === "Escape") {
        event.preventDefault?.();
        cancel();
        return;
      }
      handleEnterKey(event, commit);
    },
    [cancel, commit],
  );

  return (
    <TextInput
      ref={inputRef}
      editable={!saving}
      value={draft}
      onChangeText={(text) => {
        draftRef.current = text;
        setDraft(text);
      }}
      placeholder={placeholder}
      placeholderTextColor={theme.colors.foregroundMuted}
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onSubmitEditing={commit}
      onKeyPress={handleKeyPress}
      returnKeyType="done"
      accessibilityLabel="Rename workspace"
      style={[
        staticStyles.inlineRenameInput,
        {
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
  theme: PluginSidebarViewProps["theme"];
  compact: boolean;
  isSelected: boolean;
  showStatusText: boolean;
  showBranch: boolean;
  showDiffStat: boolean;
  showLabels: boolean;
  indent?: number;
  draggable?: boolean;
  isRenaming?: boolean;
  onOpenWorkspace: (reference: WorkspaceRef) => void;
  onFinishRename?: () => void;
  onDragStart?: () => void;
  onOpenMenu: (reference: WorkspaceRef, anchor: MenuAnchor) => void;
  onReorderWorkspace?: (draggedKey: string, targetKey: string, edge: DropEdge) => void;
}

export const WorkspaceRow = memo(function WorkspaceRow({
  reference,
  projectKey,
  theme,
  compact,
  isSelected,
  showStatusText,
  showBranch,
  showDiffStat,
  showLabels,
  indent = 0,
  draggable = false,
  isRenaming = false,
  onOpenWorkspace,
  onFinishRename,
  onDragStart,
  onOpenMenu,
  onReorderWorkspace,
}: WorkspaceRowProps) {
  const workspace = useWorkspace(reference, selectWorkspaceRow);
  const rowRef = useRef<View>(null);
  const menuButtonRef = useRef<View>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dropEdge, setDropEdge] = useState<DropEdge | null>(null);

  const callbacksRef = useRef({
    reference,
    onDragStart,
    onOpenMenu,
    onReorderWorkspace,
  });
  callbacksRef.current = {
    reference,
    onDragStart,
    onOpenMenu,
    onReorderWorkspace,
  };

  const canDrag = draggable && !isRenaming && Boolean(projectKey) && Boolean(onReorderWorkspace);

  const handlePress = useCallback(() => {
    if (isWebDragActiveOrRecent()) return;
    onOpenWorkspace(reference);
  }, [onOpenWorkspace, reference]);

  const handleLongPressMenu = useCallback(
    (event: GestureResponderEvent) => {
      onOpenMenu(reference, {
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
    [onOpenMenu, reference],
  );

  const isVisible = Boolean(workspace && !workspace.isArchiving);

  useEffect(() => {
    if (!isVisible) return;
    const cleanups: (() => void)[] = [];
    cleanups.push(
      attachWebContextMenu(rowRef.current, (rect) => {
        callbacksRef.current.onOpenMenu(callbacksRef.current.reference, {
          rect,
          align: "start",
          offset: 0,
        });
      }),
    );

    if (canDrag && projectKey) {
      cleanups.push(
        attachWebDraggable(
          rowRef.current,
          { kind: "workspace", key: reference.key, scopeKey: projectKey },
          {
            onDragStart: () => {
              setIsDragging(true);
              callbacksRef.current.onDragStart?.();
            },
            onDragEnd: () => setIsDragging(false),
          },
        ),
      );
      cleanups.push(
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

    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [canDrag, isVisible, projectKey, reference.key]);

  const dotColor = useMemo(() => {
    if (!workspace) return theme.colors.foregroundMuted;
    switch (workspace.indicator) {
      case "failed":
        return theme.colors.statusDanger;
      case "needs_input":
        return theme.colors.statusWarning;
      case "running":
        return theme.colors.accent;
      case "attention":
        return theme.colors.statusSuccess;
      default:
        return theme.colors.foregroundMuted;
    }
  }, [theme.colors, workspace?.indicator]);

  if (!workspace || workspace.isArchiving) return null;

  const displayTitle = workspace.title?.trim() || workspace.name;
  const visibleLabels: string[] = [];
  if (showLabels) {
    if (workspace.label0 !== null) visibleLabels.push(workspace.label0);
    if (workspace.label1 !== null) visibleLabels.push(workspace.label1);
    if (workspace.label2 !== null) visibleLabels.push(workspace.label2);
  }
  const hasStatus = showStatusText && Boolean(workspace.indicatorLabel);
  const hasBranch = showBranch && Boolean(workspace.branch);
  const hasDiff = showDiffStat && (workspace.diffAdditions > 0 || workspace.diffDeletions > 0);
  const hasLabels = visibleLabels.length > 0;
  const showMeta = hasStatus || hasBranch || hasDiff || hasLabels;

  const rowStyle = [
    staticStyles.row,
    compact ? staticStyles.rowCompact : staticStyles.rowDefault,
    {
      paddingLeft: 8 + indent,
      backgroundColor: isSelected ? theme.colors.surface2 : "transparent",
    },
  ];

  const rowContent = (
    <>
      <View style={staticStyles.dotSlot}>
        <View
          style={[
            staticStyles.dot,
            { backgroundColor: dotColor },
            workspace.indicator === "done" ? staticStyles.dotDone : null,
          ]}
        />
      </View>

      <View style={staticStyles.body}>
        <View style={staticStyles.titleRow}>
          {isRenaming && onFinishRename ? (
            <InlineWorkspaceRenameInput
              reference={reference}
              initialTitle={workspace.title ?? workspace.name}
              placeholder={workspace.name}
              theme={theme}
              onFinish={onFinishRename}
            />
          ) : (
            <Text
              numberOfLines={1}
              style={[
                staticStyles.title,
                isSelected ? staticStyles.titleSelected : staticStyles.titleDefault,
                { color: theme.colors.foreground },
              ]}
            >
              {displayTitle}
            </Text>
          )}
          {workspace.isPinned ? (
            <Icon name="Pin" size={12} color={theme.colors.foregroundMuted} />
          ) : null}
        </View>

        {showMeta ? (
          <View style={staticStyles.metaRow}>
            {hasStatus ? (
              <Text
                numberOfLines={1}
                style={[staticStyles.metaText, { color: theme.colors.foregroundMuted }]}
              >
                {workspace.indicatorLabel}
              </Text>
            ) : null}

            {hasBranch && workspace.branch ? (
              <View style={staticStyles.metaItem}>
                <Icon name="GitBranch" size={11} color={theme.colors.foregroundMuted} />
                <Text
                  numberOfLines={1}
                  style={[staticStyles.metaText, { color: theme.colors.foregroundMuted }]}
                >
                  {workspace.branch}
                </Text>
              </View>
            ) : null}

            {hasDiff ? (
              <View style={staticStyles.metaItem}>
                {workspace.diffAdditions > 0 ? (
                  <Text style={[staticStyles.metaText, { color: theme.colors.statusSuccess }]}>
                    +{workspace.diffAdditions}
                  </Text>
                ) : null}
                {workspace.diffDeletions > 0 ? (
                  <Text style={[staticStyles.metaText, { color: theme.colors.statusDanger }]}>
                    -{workspace.diffDeletions}
                  </Text>
                ) : null}
              </View>
            ) : null}

            {hasLabels
              ? visibleLabels.map((label) => (
                  <View
                    key={label}
                    style={[
                      staticStyles.labelPill,
                      {
                        backgroundColor: theme.colors.surface1,
                        borderColor: theme.colors.border,
                      },
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[staticStyles.labelText, { color: theme.colors.foregroundMuted }]}
                    >
                      {label}
                    </Text>
                  </View>
                ))
              : null}
          </View>
        ) : null}
      </View>

      <View ref={menuButtonRef} collapsable={false}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Menu for ${displayTitle}`}
          hitSlop={4}
          onPress={(event) => {
            event.stopPropagation?.();
            void measureAnchor(menuButtonRef.current, event).then((rect) => {
              onOpenMenu(reference, { rect, align: "end", offset: 4 });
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
    </>
  );

  return (
    <View ref={rowRef} style={isDragging ? staticStyles.outerDragging : undefined}>
      {dropEdge === "before" ? (
        <View style={[staticStyles.dropLine, { backgroundColor: theme.colors.accent }]} />
      ) : null}
      {isRenaming ? (
        <View style={rowStyle}>{rowContent}</View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open workspace ${displayTitle}`}
          onPress={handlePress}
          onLongPress={Platform.OS === "web" ? undefined : handleLongPressMenu}
          style={rowStyle}
        >
          {rowContent}
        </Pressable>
      )}
      {dropEdge === "after" ? (
        <View style={[staticStyles.dropLine, { backgroundColor: theme.colors.accent }]} />
      ) : null}
    </View>
  );
});
