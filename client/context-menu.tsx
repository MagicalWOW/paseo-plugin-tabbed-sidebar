import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  type GestureResponderEvent,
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
import { attachWebContextMenu, getWebElementRect } from "./web";

export { type AnchorRect, type MenuAnchor };

const SHEET_BOTTOM_INSET = Platform.OS === "ios" ? 34 : 24;

const staticStyles = StyleSheet.create({
  sheetBackdrop: {
    backgroundColor: "rgba(0, 0, 0, 0.35)",
  },
  surfaceBase: {
    position: "absolute",
    borderWidth: 1,
    overflow: "hidden",
    paddingVertical: 4,
    shadowColor: "rgba(0, 0, 0, 0.28)",
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 20,
    shadowOpacity: 1,
    elevation: 8,
  },
  sheetSurface: {
    left: 8,
    right: 8,
    bottom: SHEET_BOTTOM_INSET,
    borderRadius: 14,
    paddingBottom: 8,
  },
  popoverSurface: {
    borderRadius: 10,
  },
  popoverHidden: {
    left: -9999,
    top: -9999,
    opacity: 0,
  },
  menuScroll: {
    flexGrow: 0,
  },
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
  itemRowCompact: {
    minHeight: 40,
  },
  itemRowDefault: {
    minHeight: 28,
  },
  itemIconSlot: {
    width: 16,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  itemLabel: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  itemLabelRegular: {
    fontWeight: "400",
  },
  itemLabelDanger: {
    fontWeight: "600",
  },
  separator: {
    height: 1,
    marginVertical: 4,
  },
  subHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginHorizontal: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  subHeaderText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "600",
  },
});

export function measureAnchor(
  node: View | null,
  fallbackEvent?: GestureResponderEvent,
): Promise<AnchorRect> {
  if (Platform.OS === "web") {
    const webRect = getWebElementRect(node);
    if (webRect) {
      return Promise.resolve(webRect);
    }
  }

  return new Promise((resolve) => {
    const fallback = (): AnchorRect => ({
      x: fallbackEvent?.nativeEvent.pageX ?? 16,
      y: fallbackEvent?.nativeEvent.pageY ?? 80,
      width: 0,
      height: 0,
    });

    if (!node || typeof node.measureInWindow !== "function") {
      resolve(fallback());
      return;
    }

    try {
      node.measureInWindow((x, y, width, height) => {
        if (
          typeof x === "number" &&
          typeof y === "number" &&
          typeof width === "number" &&
          typeof height === "number" &&
          Number.isFinite(x) &&
          Number.isFinite(y)
        ) {
          resolve({ x, y, width, height });
        } else {
          resolve(fallback());
        }
      });
    } catch {
      resolve(fallback());
    }
  });
}

export function ContextMenu({
  open,
  anchor,
  width = 232,
  compact,
  theme,
  onClose,
  children,
}: {
  open: boolean;
  anchor: MenuAnchor | null;
  width?: number;
  compact: boolean;
  theme: PluginSidebarViewProps["theme"];
  onClose: () => void;
  children: ReactNode;
}) {
  const windowSize = useWindowDimensions();
  const [contentSize, setContentSize] = useState<{ width: number; height: number } | null>(null);
  const backdropRef = useRef<View>(null);
  const surfaceRef = useRef<View>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const isSheet = Platform.OS !== "web" && compact;

  const anchorKey = anchor
    ? `${anchor.rect.x}:${anchor.rect.y}:${anchor.rect.width}:${anchor.rect.height}:${anchor.align}:${anchor.offset}`
    : "";

  useEffect(() => {
    setContentSize(null);
  }, [open, anchorKey]);

  const hasAnchor = Boolean(anchor);

  useEffect(() => {
    if (!open || !hasAnchor || isSheet) return;
    const cleanups: (() => void)[] = [];
    cleanups.push(attachWebContextMenu(backdropRef.current, () => onCloseRef.current()));
    cleanups.push(attachWebContextMenu(surfaceRef.current, () => {}));
    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [hasAnchor, isSheet, open]);

  const position = useMemo(() => {
    if (!anchor || !contentSize || isSheet) return null;
    return computeContextMenuPosition({
      anchor,
      contentSize,
      windowSize,
    });
  }, [anchor, contentSize, isSheet, windowSize]);

  const surfaceWidth = Math.min(width, Math.max(120, windowSize.width - 16));
  const surfaceMaxHeight = Math.max(120, windowSize.height - 16);
  const sheetMaxHeight = Math.max(160, windowSize.height * 0.72 - SHEET_BOTTOM_INSET);

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width: nextWidth, height: nextHeight } = event.nativeEvent.layout;
    setContentSize((current) => {
      if (current && current.width === nextWidth && current.height === nextHeight) {
        return current;
      }
      return { width: nextWidth, height: nextHeight };
    });
  };

  if (!open || !anchor) return null;

  const surfaceThemeStyle = {
    backgroundColor: theme.colors.surface1,
    borderColor: theme.colors.border,
  };

  return (
    <RNModal
      visible
      transparent
      animationType="none"
      statusBarTranslucent={Platform.OS === "android"}
      onRequestClose={onClose}
    >
      <View
        ref={backdropRef}
        style={[StyleSheet.absoluteFill, isSheet ? staticStyles.sheetBackdrop : null]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close menu"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
      </View>

      <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        {isSheet ? (
          <View
            ref={surfaceRef}
            style={[
              staticStyles.surfaceBase,
              staticStyles.sheetSurface,
              surfaceThemeStyle,
              { maxHeight: sheetMaxHeight },
            ]}
          >
            <ScrollView bounces={false} style={staticStyles.menuScroll}>
              {children}
            </ScrollView>
          </View>
        ) : (
          <View
            ref={surfaceRef}
            onLayout={handleLayout}
            style={[
              staticStyles.surfaceBase,
              staticStyles.popoverSurface,
              surfaceThemeStyle,
              {
                width: surfaceWidth,
                maxHeight: surfaceMaxHeight,
              },
              position
                ? { left: position.left, top: position.top, opacity: 1 }
                : staticStyles.popoverHidden,
            ]}
          >
            <ScrollView bounces={false} style={staticStyles.menuScroll}>
              {children}
            </ScrollView>
          </View>
        )}
      </View>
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
  theme,
  compact,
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
  theme: PluginSidebarViewProps["theme"];
  compact: boolean;
  accessibilityLabel?: string;
}) {
  const isDisabled = disabled || loading;
  const iconColor = danger ? theme.colors.statusDanger : theme.colors.foregroundMuted;
  const trailingColor =
    trailingIcon === "Check" ? theme.colors.accent : theme.colors.foregroundMuted;

  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={onPress}
      style={(state) => {
        const hovered = (state as { pressed: boolean; hovered?: boolean }).hovered;
        const active = state.pressed || Boolean(hovered);
        return [
          staticStyles.itemRow,
          compact ? staticStyles.itemRowCompact : staticStyles.itemRowDefault,
          {
            borderColor: dangerFilled ? theme.colors.statusDanger : "transparent",
            backgroundColor: active ? theme.colors.surface2 : "transparent",
            opacity: disabled && !loading ? 0.45 : 1,
          },
        ];
      }}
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
          { color: danger ? theme.colors.statusDanger : theme.colors.foreground },
        ]}
      >
        {label}
      </Text>

      {trailingIcon ? (
        <View style={staticStyles.itemIconSlot}>
          <Icon name={trailingIcon} size={14} color={trailingColor} />
        </View>
      ) : null}
    </Pressable>
  );
}

export function ContextMenuSeparator({ theme }: { theme: PluginSidebarViewProps["theme"] }) {
  return <View style={[staticStyles.separator, { backgroundColor: theme.colors.border }]} />;
}

export function ContextMenuSubHeader({
  title,
  theme,
  compact,
  onBack,
}: {
  title: string;
  theme: PluginSidebarViewProps["theme"];
  compact: boolean;
  onBack: () => void;
}) {
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Back from ${title}`}
        onPress={onBack}
        style={(state) => {
          const hovered = (state as { pressed: boolean; hovered?: boolean }).hovered;
          const active = state.pressed || Boolean(hovered);
          return [
            staticStyles.subHeaderRow,
            compact ? staticStyles.itemRowCompact : staticStyles.itemRowDefault,
            { backgroundColor: active ? theme.colors.surface2 : "transparent" },
          ];
        }}
      >
        <Icon name="ChevronLeft" size={14} color={theme.colors.foregroundMuted} />
        <Text
          numberOfLines={1}
          style={[staticStyles.subHeaderText, { color: theme.colors.foregroundMuted }]}
        >
          {title}
        </Text>
      </Pressable>
      <ContextMenuSeparator theme={theme} />
    </View>
  );
}
