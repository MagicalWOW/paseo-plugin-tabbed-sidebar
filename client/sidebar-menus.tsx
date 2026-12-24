import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import {
  type PluginSidebarViewProps,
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
import type { WorkspaceTab } from "../shared/settings";
import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSubHeader,
  type MenuAnchor,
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
import { handleEnterKey } from "./ui-utils";

export interface ProjectMenuTarget {
  ref: ProjectRef;
  name: string;
  path: string;
  anchor: MenuAnchor;
}

export interface WorkspaceMenuTarget {
  ref: WorkspaceRef;
  anchor: MenuAnchor;
}

const staticStyles = StyleSheet.create({
  moveTabScroll: {
    maxHeight: 220,
  },
  labelsScroll: {
    maxHeight: 196,
  },
  emptyLabelsText: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 12,
  },
  addLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  addLabelInput: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: 1,
    fontSize: 12,
  },
  addLabelInputCompact: {
    paddingVertical: 8,
    minHeight: 40,
  },
  addLabelInputDefault: {
    paddingVertical: 5,
  },
  addLabelButton: {
    paddingHorizontal: 9,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  addLabelButtonCompact: {
    paddingVertical: 8,
    minHeight: 40,
  },
  addLabelButtonDefault: {
    paddingVertical: 5,
  },
  addLabelButtonText: {
    fontSize: 12,
    fontWeight: "500",
  },
  disabledOpacity: {
    opacity: 0.45,
  },
});

function selectWorkspaceMenu(workspace: PluginWorkspaceSnapshot) {
  return {
    directory: workspace.directory,
    branch: workspace.branch,
    pinnedAt: workspace.pinnedAt,
    labels: workspace.labels,
  };
}

export function ProjectContextMenu({
  target,
  currentTabId,
  tabs,
  projectIndex,
  projectCount,
  theme,
  compact,
  saving,
  onClose,
  onNewWorkspace,
  onAssignTab,
  onCreateTabForProject,
  onMovePosition,
}: {
  target: ProjectMenuTarget | null;
  currentTabId: string;
  tabs: readonly WorkspaceTab[];
  projectIndex: number;
  projectCount: number;
  theme: PluginSidebarViewProps["theme"];
  compact: boolean;
  saving: boolean;
  onClose: () => void;
  onNewWorkspace: (ref: ProjectRef) => void;
  onAssignTab: (projectKey: string, tabId: string) => Promise<void>;
  onCreateTabForProject: (project: { ref: ProjectRef; name: string }) => void;
  onMovePosition: (projectKey: string, direction: -1 | 1) => Promise<void>;
}) {
  const toast = useToast();
  const [page, setPage] = useState<"root" | "move-tab">("root");

  useEffect(() => {
    setPage("root");
  }, [target?.ref.key, target === null]);

  const rootItems = useMemo(
    () => buildProjectRootMenuItems({ projectIndex, projectCount }),
    [projectCount, projectIndex],
  );

  const moveTabDestinations = useMemo(
    () => buildMoveToTabItems({ tabs, currentTabId }),
    [currentTabId, tabs],
  );

  function handleProjectAction(action: ProjectRootMenuAction, currentTarget: ProjectMenuTarget) {
    switch (action) {
      case "new-workspace": {
        const ref = currentTarget.ref;
        onClose();
        onNewWorkspace(ref);
        break;
      }
      case "copy-path":
        void copyText(currentTarget.path)
          .then(() => {
            toast.show("Project path copied", { variant: "success" });
            onClose();
          })
          .catch((error) => {
            toast.error(formatError(error));
          });
        break;
      case "move-to-tab":
        setPage("move-tab");
        break;
      case "move-up":
        void onMovePosition(currentTarget.ref.key, -1);
        break;
      case "move-down":
        void onMovePosition(currentTarget.ref.key, 1);
        break;
    }
  }

  return (
    <ContextMenu
      open={Boolean(target)}
      anchor={target?.anchor ?? null}
      width={232}
      compact={compact}
      theme={theme}
      onClose={onClose}
    >
      {target ? (
        page === "root" ? (
          <View>
            {rootItems.map((entry) =>
              entry.kind === "separator" ? (
                <ContextMenuSeparator key={entry.id} theme={theme} />
              ) : (
                <ContextMenuItem
                  key={entry.id}
                  label={entry.label}
                  icon={entry.icon}
                  trailingIcon={entry.trailingIcon}
                  disabled={saving}
                  theme={theme}
                  compact={compact}
                  onPress={() => handleProjectAction(entry.id, target)}
                />
              ),
            )}
          </View>
        ) : (
          <View>
            <ContextMenuSubHeader
              title="Move to tab"
              theme={theme}
              compact={compact}
              onBack={() => setPage("root")}
            />
            <ScrollView bounces={false} style={staticStyles.moveTabScroll}>
              {moveTabDestinations.map((destination) => (
                <ContextMenuItem
                  key={destination.tabId}
                  label={destination.label}
                  trailingIcon={destination.checked ? "Check" : undefined}
                  disabled={saving || destination.disabled}
                  theme={theme}
                  compact={compact}
                  onPress={() => {
                    if (destination.disabled) return;
                    onClose();
                    void onAssignTab(target.ref.key, destination.tabId);
                  }}
                />
              ))}
            </ScrollView>
            <ContextMenuSeparator theme={theme} />
            <ContextMenuItem
              label="New tab…"
              icon="FolderPlus"
              disabled={saving}
              theme={theme}
              compact={compact}
              onPress={() => {
                const next = { ref: target.ref, name: target.name };
                onClose();
                onCreateTabForProject(next);
              }}
            />
          </View>
        )
      ) : null}
    </ContextMenu>
  );
}

function WorkspaceLabelsSubmenu({
  hostId,
  assignedLabels,
  busy,
  newLabelDraft,
  theme,
  compact,
  onBack,
  onChangeDraft,
  onToggleLabel,
  onSubmitAddLabel,
}: {
  hostId: string;
  assignedLabels: readonly string[];
  busy: boolean;
  newLabelDraft: string;
  theme: PluginSidebarViewProps["theme"];
  compact: boolean;
  onBack: () => void;
  onChangeDraft: (text: string) => void;
  onToggleLabel: (label: string, assigned: boolean) => void;
  onSubmitAddLabel: () => void;
}) {
  const hostLabelGroups = useWorkspaces({
    hosts: [hostId],
    groupBy: (item) => item.labels,
  });

  const allLabels = useMemo(
    () =>
      mergeWorkspaceLabels(
        assignedLabels,
        hostLabelGroups.map((group) => group.key),
      ),
    [assignedLabels, hostLabelGroups],
  );

  const canAddLabel = !busy && newLabelDraft.trim().length > 0;

  return (
    <View>
      <ContextMenuSubHeader title="Labels" theme={theme} compact={compact} onBack={onBack} />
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
                theme={theme}
                compact={compact}
                onPress={() => onToggleLabel(label, !isAssigned)}
              />
            );
          })}
        </ScrollView>
      ) : (
        <Text style={[staticStyles.emptyLabelsText, { color: theme.colors.foregroundMuted }]}>
          No labels yet
        </Text>
      )}
      <ContextMenuSeparator theme={theme} />
      <View style={staticStyles.addLabelRow}>
        <TextInput
          editable={!busy}
          value={newLabelDraft}
          onChangeText={onChangeDraft}
          onKeyPress={(event) => handleEnterKey(event, onSubmitAddLabel)}
          onSubmitEditing={onSubmitAddLabel}
          submitBehavior={Platform.OS === "web" ? undefined : "submit"}
          returnKeyType="done"
          placeholder="Add label…"
          placeholderTextColor={theme.colors.foregroundMuted}
          accessibilityLabel="Add workspace label"
          style={[
            staticStyles.addLabelInput,
            compact ? staticStyles.addLabelInputCompact : staticStyles.addLabelInputDefault,
            {
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface2,
              color: theme.colors.foreground,
            },
          ]}
        />
        <Pressable
          accessibilityRole="button"
          disabled={!canAddLabel}
          onPress={onSubmitAddLabel}
          style={[
            staticStyles.addLabelButton,
            compact ? staticStyles.addLabelButtonCompact : staticStyles.addLabelButtonDefault,
            {
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface2,
            },
            !canAddLabel ? staticStyles.disabledOpacity : null,
          ]}
        >
          <Text style={[staticStyles.addLabelButtonText, { color: theme.colors.foreground }]}>
            Add
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

function WorkspaceContextMenuContent({
  reference,
  theme,
  compact,
  onClose,
  onStartRename,
}: {
  reference: WorkspaceRef;
  theme: PluginSidebarViewProps["theme"];
  compact: boolean;
  onClose: () => void;
  onStartRename: (ref: WorkspaceRef) => void;
}) {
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
    if (!workspace) {
      onClose();
    }
  }, [onClose, workspace]);

  const pinMutation = useMutation({
    mutationFn: async (pinned: boolean) => {
      await paseo.workspaces.ref(reference).setPinned(pinned);
    },
    onSuccess: (_, pinned) => {
      toast.show(pinned ? "Workspace pinned" : "Workspace unpinned", { variant: "success" });
      onClose();
    },
    onError: (error) => {
      toast.error(formatError(error));
    },
  });

  const labelMutation = useMutation({
    mutationFn: async ({ label, assigned }: { label: string; assigned: boolean }) => {
      await paseo.workspaces.ref(reference).setLabel(label, { assigned });
    },
    onSuccess: (_, { label, assigned }) => {
      if (assigned) setNewLabelDraft("");
      toast.show(assigned ? `Added label "${label}"` : `Removed label "${label}"`, {
        variant: "success",
      });
    },
    onError: (error) => {
      toast.error(formatError(error));
    },
  });

  const archiveMutation = useMutation({
    mutationFn: async () => {
      await archiveWorkspace(() => paseo.workspaces.ref(reference).archive());
    },
    onSuccess: () => {
      toast.show("Workspace archived", { variant: "success" });
      onClose();
    },
    onError: (error) => {
      toast.error(formatError(error));
    },
  });

  const isPinned = Boolean(workspace?.pinnedAt);
  const rootItems = useMemo(
    () =>
      buildWorkspaceRootMenuItems({
        branch: workspace?.branch,
        isPinned,
        confirmArchive,
        archiving: archiveMutation.isPending,
      }),
    [archiveMutation.isPending, confirmArchive, isPinned, workspace?.branch],
  );

  if (!workspace) {
    return null;
  }

  const busy = pinMutation.isPending || labelMutation.isPending || archiveMutation.isPending;

  function submitAddLabel() {
    if (busy || newLabelDraft.trim().length === 0) return;
    labelMutation.mutate({ label: newLabelDraft.trim(), assigned: true });
  }

  function handleWorkspaceAction(action: WorkspaceRootMenuAction) {
    if (!workspace) return;
    switch (action) {
      case "copy-path":
        void copyText(workspace.directory)
          .then(() => {
            toast.show("Workspace path copied", { variant: "success" });
            onClose();
          })
          .catch((error) => {
            toast.error(formatError(error));
          });
        break;
      case "copy-branch":
        if (!workspace.branch) return;
        void copyText(workspace.branch)
          .then(() => {
            toast.show("Branch name copied", { variant: "success" });
            onClose();
          })
          .catch((error) => {
            toast.error(formatError(error));
          });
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
      case "archive":
        setConfirmArchive(true);
        break;
      case "confirm-archive":
        archiveMutation.mutate();
        break;
    }
  }

  if (page === "labels") {
    return (
      <WorkspaceLabelsSubmenu
        hostId={reference.hostId}
        assignedLabels={workspace.labels}
        busy={busy}
        newLabelDraft={newLabelDraft}
        theme={theme}
        compact={compact}
        onBack={() => setPage("root")}
        onChangeDraft={setNewLabelDraft}
        onToggleLabel={(label, assigned) => labelMutation.mutate({ label, assigned })}
        onSubmitAddLabel={submitAddLabel}
      />
    );
  }

  return (
    <View>
      {rootItems.map((entry) =>
        entry.kind === "separator" ? (
          <ContextMenuSeparator key={entry.id} theme={theme} />
        ) : (
          <ContextMenuItem
            key={entry.id}
            label={entry.label}
            icon={entry.icon}
            trailingIcon={entry.trailingIcon}
            danger={entry.danger}
            dangerFilled={entry.dangerFilled}
            disabled={busy}
            loading={entry.loading}
            accessibilityLabel={entry.accessibilityLabel}
            theme={theme}
            compact={compact}
            onPress={() => handleWorkspaceAction(entry.id)}
          />
        ),
      )}
    </View>
  );
}

export function WorkspaceContextMenu({
  target,
  theme,
  compact,
  onClose,
  onStartRename,
}: {
  target: WorkspaceMenuTarget | null;
  theme: PluginSidebarViewProps["theme"];
  compact: boolean;
  onClose: () => void;
  onStartRename: (ref: WorkspaceRef) => void;
}) {
  return (
    <ContextMenu
      open={Boolean(target)}
      anchor={target?.anchor ?? null}
      width={240}
      compact={compact}
      theme={theme}
      onClose={onClose}
    >
      {target ? (
        <WorkspaceContextMenuContent
          reference={target.ref}
          theme={theme}
          compact={compact}
          onClose={onClose}
          onStartRename={onStartRename}
        />
      ) : null}
    </ContextMenu>
  );
}
