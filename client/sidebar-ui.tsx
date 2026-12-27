import {
  type PluginSidebarViewProps,
  type ProjectRef,
  useTranslation,
  useWorkspaces,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { Icon, Modal, TextInput } from "@getpaseo/plugin/client/ui";
import { createContext, type ReactNode, useContext, useEffect, useRef } from "react";
import {
  type GestureResponderEvent,
  Platform,
  Pressable,
  type PressableStateCallbackType,
  StyleSheet,
  Text,
  type TextInputKeyPressEvent,
  type TextStyle,
  View,
} from "react-native";
import type { TabbedWorkspacesSettings } from "../shared/settings";
import type { AnchorRect, MenuAnchor } from "./context-menu-position";
import type { SidebarDensityMetrics, SidebarTypography } from "./theme-metrics";
import { messages } from "./translations";
import { attachWebTooltip, type DropEdge, getWebElementRect } from "./web";

export interface WorkspaceReorderContext {
  readonly projectKey: string;
  readonly orderedKeys: readonly string[];
}

function useSidebarTranslation() {
  return useTranslation(messages).t;
}
export type SidebarT = ReturnType<typeof useSidebarTranslation>;

export interface SidebarTextStyles {
  readonly xsMuted: TextStyle;
  readonly smMuted: TextStyle;
  readonly smAccent: TextStyle;
  readonly smSuccess: TextStyle;
  readonly smDanger: TextStyle;
  readonly tab: TextStyle;
  readonly tabMuted: TextStyle;
  readonly tabDanger: TextStyle;
  readonly base: TextStyle;
  readonly baseMuted: TextStyle;
}

export function createSidebarTextStyles(
  theme: PluginSidebarViewProps["theme"],
  typography: SidebarTypography,
): SidebarTextStyles {
  const { colors } = theme;
  return {
    xsMuted: { fontSize: typography.xs, lineHeight: typography.xsLineHeight, color: colors.foregroundMuted },
    smMuted: { fontSize: typography.sm, lineHeight: typography.smLineHeight, color: colors.foregroundMuted },
    smAccent: { fontSize: typography.sm, lineHeight: typography.smLineHeight, color: colors.accent },
    smSuccess: { fontSize: typography.sm, lineHeight: typography.smLineHeight, color: colors.statusSuccess },
    smDanger: { fontSize: typography.sm, lineHeight: typography.smLineHeight, color: colors.statusDanger },
    tab: { fontSize: typography.tab, lineHeight: typography.tabLineHeight, color: colors.foreground },
    tabMuted: { fontSize: typography.tab, lineHeight: typography.tabLineHeight, color: colors.foregroundMuted },
    tabDanger: { fontSize: typography.tab, lineHeight: typography.tabLineHeight, color: colors.statusDanger },
    base: { fontSize: typography.base, lineHeight: typography.baseLineHeight, color: colors.foreground },
    baseMuted: { fontSize: typography.base, lineHeight: typography.baseLineHeight, color: colors.foregroundMuted },
  };
}

export interface SidebarContextValue {
  readonly theme: PluginSidebarViewProps["theme"];
  readonly compact: boolean;
  readonly typography: SidebarTypography;
  readonly metrics: SidebarDensityMetrics;
  readonly text: SidebarTextStyles;
  readonly t: SidebarT;
  readonly sortWorkspacesBy: TabbedWorkspacesSettings["sortWorkspacesBy"];
  readonly nestChildWorkspaces: boolean;
  readonly showStatusText: boolean;
  readonly showBranch: boolean;
  readonly showDiffStat: boolean;
  readonly showLabels: boolean;
  readonly showLastActivity: boolean;
  readonly onOpenWorkspace: (reference: WorkspaceRef) => void;
  readonly onOpenProject: (reference: ProjectRef) => void;
  readonly onFinishWorkspaceRename: () => void;
  readonly onDragStart: () => void;
  readonly onToggleCollapse: (projectKey: string) => void;
  readonly onOpenProjectMenu: (
    projectRef: ProjectRef,
    projectName: string,
    projectPath: string,
    anchor: MenuAnchor,
  ) => void;
  readonly onOpenWorkspaceMenu: (
    workspaceRef: WorkspaceRef,
    anchor: MenuAnchor,
    reorderContext?: WorkspaceReorderContext,
  ) => void;
  readonly onQuickArchiveWorkspace: (reference: WorkspaceRef, title: string) => void;
  readonly onReorderProject: (draggedProjectKey: string, targetProjectKey: string, edge: DropEdge) => void;
  readonly onReorderWorkspaces: (projectKey: string, orderedWorkspaceKeys: readonly string[]) => void;
  readonly onDragProjectChange: (projectKey: string | null) => void;
}

export const SidebarContext = createContext<SidebarContextValue | null>(null);

export function useSidebarContext(): SidebarContextValue {
  const ctx = useContext(SidebarContext);
  if (!ctx) throw new Error("useSidebarContext must be used inside SidebarContext.Provider");
  return ctx;
}

export function useArchivableDoneWorkspaces(
  projectKey: string,
  activeWorkspaceKey: string | null,
  showBackgroundWorkspaces: boolean,
): readonly WorkspaceRef[] {
  return useWorkspaces({
    where: (item) =>
      item.project?.key === projectKey &&
      !item.archivingAt &&
      (showBackgroundWorkspaces || !item.background) &&
      item.indicator === "done" &&
      !item.pinnedAt &&
      item.ref.key !== activeWorkspaceKey,
  });
}

export function isPressableActive(state: PressableStateCallbackType): boolean {
  return state.pressed || Boolean((state as { hovered?: boolean }).hovered);
}

export function eventAnchor(event: GestureResponderEvent): MenuAnchor {
  return {
    rect: { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY, width: 0, height: 0 },
    align: "start",
    offset: 0,
  };
}

export function handleEnterKey(event: TextInputKeyPressEvent, onSubmit: () => void): void {
  if (Platform.OS !== "web") return;
  const native = event.nativeEvent as {
    key?: string;
    shiftKey?: boolean;
    altKey?: boolean;
    isComposing?: boolean;
  };
  if (native.key === "Enter" && !native.shiftKey && !native.altKey && !native.isComposing) {
    event.preventDefault?.();
    onSubmit();
  }
}

export function measureAnchor(
  node: View | null,
  fallbackEvent?: GestureResponderEvent,
): Promise<AnchorRect> {
  if (Platform.OS === "web") {
    const webRect = getWebElementRect(node);
    if (webRect) return Promise.resolve(webRect);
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
        resolve(
          typeof x === "number" &&
            typeof y === "number" &&
            typeof width === "number" &&
            typeof height === "number" &&
            Number.isFinite(x) &&
            Number.isFinite(y)
            ? { x, y, width, height }
            : fallback(),
        );
      });
    } catch {
      resolve(fallback());
    }
  });
}

const uiStyles = StyleSheet.create({
  dropLine: { height: 2, marginHorizontal: 8, borderRadius: 1 },
  dropLineSpaced: { marginVertical: 2 },
  iconButton: { borderRadius: 6, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  modalBody: { gap: 14 },
  modalButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
  },
  modalButtonFlex: { flex: 1 },
  modalButtonBold: { fontWeight: "600" },
  modalInput: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 8, borderWidth: 1 },
  disabled: { opacity: 0.45 },
});

export function DropLine({ color, spaced = false }: { color: string; spaced?: boolean }) {
  return (
    <View
      style={[
        uiStyles.dropLine,
        spaced ? uiStyles.dropLineSpaced : null,
        { backgroundColor: color },
      ]}
    />
  );
}

export function IconActionButton({
  icon,
  iconSize,
  accessibilityLabel,
  tooltip,
  onPress,
  onPressAnchor,
}: {
  icon: string;
  iconSize: number;
  accessibilityLabel: string;
  tooltip?: string;
  onPress?: () => void;
  onPressAnchor?: (rect: AnchorRect) => void;
}) {
  const { theme, metrics } = useSidebarContext();
  const ref = useRef<View>(null);

  useEffect(() => (tooltip ? attachWebTooltip(ref.current, tooltip) : undefined), [tooltip]);

  return (
    <View ref={ref} collapsable={false}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        hitSlop={4}
        onPress={(event) => {
          event.stopPropagation?.();
          if (onPressAnchor) void measureAnchor(ref.current, event).then(onPressAnchor);
          else onPress?.();
        }}
        style={(state) => [
          uiStyles.iconButton,
          { width: metrics.menuButtonWidth, height: metrics.menuButtonHeight },
          isPressableActive(state) ? { backgroundColor: theme.colors.surface2 } : null,
        ]}
      >
        <Icon name={icon} size={iconSize} color={theme.colors.foregroundMuted} />
      </Pressable>
    </View>
  );
}

export function ModalShell({
  title,
  icon,
  iconColor,
  dismissible = true,
  onClose,
  children,
}: {
  title: string;
  icon: string;
  iconColor?: string;
  dismissible?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { theme } = useSidebarContext();
  return (
    <Modal
      title={title}
      icon={<Icon name={icon} size={18} color={iconColor ?? theme.colors.foreground} />}
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen && dismissible) onClose();
      }}
    >
      <Modal.Content>
        <View style={uiStyles.modalBody}>{children}</View>
      </Modal.Content>
    </Modal>
  );
}

export function ModalButton({
  label,
  variant = "secondary",
  disabled = false,
  flex = false,
  fontSize,
  leadingIcon,
  trailingIcon,
  onPress,
}: {
  label: string;
  variant?: "primary" | "secondary" | "danger";
  disabled?: boolean;
  flex?: boolean;
  fontSize?: number;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
  onPress: () => void;
}) {
  const { theme, typography } = useSidebarContext();
  const isPrimary = variant === "primary";
  const isDanger = variant === "danger";
  const color = isPrimary
    ? theme.colors.accentForeground
    : isDanger
      ? theme.colors.statusDanger
      : theme.colors.foreground;

  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[
        uiStyles.modalButton,
        flex ? uiStyles.modalButtonFlex : null,
        isPrimary
          ? { backgroundColor: theme.colors.accent }
          : {
              borderWidth: 1,
              borderColor: isDanger ? theme.colors.statusDanger : theme.colors.border,
              backgroundColor: theme.colors.surface1,
            },
        disabled ? uiStyles.disabled : null,
      ]}
    >
      {leadingIcon}
      <Text
        style={[
          isPrimary || isDanger ? uiStyles.modalButtonBold : null,
          { fontSize: fontSize ?? typography.base, color },
        ]}
      >
        {label}
      </Text>
      {trailingIcon}
    </Pressable>
  );
}

export function ModalTextInput({
  value,
  onChangeText,
  onSubmit,
  placeholder,
  accessibilityLabel,
  editable = true,
  autoFocus = false,
  fontSize,
}: {
  value: string;
  onChangeText: (text: string) => void;
  onSubmit?: () => void;
  placeholder: string;
  accessibilityLabel: string;
  editable?: boolean;
  autoFocus?: boolean;
  fontSize?: number;
}) {
  const { theme, typography } = useSidebarContext();
  return (
    <TextInput
      autoFocus={autoFocus}
      editable={editable}
      value={value}
      onChangeText={onChangeText}
      onKeyPress={onSubmit ? (event) => handleEnterKey(event, onSubmit) : undefined}
      onSubmitEditing={onSubmit}
      submitBehavior={onSubmit && Platform.OS !== "web" ? "submit" : undefined}
      returnKeyType={onSubmit ? "done" : undefined}
      placeholder={placeholder}
      placeholderTextColor={theme.colors.foregroundMuted}
      accessibilityLabel={accessibilityLabel}
      style={[
        uiStyles.modalInput,
        {
          fontSize: fontSize ?? typography.base,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface1,
          color: theme.colors.foreground,
        },
      ]}
    />
  );
}
