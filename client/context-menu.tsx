import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  type LayoutChangeEvent,
  Modal as RNModal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import {
  type AnchorRect,
  computeContextMenuPosition,
  type MenuAnchor,
} from "./context-menu-position";
import type { MenuEntry } from "./sidebar-menu-models";
import { isPressableActive, useSidebarContext } from "./sidebar-ui";
import { attachWebContextMenu, attachWebEscapeKey, combineCleanups } from "./web";

export { type AnchorRect, type MenuAnchor };

const SHEET_BOTTOM_INSET = Platform.OS === "ios" ? 34 : 40;

const staticStyles = StyleSheet.create({
  sheetBackdrop: { backgroundColor: "rgba(0, 0, 0, 0.35)" },
  sheetAvoidContainer: { flex: 1, justifyContent: "flex-end", paddingHorizontal: 8, paddingBottom: SHEET_BOTTOM_INSET },
  surfaceBase: {
    borderWidth: 1,
    overflow: "hidden",
    paddingVertical: 4,
    shadowColor: "rgba(0, 0, 0, 0.28)",
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 20,
    shadowOpacity: 1,
    elevation: 8,
  },
  sheetSurface: { borderRadius: 14, paddingBottom: 8 },
  popoverSurface: { position: "absolute", borderRadius: 10 },
  popoverHidden: { left: -9999, top: -9999, opacity: 0 },
  menuScroll: { flexGrow: 0 },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  itemRowCompact: { minHeight: 40 },
  itemRowDefault: { minHeight: 28 },
  itemIconSlot: { width: 16, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  itemLabel: { flex: 1 },
  itemLabelRegular: { fontWeight: "400" },
  itemLabelDanger: { fontWeight: "600" },
  separator: { height: 1, marginVertical: 4 },
  subHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginHorizontal: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  subHeaderText: { flex: 1, fontWeight: "600" },
});

export function ContextMenu({
  anchor,
  width = 232,
  onClose,
  children,
}: {
  anchor: MenuAnchor;
  width?: number;
  onClose: () => void;
  children: ReactNode;
}) {
  const { theme, compact, t } = useSidebarContext();
  const windowSize = useWindowDimensions();
  const [contentSize, setContentSize] = useState<{ width: number; height: number } | null>(null);
  const backdropRef = useRef<View>(null);
  const surfaceRef = useRef<View>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const isSheet = Platform.OS !== "web" && compact;

  useEffect(() => {
    if (Platform.OS !== "web" || isSheet) return;
    return combineCleanups(
      attachWebContextMenu(backdropRef.current, () => onCloseRef.current()),
      attachWebContextMenu(surfaceRef.current, () => {}),
      attachWebEscapeKey(() => onCloseRef.current()),
    );
  }, [isSheet]);

  const position = useMemo(
    () => (!contentSize || isSheet ? null : computeContextMenuPosition({ anchor, contentSize, windowSize })),
    [anchor, contentSize, isSheet, windowSize],
  );

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width: nextW, height: nextH } = event.nativeEvent.layout;
    setContentSize((cur) => (cur && cur.width === nextW && cur.height === nextH ? cur : { width: nextW, height: nextH }));
  };

  const surface = (
    <View
      ref={surfaceRef}
      onLayout={isSheet ? undefined : handleLayout}
      style={[
        staticStyles.surfaceBase,
        isSheet ? staticStyles.sheetSurface : staticStyles.popoverSurface,
        { backgroundColor: theme.colors.surface1, borderColor: theme.colors.border },
        isSheet
          ? { maxHeight: Math.max(160, windowSize.height * 0.72 - SHEET_BOTTOM_INSET) }
          : [
              {
                width: Math.min(width, Math.max(120, windowSize.width - 16)),
                maxHeight: Math.max(120, windowSize.height - 16),
              },
              position ? { left: position.left, top: position.top, opacity: 1 } : staticStyles.popoverHidden,
            ],
      ]}
    >
      <ScrollView bounces={false} keyboardShouldPersistTaps="handled" style={staticStyles.menuScroll}>
        {children}
      </ScrollView>
    </View>
  );

  return (
    <RNModal
      visible
      transparent
      animationType="none"
      statusBarTranslucent={Platform.OS === "android"}
      supportedOrientations={["portrait", "landscape"]}
      onRequestClose={onClose}
    >
      <View ref={backdropRef} style={[StyleSheet.absoluteFill, isSheet ? staticStyles.sheetBackdrop : null]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("sidebar.closeMenuA11y")}
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
      </View>

      {isSheet ? (
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          pointerEvents="box-none"
          style={staticStyles.sheetAvoidContainer}
        >
          {surface}
        </KeyboardAvoidingView>
      ) : (
        <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
          {surface}
        </View>
      )}
    </RNModal>
  );
}

export function ContextMenuItem({
  label,
  icon,
  trailingIcon,
  danger = false,
  dangerFilled = false,
  disabled = false,
  loading = false,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  icon?: string;
  trailingIcon?: string;
  danger?: boolean;
  dangerFilled?: boolean;
  disabled?: boolean;
  loading?: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  const { theme, compact, text } = useSidebarContext();
  const isDisabled = disabled || loading;
  const iconColor = danger ? theme.colors.statusDanger : theme.colors.foregroundMuted;

  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={onPress}
      style={(state) => [
        staticStyles.itemRow,
        compact ? staticStyles.itemRowCompact : staticStyles.itemRowDefault,
        {
          borderColor: dangerFilled ? theme.colors.statusDanger : "transparent",
          backgroundColor: isPressableActive(state) ? theme.colors.surface2 : "transparent",
          opacity: disabled && !loading ? 0.45 : 1,
        },
      ]}
    >
      {icon || loading ? (
        <View style={staticStyles.itemIconSlot}>
          {loading ? (
            <ActivityIndicator size="small" color={iconColor} />
          ) : icon ? (
            <Icon name={icon} size={14} color={iconColor} />
          ) : null}
        </View>
      ) : null}

      <Text
        numberOfLines={1}
        style={[
          staticStyles.itemLabel,
          danger ? staticStyles.itemLabelDanger : staticStyles.itemLabelRegular,
          danger ? text.tabDanger : text.tab,
        ]}
      >
        {label}
      </Text>

      {trailingIcon ? (
        <View style={staticStyles.itemIconSlot}>
          <Icon
            name={trailingIcon}
            size={14}
            color={trailingIcon === "Check" ? theme.colors.accent : theme.colors.foregroundMuted}
          />
        </View>
      ) : null}
    </Pressable>
  );
}

export function ContextMenuSeparator() {
  const { theme } = useSidebarContext();
  return <View style={[staticStyles.separator, { backgroundColor: theme.colors.border }]} />;
}

export function ContextMenuSubHeader({ title, onBack }: { title: string; onBack: () => void }) {
  const { theme, compact, text, t } = useSidebarContext();
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("sidebar.backFromMenuA11y", { title })}
        onPress={onBack}
        style={(state) => [
          staticStyles.subHeaderRow,
          compact ? staticStyles.itemRowCompact : staticStyles.itemRowDefault,
          { backgroundColor: isPressableActive(state) ? theme.colors.surface2 : "transparent" },
        ]}
      >
        <Icon name="ChevronLeft" size={14} color={theme.colors.foregroundMuted} />
        <Text numberOfLines={1} style={[staticStyles.subHeaderText, text.tabMuted]}>
          {title}
        </Text>
      </Pressable>
      <ContextMenuSeparator />
    </View>
  );
}

export function MenuEntriesList<ActionId extends string>({
  entries,
  disabled,
  onSelect,
}: {
  entries: readonly MenuEntry<ActionId>[];
  disabled: boolean;
  onSelect: (id: ActionId) => void;
}) {
  return (
    <View>
      {entries.map((entry) =>
        entry.kind === "separator" ? (
          <ContextMenuSeparator key={entry.id} />
        ) : (
          <ContextMenuItem
            key={entry.id}
            label={entry.label}
            icon={entry.icon}
            trailingIcon={entry.trailingIcon}
            danger={entry.danger}
            dangerFilled={entry.dangerFilled}
            disabled={disabled || Boolean(entry.disabled)}
            loading={entry.loading}
            accessibilityLabel={entry.accessibilityLabel}
            onPress={() => onSelect(entry.id)}
          />
        ),
      )}
    </View>
  );
}
