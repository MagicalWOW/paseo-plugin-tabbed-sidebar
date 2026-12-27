import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  UNASSIGNED_TAB_ID,
  addWorkspaceTab,
  assignProjectToTab,
  createTabId,
  deleteWorkspaceTab,
  moveKeyInList,
  moveWorkspaceTab,
  normalizeTabAppearance,
  renameWorkspaceTab,
  reorderKeyList,
  reorderWorkspaceTabs,
  resolveAssignedTabId,
  resolveAssignedTabIdFromSet,
  setProjectOrderForTab,
  setWorkspaceOrderForProject,
  sortByCustomOrder,
  tabbedWorkspacesDeviceState,
  tabbedWorkspacesDeviceStateSchema,
  tabbedWorkspacesSettings,
  tabbedWorkspacesSettingsSchema,
  truncateCodeUnitsSafely,
  updateWorkspaceTab,
  workspaceTabSchema,
} from "../shared/settings.ts";

function makeSettings(overrides = {}) {
  return tabbedWorkspacesSettingsSchema.parse(overrides);
}

describe("schemas and defaults", () => {
  test("tabbedWorkspacesSettingsSchema applies expected defaults without remoteSshHosts", () => {
    const parsed = tabbedWorkspacesSettingsSchema.parse({});
    assert.deepEqual(parsed, {
      tabs: [],
      assignments: {},
      projectOrderByTab: {},
      workspaceOrderByProject: {},
      sortWorkspacesBy: "custom",
      nestChildWorkspaces: false,
      showPinnedSection: true,
      showStatusText: true,
      showBranch: true,
      showDiffStat: true,
      showLabels: true,
      showLastActivity: false,
      showBackgroundWorkspaces: false,
      showTabActivityDots: true,
      followActiveWorkspace: true,
      compactTabs: false,
      showHostBadge: "auto",
      groupUnassignedByHost: false,
      density: "comfortable",
    });
    assert.equal("remoteSshHosts" in parsed, false);
  });

  test("tabbedWorkspacesDeviceStateSchema applies exact defaults", () => {
    assert.deepEqual(tabbedWorkspacesDeviceStateSchema.parse({}), {
      activeTabId: UNASSIGNED_TAB_ID,
      collapsedProjects: [],
    });
  });

  test("defineSettings descriptors preserve metadata, versions, and schemas", () => {
    assert.equal(tabbedWorkspacesSettings.id, "tabbed-workspaces");
    assert.equal(tabbedWorkspacesSettings.scope, "host");
    assert.equal(tabbedWorkspacesSettings.version, 1);
    assert.equal(tabbedWorkspacesSettings.schema, tabbedWorkspacesSettingsSchema);

    assert.equal(tabbedWorkspacesDeviceState.id, "tabbed-workspaces-ui");
    assert.equal(tabbedWorkspacesDeviceState.scope, "device");
    assert.equal(tabbedWorkspacesDeviceState.version, 1);
    assert.equal(tabbedWorkspacesDeviceState.schema, tabbedWorkspacesDeviceStateSchema);
  });

  test("workspaceTabSchema and settings validate appearance, host badge, and density enums", () => {
    assert.equal(workspaceTabSchema.safeParse({ id: "", name: "Work" }).success, false);
    assert.equal(workspaceTabSchema.safeParse({ id: "work", name: "" }).success, false);
    assert.equal(workspaceTabSchema.safeParse({ id: "work", name: "Work" }).success, true);
    assert.equal(
      workspaceTabSchema.safeParse({
        id: "work",
        name: "Work",
        icon: "Briefcase",
        color: "blue",
      }).success,
      true,
    );
    assert.equal(
      workspaceTabSchema.safeParse({
        id: "work",
        name: "Work",
        emoji: "🚀",
        color: "purple",
      }).success,
      true,
    );
    assert.equal(
      workspaceTabSchema.safeParse({ id: "work", name: "Work", color: "magenta" }).success,
      false,
    );
    assert.equal(
      tabbedWorkspacesSettingsSchema.safeParse({ sortWorkspacesBy: "oldest" }).success,
      false,
    );
    assert.equal(
      tabbedWorkspacesSettingsSchema.safeParse({ showHostBadge: "sometimes" }).success,
      false,
    );
    assert.equal(
      tabbedWorkspacesSettingsSchema.safeParse({ density: "spacious" }).success,
      false,
    );
  });
});

describe("settings upgrade regressions", () => {
  const fullHostState = {
    tabs: [
      { id: "work", name: "Work", icon: "Briefcase", color: "blue" },
      { id: "oss", name: "Open Source", emoji: "🚀", color: "green" },
      { id: "infra", name: "Infra" },
    ],
    assignments: {
      "host-a:p1": "work",
      "host-b:p1": "oss",
      "host-a:p2": "infra",
    },
    projectOrderByTab: {
      [UNASSIGNED_TAB_ID]: ["host-b:p9", "host-a:p8"],
      work: ["host-a:p1"],
      oss: ["host-b:p1"],
      infra: ["host-a:p2"],
    },
    workspaceOrderByProject: {
      "host-a:p1": ["host-a:w2", "host-a:w1"],
      "host-b:p1": ["host-b:w1"],
    },
    sortWorkspacesBy: "name",
    nestChildWorkspaces: true,
    showPinnedSection: false,
    showStatusText: false,
    showBranch: false,
    showDiffStat: false,
    showLabels: false,
    showLastActivity: true,
    showBackgroundWorkspaces: true,
    showTabActivityDots: false,
    followActiveWorkspace: false,
    compactTabs: true,
    showHostBadge: "always",
    groupUnassignedByHost: true,
    density: "compact",
  };

  test("strips valid remoteSshHosts, hostSshAliases, and unknown extras while preserving all 19 host fields", () => {
    const legacyPayload = {
      ...fullHostState,
      remoteSshHosts: {
        "host-a": "remote-a",
        "host-b": "remote-b.local",
      },
      hostSshAliases: {
        "host-a": "remote-a-alias",
      },
      legacyProjectSettings: { "host-a:p1": { openIn: "finder" } },
      unknownFlag: true,
    };

    const result = tabbedWorkspacesSettings.schema.safeParse(legacyPayload);
    assert.equal(result.success, true);
    assert.deepEqual(result.data, fullHostState);
    assert.equal("remoteSshHosts" in result.data, false);
    assert.equal("hostSshAliases" in result.data, false);
    assert.equal("legacyProjectSettings" in result.data, false);
    assert.equal("unknownFlag" in result.data, false);
    assert.deepEqual(Object.keys(result.data).sort(), Object.keys(fullHostState).sort());
  });

  test("strips malformed remoteSshHosts, hostSshAliases, and extras without invalidating saved settings", () => {
    const malformedVariants = [
      { remoteSshHosts: "not-an-object", hostSshAliases: 42 },
      { remoteSshHosts: 12345, hostSshAliases: null },
      { remoteSshHosts: null, hostSshAliases: ["remote-a"] },
      { remoteSshHosts: ["remote-a", "remote-b"], hostSshAliases: true },
      {
        remoteSshHosts: {
          "host-a": "-oProxyCommand=id",
          "host-b": 123,
          "host-c": null,
          "host-d": { nested: true },
        },
        hostSshAliases: { "host-a": "ssh://bad;id" },
      },
    ];

    for (const variant of malformedVariants) {
      const result = tabbedWorkspacesSettings.schema.safeParse({
        ...fullHostState,
        ...variant,
        extraObsoleteField: { anything: [1, 2, 3] },
      });
      assert.equal(result.success, true, `expected safeParse success for ${JSON.stringify(variant)}`);
      assert.deepEqual(result.data, fullHostState);
      assert.equal("remoteSshHosts" in result.data, false);
      assert.equal("hostSshAliases" in result.data, false);
      assert.equal("extraObsoleteField" in result.data, false);
    }
  });

  test("parses partial legacy host payload by filling new defaults and stripping remoteSshHosts", () => {
    const partialLegacy = {
      tabs: [{ id: "work", name: "Work" }],
      assignments: { "host-a:p1": "work" },
      remoteSshHosts: { "host-a": "remote-a" },
    };

    const result = tabbedWorkspacesSettings.schema.safeParse(partialLegacy);
    assert.equal(result.success, true);
    assert.deepEqual(result.data, {
      tabs: [{ id: "work", name: "Work" }],
      assignments: { "host-a:p1": "work" },
      projectOrderByTab: {},
      workspaceOrderByProject: {},
      sortWorkspacesBy: "custom",
      nestChildWorkspaces: false,
      showPinnedSection: true,
      showStatusText: true,
      showBranch: true,
      showDiffStat: true,
      showLabels: true,
      showLastActivity: false,
      showBackgroundWorkspaces: false,
      showTabActivityDots: true,
      followActiveWorkspace: true,
      compactTabs: false,
      showHostBadge: "auto",
      groupUnassignedByHost: false,
      density: "comfortable",
    });
    assert.equal("remoteSshHosts" in result.data, false);
  });

  test("upgrades a pre-release 13-field v1 host payload preserving all values and filling all 6 new defaults", () => {
    const v1Payload = {
      tabs: [
        { id: "work", name: "Work" },
        { id: "oss", name: "OSS" },
      ],
      assignments: { "host-a:p1": "work", "host-b:p2": "oss" },
      projectOrderByTab: { work: ["host-a:p1"], oss: ["host-b:p2"] },
      workspaceOrderByProject: { "host-a:p1": ["host-a:w2", "host-a:w1"] },
      sortWorkspacesBy: "recent",
      nestChildWorkspaces: true,
      showPinnedSection: false,
      showStatusText: false,
      showBranch: false,
      showDiffStat: false,
      showLabels: false,
      showBackgroundWorkspaces: true,
      showTabActivityDots: false,
    };

    const result = tabbedWorkspacesSettings.schema.safeParse(v1Payload);
    assert.equal(result.success, true);
    assert.deepEqual(result.data, {
      ...v1Payload,
      showLastActivity: false,
      followActiveWorkspace: true,
      compactTabs: false,
      showHostBadge: "auto",
      groupUnassignedByHost: false,
      density: "comfortable",
    });
  });

  test("host settings round-trip cleanly across parse -> mutate -> parseAsync -> JSON -> reparse", async () => {
    const legacyPayload = {
      ...fullHostState,
      remoteSshHosts: { "host-a": "remote-a", "host-b": "remote-b" },
      hostSshAliases: { "host-a": "remote-a" },
      legacyExtra: "drop-me",
    };

    const initial = tabbedWorkspacesSettings.schema.safeParse(legacyPayload);
    assert.equal(initial.success, true);

    const added = addWorkspaceTab(initial.data, "Docs", { icon: "BookOpen", color: "teal" });
    assert.ok(added);
    let mutated = assignProjectToTab(added.next, "host-b:p9", added.tab.id);
    mutated = renameWorkspaceTab(mutated, "oss", "OSS") ?? mutated;
    mutated = moveWorkspaceTab(mutated, "infra", -1) ?? mutated;
    mutated = setProjectOrderForTab(mutated, "work", ["host-a:p1", "host-a:p3"]);
    mutated = setWorkspaceOrderForProject(mutated, "host-a:p1", ["host-a:w1", "host-a:w2"]);
    mutated = deleteWorkspaceTab(mutated, "infra");

    const saved = await tabbedWorkspacesSettings.schema.parseAsync(mutated);
    const jsonRoundTrip = JSON.parse(JSON.stringify(saved));
    const reparsed = tabbedWorkspacesSettings.schema.safeParse(jsonRoundTrip);

    assert.equal(reparsed.success, true);
    assert.deepEqual(reparsed.data, saved);
    assert.equal("remoteSshHosts" in reparsed.data, false);
    assert.equal("hostSshAliases" in reparsed.data, false);
    assert.equal("legacyExtra" in reparsed.data, false);
    assert.deepEqual(reparsed.data.tabs, [
      { id: "work", name: "Work", icon: "Briefcase", color: "blue" },
      { id: "oss", name: "OSS", emoji: "🚀", color: "green" },
      { id: "docs", name: "Docs", icon: "BookOpen", color: "teal" },
    ]);
    assert.equal(reparsed.data.assignments["host-b:p9"], "docs");
    assert.equal("host-a:p2" in reparsed.data.assignments, false);
    assert.equal(reparsed.data.assignments["host-a:p1"], "work");
    assert.equal(reparsed.data.assignments["host-b:p1"], "oss");
    assert.deepEqual(reparsed.data.projectOrderByTab.work, ["host-a:p1", "host-a:p3"]);
    assert.deepEqual(reparsed.data.workspaceOrderByProject["host-a:p1"], [
      "host-a:w1",
      "host-a:w2",
    ]);
    assert.equal(reparsed.data.sortWorkspacesBy, "custom");
  });

  test("device state strips legacy SSH/extra fields and round-trips across parse -> mutate -> parseAsync -> reparse", async () => {
    const legacyDevice = {
      activeTabId: "work",
      collapsedProjects: ["host-a:p1", "host-b:p1"],
      remoteSshHosts: { "host-a": "remote-a" },
      hostSshAliases: "bad",
      legacyExtra: 123,
    };

    const initial = tabbedWorkspacesDeviceState.schema.safeParse(legacyDevice);
    assert.equal(initial.success, true);
    assert.deepEqual(initial.data, {
      activeTabId: "work",
      collapsedProjects: ["host-a:p1", "host-b:p1"],
    });
    assert.deepEqual(Object.keys(initial.data).sort(), ["activeTabId", "collapsedProjects"]);

    const mutated = {
      activeTabId: "oss",
      collapsedProjects: ["host-b:p1", "host-a:p2"],
    };
    const saved = await tabbedWorkspacesDeviceState.schema.parseAsync(mutated);
    const jsonRoundTrip = JSON.parse(JSON.stringify(saved));
    const reparsed = tabbedWorkspacesDeviceState.schema.safeParse(jsonRoundTrip);

    assert.equal(reparsed.success, true);
    assert.deepEqual(reparsed.data, mutated);
    assert.deepEqual(Object.keys(reparsed.data).sort(), ["activeTabId", "collapsedProjects"]);
  });
});

describe("createTabId", () => {
  test("slugifies names cleanly", () => {
    assert.equal(createTabId("  Client Work / Q4!  ", []), "client-work-q4");
    assert.equal(createTabId("API___v2---Core", []), "api-v2-core");
  });

  test("falls back to tab for empty, whitespace, punctuation, and emoji names with collisions", () => {
    assert.equal(createTabId("", []), "tab");
    assert.equal(createTabId("   ", []), "tab");
    assert.equal(createTabId("!!! --- ???", []), "tab");
    assert.equal(createTabId("🚀✨", []), "tab");

    const withTab = [{ id: "tab", name: "Tab" }];
    assert.equal(createTabId("", withTab), "tab-2");
    assert.equal(createTabId("!!!", [...withTab, { id: "tab-2", name: "Tab 2" }]), "tab-3");
  });

  test("handles collisions by picking the lowest unused numeric suffix", () => {
    assert.equal(createTabId("Work", [{ id: "work", name: "Work" }]), "work-2");
    assert.equal(
      createTabId("Work", [
        { id: "work", name: "Work" },
        { id: "work-3", name: "Work 3" },
      ]),
      "work-2",
    );
    assert.equal(
      createTabId("Work", [
        { id: "work", name: "Work" },
        { id: "work-2", name: "Work 2" },
      ]),
      "work-3",
    );
  });

  test("never produces the reserved UNASSIGNED_TAB_ID", () => {
    const id = createTabId(UNASSIGNED_TAB_ID, []);
    assert.equal(id, "unassigned");
    assert.notEqual(id, UNASSIGNED_TAB_ID);

    const colliding = createTabId(UNASSIGNED_TAB_ID, [
      { id: "unassigned", name: "Unassigned" },
    ]);
    assert.equal(colliding, "unassigned-2");
    assert.notEqual(colliding, UNASSIGNED_TAB_ID);
  });
});

describe("resolveAssignedTabId / resolveAssignedTabIdFromSet", () => {
  test("resolves valid tabs and cleans up missing, empty, or orphaned assignments", () => {
    const settings = makeSettings({
      tabs: [
        { id: "work", name: "Work" },
        { id: "oss", name: "OSS" },
      ],
      assignments: {
        valid: "work",
        empty: "",
        orphan: "deleted-tab",
      },
    });
    const validIds = new Set(settings.tabs.map((tab) => tab.id));

    for (const [key, expected] of [
      ["valid", "work"],
      ["missing", UNASSIGNED_TAB_ID],
      ["empty", UNASSIGNED_TAB_ID],
      ["orphan", UNASSIGNED_TAB_ID],
    ]) {
      assert.equal(resolveAssignedTabId(key, settings), expected);
      assert.equal(resolveAssignedTabIdFromSet(key, settings.assignments, validIds), expected);
    }
  });
});

describe("sortByCustomOrder, reorderKeyList, and moveKeyInList", () => {
  test("orders ranked items first, falls back for unranked items, ignores stale keys, and does not mutate", () => {
    const items = [
      { id: "c", label: "c" },
      { id: "a", label: "a" },
      { id: "d", label: "d" },
      { id: "b", label: "b" },
    ];
    const snapshot = items.map((item) => item.id);

    const withFallback = sortByCustomOrder(
      items,
      (item) => item.id,
      ["b", "missing", "c"],
      (a, b) => a.label.localeCompare(b.label),
    );
    assert.deepEqual(
      withFallback.map((item) => item.id),
      ["b", "c", "a", "d"],
    );
    assert.deepEqual(
      items.map((item) => item.id),
      snapshot,
    );

    const withoutFallback = sortByCustomOrder(items, (item) => item.id, ["d"]);
    assert.deepEqual(
      withoutFallback.map((item) => item.id),
      ["d", "c", "a", "b"],
    );

    const noOrder = sortByCustomOrder(
      items,
      (item) => item.id,
      undefined,
      (a, b) => a.label.localeCompare(b.label),
    );
    assert.deepEqual(
      noOrder.map((item) => item.id),
      ["a", "b", "c", "d"],
    );
  });

  test("reorderKeyList returns null for self drag, missing target, and no-op moves", () => {
    const keys = ["a", "b", "c"];
    assert.equal(reorderKeyList(keys, "b", "b", "before"), null);
    assert.equal(reorderKeyList(keys, "b", "missing", "after"), null);
    assert.equal(reorderKeyList(keys, "a", "b", "before"), null);
    assert.equal(reorderKeyList(keys, "b", "a", "after"), null);
  });

  test("reorderKeyList reorders forward and backward for before and after without mutating input", () => {
    const keys = ["a", "b", "c", "d"];
    assert.deepEqual(reorderKeyList(keys, "a", "c", "after"), ["b", "c", "a", "d"]);
    assert.deepEqual(reorderKeyList(keys, "a", "c", "before"), ["b", "a", "c", "d"]);
    assert.deepEqual(reorderKeyList(keys, "d", "b", "before"), ["a", "d", "b", "c"]);
    assert.deepEqual(reorderKeyList(keys, "d", "b", "after"), ["a", "b", "d", "c"]);
    assert.deepEqual(keys, ["a", "b", "c", "d"]);
  });

  test("moveKeyInList shifts up and down cleanly and returns null at boundaries", () => {
    const keys = ["w1", "w2", "w3"];
    assert.equal(moveKeyInList(keys, "missing", 1), null);
    assert.equal(moveKeyInList(keys, "w1", -1), null);
    assert.equal(moveKeyInList(keys, "w3", 1), null);
    assert.deepEqual(moveKeyInList(keys, "w2", -1), ["w2", "w1", "w3"]);
    assert.deepEqual(moveKeyInList(keys, "w2", 1), ["w1", "w3", "w2"]);
    assert.deepEqual(keys, ["w1", "w2", "w3"]);
  });
});

describe("tab appearance and state transitions", () => {
  test("normalizeTabAppearance enforces mutually exclusive emoji/icon, trims values, and never splits surrogate pairs", () => {
    assert.deepEqual(normalizeTabAppearance(undefined), {});
    assert.deepEqual(normalizeTabAppearance({ icon: "  Code  ", color: "blue" }), {
      icon: "Code",
      color: "blue",
    });
    assert.deepEqual(normalizeTabAppearance({ icon: "Code", emoji: " 🚀 ", color: "green" }), {
      emoji: "🚀",
      color: "green",
    });
    assert.deepEqual(normalizeTabAppearance({ emoji: "👨‍👩‍👧‍👦" }), { emoji: "👨‍👩‍👧‍👦" });
    assert.deepEqual(normalizeTabAppearance({ emoji: "🇩🇪" }), { emoji: "🇩🇪" });
    assert.equal(truncateCodeUnitsSafely("🚀🚀🚀🚀🚀🚀🚀🚀🚀", 16), "🚀🚀🚀🚀🚀🚀🚀🚀");
    assert.equal(truncateCodeUnitsSafely("a🚀🚀🚀🚀🚀🚀🚀🚀", 16), "a🚀🚀🚀🚀🚀🚀🚀");
    assert.deepEqual(normalizeTabAppearance({ icon: "   ", emoji: "", color: null }), {});
  });

  test("addWorkspaceTab trims name, supports optional appearance, and rejects blank input", () => {
    const base = makeSettings({ tabs: [{ id: "work", name: "Work" }] });
    assert.equal(addWorkspaceTab(base, ""), null);
    assert.equal(addWorkspaceTab(base, "   "), null);

    const added = addWorkspaceTab(base, "  Work  ");
    assert.ok(added);
    assert.deepEqual(added.tab, { id: "work-2", name: "Work" });
    assert.equal(base.tabs.length, 1);

    const styled = addWorkspaceTab(base, "Labs", { emoji: "🧪", color: "purple" });
    assert.ok(styled);
    assert.deepEqual(styled.tab, { id: "labs", name: "Labs", emoji: "🧪", color: "purple" });
  });

  test("updateWorkspaceTab updates name, icon, emoji, and color and returns null on no-op", () => {
    const base = makeSettings({
      tabs: [{ id: "work", name: "Work", icon: "Briefcase", color: "blue" }],
    });

    assert.equal(updateWorkspaceTab(base, "missing", { name: "X" }), null);
    assert.equal(updateWorkspaceTab(base, "work", { name: "   " }), null);
    assert.equal(
      updateWorkspaceTab(base, "work", { name: "Work", icon: "Briefcase", color: "blue" }),
      null,
    );

    const withEmoji = updateWorkspaceTab(base, "work", { emoji: "🚀", color: "amber" });
    assert.ok(withEmoji);
    assert.deepEqual(withEmoji.tabs, [{ id: "work", name: "Work", emoji: "🚀", color: "amber" }]);

    const cleared = updateWorkspaceTab(withEmoji, "work", {
      name: "Core",
      emoji: null,
      icon: null,
      color: null,
    });
    assert.ok(cleared);
    assert.deepEqual(cleared.tabs, [{ id: "work", name: "Core" }]);
  });

  test("renameWorkspaceTab trims name, preserves id and appearance, and returns null for blank or missing tab", () => {
    const base = makeSettings({
      tabs: [{ id: "work", name: "Work", icon: "Briefcase", color: "blue" }],
    });
    assert.equal(renameWorkspaceTab(base, "work", "  "), null);
    assert.equal(renameWorkspaceTab(base, "missing", "New"), null);

    const next = renameWorkspaceTab(base, "work", "  Client Work  ");
    assert.ok(next);
    assert.deepEqual(next.tabs, [
      { id: "work", name: "Client Work", icon: "Briefcase", color: "blue" },
    ]);
  });

  test("assignProjectToTab moves projects, cleans empty buckets, falls back for unknown tabs, and deduplicates", () => {
    const base = makeSettings({
      tabs: [
        { id: "work", name: "Work" },
        { id: "oss", name: "OSS" },
      ],
      assignments: { p1: "work", p2: "work", p3: "oss" },
      projectOrderByTab: {
        work: ["p1", "p2"],
        oss: ["p3"],
      },
    });
    const baseSnapshot = structuredClone(base);

    const moved = assignProjectToTab(base, "p1", "oss");
    assert.deepEqual(moved.assignments, { p1: "oss", p2: "work", p3: "oss" });
    assert.deepEqual(moved.projectOrderByTab, { work: ["p2"], oss: ["p3", "p1"] });

    const emptied = assignProjectToTab(moved, "p2", "oss");
    assert.equal("work" in emptied.projectOrderByTab, false);
    assert.deepEqual(emptied.projectOrderByTab.oss, ["p3", "p1", "p2"]);

    const reassigned = assignProjectToTab(emptied, "p1", "oss");
    assert.deepEqual(reassigned.projectOrderByTab.oss, ["p3", "p2", "p1"]);

    const unassigned = assignProjectToTab(reassigned, "p3", UNASSIGNED_TAB_ID);
    assert.equal("p3" in unassigned.assignments, false);
    assert.deepEqual(unassigned.projectOrderByTab[UNASSIGNED_TAB_ID], ["p3"]);
    assert.deepEqual(unassigned.projectOrderByTab.oss, ["p2", "p1"]);

    const fallback = assignProjectToTab(unassigned, "p2", "nonexistent-tab");
    assert.equal("p2" in fallback.assignments, false);
    assert.deepEqual(fallback.projectOrderByTab[UNASSIGNED_TAB_ID], ["p3", "p2"]);
    assert.deepEqual(fallback.projectOrderByTab.oss, ["p1"]);

    assert.deepEqual(base, baseSnapshot);
  });

  test("setProjectOrderForTab copies non-empty orders and deletes empty buckets", () => {
    const base = makeSettings({ projectOrderByTab: { work: ["p1"] } });
    const input = ["p2", "p1"];
    const updated = setProjectOrderForTab(base, "work", input);
    input.push("p3");
    assert.deepEqual(updated.projectOrderByTab.work, ["p2", "p1"]);

    const cleared = setProjectOrderForTab(updated, "work", []);
    assert.equal("work" in cleared.projectOrderByTab, false);
    assert.deepEqual(base.projectOrderByTab, { work: ["p1"] });
  });

  test("setWorkspaceOrderForProject forces custom sort, copies list, and deletes empty buckets", () => {
    const base = makeSettings({
      sortWorkspacesBy: "recent",
      workspaceOrderByProject: { p1: ["w1"] },
    });
    const input = ["w2", "w1"];
    const updated = setWorkspaceOrderForProject(base, "p1", input);
    input.push("w3");
    assert.equal(updated.sortWorkspacesBy, "custom");
    assert.deepEqual(updated.workspaceOrderByProject.p1, ["w2", "w1"]);

    const fromName = makeSettings({
      sortWorkspacesBy: "name",
      workspaceOrderByProject: { p1: ["w1"], p2: ["w9"] },
    });
    const cleared = setWorkspaceOrderForProject(fromName, "p1", []);
    assert.equal(cleared.sortWorkspacesBy, "custom");
    assert.equal("p1" in cleared.workspaceOrderByProject, false);
    assert.deepEqual(cleared.workspaceOrderByProject, { p2: ["w9"] });
  });

  test("moveWorkspaceTab moves left/right and returns null at boundaries or unknown id", () => {
    const base = makeSettings({
      tabs: [
        { id: "a", name: "A" },
        { id: "b", name: "B" },
        { id: "c", name: "C" },
      ],
    });
    assert.equal(moveWorkspaceTab(base, "missing", 1), null);
    assert.equal(moveWorkspaceTab(base, "a", -1), null);
    assert.equal(moveWorkspaceTab(base, "c", 1), null);

    const right = moveWorkspaceTab(base, "a", 1);
    assert.ok(right);
    assert.deepEqual(
      right.tabs.map((tab) => tab.id),
      ["b", "a", "c"],
    );

    const left = moveWorkspaceTab(base, "c", -1);
    assert.ok(left);
    assert.deepEqual(
      left.tabs.map((tab) => tab.id),
      ["a", "c", "b"],
    );
    assert.deepEqual(
      base.tabs.map((tab) => tab.id),
      ["a", "b", "c"],
    );
  });

  test("reorderWorkspaceTabs handles before/after and returns null for self, missing, and no-op", () => {
    const base = makeSettings({
      tabs: [
        { id: "a", name: "A" },
        { id: "b", name: "B" },
        { id: "c", name: "C" },
      ],
    });
    assert.equal(reorderWorkspaceTabs(base, "a", "a", "before"), null);
    assert.equal(reorderWorkspaceTabs(base, "a", "missing", "after"), null);
    assert.equal(reorderWorkspaceTabs(base, "a", "b", "before"), null);

    const moved = reorderWorkspaceTabs(base, "c", "a", "before");
    assert.ok(moved);
    assert.deepEqual(
      moved.tabs.map((tab) => tab.id),
      ["c", "a", "b"],
    );

    const movedAfter = reorderWorkspaceTabs(base, "a", "c", "after");
    assert.ok(movedAfter);
    assert.deepEqual(
      movedAfter.tabs.map((tab) => tab.id),
      ["b", "c", "a"],
    );
    assert.deepEqual(
      base.tabs.map((tab) => tab.id),
      ["a", "b", "c"],
    );
  });

  test("deleteWorkspaceTab removes tab, its assignments, and its projectOrderByTab bucket only", () => {
    const base = makeSettings({
      tabs: [
        { id: "work", name: "Work" },
        { id: "oss", name: "OSS" },
      ],
      assignments: { p1: "work", p2: "oss", p3: "work" },
      projectOrderByTab: { work: ["p1", "p3"], oss: ["p2"] },
      workspaceOrderByProject: { p1: ["w1"] },
    });
    const baseSnapshot = structuredClone(base);

    const next = deleteWorkspaceTab(base, "work");
    assert.deepEqual(next.tabs, [{ id: "oss", name: "OSS" }]);
    assert.deepEqual(next.assignments, { p2: "oss" });
    assert.deepEqual(next.projectOrderByTab, { oss: ["p2"] });
    assert.deepEqual(next.workspaceOrderByProject, { p1: ["w1"] });
    assert.deepEqual(base, baseSnapshot);
  });
});
