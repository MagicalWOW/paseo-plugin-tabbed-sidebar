import {
  type ProjectRef,
  usePaseo,
  useWorkspace,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { Icon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { formatError } from "../shared/errors";
import {
  QUICK_TAB_EMOJIS,
  TAB_COLOR_KEYS,
  TAB_ICON_NAMES,
  type TabColorKey,
  truncateCodeUnitsSafely,
  type WorkspaceTab,
  type WorkspaceTabAppearance,
} from "../shared/settings";
import { archiveWorkspace } from "./sidebar-menu-models";
import {
  ModalButton,
  ModalShell,
  ModalTextInput,
  useArchivableDoneWorkspaces,
  useSidebarContext,
} from "./sidebar-ui";
import { resolveTabColorHex, withHexAlpha } from "./theme-metrics";

const staticStyles = StyleSheet.create({
  body: { gap: 14 },
  section: { gap: 8 },
  hint: { lineHeight: 18 },
  smallHint: { lineHeight: 17 },
  sectionLabel: { fontWeight: "600" },
  inlineRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  wrapRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" },
  colorChip: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  colorDot: { width: 14, height: 14, borderRadius: 7 },
  iconChip: {
    minWidth: 32,
    height: 32,
    paddingHorizontal: 6,
    borderRadius: 7,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  actionsRow: { flexDirection: "row", justifyContent: "flex-end", gap: 8 },
  dangerDivider: { borderTopWidth: 1, paddingTop: 14, gap: 8 },
  archiveList: { maxHeight: 200, borderRadius: 8, borderWidth: 1 },
  archiveListContent: { paddingVertical: 4 },
  archiveListItem: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, paddingVertical: 6 },
  archiveListItemText: { flex: 1, minWidth: 0 },
  archiveBranch: { maxWidth: 110 },
});

function TabAppearanceEditor({
  icon,
  emoji,
  color,
  disabled,
  onChangeIcon,
  onChangeEmoji,
  onChangeColor,
}: {
  icon: string | null;
  emoji: string | null;
  color: TabColorKey | null;
  disabled: boolean;
  onChangeIcon: (next: string | null) => void;
  onChangeEmoji: (next: string | null) => void;
  onChangeColor: (next: TabColorKey | null) => void;
}) {
  const { theme, typography, text, t } = useSidebarContext();
  const accentHex = resolveTabColorHex(color ?? undefined);
  const chipStyle = (selected: boolean) => [
    staticStyles.iconChip,
    {
      borderColor: selected ? theme.colors.accent : theme.colors.border,
      backgroundColor: selected ? theme.colors.surface2 : theme.colors.surface1,
    },
  ];

  return (
    <View style={staticStyles.body}>
      <View style={staticStyles.section}>
        <Text style={[staticStyles.sectionLabel, text.smMuted]}>{t("modals.colorLabel")}</Text>
        <View style={staticStyles.wrapRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("modals.defaultColorLabel")}
            accessibilityState={{ selected: color === null }}
            disabled={disabled}
            onPress={() => onChangeColor(null)}
            style={[
              staticStyles.colorChip,
              {
                borderColor: color === null ? theme.colors.accent : theme.colors.border,
                backgroundColor: theme.colors.surface1,
              },
            ]}
          >
            <Icon name="Slash" size={12} color={theme.colors.foregroundMuted} />
          </Pressable>
          {TAB_COLOR_KEYS.map((key) => {
            const hex = resolveTabColorHex(key)!;
            const selected = color === key;
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={t(`colors.${key}`)}
                accessibilityState={{ selected }}
                disabled={disabled}
                onPress={() => onChangeColor(selected ? null : key)}
                style={[
                  staticStyles.colorChip,
                  {
                    borderColor: selected ? theme.colors.foreground : "transparent",
                    backgroundColor: selected ? withHexAlpha(hex, "26") : theme.colors.surface1,
                  },
                ]}
              >
                <View style={[staticStyles.colorDot, { backgroundColor: hex }]} />
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={staticStyles.section}>
        <Text style={[staticStyles.sectionLabel, text.smMuted]}>{t("modals.iconAndEmojiLabel")}</Text>
        <View style={staticStyles.wrapRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("modals.clearIconLabel")}
            accessibilityState={{ selected: !icon && !emoji }}
            disabled={disabled}
            onPress={() => {
              onChangeIcon(null);
              onChangeEmoji(null);
            }}
            style={chipStyle(!icon && !emoji)}
          >
            <Text style={text.smMuted}>{t("modals.clearIconLabel")}</Text>
          </Pressable>
          {TAB_ICON_NAMES.map((iconName) => {
            const selected = icon === iconName && !emoji;
            return (
              <Pressable
                key={iconName}
                accessibilityRole="button"
                accessibilityLabel={iconName}
                accessibilityState={{ selected }}
                disabled={disabled}
                onPress={() => {
                  onChangeEmoji(null);
                  onChangeIcon(selected ? null : iconName);
                }}
                style={chipStyle(selected)}
              >
                <Icon
                  name={iconName}
                  size={15}
                  color={selected ? (accentHex ?? theme.colors.foreground) : theme.colors.foregroundMuted}
                />
              </Pressable>
            );
          })}
        </View>

        <View style={staticStyles.wrapRow}>
          {QUICK_TAB_EMOJIS.map((item) => {
            const selected = emoji === item;
            return (
              <Pressable
                key={item}
                accessibilityRole="button"
                accessibilityLabel={item}
                accessibilityState={{ selected }}
                disabled={disabled}
                onPress={() => {
                  onChangeIcon(null);
                  onChangeEmoji(selected ? null : item);
                }}
                style={chipStyle(selected)}
              >
                <Text style={{ fontSize: typography.base }}>{item}</Text>
              </Pressable>
            );
          })}
        </View>

        <ModalTextInput
          editable={!disabled}
          value={emoji ?? ""}
          onChangeText={(value) => {
            const trimmed = value.trim();
            if (trimmed) {
              onChangeIcon(null);
              onChangeEmoji(truncateCodeUnitsSafely(trimmed, 16));
            } else {
              onChangeEmoji(null);
            }
          }}
          placeholder={t("modals.emojiPlaceholder")}
          accessibilityLabel={t("modals.emojiInputA11y")}
          fontSize={typography.tab}
        />
      </View>
    </View>
  );
}

export function TabModal({
  tab,
  targetProjectName,
  tabIndex = -1,
  tabCount = 0,
  saving,
  onClose,
  onCreate,
  onSave,
  onMove,
  onDelete,
}: {
  tab: WorkspaceTab | null;
  targetProjectName?: string | null;
  tabIndex?: number;
  tabCount?: number;
  saving: boolean;
  onClose: () => void;
  onCreate?: (name: string, appearance?: WorkspaceTabAppearance) => Promise<void>;
  onSave?: (tabId: string, patch: { name: string } & WorkspaceTabAppearance) => Promise<void>;
  onMove?: (tabId: string, direction: -1 | 1) => Promise<void>;
  onDelete?: (tabId: string) => Promise<void>;
}) {
  const { theme, typography, text, t } = useSidebarContext();
  const [name, setName] = useState(tab?.name ?? "");
  const [icon, setIcon] = useState<string | null>(tab?.icon ?? null);
  const [emoji, setEmoji] = useState<string | null>(tab?.emoji ?? null);
  const [color, setColor] = useState<TabColorKey | null>(tab?.color ?? null);

  useEffect(() => {
    setName(tab?.name ?? "");
    setIcon(tab?.icon ?? null);
    setEmoji(tab?.emoji ?? null);
    setColor(tab?.color ?? null);
  }, [tab?.color, tab?.emoji, tab?.icon, tab?.id, tab?.name]);

  const isManage = Boolean(tab);
  const trimmedName = name.trim();
  const hasChanges =
    !tab ||
    trimmedName !== tab.name ||
    (icon ?? undefined) !== tab.icon ||
    (emoji ?? undefined) !== tab.emoji ||
    (color ?? undefined) !== tab.color;
  const canSubmit = trimmedName.length > 0 && hasChanges && !saving;

  function submit() {
    if (!canSubmit) return;
    if (tab) void onSave?.(tab.id, { name: trimmedName, icon, emoji, color });
    else void onCreate?.(trimmedName, { icon, emoji, color });
  }

  return (
    <ModalShell
      title={tab ? t("modals.manageTabTitle", { name: tab.name }) : t("modals.createTabTitle")}
      icon={isManage ? "SlidersHorizontal" : "FolderPlus"}
      onClose={onClose}
    >
      {!isManage ? (
        <Text style={[staticStyles.hint, text.tabMuted]}>
          {targetProjectName
            ? t("modals.createTabForProjectHint", { name: targetProjectName })
            : t("modals.createTabHint")}
        </Text>
      ) : null}

      <View style={staticStyles.section}>
        {isManage ? (
          <Text style={[staticStyles.sectionLabel, text.smMuted]}>{t("modals.renameTabLabel")}</Text>
        ) : null}
        <ModalTextInput
          autoFocus={!isManage}
          editable={!saving}
          value={name}
          onChangeText={setName}
          onSubmit={submit}
          placeholder={t("modals.tabNamePlaceholder")}
          accessibilityLabel={t(isManage ? "modals.tabNameA11y" : "modals.newTabNameA11y")}
        />
      </View>

      <TabAppearanceEditor
        icon={icon}
        emoji={emoji}
        color={color}
        disabled={saving}
        onChangeIcon={setIcon}
        onChangeEmoji={setEmoji}
        onChangeColor={setColor}
      />

      <View style={staticStyles.actionsRow}>
        <ModalButton
          label={t("modals.cancel")}
          disabled={saving}
          fontSize={isManage ? typography.tab : undefined}
          onPress={onClose}
        />
        <ModalButton
          variant="primary"
          label={
            isManage
              ? t(saving ? "modals.saving" : "modals.save")
              : t(saving ? "modals.creating" : "modals.createTabButton")
          }
          disabled={!canSubmit}
          fontSize={isManage ? typography.tab : undefined}
          onPress={submit}
        />
      </View>

      {tab && tabCount > 1 && onMove ? (
        <View style={staticStyles.section}>
          <Text style={[staticStyles.sectionLabel, text.smMuted]}>{t("modals.orderLabel")}</Text>
          <View style={staticStyles.inlineRow}>
            <ModalButton
              flex
              label={t("modals.moveLeft")}
              disabled={saving || tabIndex <= 0}
              fontSize={typography.tab}
              leadingIcon={<Icon name="ArrowLeft" size={14} color={theme.colors.foreground} />}
              onPress={() => void onMove(tab.id, -1)}
            />
            <ModalButton
              flex
              label={t("modals.moveRight")}
              disabled={saving || tabIndex >= tabCount - 1}
              fontSize={typography.tab}
              trailingIcon={<Icon name="ArrowRight" size={14} color={theme.colors.foreground} />}
              onPress={() => void onMove(tab.id, 1)}
            />
          </View>
        </View>
      ) : null}

      {tab && onDelete ? (
        <View style={[staticStyles.dangerDivider, { borderTopColor: theme.colors.border }]}>
          <Text style={[staticStyles.smallHint, text.smMuted]}>{t("modals.deleteTabHint")}</Text>
          <ModalButton
            variant="danger"
            label={t("modals.deleteTabButton")}
            disabled={saving}
            leadingIcon={<Icon name="Trash2" size={14} color={theme.colors.statusDanger} />}
            onPress={() => void onDelete(tab.id)}
          />
        </View>
      ) : null}
    </ModalShell>
  );
}

export function RenameWorkspaceModal({
  reference,
  onClose,
}: {
  reference: WorkspaceRef;
  onClose: () => void;
}) {
  const { text, t } = useSidebarContext();
  const workspace = useWorkspace(reference, (w) => ({ id: w.id, name: w.name, title: w.title }));
  const paseo = usePaseo();
  const toast = useToast();
  const [titleDraft, setTitleDraft] = useState("");

  useEffect(() => {
    if (workspace) setTitleDraft(workspace.title ?? workspace.name);
  }, [workspace?.id]);

  const renameMutation = useMutation({
    mutationFn: (nextTitle: string | null) => paseo.workspaces.ref(reference).setTitle(nextTitle),
    onSuccess: (_, nextTitle) => {
      toast.show(t(nextTitle ? "menus.workspaceRenamed" : "menus.workspaceTitleReset"), {
        variant: "success",
      });
      onClose();
    },
    onError: (error) => toast.error(formatError(error)),
  });

  const canRename =
    Boolean(workspace) &&
    !renameMutation.isPending &&
    titleDraft.trim().length > 0 &&
    titleDraft.trim() !== (workspace?.title ?? workspace?.name);
  const submit = () => {
    if (canRename) renameMutation.mutate(titleDraft.trim());
  };

  return (
    <ModalShell title={t("modals.renameWorkspaceTitle")} icon="Pencil" onClose={onClose}>
      {!workspace ? (
        <Text style={text.tabMuted}>{t("modals.workspaceUnavailable")}</Text>
      ) : (
        <>
          <ModalTextInput
            autoFocus
            editable={!renameMutation.isPending}
            value={titleDraft}
            onChangeText={setTitleDraft}
            onSubmit={submit}
            placeholder={t("modals.workspaceTitlePlaceholder")}
            accessibilityLabel={t("modals.workspaceTitlePlaceholder")}
          />
          <View style={staticStyles.actionsRow}>
            {workspace.title ? (
              <ModalButton
                label={t("modals.reset")}
                disabled={renameMutation.isPending}
                onPress={() => renameMutation.mutate(null)}
              />
            ) : null}
            <ModalButton label={t("modals.cancel")} disabled={renameMutation.isPending} onPress={onClose} />
            <ModalButton
              variant="primary"
              label={t(renameMutation.isPending ? "modals.saving" : "modals.save")}
              disabled={!canRename}
              onPress={submit}
            />
          </View>
        </>
      )}
    </ModalShell>
  );
}

export function ConfirmArchiveWorkspaceModal({
  target,
  onClose,
}: {
  target: { ref: WorkspaceRef; title: string };
  onClose: () => void;
}) {
  const { theme, text, t } = useSidebarContext();
  const paseo = usePaseo();
  const toast = useToast();

  const archiveMutation = useMutation({
    mutationFn: () => archiveWorkspace(() => paseo.workspaces.ref(target.ref).archive()),
    onSuccess: () => {
      toast.show(t("menus.workspaceArchived"), { variant: "success" });
      onClose();
    },
    onError: (error) => toast.error(formatError(error)),
  });

  return (
    <ModalShell
      title={t("modals.archiveWorkspaceTitle")}
      icon="Archive"
      iconColor={theme.colors.statusDanger}
      dismissible={!archiveMutation.isPending}
      onClose={onClose}
    >
      <Text style={text.base}>{t("modals.archiveWorkspaceConfirm", { title: target.title })}</Text>
      <View style={staticStyles.actionsRow}>
        <ModalButton label={t("modals.cancel")} disabled={archiveMutation.isPending} onPress={onClose} />
        <ModalButton
          variant="danger"
          label={t(archiveMutation.isPending ? "menus.archiving" : "modals.archiveWorkspaceButton")}
          disabled={archiveMutation.isPending}
          onPress={() => archiveMutation.mutate()}
        />
      </View>
    </ModalShell>
  );
}

function ArchiveDoneWorkspaceItem({ reference }: { reference: WorkspaceRef }) {
  const { theme, text } = useSidebarContext();
  const workspace = useWorkspace(reference, (w) => ({ title: w.title, name: w.name, branch: w.branch }));
  if (!workspace) return null;
  return (
    <View style={staticStyles.archiveListItem}>
      <Icon name="Archive" size={13} color={theme.colors.foregroundMuted} />
      <Text numberOfLines={1} style={[staticStyles.archiveListItemText, text.tab]}>
        {workspace.title?.trim() || workspace.name}
      </Text>
      {workspace.branch ? (
        <Text numberOfLines={1} style={[staticStyles.archiveBranch, text.smMuted]}>
          {workspace.branch}
        </Text>
      ) : null}
    </View>
  );
}

export function ArchiveDoneWorkspacesModal({
  target,
  activeWorkspaceKey,
  showBackgroundWorkspaces,
  onClose,
}: {
  target: { ref: ProjectRef; name: string };
  activeWorkspaceKey: string | null;
  showBackgroundWorkspaces: boolean;
  onClose: () => void;
}) {
  const { theme, text, t } = useSidebarContext();
  const paseo = usePaseo();
  const toast = useToast();
  const doneWorkspaces = useArchivableDoneWorkspaces(
    target.ref.key,
    activeWorkspaceKey,
    showBackgroundWorkspaces,
  );

  const bulkArchiveMutation = useMutation({
    mutationFn: async (refs: readonly WorkspaceRef[]) => {
      const results = await Promise.allSettled(
        refs.map((ref) => archiveWorkspace(() => paseo.workspaces.ref(ref).archive())),
      );
      let succeeded = 0;
      let firstError: string | null = null;
      for (const result of results) {
        if (result.status === "fulfilled") succeeded += 1;
        else if (!firstError) firstError = formatError(result.reason);
      }
      return { succeeded, total: refs.length, firstError };
    },
    onSuccess: ({ succeeded, total, firstError }) => {
      if (firstError) {
        toast.error(t("modals.archivedDonePartialError", { succeeded, total, error: firstError }));
      } else if (succeeded > 0) {
        toast.show(t("modals.archivedDoneToast", { count: succeeded }), { variant: "success" });
      }
      onClose();
    },
    onError: (error) => toast.error(formatError(error)),
  });

  const count = doneWorkspaces.length;

  return (
    <ModalShell
      title={t("modals.archiveDoneTitle")}
      icon="Archive"
      iconColor={theme.colors.statusDanger}
      dismissible={!bulkArchiveMutation.isPending}
      onClose={onClose}
    >
      <Text style={text.base}>
        {count > 0
          ? t("modals.archiveDoneSummary", { count, project: target.name })
          : t("modals.archiveDoneEmpty")}
      </Text>
      <Text style={[staticStyles.smallHint, text.smMuted]}>{t("modals.archiveDoneExclusions")}</Text>

      {count > 0 ? (
        <ScrollView
          bounces={false}
          style={[
            staticStyles.archiveList,
            { borderColor: theme.colors.border, backgroundColor: theme.colors.surface1 },
          ]}
          contentContainerStyle={staticStyles.archiveListContent}
        >
          {doneWorkspaces.map((ref) => (
            <ArchiveDoneWorkspaceItem key={ref.key} reference={ref} />
          ))}
        </ScrollView>
      ) : null}

      <View style={staticStyles.actionsRow}>
        <ModalButton label={t("modals.cancel")} disabled={bulkArchiveMutation.isPending} onPress={onClose} />
        {count > 0 ? (
          <ModalButton
            variant="danger"
            label={
              bulkArchiveMutation.isPending
                ? t("menus.archiving")
                : t("modals.archiveDoneButton", { count })
            }
            disabled={bulkArchiveMutation.isPending}
            onPress={() => bulkArchiveMutation.mutate(doneWorkspaces)}
          />
        ) : null}
      </View>
    </ModalShell>
  );
}
