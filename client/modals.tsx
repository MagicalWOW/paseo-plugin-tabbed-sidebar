import { type ProjectRef, usePaseo, useWorkspace, type WorkspaceRef } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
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
  shallowEqualRecord,
  useArchivableDoneWorkspaces,
  useAsyncAction,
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
  archiveList: { borderRadius: 8, borderWidth: 1, paddingVertical: 4 },
  archiveListItem: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, paddingVertical: 6 },
  archiveListItemText: { flex: 1, minWidth: 0 },
  archiveBranch: { maxWidth: 110 },
});

interface TabDraft {
  name: string;
  icon: string | null;
  emoji: string | null;
  color: TabColorKey | null;
}

const initTabDraft = (tab: WorkspaceTab | null): TabDraft => ({
  name: tab?.name ?? "",
  icon: tab?.icon ?? null,
  emoji: tab?.emoji ?? null,
  color: tab?.color ?? null,
});

function selectRenameWorkspace(w: { id: string; name: string; title: string | null }) {
  return { id: w.id, name: w.name, title: w.title };
}

function selectArchiveListItem(w: { title: string | null; name: string; branch: string | null }) {
  return { title: w.title, name: w.name, branch: w.branch };
}

function TabAppearanceEditor({
  draft,
  disabled,
  onPatch,
}: {
  draft: TabDraft;
  disabled: boolean;
  onPatch: (patch: Partial<TabDraft>) => void;
}) {
  const { theme, typography, text, t } = useSidebarContext();
  const { icon, emoji, color } = draft;
  const accentHex = resolveTabColorHex(color ?? undefined);

  const chip = (key: string, label: string, selected: boolean, onPress: () => void, content: ReactNode) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      disabled={disabled}
      onPress={onPress}
      style={[
        staticStyles.iconChip,
        {
          borderColor: selected ? theme.colors.accent : theme.colors.border,
          backgroundColor: selected ? theme.colors.surface2 : theme.colors.surface1,
        },
      ]}
    >
      {content}
    </Pressable>
  );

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
            onPress={() => onPatch({ color: null })}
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
                onPress={() => onPatch({ color: selected ? null : key })}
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
          {chip(
            "__clear__",
            t("modals.clearIconLabel"),
            !icon && !emoji,
            () => onPatch({ icon: null, emoji: null }),
            <Text style={text.smMuted}>{t("modals.clearIconLabel")}</Text>,
          )}
          {TAB_ICON_NAMES.map((iconName) => {
            const selected = icon === iconName && !emoji;
            return chip(
              iconName,
              iconName,
              selected,
              () => onPatch({ emoji: null, icon: selected ? null : iconName }),
              <Icon
                name={iconName}
                size={15}
                color={selected ? (accentHex ?? theme.colors.foreground) : theme.colors.foregroundMuted}
              />,
            );
          })}
        </View>

        <View style={staticStyles.wrapRow}>
          {QUICK_TAB_EMOJIS.map((item) => {
            const selected = emoji === item;
            return chip(
              item,
              item,
              selected,
              () => onPatch({ icon: null, emoji: selected ? null : item }),
              <Text style={{ fontSize: typography.base }}>{item}</Text>,
            );
          })}
        </View>

        <ModalTextInput
          editable={!disabled}
          value={emoji ?? ""}
          onChangeText={(value) => {
            const trimmed = value.trim();
            onPatch(trimmed ? { icon: null, emoji: truncateCodeUnitsSafely(trimmed, 16) } : { emoji: null });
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
  const [draft, setDraft] = useState(() => initTabDraft(tab));
  const { busy: submitting, run } = useAsyncAction();

  useEffect(() => setDraft(initTabDraft(tab)), [tab?.color, tab?.emoji, tab?.icon, tab?.id, tab?.name]);

  const patchDraft = (patch: Partial<TabDraft>) => setDraft((cur) => ({ ...cur, ...patch }));
  const isBusy = saving || submitting;
  const isManage = Boolean(tab);
  const trimmedName = draft.name.trim();
  const hasChanges =
    !tab ||
    trimmedName !== tab.name ||
    (draft.icon ?? undefined) !== tab.icon ||
    (draft.emoji ?? undefined) !== tab.emoji ||
    (draft.color ?? undefined) !== tab.color;
  const canSubmit = trimmedName.length > 0 && hasChanges && !isBusy;

  const runGuarded = (action: (() => Promise<void>) | undefined) => {
    if (action && !isBusy) void run(action);
  };

  function submit() {
    if (!canSubmit) return;
    const appearance = { icon: draft.icon, emoji: draft.emoji, color: draft.color };
    if (tab) runGuarded(onSave ? () => onSave(tab.id, { name: trimmedName, ...appearance }) : undefined);
    else runGuarded(onCreate ? () => onCreate(trimmedName, appearance) : undefined);
  }

  return (
    <ModalShell
      title={tab ? t("modals.manageTabTitle", { name: tab.name }) : t("modals.createTabTitle")}
      icon={isManage ? "SlidersHorizontal" : "FolderPlus"}
      dismissible={!isBusy}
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
        {isManage ? <Text style={[staticStyles.sectionLabel, text.smMuted]}>{t("modals.renameTabLabel")}</Text> : null}
        <ModalTextInput
          autoFocus={!isManage}
          editable={!isBusy}
          value={draft.name}
          onChangeText={(name) => patchDraft({ name })}
          onSubmit={submit}
          placeholder={t("modals.tabNamePlaceholder")}
          accessibilityLabel={t(isManage ? "modals.tabNameA11y" : "modals.newTabNameA11y")}
        />
      </View>

      <TabAppearanceEditor draft={draft} disabled={isBusy} onPatch={patchDraft} />

      <View style={staticStyles.actionsRow}>
        <ModalButton
          label={t("modals.cancel")}
          disabled={isBusy}
          fontSize={isManage ? typography.tab : undefined}
          onPress={onClose}
        />
        <ModalButton
          variant="primary"
          label={t(isManage ? (isBusy ? "modals.saving" : "modals.save") : isBusy ? "modals.creating" : "modals.createTabButton")}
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
              disabled={isBusy || tabIndex <= 0}
              fontSize={typography.tab}
              leadingIcon={<Icon name="ArrowLeft" size={14} color={theme.colors.foreground} />}
              onPress={() => runGuarded(() => onMove(tab.id, -1))}
            />
            <ModalButton
              flex
              label={t("modals.moveRight")}
              disabled={isBusy || tabIndex >= tabCount - 1}
              fontSize={typography.tab}
              trailingIcon={<Icon name="ArrowRight" size={14} color={theme.colors.foreground} />}
              onPress={() => runGuarded(() => onMove(tab.id, 1))}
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
            disabled={isBusy}
            leadingIcon={<Icon name="Trash2" size={14} color={theme.colors.statusDanger} />}
            onPress={() => runGuarded(() => onDelete(tab.id))}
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
  const workspace = useWorkspace(reference, selectRenameWorkspace, shallowEqualRecord);
  const paseo = usePaseo();
  const toast = useToast();
  const currentTitle = workspace ? workspace.title?.trim() || workspace.name : "";
  const [titleDraft, setTitleDraft] = useState(currentTitle);
  const initializedKeyRef = useRef<string | null>(workspace ? reference.key : null);
  const { busy, run } = useAsyncAction((error) => toast.error(formatError(error)));

  useEffect(() => {
    if (!workspace || initializedKeyRef.current === reference.key) return;
    initializedKeyRef.current = reference.key;
    setTitleDraft(workspace.title?.trim() || workspace.name);
  }, [reference.key, workspace]);

  const trimmed = titleDraft.trim();
  const canRename = Boolean(workspace) && !busy && trimmed.length > 0 && trimmed !== currentTitle;
  const triggerRename = (nextTitle: string | null) => {
    void run(async () => {
      await paseo.workspaces.ref(reference).setTitle(nextTitle);
      toast.show(t(nextTitle ? "menus.workspaceRenamed" : "menus.workspaceTitleReset"), { variant: "success" });
      onClose();
    });
  };
  const submit = () => {
    if (canRename) triggerRename(trimmed);
  };

  return (
    <ModalShell title={t("modals.renameWorkspaceTitle")} icon="Pencil" dismissible={!busy} onClose={onClose}>
      {!workspace ? (
        <Text style={text.tabMuted}>{t("modals.workspaceUnavailable")}</Text>
      ) : (
        <>
          <ModalTextInput
            autoFocus
            editable={!busy}
            value={titleDraft}
            onChangeText={setTitleDraft}
            onSubmit={submit}
            placeholder={t("modals.workspaceTitlePlaceholder")}
            accessibilityLabel={t("modals.workspaceTitlePlaceholder")}
          />
          <View style={staticStyles.actionsRow}>
            {workspace.title ? (
              <ModalButton label={t("modals.reset")} disabled={busy} onPress={() => triggerRename(null)} />
            ) : null}
            <ModalButton label={t("modals.cancel")} disabled={busy} onPress={onClose} />
            <ModalButton
              variant="primary"
              label={t(busy ? "modals.saving" : "modals.save")}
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
  const { busy, run } = useAsyncAction((error) => toast.error(formatError(error)));

  return (
    <ModalShell
      title={t("modals.archiveWorkspaceTitle")}
      icon="Archive"
      iconColor={theme.colors.statusDanger}
      dismissible={!busy}
      onClose={onClose}
    >
      <Text style={text.base}>{t("modals.archiveWorkspaceConfirm", { title: target.title })}</Text>
      <View style={staticStyles.actionsRow}>
        <ModalButton label={t("modals.cancel")} disabled={busy} onPress={onClose} />
        <ModalButton
          variant="danger"
          label={t(busy ? "menus.archiving" : "modals.archiveWorkspaceButton")}
          disabled={busy}
          onPress={() =>
            void run(async () => {
              await archiveWorkspace(() => paseo.workspaces.ref(target.ref).archive());
              toast.show(t("menus.workspaceArchived"), { variant: "success" });
              onClose();
            })
          }
        />
      </View>
    </ModalShell>
  );
}

function ArchiveDoneWorkspaceItem({ reference }: { reference: WorkspaceRef }) {
  const { theme, text } = useSidebarContext();
  const workspace = useWorkspace(reference, selectArchiveListItem, shallowEqualRecord);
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
  const [archivingSnapshot, setArchivingSnapshot] = useState<readonly WorkspaceRef[] | null>(null);
  const { busy, run } = useAsyncAction((error) => toast.error(formatError(error)));

  const displayedWorkspaces = busy && archivingSnapshot ? archivingSnapshot : doneWorkspaces;
  const count = displayedWorkspaces.length;

  return (
    <ModalShell
      title={t("modals.archiveDoneTitle")}
      icon="Archive"
      iconColor={theme.colors.statusDanger}
      dismissible={!busy}
      onClose={onClose}
    >
      <Text style={text.base}>
        {count > 0 ? t("modals.archiveDoneSummary", { count, project: target.name }) : t("modals.archiveDoneEmpty")}
      </Text>
      <Text style={[staticStyles.smallHint, text.smMuted]}>{t("modals.archiveDoneExclusions")}</Text>

      {count > 0 ? (
        <View
          style={[
            staticStyles.archiveList,
            { borderColor: theme.colors.border, backgroundColor: theme.colors.surface1 },
          ]}
        >
          {displayedWorkspaces.map((ref) => (
            <ArchiveDoneWorkspaceItem key={ref.key} reference={ref} />
          ))}
        </View>
      ) : null}

      <View style={staticStyles.actionsRow}>
        <ModalButton label={t("modals.cancel")} disabled={busy} onPress={onClose} />
        {count > 0 ? (
          <ModalButton
            variant="danger"
            label={busy ? t("menus.archiving") : t("modals.archiveDoneButton", { count })}
            disabled={busy}
            onPress={() => {
              if (doneWorkspaces.length === 0) return;
              const snapshot = [...doneWorkspaces];
              void run(async () => {
                setArchivingSnapshot(snapshot);
                try {
                  const results = await Promise.allSettled(
                    snapshot.map((ref) => archiveWorkspace(() => paseo.workspaces.ref(ref).archive())),
                  );
                  let succeeded = 0;
                  let firstError: string | null = null;
                  for (const result of results) {
                    if (result.status === "fulfilled") succeeded += 1;
                    else if (!firstError) firstError = formatError(result.reason);
                  }
                  if (firstError) toast.error(t("modals.archivedDonePartialError", { succeeded, total: snapshot.length, error: firstError }));
                  else if (succeeded > 0) toast.show(t("modals.archivedDoneToast", { count: succeeded }), { variant: "success" });
                  onClose();
                } finally {
                  setArchivingSnapshot(null);
                }
              });
            }}
          />
        ) : null}
      </View>
    </ModalShell>
  );
}
