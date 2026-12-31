import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { PluginTranslationRuntime } from "../node_modules/@getpaseo/plugin/dist/client/translations.js";
import {
  clearPendingSidebarAction,
  dispatchSidebarAction,
  registerSidebarActionListener,
} from "../client/sidebar-actions.ts";
import {
  applyScopedProjectOrder,
  compareAttentionWorkspaces,
  cycleVisibleTabId,
  getProjectReorderGroupKeys,
  getVisibleTabIds,
  groupProjectsByHost,
  isArchivableDoneWorkspace,
  isStandaloneWorkspace,
  resolveWorkspaceLocation,
  selectArchivableDoneWorkspaces,
  selectNextAttentionWorkspace,
  shallowEqualRecord,
  shouldAutoFollowWorkspace,
  shouldShowEmptyState,
} from "../client/sidebar-helpers.ts";
import {
  computeSidebarDensityMetrics,
  computeSidebarTypography,
  resolveTabColorHex,
  withHexAlpha,
} from "../client/theme-metrics.ts";
import { getRelativeTimeParts } from "../client/time-utils.ts";
import { messages } from "../client/translations.ts";
import { NO_PROJECT_SECTION_KEY, TAB_COLOR_KEYS, UNASSIGNED_TAB_ID } from "../shared/settings.ts";

function makeRef(kind, hostId, id) {
  return { kind, hostId, id, key: `${hostId}:${id}` };
}

function makeWorkspaceCandidate(overrides = {}) {
  const hostId = overrides.hostId ?? "host-a";
  const id = overrides.id ?? "w1";
  return {
    ref: makeRef("workspace", hostId, id),
    project: "project" in overrides ? overrides.project : makeRef("project", hostId, "p1"),
    archivingAt: null,
    background: false,
    pinnedAt: null,
    indicator: "done",
    title: null,
    name: id,
    branch: null,
    lastPromptAt: "2026-12-27T09:00:00Z",
    createdAt: "2026-12-27T08:00:00Z",
    ...overrides,
  };
}

describe("standalone workspaces and location resolution", () => {
  test("detects standalone workspaces and resolves tab and section locations", () => {
    const knownProjects = new Set(["host-a:p1", "host-b:p2"]);
    const validTabs = new Set(["work"]);
    const assignments = { "host-a:p1": "work", "host-b:p2": "deleted-tab" };

    const assignedWorkspace = { project: makeRef("project", "host-a", "p1") };
    const unassignedWorkspace = { project: makeRef("project", "host-b", "p2") };
    const orphanProjectWorkspace = { project: makeRef("project", "host-a", "p-unknown") };
    const nullProjectWorkspace = { project: null };

    assert.equal(isStandaloneWorkspace(assignedWorkspace, knownProjects), false);
    assert.equal(isStandaloneWorkspace(orphanProjectWorkspace, knownProjects), true);
    assert.equal(isStandaloneWorkspace(nullProjectWorkspace, knownProjects), true);

    assert.deepEqual(
      resolveWorkspaceLocation(assignedWorkspace, knownProjects, assignments, validTabs),
      { tabId: "work", sectionKey: "host-a:p1" },
    );
    assert.deepEqual(
      resolveWorkspaceLocation(unassignedWorkspace, knownProjects, assignments, validTabs),
      { tabId: UNASSIGNED_TAB_ID, sectionKey: "host-b:p2" },
    );
    assert.deepEqual(
      resolveWorkspaceLocation(orphanProjectWorkspace, knownProjects, assignments, validTabs),
      { tabId: UNASSIGNED_TAB_ID, sectionKey: NO_PROJECT_SECTION_KEY },
    );
    assert.deepEqual(
      resolveWorkspaceLocation(nullProjectWorkspace, knownProjects, assignments, validTabs),
      { tabId: UNASSIGNED_TAB_ID, sectionKey: NO_PROJECT_SECTION_KEY },
    );
  });
});

describe("bulk archive done workspaces selection", () => {
  test("selects only done non-pinned non-active non-archiving workspaces in target project", () => {
    const p1 = makeRef("project", "host-a", "p1");
    const p2 = makeRef("project", "host-a", "p2");

    const workspaces = [
      makeWorkspaceCandidate({ id: "done-1", project: p1, indicator: "done" }),
      makeWorkspaceCandidate({ id: "done-active", project: p1, indicator: "done" }),
      makeWorkspaceCandidate({ id: "done-pinned", project: p1, indicator: "done", pinnedAt: "2026-12-27T08:00:00Z" }),
      makeWorkspaceCandidate({ id: "done-archiving", project: p1, indicator: "done", archivingAt: "2026-12-27T08:00:00Z" }),
      makeWorkspaceCandidate({ id: "done-bg", project: p1, indicator: "done", background: true }),
      makeWorkspaceCandidate({ id: "running", project: p1, indicator: "running" }),
      makeWorkspaceCandidate({ id: "needs-input", project: p1, indicator: "needs_input" }),
      makeWorkspaceCandidate({ id: "waiting", project: p1, indicator: "waiting" }),
      makeWorkspaceCandidate({ id: "failed", project: p1, indicator: "failed" }),
      makeWorkspaceCandidate({ id: "attention", project: p1, indicator: "attention" }),
      makeWorkspaceCandidate({ id: "other-project", project: p2, indicator: "done" }),
      makeWorkspaceCandidate({ id: "standalone-done", project: null, indicator: "done" }),
    ];

    const defaultSelection = selectArchivableDoneWorkspaces(workspaces, {
      projectKey: p1.key,
      activeWorkspaceKey: "host-a:done-active",
      showBackgroundWorkspaces: false,
    });
    assert.deepEqual(
      defaultSelection.map((w) => w.name),
      ["done-1"],
    );

    const withBackground = selectArchivableDoneWorkspaces(workspaces, {
      projectKey: p1.key,
      activeWorkspaceKey: "host-a:done-active",
      showBackgroundWorkspaces: true,
    });
    assert.deepEqual(
      withBackground.map((w) => w.name),
      ["done-1", "done-bg"],
    );

    const noActiveSelection = selectArchivableDoneWorkspaces(workspaces, {
      projectKey: p1.key,
      activeWorkspaceKey: null,
      showBackgroundWorkspaces: false,
    });
    assert.deepEqual(
      noActiveSelection.map((w) => w.name),
      ["done-1", "done-active"],
    );
  });
});

describe("tab navigation and attention jump helpers", () => {
  test("getVisibleTabIds and cycleVisibleTabId wrap cleanly in both directions", () => {
    const tabs = [{ id: "work" }, { id: "oss" }];
    const withUnassigned = getVisibleTabIds({ tabs, showUnassigned: true });
    assert.deepEqual(withUnassigned, [UNASSIGNED_TAB_ID, "work", "oss"]);

    assert.equal(cycleVisibleTabId(withUnassigned, UNASSIGNED_TAB_ID, 1), "work");
    assert.equal(cycleVisibleTabId(withUnassigned, "oss", 1), UNASSIGNED_TAB_ID);
    assert.equal(cycleVisibleTabId(withUnassigned, UNASSIGNED_TAB_ID, -1), "oss");
    assert.equal(cycleVisibleTabId(withUnassigned, "missing", 1), UNASSIGNED_TAB_ID);
    assert.equal(cycleVisibleTabId([], "work", 1), null);
    assert.equal(cycleVisibleTabId(["only"], "only", 1), "only");

    assert.deepEqual(getVisibleTabIds({ tabs, showUnassigned: false }), ["work", "oss"]);
  });

  test("selectNextAttentionWorkspace prioritizes failed > needs_input > attention, breaks ties, respects visibility, and cycles past active", () => {
    const workspaces = [
      makeWorkspaceCandidate({ id: "done", indicator: "done" }),
      makeWorkspaceCandidate({ id: "running", indicator: "running" }),
      makeWorkspaceCandidate({ id: "waiting", indicator: "waiting" }),
      makeWorkspaceCandidate({ id: "archiving-fail", indicator: "failed", archivingAt: "2026-12-27T09:06:00Z" }),
      makeWorkspaceCandidate({ id: "att", indicator: "attention", lastPromptAt: "2026-12-27T09:05:00Z" }),
      makeWorkspaceCandidate({ id: "input-old", indicator: "needs_input", lastPromptAt: "2026-12-27T09:02:00Z" }),
      makeWorkspaceCandidate({ id: "input-new", indicator: "needs_input", lastPromptAt: "2026-12-27T09:04:00Z" }),
      makeWorkspaceCandidate({ id: "fail", indicator: "failed", lastPromptAt: "2026-12-27T09:01:00Z" }),
      makeWorkspaceCandidate({ id: "bg-fail", indicator: "failed", background: true, lastPromptAt: "2026-12-27T09:09:00Z" }),
    ];

    assert.equal(
      selectNextAttentionWorkspace(workspaces, {
        activeWorkspaceKey: null,
        showBackgroundWorkspaces: false,
      })?.name,
      "fail",
    );
    assert.equal(
      selectNextAttentionWorkspace(workspaces, {
        activeWorkspaceKey: "host-a:fail",
        showBackgroundWorkspaces: false,
      })?.name,
      "input-new",
    );
    assert.equal(
      selectNextAttentionWorkspace(workspaces, {
        activeWorkspaceKey: "host-a:input-new",
        showBackgroundWorkspaces: false,
      })?.name,
      "input-old",
    );
    assert.equal(
      selectNextAttentionWorkspace(workspaces, {
        activeWorkspaceKey: "host-a:input-old",
        showBackgroundWorkspaces: false,
      })?.name,
      "att",
    );
    assert.equal(
      selectNextAttentionWorkspace(workspaces, {
        activeWorkspaceKey: "host-a:att",
        showBackgroundWorkspaces: false,
      })?.name,
      "fail",
    );

    assert.equal(
      selectNextAttentionWorkspace(workspaces, {
        activeWorkspaceKey: null,
        showBackgroundWorkspaces: true,
      })?.name,
      "bg-fail",
    );

    const single = [makeWorkspaceCandidate({ id: "only-att", indicator: "needs_input" })];
    assert.equal(
      selectNextAttentionWorkspace(single, {
        activeWorkspaceKey: "host-a:only-att",
        showBackgroundWorkspaces: false,
      })?.name,
      "only-att",
    );

    assert.equal(
      selectNextAttentionWorkspace([makeWorkspaceCandidate({ id: "ok", indicator: "done" })], {
        activeWorkspaceKey: null,
        showBackgroundWorkspaces: false,
      }),
      null,
    );
  });

  test("sidebar action bus dispatches immediately when mounted, queues latest until mount, and supports clearing", async () => {
    clearPendingSidebarAction();
    const received = [];
    let activatedCount = 0;

    dispatchSidebarAction({ type: "tab.next" }, () => {
      activatedCount += 1;
    });
    dispatchSidebarAction({ type: "tab.create" }, () => {
      activatedCount += 1;
    });
    assert.equal(activatedCount, 2);

    const unsubscribe = registerSidebarActionListener((command) => {
      received.push(command);
    });
    await Promise.resolve();
    assert.deepEqual(received, [{ type: "tab.create" }]);

    dispatchSidebarAction({ type: "tab.next" });
    assert.deepEqual(received, [{ type: "tab.create" }, { type: "tab.next" }]);

    unsubscribe();

    dispatchSidebarAction({ type: "attention.next" });
    clearPendingSidebarAction();
    const afterClear = [];
    const unsub2 = registerSidebarActionListener((command) => afterClear.push(command));
    await Promise.resolve();
    assert.deepEqual(afterClear, []);
    unsub2();
  });
});

describe("multi-host project grouping", () => {
  test("groups projects by hostId following hostOrder then alphabetical label fallback", () => {
    const projects = [
      makeRef("project", "host-c", "p1"),
      makeRef("project", "host-b", "p2"),
      makeRef("project", "host-a", "p3"),
      makeRef("project", "host-b", "p4"),
    ];
    const labels = new Map([
      ["host-a", "Alpha"],
      ["host-b", "Beta"],
    ]);

    const groups = groupProjectsByHost(projects, labels, ["host-b", "host-a"]);
    assert.deepEqual(
      groups.map((g) => ({
        hostId: g.hostId,
        label: g.label,
        keys: g.projects.map((p) => p.key),
      })),
      [
        { hostId: "host-b", label: "Beta", keys: ["host-b:p2", "host-b:p4"] },
        { hostId: "host-a", label: "Alpha", keys: ["host-a:p3"] },
        { hostId: "host-c", label: "host-c", keys: ["host-c:p1"] },
      ],
    );

    assert.deepEqual(groupProjectsByHost([], labels, []), []);
  });

  test("scopes host-grouped project reorder bounds and updates only the target host group", () => {
    const a1 = makeRef("project", "host-a", "p1");
    const a2 = makeRef("project", "host-a", "p2");
    const b1 = makeRef("project", "host-b", "p3");
    const b2 = makeRef("project", "host-b", "p4");
    const c1 = makeRef("project", "host-c", "p5");
    const activeProjects = [a1, a2, b1, b2, c1];
    const groupedProjects = [
      { hostId: "host-a", projects: [a1, a2] },
      { hostId: "host-b", projects: [b1, b2] },
      { hostId: "host-c", projects: [c1] },
    ];

    const hostAKeys = getProjectReorderGroupKeys({
      projectKey: a2.key,
      activeProjects,
      groupedProjects,
    });
    assert.deepEqual(hostAKeys, [a1.key, a2.key]);
    // Last project of Host A has index === count - 1 (no Move down).
    assert.equal(hostAKeys.indexOf(a2.key), hostAKeys.length - 1);

    const hostBKeys = getProjectReorderGroupKeys({
      projectKey: b1.key,
      activeProjects,
      groupedProjects,
    });
    assert.deepEqual(hostBKeys, [b1.key, b2.key]);
    // First project of Host B has index === 0 (no Move up).
    assert.equal(hostBKeys.indexOf(b1.key), 0);

    // Single-project host has count === 1 (neither Move up nor Move down).
    const hostCKeys = getProjectReorderGroupKeys({
      projectKey: c1.key,
      activeProjects,
      groupedProjects,
    });
    assert.deepEqual(hostCKeys, [c1.key]);

    // Reordering within Host A preserves Host B and Host C order untouched.
    const nextOrder = applyScopedProjectOrder({
      allTabProjectKeys: activeProjects.map((p) => p.key),
      scopedGroupKeys: hostAKeys,
      reorderedGroupKeys: [a2.key, a1.key],
    });
    assert.deepEqual(nextOrder, [a2.key, a1.key, b1.key, b2.key, c1.key]);

    // Ungrouped mode returns full activeProjects list.
    assert.deepEqual(
      getProjectReorderGroupKeys({
        projectKey: a2.key,
        activeProjects,
        groupedProjects: null,
      }),
      activeProjects.map((p) => p.key),
    );
  });
});

describe("auto-follow hydration gate and empty-state visibility", () => {
  test("blocks auto-follow while host or device settings are still loading, then allows once hydrated", () => {
    const base = {
      followActiveWorkspace: true,
      activeWorkspaceKey: "host-a:w1",
      lastFollowedWorkspaceKey: null,
      hasLocation: true,
    };

    // Must not fire while either settings store is still loading.
    assert.equal(
      shouldAutoFollowWorkspace({
        ...base,
        hostSettingsStatus: "loading",
        deviceSettingsStatus: "loading",
      }),
      false,
    );
    assert.equal(
      shouldAutoFollowWorkspace({
        ...base,
        hostSettingsStatus: "ready",
        deviceSettingsStatus: "loading",
      }),
      false,
    );
    assert.equal(
      shouldAutoFollowWorkspace({
        ...base,
        hostSettingsStatus: "loading",
        deviceSettingsStatus: "ready",
      }),
      false,
    );

    // Fires once both are ready and setting is enabled.
    assert.equal(
      shouldAutoFollowWorkspace({
        ...base,
        hostSettingsStatus: "ready",
        deviceSettingsStatus: "ready",
      }),
      true,
    );

    // Does not fire when followActiveWorkspace is off or already followed.
    assert.equal(
      shouldAutoFollowWorkspace({
        ...base,
        followActiveWorkspace: false,
        hostSettingsStatus: "ready",
        deviceSettingsStatus: "ready",
      }),
      false,
    );
    assert.equal(
      shouldAutoFollowWorkspace({
        ...base,
        lastFollowedWorkspaceKey: "host-a:w1",
        hostSettingsStatus: "ready",
        deviceSettingsStatus: "ready",
      }),
      false,
    );
  });

  test("hides empty state when pinned workspaces are shown even with no projects or unpinned standalone rows", () => {
    assert.equal(
      shouldShowEmptyState({ activeProjectCount: 0, showNoProjectSection: false, pinnedCount: 0 }),
      true,
    );
    assert.equal(
      shouldShowEmptyState({ activeProjectCount: 0, showNoProjectSection: false, pinnedCount: 1 }),
      false,
    );
    assert.equal(
      shouldShowEmptyState({ activeProjectCount: 0, showNoProjectSection: true, pinnedCount: 0 }),
      false,
    );
    assert.equal(
      shouldShowEmptyState({ activeProjectCount: 2, showNoProjectSection: false, pinnedCount: 0 }),
      false,
    );
  });

  test("shallowEqualRecord compares flat selector objects with Object.is semantics and handles nulls and key mismatches", () => {
    const base = { a: 1, b: "x", c: null, d: Number.NaN };
    assert.equal(shallowEqualRecord(base, base), true);
    assert.equal(shallowEqualRecord(base, { a: 1, b: "x", c: null, d: Number.NaN }), true);
    assert.equal(shallowEqualRecord(null, null), true);
    assert.equal(shallowEqualRecord(base, null), false);
    assert.equal(shallowEqualRecord(null, base), false);
    assert.equal(shallowEqualRecord(base, { a: 2, b: "x", c: null, d: Number.NaN }), false);
    assert.equal(shallowEqualRecord(base, { a: 1, b: "x", c: null }), false);
    assert.equal(shallowEqualRecord({ a: 1 }, { a: 1, b: undefined }), false);
    assert.equal(shallowEqualRecord({ z: +0 }, { z: -0 }), false);
  });

  test("isArchivableDoneWorkspace and compareAttentionWorkspaces match bulk-archive and attention ordering semantics", () => {
    const p1 = makeRef("project", "host-a", "p1");
    const done = makeWorkspaceCandidate({ id: "w1", project: p1, indicator: "done" });
    assert.equal(
      isArchivableDoneWorkspace(done, { projectKey: p1.key, activeWorkspaceKey: null, showBackgroundWorkspaces: false }),
      true,
    );
    assert.equal(
      isArchivableDoneWorkspace(done, { projectKey: p1.key, activeWorkspaceKey: done.ref.key, showBackgroundWorkspaces: false }),
      false,
    );

    const failed = makeWorkspaceCandidate({ id: "a", indicator: "failed", lastPromptAt: "2026-12-27T08:00:00Z" });
    const needsInput = makeWorkspaceCandidate({ id: "b", indicator: "needs_input", lastPromptAt: "2026-12-27T10:00:00Z" });
    assert.ok(compareAttentionWorkspaces(failed, needsInput) < 0);
    assert.ok(compareAttentionWorkspaces(needsInput, failed) > 0);
  });
});

describe("typography, density, colors, and relative activity time", () => {
  test("scales typography monotonically from theme.fontSize and preserves density and touch invariants", () => {
    const defaultTypo = computeSidebarTypography({ colors: {} });
    assert.ok(defaultTypo.xs < defaultTypo.sm && defaultTypo.sm <= defaultTypo.tab);
    assert.ok(defaultTypo.tab <= defaultTypo.base && defaultTypo.base < defaultTypo.lg);
    assert.ok(defaultTypo.baseLineHeight > defaultTypo.base);

    const largeTypo = computeSidebarTypography({
      colors: {},
      fontSize: { sm: 16, base: 18, lg: 20, xl: 22, "2xl": 24, "3xl": 28, "4xl": 32, content: 18, code: 16 },
    });
    assert.ok(largeTypo.base > defaultTypo.base);
    assert.ok(largeTypo.sm > defaultTypo.sm);
    assert.ok(largeTypo.baseLineHeight > defaultTypo.baseLineHeight);

    const compactDesktop = computeSidebarDensityMetrics({
      layoutCompact: false,
      density: "compact",
      typography: defaultTypo,
    });
    const comfortableDesktop = computeSidebarDensityMetrics({
      layoutCompact: false,
      density: "comfortable",
      typography: defaultTypo,
    });
    assert.ok(compactDesktop.rowMinHeight < comfortableDesktop.rowMinHeight);
    assert.ok(compactDesktop.projectBlockPaddingBottom < comfortableDesktop.projectBlockPaddingBottom);

    const compactMobile = computeSidebarDensityMetrics({
      layoutCompact: true,
      density: "compact",
      typography: defaultTypo,
    });
    const comfortableMobile = computeSidebarDensityMetrics({
      layoutCompact: true,
      density: "comfortable",
      typography: defaultTypo,
    });
    assert.ok(compactMobile.rowMinHeight > compactDesktop.rowMinHeight);
    assert.ok(comfortableMobile.rowMinHeight > comfortableDesktop.rowMinHeight);
    assert.ok(compactMobile.menuButtonWidth > compactDesktop.menuButtonWidth);

    const largeCompact = computeSidebarDensityMetrics({
      layoutCompact: false,
      density: "compact",
      typography: largeTypo,
    });
    assert.ok(largeCompact.rowMinHeight >= largeTypo.baseLineHeight + largeCompact.rowPaddingVertical * 2);

    for (const colorKey of TAB_COLOR_KEYS) {
      const hex = resolveTabColorHex(colorKey);
      assert.ok(hex && /^#[0-9a-fA-F]{6}$/.test(hex), `invalid hex for color "${colorKey}": ${hex}`);
      assert.equal(withHexAlpha(hex, "26"), `${hex}26`);
    }
    assert.equal(resolveTabColorHex(undefined), null);
    assert.equal(withHexAlpha("rgb(0, 0, 0)", "26"), "rgb(0, 0, 0)");
  });

  test("formats relative timestamps across all units and handles invalid or future-skewed inputs", () => {
    const now = Date.parse("2026-12-27T12:00:00Z");
    assert.equal(getRelativeTimeParts(null, now), null);
    assert.equal(getRelativeTimeParts(undefined, now), null);
    assert.equal(getRelativeTimeParts("not-a-date", now), null);
    assert.deepEqual(getRelativeTimeParts("2026-12-27T12:05:00Z", now), { unit: "now", count: 0 });
    assert.deepEqual(getRelativeTimeParts("2026-12-27T11:59:30Z", now), { unit: "now", count: 0 });
    assert.deepEqual(getRelativeTimeParts("2026-12-27T11:45:00Z", now), { unit: "minutes", count: 15 });
    assert.deepEqual(getRelativeTimeParts("2026-12-27T09:00:00Z", now), { unit: "hours", count: 3 });
    assert.deepEqual(getRelativeTimeParts("2026-12-23T12:00:00Z", now), { unit: "days", count: 4 });
    assert.deepEqual(getRelativeTimeParts("2026-10-20T12:00:00Z", now), { unit: "months", count: 2 });
    assert.deepEqual(getRelativeTimeParts("2024-12-20T12:00:00Z", now), { unit: "years", count: 2 });
  });
});

describe("in-app translations (en, zh-CN, de)", () => {
  function flattenKeys(obj, prefix = "") {
    const entries = [];
    for (const [key, value] of Object.entries(obj)) {
      const fullKey = prefix ? `${prefix}.${key}` : key;
      if (typeof value === "string") {
        entries.push([fullKey, value]);
      } else {
        entries.push(...flattenKeys(value, fullKey));
      }
    }
    return entries;
  }

  function extractPlaceholders(template) {
    return Array.from(template.matchAll(/\{\{\s*([^},\s]+)\s*(?:,[^}]*)?\}\}/g), (m) => m[1]).sort();
  }

  test("ships complete, translated resources for en, zh-CN, and de with plural, placeholder, and locale resolution parity", () => {
    const requiredLocales = ["en", "zh-CN", "de"];
    const declaredLocales = Object.keys(messages.resources);
    for (const required of requiredLocales) {
      assert.ok(declaredLocales.includes(required), `missing required locale "${required}"`);
    }

    const enEntries = flattenKeys(messages.resources.en);
    const enMap = new Map(enEntries);
    const enBaseKeys = new Set(enEntries.map(([k]) => k.replace(/_(one|other)$/, "")));
    const enPluralOneKeys = new Set(
      enEntries.filter(([k]) => k.endsWith("_one")).map(([k]) => k),
    );
    const enPlaceholdersByBase = new Map();
    for (const [key, value] of enEntries) {
      const base = key.replace(/_(one|other)$/, "");
      if (!enPlaceholdersByBase.has(base)) {
        enPlaceholdersByBase.set(base, extractPlaceholders(value));
      }
    }

    for (const locale of declaredLocales) {
      const localeEntries = flattenKeys(messages.resources[locale]);
      const localeMap = new Map(localeEntries);

      // No stray/typo keys in non-English locales that do not exist in en.
      for (const [key] of localeEntries) {
        const base = key.replace(/_(one|other)$/, "");
        assert.ok(enBaseKeys.has(base), `unexpected stray translation key "${key}" in "${locale}"`);
      }

      // German distinguishes singular/plural like English; require _one parity there.
      if (locale === "de") {
        for (const oneKey of enPluralOneKeys) {
          assert.ok(localeMap.has(oneKey), `missing singular plural key "${oneKey}" in "de"`);
        }
      }

      let translatedCount = 0;
      for (const baseKey of enBaseKeys) {
        const template = localeMap.get(baseKey) ?? localeMap.get(`${baseKey}_other`);
        assert.ok(
          typeof template === "string" && template.trim().length > 0,
          `missing translation for "${baseKey}" in locale "${locale}"`,
        );
        assert.deepEqual(
          extractPlaceholders(template),
          enPlaceholdersByBase.get(baseKey),
          `placeholder mismatch for "${baseKey}" in locale "${locale}"`,
        );
        const enTemplate = enMap.get(baseKey) ?? enMap.get(`${baseKey}_other`);
        if (locale !== "en" && template !== enTemplate) translatedCount += 1;
      }

      if (locale !== "en") {
        const translatedRatio = translatedCount / enBaseKeys.size;
        assert.ok(
          translatedRatio > 0.9,
          `locale "${locale}" has too many untranslated strings (${translatedCount}/${enBaseKeys.size})`,
        );
      }

      const runtime = new PluginTranslationRuntime({
        getLocale: () => locale,
        subscribe: () => () => {},
      });

      for (const count of [0, 1, 2]) {
        const sampleOptions = {
          count,
          name: "Work",
          title: "Fix bug",
          project: "App",
          number: 3,
          error: "Timeout",
          label: "urgent",
          succeeded: 1,
          total: 2,
        };

        for (const baseKey of enBaseKeys) {
          const rendered = runtime.t(messages, baseKey, sampleOptions);
          assert.equal(typeof rendered, "string");
          assert.ok(rendered.trim().length > 0, `empty translation for "${baseKey}" in "${locale}"`);
          assert.equal(
            /\{\{[^}]+\}\}/.test(rendered),
            false,
            `unresolved placeholder in "${baseKey}" (${locale}): ${rendered}`,
          );
        }
      }
      runtime.dispose();
    }

    const resolveFor = (locale) => {
      const runtime = new PluginTranslationRuntime({
        getLocale: () => locale,
        subscribe: () => () => {},
      });
      const value = runtime.resolve(messages.message("sidebarView.title"));
      runtime.dispose();
      return value;
    };

    const enTitle = resolveFor("en");
    const zhTitle = resolveFor("zh-CN");
    const deTitle = resolveFor("de");
    assert.notEqual(enTitle, zhTitle);
    assert.notEqual(enTitle, deTitle);
    assert.notEqual(zhTitle, deTitle);
    assert.equal(resolveFor("en-US"), enTitle);
    assert.equal(resolveFor("de-DE"), deTitle);
    assert.equal(resolveFor("fr-FR"), enTitle);
  });
});
