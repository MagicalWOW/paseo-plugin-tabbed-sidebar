import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import {
  type ProjectRef,
  usePaseo,
  useWorkspace,
  useWorkspaces,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { copyText, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation } from "@tanstack/react-query";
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
  useArchivableDoneWorkspaces,
  useSidebarContext,
  type WorkspaceReorderContext,
} from "./sidebar-ui";

export interface ProjectMenuTarget {
  ref: ProjectRef;
  name: string;
  path: string;
  anchor: MenuAnchor;
}

export interface WorkspaceMenuTarget {
  ref: WorkspaceRef;
  anchor: MenuAnchor;
  reorderContext?: WorkspaceReorderContext;
}

const staticStyles = StyleSheet.create({
  moveTabScroll: { maxHeight: 220 },
  labelsScroll: { maxHeight: 196 },
  emptyLabelsText: { paddingHorizontal: 12, paddingVertical: 8, fontSize: 12 },
  addLabelRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8, paddingVertical: 4 },
  addLabelInput: { flex: 1, minWidth: 0, paddingHorizontal: 8, borderRadius: 6, borderWidth: 1, fontSize: 12 },
  compactControl: { paddingVertical: 8, minHeight: 40 },
  defaultControl: { paddingVertical: 5 },
  addLabelButton: { paddingHorizontal: 9, borderRadius: 6, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  addLabelButtonText: { fontSize: 12, fontWeight: "500" },
  disabledOpacity: { opacity: 0.45 },
});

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
  void copyText(text)
    .then(() => {
      toast.show(successMessage, { variant: "success" });
      onSuccess();
    })
    .catch((error) => toast.error(formatError(error)));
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
  const [page, setPage] = useState<"root" | "move-tab">("root");

  useEffect(() => setPage("root"), [target.ref.key]);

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

  function handleAction(action: ProjectRootMenuAction) {
    switch (action) {
      case "new-workspace":
        onClose();
        onNewWorkspace(target.ref);
        break;
      case "copy-path":
        copyWithToast(target.path, t("menus.projectPathCopied"), toast, onClose);
        break;
      case "archive-done":
        onClose();
        onOpenArchiveDone({ ref: target.ref, name: target.name });
        break;
      case "move-to-tab":
        setPage("move-tab");
        break;
      case "move-up":
      case "move-down":
        void onMovePosition(target.ref.key, action === "move-up" ? -1 : 1);
        break;
    }
  }

  return (
    <ContextMenu anchor={target.anchor} width={252} onClose={onClose}>
      {page === "move-tab" ? (
        <View>
          <ContextMenuSubHeader title={t("menus.moveToTab")} onBack={() => setPage("root")} />
          <ScrollView bounces={false} style={staticStyles.moveTabScroll}>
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
              onCreateTabForProject({ ref: target.ref, name: target.name });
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
  const { theme, compact, t } = useSidebarContext();
  const hostLabelGroups = useWorkspaces({ hosts: [hostId], groupBy: (item) => item.labels });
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
        <ScrollView bounces={false} style={staticStyles.labelsScroll}>
          {allLabels.map((label) => {
            const isAssigned = assignedLabels.includes(label);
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
        <Text style={[staticStyles.emptyLabelsText, { color: theme.colors.foregroundMuted }]}>
          {t("menus.noLabelsYet")}
        </Text>
      )}
      <ContextMenuSeparator />
      <View style={staticStyles.addLabelRow}>
        <TextInput
          editable={!busy}
          value={newLabelDraft}
          onChangeText={onChangeDraft}
          onKeyPress={(event) => handleEnterKey(event, onSubmitAddLabel)}
          onSubmitEditing={onSubmitAddLabel}
          submitBehavior={Platform.OS === "web" ? undefined : "submit"}
          returnKeyType="done"
          placeholder={t("menus.addLabelPlaceholder")}
          placeholderTextColor={theme.colors.foregroundMuted}
          accessibilityLabel={t("menus.addLabelA11y")}
          style={[
            staticStyles.addLabelInput,
            controlHeightStyle,
            {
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
          <Text style={[staticStyles.addLabelButtonText, { color: theme.colors.foreground }]}>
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
  const reference = target.ref;
  const reorderContext = target.reorderContext;
  const workspace = useWorkspace(reference, selectWorkspaceMenu);
  const paseo = usePaseo();
  const toast = useToast();
  const [page, setPage] = useState<"root" | "labels">("root");
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [newLabelDraft, setNewLabelDraft] = useState("");

  useEffect(() => {
    setPage("root");
    setConfirmArchive(false);
    setNewLabelDraft("");
  }, [reference.key]);

  useEffect(() => {
    if (!workspace) onClose();
  }, [onClose, workspace]);

  const onError = (error: unknown) => toast.error(formatError(error));

  const pinMutation = useMutation({
    mutationFn: (pinned: boolean) => paseo.workspaces.ref(reference).setPinned(pinned),
    onSuccess: (_, pinned) => {
      toast.show(pinned ? t("menus.workspacePinned") : t("menus.workspaceUnpinned"), {
        variant: "success",
      });
      onClose();
    },
    onError,
  });

  const labelMutation = useMutation({
    mutationFn: ({ label, assigned }: { label: string; assigned: boolean }) =>
      paseo.workspaces.ref(reference).setLabel(label, { assigned }),
    onSuccess: (_, { label, assigned }) => {
      if (assigned) setNewLabelDraft("");
      toast.show(
        assigned ? t("menus.addedLabel", { label }) : t("menus.removedLabel", { label }),
        { variant: "success" },
      );
    },
    onError,
  });

  const archiveMutation = useMutation({
    mutationFn: () => archiveWorkspace(() => paseo.workspaces.ref(reference).archive()),
    onSuccess: () => {
      toast.show(t("menus.workspaceArchived"), { variant: "success" });
      onClose();
    },
    onError,
  });

  const liveOrderedKeys = useMemo(() => {
    if (!reorderContext) return null;
    if (!savedProjectWorkspaceOrder?.length) return reorderContext.orderedKeys;
    return sortByCustomOrder(reorderContext.orderedKeys, (key) => key, savedProjectWorkspaceOrder);
  }, [reorderContext, savedProjectWorkspaceOrder]);

  const workspaceIndex = liveOrderedKeys ? liveOrderedKeys.indexOf(reference.key) : -1;
  const isPinned = Boolean(workspace?.pinnedAt);
  const rootItems = useMemo(
    () =>
      buildWorkspaceRootMenuItems({
        branch: workspace?.branch,
        isPinned,
        confirmArchive,
        archiving: archiveMutation.isPending,
        canMoveUp: Boolean(liveOrderedKeys && workspaceIndex > 0),
        canMoveDown: Boolean(
          liveOrderedKeys && workspaceIndex >= 0 && workspaceIndex < liveOrderedKeys.length - 1,
        ),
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
    [archiveMutation.isPending, confirmArchive, isPinned, liveOrderedKeys, t, workspace?.branch, workspaceIndex],
  );

  if (!workspace) return null;

  const busy = saving || pinMutation.isPending || labelMutation.isPending || archiveMutation.isPending;

  function submitAddLabel() {
    const trimmed = newLabelDraft.trim();
    if (!busy && trimmed) labelMutation.mutate({ label: trimmed, assigned: true });
  }

  function handleAction(action: WorkspaceRootMenuAction) {
    if (!workspace) return;
    switch (action) {
      case "copy-path":
        copyWithToast(workspace.directory, t("menus.workspacePathCopied"), toast, onClose);
        break;
      case "copy-branch":
        if (workspace.branch) copyWithToast(workspace.branch, t("menus.branchCopied"), toast, onClose);
        break;
      case "rename":
        onClose();
        onStartRename(reference);
        break;
      case "toggle-pin":
        pinMutation.mutate(!isPinned);
        break;
      case "labels":
        setPage("labels");
        break;
      case "move-up":
      case "move-down":
        if (reorderContext && liveOrderedKeys) {
          void onMoveWorkspacePosition(
            reorderContext.projectKey,
            reference.key,
            liveOrderedKeys,
            action === "move-up" ? -1 : 1,
          );
        }
        break;
      case "archive":
        setConfirmArchive(true);
        break;
      case "confirm-archive":
        archiveMutation.mutate();
        break;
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
          onToggleLabel={(label, assigned) => labelMutation.mutate({ label, assigned })}
          onSubmitAddLabel={submitAddLabel}
        />
      ) : (
        <MenuEntriesList entries={rootItems} disabled={busy} onSelect={handleAction} />
      )}
    </ContextMenu>
  );
}
