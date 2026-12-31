import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { memo, useEffect, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { type TabColorKey, UNASSIGNED_TAB_ID, type WorkspaceTab } from "../shared/settings";
import { useSidebarContext } from "./sidebar-ui";
import { resolveTabColorHex, withHexAlpha } from "./theme-metrics";
import {
  attachWebContextMenu,
  attachWebDraggable,
  attachWebTabDropTarget,
  attachWebTooltip,
  combineCleanups,
  type DropEdge,
  isWebDragActiveOrRecent,
} from "./web";

export type TabActivityTone = "danger" | "warning" | "running" | null;

const ACTIVITY_DOT_COLOR_KEY = {
  danger: "statusDanger",
  warning: "statusWarning",
  running: "accent",
} as const;

const staticStyles = StyleSheet.create({
  wrapper: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    paddingVertical: 6,
    paddingHorizontal: 8,
    gap: 4,
  },
  scroll: { flex: 1 },
  scrollContent: { flexDirection: "row", alignItems: "center", gap: 4, paddingRight: 4 },
  addWrap: { paddingLeft: 4, borderLeftWidth: 1 },
  addButton: { borderRadius: 7, alignItems: "center", justifyContent: "center" },
  pillWrapper: { flexDirection: "row", alignItems: "center" },
  pillDragging: { opacity: 0.45 },
  edgeBar: { width: 2, borderRadius: 1, marginHorizontal: 1 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  pillCompactMode: { gap: 3, paddingHorizontal: 7 },
  pillMain: { flexDirection: "row", alignItems: "center", gap: 6, height: "100%" },
  pillMainCompact: { gap: 4 },
  colorBar: { width: 3, height: 12, borderRadius: 1.5 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  labelActive: { fontWeight: "600" },
  labelInactive: { fontWeight: "500" },
  labelCompactFallback: { maxWidth: 64 },
  manageButton: { marginLeft: 1, padding: 1 },
});

const TabPill = memo(function TabPill({
  id,
  label,
  icon,
  emoji,
  color,
  count,
  active,
  isCustom,
  compactTabs,
  activityTone,
  onSelect,
  onManage,
  onDropProject,
  onReorderTab,
}: {
  id: string;
  label: string;
  icon?: string;
  emoji?: string;
  color?: TabColorKey;
  count?: number;
  active: boolean;
  isCustom: boolean;
  compactTabs: boolean;
  activityTone: TabActivityTone;
  onSelect: (tabId: string) => void;
  onManage?: (tabId: string) => void;
  onDropProject: (projectKey: string, tabId: string) => void;
  onReorderTab: (draggedTabId: string, targetTabId: string, edge: DropEdge) => void;
}) {
  const { theme, compact, metrics, text, t, onDragStart } = useSidebarContext();
  const pillRef = useRef<View>(null);
  const [isProjectOver, setIsProjectOver] = useState(false);
  const [tabReorderEdge, setTabReorderEdge] = useState<DropEdge | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const cb = { onDragStart, onDropProject, onManage, onReorderTab };
  const callbacksRef = useRef(cb);
  callbacksRef.current = cb;

  const hasManage = Boolean(onManage);
  const tooltipText =
    compactTabs || !isCustom ? (typeof count === "number" ? `${label} (${count})` : label) : null;

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const cleanups = [
      attachWebTabDropTarget(pillRef.current, {
        tabId: id,
        isCustom,
        onProjectHoverChange: setIsProjectOver,
        onTabReorderEdgeChange: setTabReorderEdge,
        onDropProject: (projectKey) => callbacksRef.current.onDropProject(projectKey, id),
        onDropTab: (draggedTabId, edge) => callbacksRef.current.onReorderTab(draggedTabId, id, edge),
      }),
    ];
    if (isCustom) {
      cleanups.push(
        attachWebDraggable(
          pillRef.current,
          { kind: "tab", key: id },
          {
            onDragStart: () => {
              setIsDragging(true);
              callbacksRef.current.onDragStart();
            },
            onDragEnd: () => setIsDragging(false),
          },
        ),
      );
      if (hasManage) {
        cleanups.push(attachWebContextMenu(pillRef.current, () => callbacksRef.current.onManage?.(id)));
      }
    }
    return combineCleanups(...cleanups);
  }, [hasManage, id, isCustom]);

  useEffect(() => (Platform.OS === "web" ? attachWebTooltip(pillRef.current, tooltipText) : undefined), [tooltipText]);

  const dotColor = activityTone ? theme.colors[ACTIVITY_DOT_COLOR_KEY[activityTone]] : null;
  const accentHex = resolveTabColorHex(color);
  const effectiveIcon = icon ?? (!isCustom && compactTabs ? "Inbox" : undefined);
  const showLabel = !compactTabs || (!emoji && !effectiveIcon);

  const borderColor = isProjectOver
    ? theme.colors.accent
    : active
      ? accentHex
        ? withHexAlpha(accentHex, "99")
        : theme.colors.border
      : "transparent";
  const backgroundColor = isProjectOver
    ? theme.colors.surface2
    : active
      ? accentHex
        ? withHexAlpha(accentHex, "1f")
        : theme.colors.surface2
      : "transparent";

  const edgeBar = (
    <View
      style={[
        staticStyles.edgeBar,
        { height: compact ? 22 : 18, backgroundColor: theme.colors.accent },
      ]}
    />
  );

  return (
    <View ref={pillRef} style={[staticStyles.pillWrapper, isDragging ? staticStyles.pillDragging : null]}>
      {tabReorderEdge === "before" ? edgeBar : null}
      <View
        style={[
          staticStyles.pill,
          compactTabs ? staticStyles.pillCompactMode : null,
          { height: metrics.tabHeight, borderColor, backgroundColor },
        ]}
      >
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: active }}
          accessibilityLabel={
            typeof count === "number"
              ? t("sidebar.tabLabelWithCount", { name: label, count })
              : t("sidebar.tabLabel", { name: label })
          }
          onPress={() => {
            if (!isWebDragActiveOrRecent()) onSelect(id);
          }}
          onLongPress={Platform.OS !== "web" && isCustom && onManage ? () => onManage(id) : undefined}
          style={[staticStyles.pillMain, compactTabs ? staticStyles.pillMainCompact : null]}
        >
          {dotColor ? <View style={[staticStyles.dot, { backgroundColor: dotColor }]} /> : null}
          {emoji ? (
            <Text style={text.tab}>{emoji}</Text>
          ) : effectiveIcon ? (
            <Icon
              name={effectiveIcon}
              size={metrics.smallIconSize + 1}
              color={
                accentHex ??
                (active || isProjectOver ? theme.colors.foreground : theme.colors.foregroundMuted)
              }
            />
          ) : accentHex ? (
            <View style={[staticStyles.colorBar, { backgroundColor: accentHex }]} />
          ) : null}
          {showLabel ? (
            <Text
              numberOfLines={1}
              style={[
                active ? staticStyles.labelActive : staticStyles.labelInactive,
                compactTabs ? staticStyles.labelCompactFallback : null,
                active || isProjectOver ? text.tab : text.tabMuted,
              ]}
            >
              {label}
            </Text>
          ) : null}
          {typeof count === "number" && count > 0 ? <Text style={text.smMuted}>{count}</Text> : null}
        </Pressable>
        {active && isCustom && onManage ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("sidebar.manageTabA11y", { name: label })}
            hitSlop={6}
            onPress={() => onManage(id)}
            style={staticStyles.manageButton}
          >
            <Icon name="Ellipsis" size={metrics.smallIconSize} color={theme.colors.foregroundMuted} />
          </Pressable>
        ) : null}
      </View>
      {tabReorderEdge === "after" ? edgeBar : null}
    </View>
  );
});

export interface TabBarProps {
  compactTabs: boolean;
  tabs: readonly WorkspaceTab[];
  activeTabId: string;
  unassignedCount: number;
  showUnassigned: boolean;
  tabActivity: Readonly<Record<string, TabActivityTone>>;
  onSelectTab: (tabId: string) => void;
  onCreateTab: () => void;
  onManageTab: (tabId: string) => void;
  onDropProjectOnTab: (projectKey: string, tabId: string) => void;
  onReorderTab: (draggedTabId: string, targetTabId: string, edge: DropEdge) => void;
}

export const TabBar = memo(function TabBar({
  compactTabs,
  tabs,
  activeTabId,
  unassignedCount,
  showUnassigned,
  tabActivity,
  onSelectTab,
  onCreateTab,
  onManageTab,
  onDropProjectOnTab,
  onReorderTab,
}: TabBarProps) {
  const { theme, metrics, t } = useSidebarContext();
  const addWrapRef = useRef<View>(null);
  const addTabLabel = t("sidebar.addTabA11y");

  useEffect(() => (Platform.OS === "web" ? attachWebTooltip(addWrapRef.current, addTabLabel) : undefined), [addTabLabel]);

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
            label={t("sidebar.unassigned")}
            count={unassignedCount > 0 ? unassignedCount : undefined}
            active={activeTabId === UNASSIGNED_TAB_ID}
            isCustom={false}
            compactTabs={compactTabs}
            activityTone={tabActivity[UNASSIGNED_TAB_ID] ?? null}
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
            icon={tab.icon}
            emoji={tab.emoji}
            color={tab.color}
            active={activeTabId === tab.id}
            isCustom
            compactTabs={compactTabs}
            activityTone={tabActivity[tab.id] ?? null}
            onSelect={onSelectTab}
            onManage={onManageTab}
            onDropProject={onDropProjectOnTab}
            onReorderTab={onReorderTab}
          />
        ))}
      </ScrollView>

      <View ref={addWrapRef} style={[staticStyles.addWrap, { borderLeftColor: theme.colors.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={addTabLabel}
          onPress={onCreateTab}
          style={[staticStyles.addButton, { width: metrics.tabHeight, height: metrics.tabHeight }]}
        >
          <Icon name="Plus" size={metrics.iconSize} color={theme.colors.foreground} />
        </Pressable>
      </View>
    </View>
  );
});
