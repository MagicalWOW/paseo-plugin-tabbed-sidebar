import {
  type PluginSurfaceProps,
  useSettings,
  useTranslation,
} from "@getpaseo/plugin/client";
import {
  Icon,
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  addWorkspaceTab,
  deleteWorkspaceTab,
  moveWorkspaceTab,
  type TabbedWorkspacesSettings,
  tabbedWorkspacesSettings,
} from "../shared/settings";
import { computeSidebarTypography, resolveTabColorHex } from "./theme-metrics";
import { messages } from "./translations";

const NAV_SWITCHES = ["followActiveWorkspace", "compactTabs", "showTabActivityDots"] as const;
const DISPLAY_SWITCHES = [
  "nestChildWorkspaces",
  "showPinnedSection",
  "showStatusText",
  "showBranch",
  "showDiffStat",
  "showLabels",
  "showLastActivity",
  "showBackgroundWorkspaces",
] as const;

type BooleanSettingKey =
  | (typeof NAV_SWITCHES)[number]
  | (typeof DISPLAY_SWITCHES)[number]
  | "groupUnassignedByHost";

const staticStyles = StyleSheet.create({
  root: { gap: 20 },
  tabActionsRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  tabActionsWrap: { flexWrap: "wrap" },
  tabColorSwatch: { width: 10, height: 10, borderRadius: 5 },
  actionButton: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  actionButtonCompact: { minHeight: 40, minWidth: 48, paddingHorizontal: 12 },
  disabledOpacity: { opacity: 0.4 },
});

export function TabbedWorkspacesSettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const { t } = useTranslation(messages);
  const settings = useSettings(tabbedWorkspacesSettings);
  const toast = useToast();
  const [newTabDraft, setNewTabDraft] = useState("");
  const [inputResetKey, setInputResetKey] = useState(0);
  const typography = useMemo(() => computeSidebarTypography(theme), [theme]);

  const assignedCountsByTab = useMemo(() => {
    const counts = new Map<string, number>();
    if (settings.status !== "ready") return counts;
    for (const tabId of Object.values(settings.values.assignments)) {
      counts.set(tabId, (counts.get(tabId) ?? 0) + 1);
    }
    return counts;
  }, [settings.status === "ready" ? settings.values.assignments : null]);

  if (settings.status !== "ready") {
    return (
      <SettingsSection title={t("settings.sectionTitle")}>
        <SettingsCard>
          {settings.status === "loading" ? (
            <SettingsRow label={t("settings.loading")} />
          ) : settings.status === "error" ? (
            <SettingsAction
              label={t("settings.loadError")}
              hint={settings.error}
              actionLabel={t("settings.retry")}
              onPress={() => void settings.reload()}
            />
          ) : (
            <SettingsAction
              label={t("settings.invalidTitle")}
              hint={settings.error}
              actionLabel={t("settings.resetToDefaults")}
              disabled={settings.saving}
              onPress={() => void settings.reset()}
            />
          )}
        </SettingsCard>
      </SettingsSection>
    );
  }

  const { values, revision, saving } = settings;
  const compact = layout.compact;
  const buttonFontSize = compact ? typography.tab : typography.sm;

  async function saveNext(
    next: TabbedWorkspacesSettings,
    successMessage?: string,
  ): Promise<boolean> {
    const ok = await settings.save(next, revision);
    if (ok && successMessage) toast.show(successMessage, { variant: "success" });
    return ok;
  }

  const renderSwitch = (key: BooleanSettingKey) => (
    <SettingsSwitch
      key={key}
      label={t(`settings.${key}.label`)}
      hint={t(`settings.${key}.hint`)}
      value={values[key]}
      disabled={saving}
      onValueChange={(value) => void saveNext({ ...values, [key]: value })}
    />
  );

  const renderTabAction = (
    label: string,
    a11yLabel: string,
    disabled: boolean,
    onPress: () => void,
    danger = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      disabled={disabled}
      onPress={onPress}
      style={[
        staticStyles.actionButton,
        compact ? staticStyles.actionButtonCompact : null,
        { borderColor: danger ? theme.colors.statusDanger : theme.colors.border },
        disabled ? staticStyles.disabledOpacity : null,
      ]}
    >
      <Text
        style={{
          fontSize: buttonFontSize,
          color: danger ? theme.colors.statusDanger : theme.colors.foreground,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );

  return (
    <View style={staticStyles.root}>
      {settings.saveError ? (
        <Text style={{ fontSize: typography.tab, color: theme.colors.statusDanger }}>
          {t("settings.saveFailed", { error: settings.saveError })}
        </Text>
      ) : null}

      <SettingsSection title={t("settings.navigationAndTabs")}>
        <SettingsCard>{NAV_SWITCHES.map(renderSwitch)}</SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settings.workspaceDisplay")}>
        <SettingsCard>
          <SettingsSelect
            label={t("settings.sortWorkspaces.label")}
            hint={t("settings.sortWorkspaces.hint")}
            value={values.sortWorkspacesBy}
            options={[
              { label: t("settings.sortWorkspaces.custom"), value: "custom" },
              { label: t("settings.sortWorkspaces.recent"), value: "recent" },
              { label: t("settings.sortWorkspaces.name"), value: "name" },
            ]}
            disabled={saving}
            onValueChange={(sortWorkspacesBy) => void saveNext({ ...values, sortWorkspacesBy })}
          />
          <SettingsSelect
            label={t("settings.density.label")}
            hint={t("settings.density.hint")}
            value={values.density}
            options={[
              { label: t("settings.density.compact"), value: "compact" },
              { label: t("settings.density.comfortable"), value: "comfortable" },
            ]}
            disabled={saving}
            onValueChange={(density) => void saveNext({ ...values, density })}
          />
          {DISPLAY_SWITCHES.map(renderSwitch)}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settings.multiHost")}>
        <SettingsCard>
          <SettingsSelect
            label={t("settings.showHostBadge.label")}
            hint={t("settings.showHostBadge.hint")}
            value={values.showHostBadge}
            options={[
              { label: t("settings.showHostBadge.off"), value: "off" },
              { label: t("settings.showHostBadge.auto"), value: "auto" },
              { label: t("settings.showHostBadge.always"), value: "always" },
            ]}
            disabled={saving}
            onValueChange={(showHostBadge) => void saveNext({ ...values, showHostBadge })}
          />
          {renderSwitch("groupUnassignedByHost")}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settings.tabsSection")}>
        <SettingsCard>
          <SettingsInput
            key={inputResetKey}
            label={t("settings.addTab.label")}
            hint={t("settings.addTab.hint")}
            initialValue=""
            placeholder={t("settings.addTab.placeholder")}
            disabled={saving}
            onChangeText={setNewTabDraft}
          />
          {newTabDraft.trim().length > 0 ? (
            <SettingsAction
              label={t("settings.addTab.createLabel", { name: newTabDraft.trim() })}
              actionLabel={saving ? t("settings.addTab.creating") : t("settings.addTab.createAction")}
              disabled={saving}
              onPress={() => {
                const created = addWorkspaceTab(values, newTabDraft);
                if (!created) return;
                void saveNext(
                  created.next,
                  t("settings.addTab.createdToast", { name: created.tab.name }),
                ).then((ok) => {
                  if (!ok) return;
                  setNewTabDraft("");
                  setInputResetKey((v) => v + 1);
                });
              }}
            />
          ) : null}

          {values.tabs.length === 0 ? (
            <SettingsRow
              label={t("settings.noCustomTabs.label")}
              hint={t("settings.noCustomTabs.hint")}
            />
          ) : (
            values.tabs.map((tab, index) => {
              const colorHex = resolveTabColorHex(tab.color);
              return (
                <SettingsRow
                  key={tab.id}
                  label={tab.emoji ? `${tab.emoji} ${tab.name}` : tab.name}
                  hint={t("settings.assignedProjects", {
                    count: assignedCountsByTab.get(tab.id) ?? 0,
                  })}
                >
                  <View
                    style={[
                      staticStyles.tabActionsRow,
                      compact ? staticStyles.tabActionsWrap : null,
                    ]}
                  >
                    {tab.icon ? (
                      <Icon
                        name={tab.icon}
                        size={14}
                        color={colorHex ?? theme.colors.foregroundMuted}
                      />
                    ) : colorHex ? (
                      <View style={[staticStyles.tabColorSwatch, { backgroundColor: colorHex }]} />
                    ) : null}
                    {renderTabAction(
                      t("settings.tabUp"),
                      t("settings.moveTabUpA11y", { name: tab.name }),
                      saving || index === 0,
                      () => {
                        const next = moveWorkspaceTab(values, tab.id, -1);
                        if (next) void saveNext(next);
                      },
                    )}
                    {renderTabAction(
                      t("settings.tabDown"),
                      t("settings.moveTabDownA11y", { name: tab.name }),
                      saving || index === values.tabs.length - 1,
                      () => {
                        const next = moveWorkspaceTab(values, tab.id, 1);
                        if (next) void saveNext(next);
                      },
                    )}
                    {renderTabAction(
                      t("settings.tabDelete"),
                      t("settings.deleteTabA11y", { name: tab.name }),
                      saving,
                      () =>
                        void saveNext(
                          deleteWorkspaceTab(values, tab.id),
                          t("settings.deletedTabToast", { name: tab.name }),
                        ),
                      true,
                    )}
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
