import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { UNASSIGNED_TAB_ID, type WorkspaceTab } from "../shared/settings";
import {
  attachWebContextMenu,
  attachWebDraggable,
  attachWebTabDropTarget,
  type DropEdge,
  isWebDragActiveOrRecent,
} from "./web";

export type TabActivityTone = "danger" | "warning" | "running" | null;

const staticStyles = StyleSheet.create({
  wrapper: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    paddingVertical: 6,
    paddingLeft: 8,
    paddingRight: 8,
    gap: 4,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingRight: 4,
  },
  addWrap: {
    paddingLeft: 4,
    borderLeftWidth: 1,
  },
  addButton: {
    borderRadius: 7,
    alignItems: "center",
    justifyContent: "center",
  },
  addButtonCompact: {
    width: 34,
    height: 34,
  },
  addButtonDefault: {
    width: 28,
    height: 28,
  },
  pillWrapper: {
    flexDirection: "row",
    alignItems: "center",
  },
  pillDragging: {
    opacity: 0.45,
  },
  edgeBar: {
    width: 2,
    borderRadius: 1,
    marginHorizontal: 1,
  },
  edgeBarCompact: {
    height: 22,
  },
  edgeBarDefault: {
    height: 18,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  pillCompact: {
    height: 34,
  },
  pillDefault: {
    height: 28,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  label: {
    fontSize: 13,
    lineHeight: 18,
  },
  labelActive: {
    fontWeight: "600",
  },
  labelInactive: {
    fontWeight: "500",
  },
  count: {
    fontSize: 12,
    lineHeight: 16,
  },
  manageButton: {
    marginLeft: 1,
    padding: 1,
  },
});

interface TabPillProps {
  id: string;
  label: string;
  count?: number;
  active: boolean;
  isCustom: boolean;
  compact: boolean;
  activityTone: TabActivityTone;
  theme: PluginSidebarViewProps["theme"];
  onSelect: (tabId: string) => void;
  onManage?: (tabId: string) => void;
  onDragStart?: () => void;
  onDropProject: (projectKey: string, tabId: string) => void;
  onReorderTab: (draggedTabId: string, targetTabId: string, edge: DropEdge) => void;
}

const TabPill = memo(function TabPill({
  id,
  label,
  count,
  active,
  isCustom,
  compact,
  activityTone,
  theme,
  onSelect,
  onManage,
  onDragStart,
  onDropProject,
  onReorderTab,
}: TabPillProps) {
  const pillRef = useRef<View>(null);
  const [isProjectOver, setIsProjectOver] = useState(false);
  const [tabReorderEdge, setTabReorderEdge] = useState<DropEdge | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const callbacksRef = useRef({
    onDragStart,
    onDropProject,
    onManage,
    onReorderTab,
  });
  callbacksRef.current = {
    onDragStart,
    onDropProject,
    onManage,
    onReorderTab,
  };

  const hasManage = Boolean(onManage);

  useEffect(() => {
    const cleanups: (() => void)[] = [];
    cleanups.push(
      attachWebTabDropTarget(pillRef.current, {
        tabId: id,
        isCustom,
        onProjectHoverChange: setIsProjectOver,
        onTabReorderEdgeChange: setTabReorderEdge,
        onDropProject: (projectKey) => callbacksRef.current.onDropProject(projectKey, id),
        onDropTab: (draggedTabId, edge) => callbacksRef.current.onReorderTab(draggedTabId, id, edge),
      }),
    );

    if (isCustom) {
      cleanups.push(
        attachWebDraggable(
          pillRef.current,
          { kind: "tab", key: id },
          {
            onDragStart: () => {
              setIsDragging(true);
              callbacksRef.current.onDragStart?.();
            },
            onDragEnd: () => setIsDragging(false),
          },
        ),
      );
      if (hasManage) {
        cleanups.push(
          attachWebContextMenu(pillRef.current, () => callbacksRef.current.onManage?.(id)),
        );
      }
    }

    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [hasManage, id, isCustom]);

  const dotColor = useMemo(() => {
    if (activityTone === "danger") return theme.colors.statusDanger;
    if (activityTone === "warning") return theme.colors.statusWarning;
    if (activityTone === "running") return theme.colors.accent;
    return null;
  }, [activityTone, theme.colors]);

  return (
    <View ref={pillRef} style={[staticStyles.pillWrapper, isDragging ? staticStyles.pillDragging : null]}>
      {tabReorderEdge === "before" ? (
        <View
          style={[
            staticStyles.edgeBar,
            compact ? staticStyles.edgeBarCompact : staticStyles.edgeBarDefault,
            { backgroundColor: theme.colors.accent },
          ]}
        />
      ) : null}
      <Pressable
        accessibilityRole="tab"
        accessibilityState={{ selected: active }}
        accessibilityLabel={
          typeof count === "number" ? `${label} tab, ${count} projects` : `${label} tab`
        }
        onPress={() => {
          if (isWebDragActiveOrRecent()) return;
          onSelect(id);
        }}
        onLongPress={Platform.OS !== "web" && isCustom && onManage ? () => onManage(id) : undefined}
        style={[
          staticStyles.pill,
          compact ? staticStyles.pillCompact : staticStyles.pillDefault,
          {
            borderColor: isProjectOver
              ? theme.colors.accent
              : active
                ? theme.colors.border
                : "transparent",
            backgroundColor: isProjectOver || active ? theme.colors.surface2 : "transparent",
          },
        ]}
      >
        {dotColor ? <View style={[staticStyles.dot, { backgroundColor: dotColor }]} /> : null}
        <Text
          numberOfLines={1}
          style={[
            staticStyles.label,
            active ? staticStyles.labelActive : staticStyles.labelInactive,
            {
              color: active || isProjectOver ? theme.colors.foreground : theme.colors.foregroundMuted,
            },
          ]}
        >
          {label}
        </Text>
        {typeof count === "number" && count > 0 ? (
          <Text style={[staticStyles.count, { color: theme.colors.foregroundMuted }]}>{count}</Text>
        ) : null}
        {active && isCustom && onManage ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Manage ${label} tab`}
            hitSlop={6}
            onPress={(event) => {
              event.stopPropagation?.();
              onManage(id);
            }}
            style={staticStyles.manageButton}
          >
            <Icon name="Ellipsis" size={13} color={theme.colors.foregroundMuted} />
          </Pressable>
        ) : null}
      </Pressable>
      {tabReorderEdge === "after" ? (
        <View
          style={[
            staticStyles.edgeBar,
            compact ? staticStyles.edgeBarCompact : staticStyles.edgeBarDefault,
            { backgroundColor: theme.colors.accent },
          ]}
        />
      ) : null}
    </View>
  );
});

export interface TabBarProps {
  theme: PluginSidebarViewProps["theme"];
  compact: boolean;
  tabs: readonly WorkspaceTab[];
  activeTabId: string;
  unassignedCount: number;
  isDraggingProject: boolean;
  tabActivity: Readonly<Record<string, TabActivityTone>>;
  onSelectTab: (tabId: string) => void;
  onCreateTab: () => void;
  onManageTab: (tabId: string) => void;
  onDragStart?: () => void;
  onDropProjectOnTab: (projectKey: string, tabId: string) => void;
  onReorderTab: (draggedTabId: string, targetTabId: string, edge: DropEdge) => void;
}

export const TabBar = memo(function TabBar({
  theme,
  compact,
  tabs,
  activeTabId,
  unassignedCount,
  isDraggingProject,
  tabActivity,
  onSelectTab,
  onCreateTab,
  onManageTab,
  onDragStart,
  onDropProjectOnTab,
  onReorderTab,
}: TabBarProps) {
  const showUnassigned =
    unassignedCount > 0 || (isDraggingProject && activeTabId !== UNASSIGNED_TAB_ID);

  return (
    <View style={[staticStyles.wrapper, { borderBottomColor: theme.colors.border }]}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={staticStyles.scrollContent}
        style={staticStyles.scroll}
      >
        {showUnassigned ? (
          <TabPill
            id={UNASSIGNED_TAB_ID}
            label="Unassigned"
            count={unassignedCount > 0 ? unassignedCount : undefined}
            active={activeTabId === UNASSIGNED_TAB_ID}
            isCustom={false}
            compact={compact}
            activityTone={tabActivity[UNASSIGNED_TAB_ID] ?? null}
            theme={theme}
            onSelect={onSelectTab}
            onDropProject={onDropProjectOnTab}
            onReorderTab={onReorderTab}
          />
        ) : null}

        {tabs.map((tab) => (
          <TabPill
            key={tab.id}
            id={tab.id}
            label={tab.name}
            active={activeTabId === tab.id}
            isCustom
            compact={compact}
            activityTone={tabActivity[tab.id] ?? null}
            theme={theme}
            onSelect={onSelectTab}
            onManage={onManageTab}
            onDragStart={onDragStart}
            onDropProject={onDropProjectOnTab}
            onReorderTab={onReorderTab}
          />
        ))}
      </ScrollView>

      <View style={[staticStyles.addWrap, { borderLeftColor: theme.colors.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add new tab"
          onPress={onCreateTab}
          style={[
            staticStyles.addButton,
            compact ? staticStyles.addButtonCompact : staticStyles.addButtonDefault,
          ]}
        >
          <Icon name="Plus" size={15} color={theme.colors.foreground} />
        </Pressable>
      </View>
    </View>
  );
});
