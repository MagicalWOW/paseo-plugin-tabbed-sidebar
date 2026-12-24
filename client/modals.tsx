import {
  type PluginSidebarViewProps,
  usePaseo,
  useWorkspace,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { Icon, Modal, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { formatError } from "../shared/errors";
import type { WorkspaceTab } from "../shared/settings";
import { handleEnterKey } from "./ui-utils";

const staticStyles = StyleSheet.create({
  bodyGap14: {
    gap: 14,
  },
  bodyGap16: {
    gap: 16,
  },
  sectionGap8: {
    gap: 8,
  },
  hintText: {
    fontSize: 13,
    lineHeight: 18,
  },
  smallHintText: {
    fontSize: 12,
    lineHeight: 17,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: "600",
  },
  largeInput: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 9,
    borderWidth: 1,
    fontSize: 15,
  },
  mediumInput: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    fontSize: 14,
  },
  inlineRow: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
  },
  actionsRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 10,
  },
  actionsRowCompactGap: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
  },
  secondaryButton: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
  },
  resetButton: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
  },
  primaryButton: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 8,
  },
  compactPrimaryButton: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
  },
  orderButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
  },
  dangerDivider: {
    borderTopWidth: 1,
    paddingTop: 14,
    gap: 8,
  },
  dangerButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  buttonText14: {
    fontSize: 14,
  },
  buttonText14Bold: {
    fontSize: 14,
    fontWeight: "600",
  },
  buttonText13: {
    fontSize: 13,
  },
  buttonText13Bold: {
    fontSize: 13,
    fontWeight: "600",
  },
  disabledOpacity: {
    opacity: 0.45,
  },
});

export function CreateTabModal({
  open,
  targetProjectName,
  theme,
  saving,
  onOpenChange,
  onCreate,
}: {
  open: boolean;
  targetProjectName?: string | null;
  theme: PluginSidebarViewProps["theme"];
  saving: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState("");

  useEffect(() => {
    if (open) setName("");
  }, [open]);

  const canCreate = name.trim().length > 0 && !saving;

  function submit() {
    if (!canCreate) return;
    void onCreate(name.trim());
  }

  return (
    <Modal
      title="New tab"
      icon={<Icon name="FolderPlus" size={18} color={theme.colors.foreground} />}
      open={open}
      onOpenChange={onOpenChange}
    >
      <Modal.Content>
        {open ? (
          <View style={staticStyles.bodyGap14}>
            <Text style={[staticStyles.hintText, { color: theme.colors.foregroundMuted }]}>
              {targetProjectName
                ? `Create a tab and move "${targetProjectName}" into it.`
                : "Create an empty tab, then drag projects onto it or use the project menu."}
            </Text>
            <TextInput
              autoFocus
              editable={!saving}
              value={name}
              onChangeText={setName}
              onKeyPress={(event) => handleEnterKey(event, submit)}
              onSubmitEditing={submit}
              submitBehavior={Platform.OS === "web" ? undefined : "submit"}
              returnKeyType="done"
              placeholder="Tab name"
              placeholderTextColor={theme.colors.foregroundMuted}
              accessibilityLabel="New tab name"
              style={[
                staticStyles.largeInput,
                {
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface1,
                  color: theme.colors.foreground,
                },
              ]}
            />
            <View style={staticStyles.actionsRow}>
              <Pressable
                accessibilityRole="button"
                disabled={saving}
                onPress={() => onOpenChange(false)}
                style={[
                  staticStyles.secondaryButton,
                  {
                    borderColor: theme.colors.border,
                    backgroundColor: theme.colors.surface1,
                  },
                ]}
              >
                <Text style={[staticStyles.buttonText14, { color: theme.colors.foreground }]}>
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={!canCreate}
                onPress={submit}
                style={[
                  staticStyles.primaryButton,
                  { backgroundColor: theme.colors.accent },
                  !canCreate ? staticStyles.disabledOpacity : null,
                ]}
              >
                <Text
                  style={[staticStyles.buttonText14Bold, { color: theme.colors.accentForeground }]}
                >
                  {saving ? "Creating…" : "Create tab"}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </Modal.Content>
    </Modal>
  );
}

export function ManageTabModal({
  tab,
  tabIndex,
  tabCount,
  theme,
  saving,
  onClose,
  onRename,
  onMove,
  onDelete,
}: {
  tab: WorkspaceTab | null;
  tabIndex: number;
  tabCount: number;
  theme: PluginSidebarViewProps["theme"];
  saving: boolean;
  onClose: () => void;
  onRename: (tabId: string, nextName: string) => Promise<void>;
  onMove: (tabId: string, direction: -1 | 1) => Promise<void>;
  onDelete: (tabId: string) => Promise<void>;
}) {
  const [name, setName] = useState(tab?.name ?? "");

  useEffect(() => {
    setName(tab?.name ?? "");
  }, [tab?.id, tab?.name]);

  const canSaveName = Boolean(tab) && name.trim().length > 0 && name.trim() !== tab?.name && !saving;

  function submitRename() {
    if (!tab || !canSaveName) return;
    void onRename(tab.id, name.trim());
  }

  return (
    <Modal
      title={tab ? `Manage "${tab.name}"` : "Manage tab"}
      icon={<Icon name="SlidersHorizontal" size={18} color={theme.colors.foreground} />}
      open={Boolean(tab)}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <Modal.Content>
        {tab ? (
          <View style={staticStyles.bodyGap16}>
            <View style={staticStyles.sectionGap8}>
              <Text style={[staticStyles.sectionLabel, { color: theme.colors.foregroundMuted }]}>
                Rename tab
              </Text>
              <View style={staticStyles.inlineRow}>
                <TextInput
                  editable={!saving}
                  value={name}
                  onChangeText={setName}
                  onKeyPress={(event) => handleEnterKey(event, submitRename)}
                  onSubmitEditing={submitRename}
                  submitBehavior={Platform.OS === "web" ? undefined : "submit"}
                  returnKeyType="done"
                  placeholder="Tab name"
                  placeholderTextColor={theme.colors.foregroundMuted}
                  accessibilityLabel="Tab name"
                  style={[
                    staticStyles.mediumInput,
                    {
                      borderColor: theme.colors.border,
                      backgroundColor: theme.colors.surface1,
                      color: theme.colors.foreground,
                    },
                  ]}
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={!canSaveName}
                  onPress={submitRename}
                  style={[
                    staticStyles.compactPrimaryButton,
                    { backgroundColor: theme.colors.accent },
                    !canSaveName ? staticStyles.disabledOpacity : null,
                  ]}
                >
                  <Text
                    style={[
                      staticStyles.buttonText13Bold,
                      { color: theme.colors.accentForeground },
                    ]}
                  >
                    Save
                  </Text>
                </Pressable>
              </View>
            </View>

            {tabCount > 1 ? (
              <View style={staticStyles.sectionGap8}>
                <Text style={[staticStyles.sectionLabel, { color: theme.colors.foregroundMuted }]}>
                  Order
                </Text>
                <View style={staticStyles.inlineRow}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={saving || tabIndex <= 0}
                    onPress={() => void onMove(tab.id, -1)}
                    style={[
                      staticStyles.orderButton,
                      {
                        borderColor: theme.colors.border,
                        backgroundColor: theme.colors.surface1,
                      },
                      saving || tabIndex <= 0 ? staticStyles.disabledOpacity : null,
                    ]}
                  >
                    <Icon name="ArrowLeft" size={14} color={theme.colors.foreground} />
                    <Text style={[staticStyles.buttonText13, { color: theme.colors.foreground }]}>
                      Move left
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={saving || tabIndex >= tabCount - 1}
                    onPress={() => void onMove(tab.id, 1)}
                    style={[
                      staticStyles.orderButton,
                      {
                        borderColor: theme.colors.border,
                        backgroundColor: theme.colors.surface1,
                      },
                      saving || tabIndex >= tabCount - 1 ? staticStyles.disabledOpacity : null,
                    ]}
                  >
                    <Text style={[staticStyles.buttonText13, { color: theme.colors.foreground }]}>
                      Move right
                    </Text>
                    <Icon name="ArrowRight" size={14} color={theme.colors.foreground} />
                  </Pressable>
                </View>
              </View>
            ) : null}

            <View style={[staticStyles.dangerDivider, { borderTopColor: theme.colors.border }]}>
              <Text style={[staticStyles.smallHintText, { color: theme.colors.foregroundMuted }]}>
                Deleting this tab moves its assigned projects back to Unassigned. Paseo projects
                and workspaces are not deleted.
              </Text>
              <Pressable
                accessibilityRole="button"
                disabled={saving}
                onPress={() => void onDelete(tab.id)}
                style={[
                  staticStyles.dangerButton,
                  { borderColor: theme.colors.statusDanger },
                ]}
              >
                <Icon name="Trash2" size={14} color={theme.colors.statusDanger} />
                <Text
                  style={[staticStyles.buttonText14Bold, { color: theme.colors.statusDanger }]}
                >
                  Delete tab
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </Modal.Content>
    </Modal>
  );
}

function RenameWorkspaceBody({
  reference,
  theme,
  onClose,
}: {
  reference: WorkspaceRef;
  theme: PluginSidebarViewProps["theme"];
  onClose: () => void;
}) {
  const workspace = useWorkspace(reference, (w) => ({
    id: w.id,
    name: w.name,
    title: w.title,
  }));
  const paseo = usePaseo();
  const toast = useToast();
  const [titleDraft, setTitleDraft] = useState("");

  useEffect(() => {
    if (workspace) {
      setTitleDraft(workspace.title ?? workspace.name);
    }
  }, [workspace?.id]);

  const renameMutation = useMutation({
    mutationFn: async (nextTitle: string | null) => {
      await paseo.workspaces.ref(reference).setTitle(nextTitle);
    },
    onSuccess: (_, nextTitle) => {
      toast.show(nextTitle ? "Workspace renamed" : "Workspace title reset", { variant: "success" });
      onClose();
    },
    onError: (error) => {
      toast.error(formatError(error));
    },
  });

  if (!workspace) {
    return (
      <Text style={[staticStyles.buttonText13, { color: theme.colors.foregroundMuted }]}>
        Workspace is no longer available.
      </Text>
    );
  }

  const currentDisplayTitle = workspace.title ?? workspace.name;
  const canRename =
    !renameMutation.isPending &&
    titleDraft.trim().length > 0 &&
    titleDraft.trim() !== currentDisplayTitle;

  function submit() {
    if (!canRename) return;
    renameMutation.mutate(titleDraft.trim());
  }

  return (
    <View style={staticStyles.bodyGap14}>
      <TextInput
        autoFocus
        editable={!renameMutation.isPending}
        value={titleDraft}
        onChangeText={setTitleDraft}
        onKeyPress={(event) => handleEnterKey(event, submit)}
        onSubmitEditing={submit}
        submitBehavior={Platform.OS === "web" ? undefined : "submit"}
        returnKeyType="done"
        placeholder="Workspace title"
        placeholderTextColor={theme.colors.foregroundMuted}
        accessibilityLabel="Workspace title"
        style={[
          staticStyles.largeInput,
          {
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface1,
            color: theme.colors.foreground,
          },
        ]}
      />
      <View style={staticStyles.actionsRowCompactGap}>
        {workspace.title ? (
          <Pressable
            accessibilityRole="button"
            disabled={renameMutation.isPending}
            onPress={() => renameMutation.mutate(null)}
            style={[
              staticStyles.resetButton,
              {
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface1,
              },
            ]}
          >
            <Text style={[staticStyles.buttonText14, { color: theme.colors.foreground }]}>
              Reset
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          disabled={renameMutation.isPending}
          onPress={onClose}
          style={[
            staticStyles.secondaryButton,
            {
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface1,
            },
          ]}
        >
          <Text style={[staticStyles.buttonText14, { color: theme.colors.foreground }]}>Cancel</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={!canRename}
          onPress={submit}
          style={[
            staticStyles.primaryButton,
            { backgroundColor: theme.colors.accent },
            !canRename ? staticStyles.disabledOpacity : null,
          ]}
        >
          <Text style={[staticStyles.buttonText14Bold, { color: theme.colors.accentForeground }]}>
            {renameMutation.isPending ? "Saving…" : "Save"}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

export function RenameWorkspaceModal({
  reference,
  theme,
  onClose,
}: {
  reference: WorkspaceRef | null;
  theme: PluginSidebarViewProps["theme"];
  onClose: () => void;
}) {
  return (
    <Modal
      title="Rename workspace"
      icon={<Icon name="Pencil" size={18} color={theme.colors.foreground} />}
      open={Boolean(reference)}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <Modal.Content>
        {reference ? (
          <RenameWorkspaceBody reference={reference} theme={theme} onClose={onClose} />
        ) : null}
      </Modal.Content>
    </Modal>
  );
}
