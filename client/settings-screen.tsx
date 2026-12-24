import { type PluginSurfaceProps, useSettings } from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  addWorkspaceTab,
  deleteWorkspaceTab,
  moveWorkspaceTab,
  type TabbedWorkspacesSettings,
  tabbedWorkspacesSettings,
} from "../shared/settings";

const staticStyles = StyleSheet.create({
  root: {
    gap: 20,
  },
  errorText: {
    fontSize: 13,
  },
  tabActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  tabActionsWrap: {
    flexWrap: "wrap",
  },
  actionButton: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  actionButtonCompact: {
    minHeight: 40,
    minWidth: 48,
    paddingHorizontal: 12,
  },
  actionButtonText: {
    fontSize: 12,
  },
  actionButtonTextCompact: {
    fontSize: 13,
  },
  disabledOpacity: {
    opacity: 0.4,
  },
});

export function TabbedWorkspacesSettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const settings = useSettings(tabbedWorkspacesSettings);
  const toast = useToast();
  const [newTabDraft, setNewTabDraft] = useState("");
  const [inputResetKey, setInputResetKey] = useState(0);

  if (settings.status === "loading") {
    return (
      <SettingsSection title="Tabbed Workspaces">
        <SettingsCard>
          <SettingsRow label="Loading settings…" />
        </SettingsCard>
      </SettingsSection>
    );
  }

  if (settings.status === "error") {
    return (
      <SettingsSection title="Tabbed Workspaces">
        <SettingsCard>
          <SettingsAction
            label="Could not load settings"
            hint={settings.error}
            actionLabel="Retry"
            onPress={() => void settings.reload()}
          />
        </SettingsCard>
      </SettingsSection>
    );
  }

  if (settings.status === "invalid") {
    return (
      <SettingsSection title="Tabbed Workspaces">
        <SettingsCard>
          <SettingsAction
            label="Saved settings are invalid"
            hint={settings.error}
            actionLabel="Reset to defaults"
            disabled={settings.saving}
            onPress={() => void settings.reset()}
          />
        </SettingsCard>
      </SettingsSection>
    );
  }

  const values = settings.values;
  const revision = settings.revision;
  const compact = layout.compact;

  async function saveNext(
    next: TabbedWorkspacesSettings,
    successMessage?: string,
  ): Promise<boolean> {
    const ok = await settings.save(next, revision);
    if (ok && successMessage) {
      toast.show(successMessage, { variant: "success" });
    }
    return ok;
  }

  function countAssignedProjects(tabId: string): number {
    let count = 0;
    for (const assigned of Object.values(values.assignments)) {
      if (assigned === tabId) count += 1;
    }
    return count;
  }

  const buttonBaseStyle = [
    staticStyles.actionButton,
    compact ? staticStyles.actionButtonCompact : null,
  ];
  const buttonTextStyle = compact
    ? staticStyles.actionButtonTextCompact
    : staticStyles.actionButtonText;

  return (
    <View style={staticStyles.root}>
      {settings.saveError ? (
        <Text style={[staticStyles.errorText, { color: theme.colors.statusDanger }]}>
          Failed to save settings: {settings.saveError}
        </Text>
      ) : null}

      <SettingsSection title="Workspace display">
        <SettingsCard>
          <SettingsSelect
            label="Sort workspaces"
            hint="Drag workspaces in Custom mode to arrange them manually. Pinned workspaces stay first."
            value={values.sortWorkspacesBy}
            options={[
              { label: "Custom (drag & drop)", value: "custom" },
              { label: "Most recent activity", value: "recent" },
              { label: "Name (A–Z)", value: "name" },
            ]}
            disabled={settings.saving}
            onValueChange={(sortWorkspacesBy) => {
              void saveNext({
                ...values,
                sortWorkspacesBy: sortWorkspacesBy as TabbedWorkspacesSettings["sortWorkspacesBy"],
              });
            }}
          />
          <SettingsSwitch
            label="Nest child workspaces"
            hint="Off matches Paseo’s flat default workspace list. Turn on to indent dispatched sub-workspaces."
            value={values.nestChildWorkspaces}
            disabled={settings.saving}
            onValueChange={(nestChildWorkspaces) =>
              void saveNext({ ...values, nestChildWorkspaces })
            }
          />
          <SettingsSwitch
            label="Pinned section"
            hint="Group pinned workspaces at the top of the active tab."
            value={values.showPinnedSection}
            disabled={settings.saving}
            onValueChange={(showPinnedSection) =>
              void saveNext({ ...values, showPinnedSection })
            }
          />
          <SettingsSwitch
            label="Status text"
            hint="Show the current status label under each workspace title."
            value={values.showStatusText}
            disabled={settings.saving}
            onValueChange={(showStatusText) => void saveNext({ ...values, showStatusText })}
          />
          <SettingsSwitch
            label="Git branch"
            hint="Show the active git branch on workspace rows."
            value={values.showBranch}
            disabled={settings.saving}
            onValueChange={(showBranch) => void saveNext({ ...values, showBranch })}
          />
          <SettingsSwitch
            label="Diff stats"
            hint="Show added and removed line counts on workspace rows."
            value={values.showDiffStat}
            disabled={settings.saving}
            onValueChange={(showDiffStat) => void saveNext({ ...values, showDiffStat })}
          />
          <SettingsSwitch
            label="Labels"
            hint="Show assigned workspace labels on workspace rows."
            value={values.showLabels}
            disabled={settings.saving}
            onValueChange={(showLabels) => void saveNext({ ...values, showLabels })}
          />
          <SettingsSwitch
            label="Tab activity dots"
            hint="Show a colored dot on tabs with running, failed, or waiting workspaces."
            value={values.showTabActivityDots}
            disabled={settings.saving}
            onValueChange={(showTabActivityDots) =>
              void saveNext({ ...values, showTabActivityDots })
            }
          />
          <SettingsSwitch
            label="Show background workspaces"
            hint="Include background workspaces in the sidebar list."
            value={values.showBackgroundWorkspaces}
            disabled={settings.saving}
            onValueChange={(showBackgroundWorkspaces) =>
              void saveNext({ ...values, showBackgroundWorkspaces })
            }
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Tabs">
        <SettingsCard>
          <SettingsInput
            key={inputResetKey}
            label="Add tab"
            hint="New tabs start empty. Assign projects from the sidebar."
            initialValue=""
            placeholder="Tab name"
            disabled={settings.saving}
            onChangeText={setNewTabDraft}
          />
          {newTabDraft.trim().length > 0 ? (
            <SettingsAction
              label={`Create "${newTabDraft.trim()}"`}
              actionLabel={settings.saving ? "Creating…" : "Create tab"}
              disabled={settings.saving}
              onPress={() => {
                const created = addWorkspaceTab(values, newTabDraft);
                if (!created) return;
                void saveNext(created.next, `Created tab "${created.tab.name}"`).then((ok) => {
                  if (!ok) return;
                  setNewTabDraft("");
                  setInputResetKey((value) => value + 1);
                });
              }}
            />
          ) : null}

          {values.tabs.length === 0 ? (
            <SettingsRow
              label="No custom tabs yet"
              hint="Create a tab above or click + in the Tabbed workspaces sidebar."
            />
          ) : (
            values.tabs.map((tab, index) => {
              const assignedCount = countAssignedProjects(tab.id);
              return (
                <SettingsRow
                  key={tab.id}
                  label={tab.name}
                  hint={
                    assignedCount === 1
                      ? "1 assigned project"
                      : `${assignedCount} assigned projects`
                  }
                >
                  <View
                    style={[
                      staticStyles.tabActionsRow,
                      compact ? staticStyles.tabActionsWrap : null,
                    ]}
                  >
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Move ${tab.name} up`}
                      disabled={settings.saving || index === 0}
                      onPress={() => {
                        const next = moveWorkspaceTab(values, tab.id, -1);
                        if (next) void saveNext(next);
                      }}
                      style={[
                        ...buttonBaseStyle,
                        { borderColor: theme.colors.border },
                        settings.saving || index === 0 ? staticStyles.disabledOpacity : null,
                      ]}
                    >
                      <Text style={[buttonTextStyle, { color: theme.colors.foreground }]}>Up</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Move ${tab.name} down`}
                      disabled={settings.saving || index === values.tabs.length - 1}
                      onPress={() => {
                        const next = moveWorkspaceTab(values, tab.id, 1);
                        if (next) void saveNext(next);
                      }}
                      style={[
                        ...buttonBaseStyle,
                        { borderColor: theme.colors.border },
                        settings.saving || index === values.tabs.length - 1
                          ? staticStyles.disabledOpacity
                          : null,
                      ]}
                    >
                      <Text style={[buttonTextStyle, { color: theme.colors.foreground }]}>
                        Down
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${tab.name}`}
                      disabled={settings.saving}
                      onPress={() => {
                        void saveNext(
                          deleteWorkspaceTab(values, tab.id),
                          `Deleted tab "${tab.name}"`,
                        );
                      }}
                      style={[
                        ...buttonBaseStyle,
                        { borderColor: theme.colors.statusDanger },
                        settings.saving ? staticStyles.disabledOpacity : null,
                      ]}
                    >
                      <Text style={[buttonTextStyle, { color: theme.colors.statusDanger }]}>
                        Delete
                      </Text>
                    </Pressable>
                  </View>
                </SettingsRow>
              );
            })
          )}
        </SettingsCard>
      </SettingsSection>
    </View>
  );
}
