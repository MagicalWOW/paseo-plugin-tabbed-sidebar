import type { PluginProjectSnapshot, PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import {
  type ProjectRef,
  usePaseo,
  useProject,
  useWorkspace,
  useWorkspaces,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { copyText, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { formatError } from "../shared/errors";
import { sortByCustomOrder, type WorkspaceTab } from "../shared/settings";
import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSubHeader,
  type MenuAnchor,
  MenuEntriesList,
} from "./context-menu";
import {
  archiveWorkspace,
  buildMoveToTabItems,
  buildProjectRootMenuItems,
  buildWorkspaceRootMenuItems,
  mergeWorkspaceLabels,
  type ProjectRootMenuAction,
  type WorkspaceRootMenuAction,
} from "./sidebar-menu-models";
import {
  handleEnterKey,
  shallowEqualRecord,
  useArchivableDoneWorkspaces,
  useAsyncAction,
  useSidebarContext,
  type WorkspaceReorderContext,
} from "./sidebar-ui";

export interface ProjectMenuTarget {
  ref: ProjectRef;
  anchor: MenuAnchor;
}

export interface WorkspaceMenuTarget {
  ref: WorkspaceRef;
  anchor: MenuAnchor;
  reorderContext?: WorkspaceReorderContext;
}

const SUBMENU_SCROLL_PROPS = {
  bounces: false,
  nestedScrollEnabled: true,
  keyboardShouldPersistTaps: "handled" as const,
};

const staticStyles = StyleSheet.create({
  moveTabScroll: { maxHeight: 220 },
  labelsScroll: { maxHeight: 196 },
  emptyLabelsText: { paddingHorizontal: 12, paddingVertical: 8 },
  addLabelRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8, paddingVertical: 4 },
  addLabelInput: { flex: 1, minWidth: 0, paddingHorizontal: 8, borderRadius: 6, borderWidth: 1 },
  compactControl: { paddingVertical: 8, minHeight: 40 },
  defaultControl: { paddingVertical: 5 },
  addLabelButton: { paddingHorizontal: 9, borderRadius: 6, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  addLabelButtonText: { fontWeight: "500" },
  disabledOpacity: { opacity: 0.45 },
});

function selectProjectMenu(project: PluginProjectSnapshot) {
  return { displayName: project.displayName, rootPath: project.rootPath };
}

function selectWorkspaceMenu(workspace: PluginWorkspaceSnapshot) {
  return {
    directory: workspace.directory,
    branch: workspace.branch,
    pinnedAt: workspace.pinnedAt,
    labels: workspace.labels,
  };
}

function copyWithToast(
  text: string,
  successMessage: string,
  toast: ReturnType<typeof useToast>,
  onSuccess: () => void,
) {
  void copyText(text).then(
    () => {
      toast.show(successMessage, { variant: "success" });
      onSuccess();
    },
    (error) => toast.error(formatError(error)),
  );
}

export function ProjectContextMenu({
  target,
  currentTabId,
  tabs,
  projectIndex,
  projectCount,
  activeWorkspaceKey,
  showBackgroundWorkspaces,
  saving,
  onClose,
  onNewWorkspace,
  onOpenArchiveDone,
  onAssignTab,
  onCreateTabForProject,
  onMovePosition,
}: {
  target: ProjectMenuTarget;
  currentTabId: string;
  tabs: readonly WorkspaceTab[];
  projectIndex: number;
  projectCount: number;
  activeWorkspaceKey: string | null;
  showBackgroundWorkspaces: boolean;
  saving: boolean;
  onClose: () => void;
  onNewWorkspace: (ref: ProjectRef) => void;
  onOpenArchiveDone: (project: { ref: ProjectRef; name: string }) => void;
  onAssignTab: (projectKey: string, tabId: string) => Promise<void>;
  onCreateTabForProject: (project: { ref: ProjectRef; name: string }) => void;
  onMovePosition: (projectKey: string, direction: -1 | 1) => Promise<void>;
}) {
  const { t } = useSidebarContext();
  const toast = useToast();
  const project = useProject(target.ref, selectProjectMenu, shallowEqualRecord);
  const [page, setPage] = useState<"root" | "move-tab">("root");

  useEffect(() => setPage("root"), [target.ref.key]);
  useEffect(() => {
    if (!project) onClose();
  }, [onClose, project]);

  const doneWorkspaceCount = useArchivableDoneWorkspaces(
    target.ref.key,
    activeWorkspaceKey,
    showBackgroundWorkspaces,
  ).length;

  const rootItems = useMemo(
    () =>
      buildProjectRootMenuItems({
        projectIndex,
        projectCount,
        doneWorkspaceCount,
        labels: {
          newWorkspace: t("menus.newWorkspace"),
          copyPath: t("menus.copyPath"),
          archiveDone: t("menus.archiveDone"),
          archiveDoneWithCount: (count) => t("menus.archiveDoneWithCount", { count }),
          moveToTab: t("menus.moveToTab"),
          moveUp: t("menus.moveUp"),
          moveDown: t("menus.moveDown"),
        },
      }),
    [doneWorkspaceCount, projectCount, projectIndex, t],
  );

  const moveTabDestinations = useMemo(
    () => buildMoveToTabItems({ tabs, currentTabId, unassignedLabel: t("sidebar.unassigned") }),
    [currentTabId, t, tabs],
  );

  if (!project) return null;

  function handleAction(action: ProjectRootMenuAction) {
    if (!project) return;
    if (action === "new-workspace") {
      onClose();
      onNewWorkspace(target.ref);
    } else if (action === "copy-path") {
      copyWithToast(project.rootPath, t("menus.projectPathCopied"), toast, onClose);
    } else if (action === "archive-done") {
      onClose();
      onOpenArchiveDone({ ref: target.ref, name: project.displayName });
    } else if (action === "move-to-tab") {
      setPage("move-tab");
    } else {
      void onMovePosition(target.ref.key, action === "move-up" ? -1 : 1);
    }
  }

  return (
    <ContextMenu anchor={target.anchor} width={252} onClose={onClose}>
      {page === "move-tab" ? (
        <View>
          <ContextMenuSubHeader title={t("menus.moveToTab")} onBack={() => setPage("root")} />
          <ScrollView {...SUBMENU_SCROLL_PROPS} style={staticStyles.moveTabScroll}>
            {moveTabDestinations.map((dest) => (
              <ContextMenuItem
                key={dest.tabId}
                label={dest.label}
                trailingIcon={dest.checked ? "Check" : undefined}
                disabled={saving || dest.disabled}
                onPress={() => {
                  if (dest.disabled) return;
                  onClose();
                  void onAssignTab(target.ref.key, dest.tabId);
                }}
              />
            ))}
          </ScrollView>
          <ContextMenuSeparator />
          <ContextMenuItem
            label={t("menus.newTabEllipsis")}
            icon="FolderPlus"
            disabled={saving}
            onPress={() => {
              onClose();
              onCreateTabForProject({ ref: target.ref, name: project.displayName });
            }}
          />
        </View>
      ) : (
        <MenuEntriesList entries={rootItems} disabled={saving} onSelect={handleAction} />
      )}
    </ContextMenu>
  );
}

function WorkspaceLabelsSubmenu({
  hostId,
  assignedLabels,
  busy,
  newLabelDraft,
  onBack,
  onChangeDraft,
  onToggleLabel,
  onSubmitAddLabel,
}: {
  hostId: string;
  assignedLabels: readonly string[];
  busy: boolean;
  newLabelDraft: string;
  onBack: () => void;
  onChangeDraft: (text: string) => void;
  onToggleLabel: (label: string, assigned: boolean) => void;
  onSubmitAddLabel: () => void;
}) {
  const { theme, compact, typography, text, t } = useSidebarContext();
  const hostLabelGroups = useWorkspaces({ hosts: [hostId], groupBy: (item) => item.labels });
  const assignedSet = useMemo(() => new Set(assignedLabels), [assignedLabels]);
  const allLabels = useMemo(
    () => mergeWorkspaceLabels(assignedLabels, hostLabelGroups.map((group) => group.key)),
    [assignedLabels, hostLabelGroups],
  );
  const canAdd = !busy && newLabelDraft.trim().length > 0;
  const controlHeightStyle = compact ? staticStyles.compactControl : staticStyles.defaultControl;

  return (
    <View>
      <ContextMenuSubHeader title={t("menus.labels")} onBack={onBack} />
      {allLabels.length > 0 ? (
        <ScrollView {...SUBMENU_SCROLL_PROPS} style={staticStyles.labelsScroll}>
          {allLabels.map((label) => {
            const isAssigned = assignedSet.has(label);
            return (
              <ContextMenuItem
                key={label}
                label={label}
                icon="Tag"
                trailingIcon={isAssigned ? "Check" : undefined}
                disabled={busy}
                onPress={() => onToggleLabel(label, !isAssigned)}
              />
            );
          })}
        </ScrollView>
      ) : (
        <Text style={[staticStyles.emptyLabelsText, text.smMuted]}>{t("menus.noLabelsYet")}</Text>
      )}
      <ContextMenuSeparator />
      <View style={staticStyles.addLabelRow}>
        <TextInput
          editable={!busy}
          value={newLabelDraft}
          onChangeText={onChangeDraft}
          onKeyPress={(event) => handleEnterKey(event, onSubmitAddLabel)}
          onSubmitEditing={Platform.OS !== "web" ? onSubmitAddLabel : undefined}
          submitBehavior={Platform.OS === "web" ? undefined : "submit"}
          returnKeyType="done"
          placeholder={t("menus.addLabelPlaceholder")}
          placeholderTextColor={theme.colors.foregroundMuted}
          accessibilityLabel={t("menus.addLabelA11y")}
          style={[
            staticStyles.addLabelInput,
            controlHeightStyle,
            {
              fontSize: typography.sm,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface2,
              color: theme.colors.foreground,
            },
          ]}
        />
        <Pressable
          accessibilityRole="button"
          disabled={!canAdd}
          onPress={onSubmitAddLabel}
          style={[
            staticStyles.addLabelButton,
            controlHeightStyle,
            { borderColor: theme.colors.border, backgroundColor: theme.colors.surface2 },
            !canAdd ? staticStyles.disabledOpacity : null,
          ]}
        >
          <Text style={[staticStyles.addLabelButtonText, { fontSize: typography.sm, color: theme.colors.foreground }]}>
            {t("menus.addLabelAction")}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

export function WorkspaceContextMenu({
  target,
  savedProjectWorkspaceOrder,
  saving,
  onClose,
  onStartRename,
  onMoveWorkspacePosition,
}: {
  target: WorkspaceMenuTarget;
  savedProjectWorkspaceOrder?: readonly string[];
  saving: boolean;
  onClose: () => void;
  onStartRename: (ref: WorkspaceRef) => void;
  onMoveWorkspacePosition: (
    projectKey: string,
    workspaceKey: string,
    orderedKeys: readonly string[],
    direction: -1 | 1,
  ) => Promise<void>;
}) {
  const { t } = useSidebarContext();
  const { ref: reference, reorderContext } = target;
  const workspace = useWorkspace(reference, selectWorkspaceMenu, shallowEqualRecord);
  const paseo = usePaseo();
  const toast = useToast();
  const [page, setPage] = useState<"root" | "labels">("root");
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [newLabelDraft, setNewLabelDraft] = useState("");
  const { busy: mutating, active: activeAction, run } = useAsyncAction<"busy" | "archive">((error) =>
    toast.error(formatError(error)),
  );

  useEffect(() => {
    setPage("root");
    setConfirmArchive(false);
    setNewLabelDraft("");
  }, [reference.key]);

  useEffect(() => {
    if (!workspace) onClose();
  }, [onClose, workspace]);

  const liveOrderedKeys = useMemo(() => {
    if (!reorderContext) return null;
    if (!savedProjectWorkspaceOrder?.length) return reorderContext.orderedKeys;
    return sortByCustomOrder(reorderContext.orderedKeys, (key) => key, savedProjectWorkspaceOrder);
  }, [reorderContext, savedProjectWorkspaceOrder]);

  const workspaceIndex = liveOrderedKeys ? liveOrderedKeys.indexOf(reference.key) : -1;
  const isPinned = Boolean(workspace?.pinnedAt);
  const archiving = activeAction === "archive";

  const rootItems = useMemo(
    () =>
      buildWorkspaceRootMenuItems({
        branch: workspace?.branch,
        isPinned,
        confirmArchive,
        archiving,
        canMoveUp: Boolean(liveOrderedKeys && workspaceIndex > 0),
        canMoveDown: Boolean(liveOrderedKeys && workspaceIndex >= 0 && workspaceIndex < liveOrderedKeys.length - 1),
        labels: {
          copyPath: t("menus.copyPath"),
          copyBranch: t("menus.copyBranch"),
          rename: t("menus.rename"),
          pin: t("menus.pin"),
          unpin: t("menus.unpin"),
          labels: t("menus.labels"),
          moveUp: t("menus.moveUp"),
          moveDown: t("menus.moveDown"),
          archive: t("menus.archive"),
          confirmArchive: t("menus.confirmArchive"),
          confirmArchiveA11y: t("menus.confirmArchiveA11y"),
          archiving: t("menus.archiving"),
        },
      }),
    [archiving, confirmArchive, isPinned, liveOrderedKeys, t, workspace?.branch, workspaceIndex],
  );

  if (!workspace) return null;

  const busy = saving || mutating;

  function setLabel(label: string, assigned: boolean, fromDraft = false) {
    if (saving) return;
    void run(async () => {
      await paseo.workspaces.ref(reference).setLabel(label, { assigned });
      if (assigned && fromDraft) setNewLabelDraft("");
      toast.show(t(assigned ? "menus.addedLabel" : "menus.removedLabel", { label }), { variant: "success" });
    });
  }

  function submitAddLabel() {
    const trimmed = newLabelDraft.trim();
    if (trimmed) setLabel(trimmed, true, true);
  }

  function handleAction(action: WorkspaceRootMenuAction) {
    if (!workspace) return;
    if (action === "copy-path") copyWithToast(workspace.directory, t("menus.workspacePathCopied"), toast, onClose);
    else if (action === "copy-branch" && workspace.branch) copyWithToast(workspace.branch, t("menus.branchCopied"), toast, onClose);
    else if (action === "rename") {
      onClose();
      onStartRename(reference);
    } else if (action === "toggle-pin" && !saving) {
      const nextPinned = !isPinned;
      void run(async () => {
        await paseo.workspaces.ref(reference).setPinned(nextPinned);
        toast.show(t(nextPinned ? "menus.workspacePinned" : "menus.workspaceUnpinned"), { variant: "success" });
        onClose();
      });
    } else if (action === "labels") setPage("labels");
    else if ((action === "move-up" || action === "move-down") && reorderContext && liveOrderedKeys) {
      void onMoveWorkspacePosition(reorderContext.projectKey, reference.key, liveOrderedKeys, action === "move-up" ? -1 : 1);
    } else if (action === "archive") setConfirmArchive(true);
    else if (action === "confirm-archive" && !saving) {
      void run(async () => {
        await archiveWorkspace(() => paseo.workspaces.ref(reference).archive());
        toast.show(t("menus.workspaceArchived"), { variant: "success" });
        onClose();
      }, "archive");
    }
  }

  return (
    <ContextMenu anchor={target.anchor} width={240} onClose={onClose}>
      {page === "labels" ? (
        <WorkspaceLabelsSubmenu
          hostId={reference.hostId}
          assignedLabels={workspace.labels}
          busy={busy}
          newLabelDraft={newLabelDraft}
          onBack={() => setPage("root")}
          onChangeDraft={setNewLabelDraft}
          onToggleLabel={(label, assigned) => setLabel(label, assigned)}
          onSubmitAddLabel={submitAddLabel}
        />
      ) : (
        <MenuEntriesList entries={rootItems} disabled={busy} onSelect={handleAction} />
      )}
    </ContextMenu>
  );
}
