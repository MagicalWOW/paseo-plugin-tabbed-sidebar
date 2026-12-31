import { type PluginSurfaceProps, useSettings, useTranslation } from "@getpaseo/plugin/client";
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
  type TabbedSidebarSettings,
  tabbedSidebarSettings,
} from "../shared/settings";
import { useAsyncAction, useSerializedSettingsSave } from "./sidebar-ui";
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
  errorRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  errorText: { flex: 1 },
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

export function TabbedSidebarSettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const { t } = useTranslation(messages);
  const settings = useSettings(tabbedSidebarSettings);
  const toast = useToast();
  const [newTabDraft, setNewTabDraft] = useState("");
  const [inputResetKey, setInputResetKey] = useState(0);
  const { busy: creatingTab, run: runCreate } = useAsyncAction();
  const typography = useMemo(() => computeSidebarTypography(theme), [theme]);
  const enqueueHostSave = useSerializedSettingsSave(settings);

  const assignments = settings.status === "ready" ? settings.values.assignments : null;
  const assignedCountsByTab = useMemo(() => {
    const counts = new Map<string, number>();
    if (!assignments) return counts;
    for (const tabId of Object.values(assignments)) counts.set(tabId, (counts.get(tabId) ?? 0) + 1);
    return counts;
  }, [assignments]);

  if (settings.status !== "ready") {
    return (
      <SettingsSection title={t("settings.sectionTitle")}>
        <SettingsCard>
          {settings.status === "loading" ? (
            <SettingsRow label={t("settings.loading")} />
          ) : (
            <SettingsAction
              label={t(settings.status === "error" ? "settings.loadError" : "settings.invalidTitle")}
              hint={settings.error}
              error={settings.saveError}
              actionLabel={t(settings.status === "error" ? "settings.retry" : "settings.resetToDefaults")}
              disabled={settings.status === "invalid" && settings.saving}
              onPress={() => void (settings.status === "error" ? settings.reload() : settings.reset())}
            />
          )}
        </SettingsCard>
      </SettingsSection>
    );
  }

  const { values, saving } = settings;
  const compact = layout.compact;
  const buttonFontSize = compact ? typography.tab : typography.sm;

  async function saveUpdate(
    updater: (current: TabbedSidebarSettings) => TabbedSidebarSettings | null,
    successMessage?: string | (() => string | undefined),
  ): Promise<boolean> {
    const ok = await enqueueHostSave(updater);
    if (ok && successMessage) {
      const msg = typeof successMessage === "function" ? successMessage() : successMessage;
      if (msg) toast.show(msg, { variant: "success" });
    }
    return ok;
  }

  const renderSwitch = (key: BooleanSettingKey) => (
    <SettingsSwitch
      key={key}
      label={t(`settings.${key}.label`)}
      hint={t(`settings.${key}.hint`)}
      value={values[key]}
      disabled={saving}
      onValueChange={(value) => void saveUpdate((cur) => (cur[key] === value ? null : { ...cur, [key]: value }))}
    />
  );

  const renderSelect = <K extends "sortWorkspacesBy" | "density" | "showHostBadge">(
    field: K,
    label: string,
    hint: string,
    options: readonly { label: string; value: TabbedSidebarSettings[K] }[],
  ) => (
    <SettingsSelect
      label={label}
      hint={hint}
      value={values[field]}
      options={options}
      disabled={saving}
      onValueChange={(nextValue) =>
        void saveUpdate((cur) => (cur[field] === nextValue ? null : { ...cur, [field]: nextValue }))
      }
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
      <Text style={{ fontSize: buttonFontSize, color: danger ? theme.colors.statusDanger : theme.colors.foreground }}>
        {label}
      </Text>
    </Pressable>
  );

  return (
    <View style={staticStyles.root}>
      {settings.saveError ? (
        <View style={staticStyles.errorRow}>
          <Text style={[staticStyles.errorText, { fontSize: typography.tab, color: theme.colors.statusDanger }]}>
            {t("settings.saveFailed", { error: settings.saveError })}
          </Text>
          {renderTabAction(t("settings.retry"), t("settings.retry"), saving, () => void settings.reload())}
        </View>
      ) : null}

      <SettingsSection title={t("settings.navigationAndTabs")}>
        <SettingsCard>{NAV_SWITCHES.map(renderSwitch)}</SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settings.workspaceDisplay")}>
        <SettingsCard>
          {renderSelect("sortWorkspacesBy", t("settings.sortWorkspaces.label"), t("settings.sortWorkspaces.hint"), [
            { label: t("settings.sortWorkspaces.custom"), value: "custom" },
            { label: t("settings.sortWorkspaces.recent"), value: "recent" },
            { label: t("settings.sortWorkspaces.name"), value: "name" },
          ])}
          {renderSelect("density", t("settings.density.label"), t("settings.density.hint"), [
            { label: t("settings.density.compact"), value: "compact" },
            { label: t("settings.density.comfortable"), value: "comfortable" },
          ])}
          {DISPLAY_SWITCHES.map(renderSwitch)}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settings.multiHost")}>
        <SettingsCard>
          {renderSelect("showHostBadge", t("settings.showHostBadge.label"), t("settings.showHostBadge.hint"), [
            { label: t("settings.showHostBadge.off"), value: "off" },
            { label: t("settings.showHostBadge.auto"), value: "auto" },
            { label: t("settings.showHostBadge.always"), value: "always" },
          ])}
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
              actionLabel={t(creatingTab ? "settings.addTab.creating" : "settings.addTab.createAction")}
              disabled={saving || creatingTab}
              onPress={() => {
                if (saving) return;
                const draft = newTabDraft;
                void runCreate(async () => {
                  let createdName: string | undefined;
                  const ok = await saveUpdate(
                    (cur) => {
                      const created = addWorkspaceTab(cur, draft);
                      if (!created) return null;
                      createdName = created.tab.name;
                      return created.next;
                    },
                    () => (createdName ? t("settings.addTab.createdToast", { name: createdName }) : undefined),
                  );
                  if (ok && createdName) {
                    setNewTabDraft("");
                    setInputResetKey((v) => v + 1);
                  }
                });
              }}
            />
          ) : null}

          {values.tabs.length === 0 ? (
            <SettingsRow label={t("settings.noCustomTabs.label")} hint={t("settings.noCustomTabs.hint")} />
          ) : (
            values.tabs.map((tab, index) => {
              const colorHex = resolveTabColorHex(tab.color);
              return (
                <SettingsRow
                  key={tab.id}
                  label={tab.emoji ? `${tab.emoji} ${tab.name}` : tab.name}
                  hint={t("settings.assignedProjects", { count: assignedCountsByTab.get(tab.id) ?? 0 })}
                >
                  <View style={[staticStyles.tabActionsRow, compact ? staticStyles.tabActionsWrap : null]}>
                    {tab.icon ? (
                      <Icon name={tab.icon} size={14} color={colorHex ?? theme.colors.foregroundMuted} />
                    ) : colorHex ? (
                      <View style={[staticStyles.tabColorSwatch, { backgroundColor: colorHex }]} />
                    ) : null}
                    {renderTabAction(
                      t("settings.tabUp"),
                      t("settings.moveTabUpA11y", { name: tab.name }),
                      saving || index === 0,
                      () => void saveUpdate((cur) => moveWorkspaceTab(cur, tab.id, -1)),
                    )}
                    {renderTabAction(
                      t("settings.tabDown"),
                      t("settings.moveTabDownA11y", { name: tab.name }),
                      saving || index === values.tabs.length - 1,
                      () => void saveUpdate((cur) => moveWorkspaceTab(cur, tab.id, 1)),
                    )}
                    {renderTabAction(
                      t("settings.tabDelete"),
                      t("settings.deleteTabA11y", { name: tab.name }),
                      saving,
                      () =>
                        void saveUpdate(
                          (cur) => deleteWorkspaceTab(cur, tab.id),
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
