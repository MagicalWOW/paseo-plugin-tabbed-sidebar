import {
  type PluginSidebarViewProps,
  type ProjectRef,
  type SettingsState,
  useTranslation,
  useWorkspaces,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { Icon, Modal, TextInput } from "@getpaseo/plugin/client/ui";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { ZodType, output as ZodOutput } from "zod";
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
import type { TabbedSidebarSettings } from "../shared/settings";
import type { AnchorRect, MenuAnchor } from "./context-menu-position";
import { isArchivableDoneWorkspace, shallowEqualRecord } from "./sidebar-helpers";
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
type SidebarT = ReturnType<typeof useSidebarTranslation>;

export { shallowEqualRecord };

const minuteListeners = new Set<() => void>();
let minuteNowMs = Date.now();
let minuteTimer: ReturnType<typeof setInterval> | null = null;

function subscribeMinuteNow(listener: () => void): () => void {
  if (minuteListeners.size === 0) {
    minuteNowMs = Date.now();
    minuteTimer = setInterval(() => {
      minuteNowMs = Date.now();
      for (const notify of minuteListeners) notify();
    }, 60_000);
  }
  minuteListeners.add(listener);
  return () => {
    minuteListeners.delete(listener);
    if (minuteListeners.size === 0 && minuteTimer !== null) {
      clearInterval(minuteTimer);
      minuteTimer = null;
    }
  };
}

export function useMinuteNow(): number {
  return useSyncExternalStore(
    subscribeMinuteNow,
    () => minuteNowMs,
    () => minuteNowMs,
  );
}

export function useAsyncAction<Tag extends string = "busy">(onError?: (error: unknown) => void) {
  const [active, setActive] = useState<Tag | null>(null);
  const ref = useRef({ locked: false, onError });
  ref.current.onError = onError;

  const run = useCallback(
    <T,>(action: () => Promise<T>, tag: Tag = "busy" as Tag): Promise<T | undefined> => {
      if (ref.current.locked) return Promise.resolve(undefined);
      ref.current.locked = true;
      setActive(tag);
      return Promise.resolve()
        .then(action)
        .catch((error) => {
          ref.current.onError?.(error);
          return undefined;
        })
        .finally(() => {
          ref.current.locked = false;
          setActive(null);
        });
    },
    [],
  );

  return { busy: active !== null, active, run };
}

export function createSidebarTextStyles(
  theme: PluginSidebarViewProps["theme"],
  typography: SidebarTypography,
) {
  const { colors } = theme;
  const s = (fontSize: number, lineHeight: number, color: string): TextStyle => ({
    fontSize,
    lineHeight,
    color,
  });
  return {
    xsMuted: s(typography.xs, typography.xsLineHeight, colors.foregroundMuted),
    smMuted: s(typography.sm, typography.smLineHeight, colors.foregroundMuted),
    smAccent: s(typography.sm, typography.smLineHeight, colors.accent),
    smSuccess: s(typography.sm, typography.smLineHeight, colors.statusSuccess),
    smDanger: s(typography.sm, typography.smLineHeight, colors.statusDanger),
    tab: s(typography.tab, typography.tabLineHeight, colors.foreground),
    tabMuted: s(typography.tab, typography.tabLineHeight, colors.foregroundMuted),
    tabDanger: s(typography.tab, typography.tabLineHeight, colors.statusDanger),
    base: s(typography.base, typography.baseLineHeight, colors.foreground),
    baseMuted: s(typography.base, typography.baseLineHeight, colors.foregroundMuted),
  } as const;
}

type SidebarTextStyles = ReturnType<typeof createSidebarTextStyles>;

export interface SidebarContextValue {
  readonly theme: PluginSidebarViewProps["theme"];
  readonly compact: boolean;
  readonly typography: SidebarTypography;
  readonly metrics: SidebarDensityMetrics;
  readonly text: SidebarTextStyles;
  readonly t: SidebarT;
  readonly sortWorkspacesBy: TabbedSidebarSettings["sortWorkspacesBy"];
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
  readonly onOpenProjectMenu: (projectRef: ProjectRef, anchor: MenuAnchor) => void;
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
      isArchivableDoneWorkspace(item, { projectKey, activeWorkspaceKey, showBackgroundWorkspaces }),
  });
}

export function isPressableActive(state: PressableStateCallbackType): boolean {
  return state.pressed || Boolean((state as { hovered?: boolean }).hovered);
}

export function useSerializedSettingsSave<Schema extends ZodType>(
  state: SettingsState<Schema>,
  onSaveFailed?: () => void,
) {
  type Value = ZodOutput<Schema>;
  const ctx = useRef({
    state,
    onFail: onSaveFailed,
    queue: [] as { updater: (current: Value) => Value | null; resolve: (ok: boolean) => void }[],
    inFlight: false,
    awaitingRev: null as string | null,
    lastSaved: null as { rev: string; values: Value } | null,
    timer: null as ReturnType<typeof setTimeout> | null,
    mounted: true,
  });
  ctx.current.state = state;
  ctx.current.onFail = onSaveFailed;

  const clearTimer = () => {
    if (ctx.current.timer !== null) {
      clearTimeout(ctx.current.timer);
      ctx.current.timer = null;
    }
  };

  const flush = useCallback(() => {
    const c = ctx.current;
    if (!c.mounted || c.inFlight || c.queue.length === 0) return;
    if (c.state.status !== "ready") {
      for (const item of c.queue.splice(0)) item.resolve(false);
      return;
    }
    if (c.state.saving) return;

    const scheduleWait = () => {
      if (c.timer !== null) return;
      c.timer = setTimeout(() => {
        c.timer = null;
        c.awaitingRev = null;
        flush();
      }, 2000);
    };

    if (c.awaitingRev !== null && c.state.revision === c.awaitingRev) return scheduleWait();

    const baseValues =
      c.lastSaved !== null && c.state.revision === c.lastSaved.rev
        ? c.lastSaved.values
        : c.state.values;
    c.awaitingRev = null;
    clearTimer();

    const batch = c.queue.splice(0);
    const finishBatch = (ok: boolean) => {
      for (const entry of batch) entry.resolve(ok);
      if (c.queue.length > 0) void Promise.resolve().then(flush);
    };

    let nextValues = baseValues;
    let changed = false;
    try {
      for (const entry of batch) {
        const updated = entry.updater(nextValues);
        if (updated !== null) {
          nextValues = updated;
          changed = true;
        }
      }
    } catch {
      c.onFail?.();
      return finishBatch(false);
    }

    if (!changed) return finishBatch(true);

    const revUsed = c.state.revision;
    c.inFlight = true;
    void c.state
      .save(nextValues, revUsed)
      .then((ok) => ok, () => false)
      .then((ok) => {
        c.inFlight = false;
        for (const entry of batch) entry.resolve(ok);
        if (!c.mounted) return;
        if (!ok || (c.state.status === "ready" && c.state.revision !== revUsed)) {
          c.awaitingRev = null;
          c.lastSaved = null;
          clearTimer();
          if (!ok) c.onFail?.();
          if (c.queue.length > 0) void Promise.resolve().then(flush);
        } else {
          c.awaitingRev = revUsed;
          c.lastSaved = { rev: revUsed, values: nextValues };
          if (c.queue.length > 0) scheduleWait();
        }
      });
  }, []);

  const readyRevision = state.status === "ready" ? state.revision : null;
  useEffect(() => {
    const c = ctx.current;
    if (
      state.status === "ready" &&
      !state.saving &&
      (c.awaitingRev === null || state.revision !== c.awaitingRev)
    ) {
      if (c.lastSaved !== null && state.revision !== c.lastSaved.rev) c.lastSaved = null;
      c.awaitingRev = null;
      clearTimer();
      flush();
    }
  }, [flush, readyRevision, state.saving, state.status]);

  useEffect(() => {
    ctx.current.mounted = true;
    return () => {
      ctx.current.mounted = false;
      clearTimer();
      for (const item of ctx.current.queue.splice(0)) item.resolve(false);
    };
  }, []);

  return useCallback(
    (updater: (current: Value) => Value | null): Promise<boolean> => {
      if (ctx.current.state.status !== "ready") return Promise.resolve(false);
      return new Promise<boolean>((resolve) => {
        ctx.current.queue.push({ updater, resolve });
        flush();
      });
    },
    [flush],
  );
}

export function eventAnchor(event: GestureResponderEvent): MenuAnchor {
  const { pageX, pageY } = event.nativeEvent;
  return {
    rect: {
      x: Number.isFinite(pageX) ? pageX : 16,
      y: Number.isFinite(pageY) ? pageY : 80,
      width: 0,
      height: 0,
    },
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

function measureAnchor(
  node: View | null,
  fallbackEvent?: GestureResponderEvent,
): Promise<AnchorRect> {
  const webRect = getWebElementRect(node);
  if (webRect) return Promise.resolve(webRect);
  const fallback: AnchorRect = {
    x: fallbackEvent?.nativeEvent.pageX ?? 16,
    y: fallbackEvent?.nativeEvent.pageY ?? 80,
    width: 0,
    height: 0,
  };
  if (!node || typeof node.measureInWindow !== "function") return Promise.resolve(fallback);
  return new Promise((resolve) => {
    try {
      node.measureInWindow((x, y, width, height) =>
        resolve(
          Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(width) && Number.isFinite(height)
            ? { x, y, width, height }
            : fallback,
        ),
      );
    } catch {
      resolve(fallback);
    }
  });
}

const uiStyles = StyleSheet.create({
  dropLine: { position: "absolute", left: 8, right: 8, height: 2, borderRadius: 1, zIndex: 2 },
  dropLineBefore: { top: -1 },
  dropLineAfter: { bottom: -1 },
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

export function DropLine({ color, edge }: { color: string; edge: DropEdge }) {
  return (
    <View
      pointerEvents="none"
      style={[
        uiStyles.dropLine,
        edge === "before" ? uiStyles.dropLineBefore : uiStyles.dropLineAfter,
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

  useEffect(() => (Platform.OS === "web" && tooltip ? attachWebTooltip(ref.current, tooltip) : undefined), [tooltip]);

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
  const nativeSubmit = onSubmit && Platform.OS !== "web" ? onSubmit : undefined;
  return (
    <TextInput
      autoFocus={autoFocus}
      editable={editable}
      value={value}
      onChangeText={onChangeText}
      onKeyPress={onSubmit ? (event) => handleEnterKey(event, onSubmit) : undefined}
      onSubmitEditing={nativeSubmit}
      submitBehavior={nativeSubmit ? "submit" : undefined}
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
