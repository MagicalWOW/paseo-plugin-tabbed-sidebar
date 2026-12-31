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
  buildVisibleWorkspaceForest,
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

  test("sidebar action bus shares state across separate module bundles via globalThis bridge", async (t) => {
    clearPendingSidebarAction();
    t.after(clearPendingSidebarAction);
    const secondBundle = await import("../client/sidebar-actions.ts?bundle=second-host");
    assert.notEqual(
      secondBundle.dispatchSidebarAction,
      dispatchSidebarAction,
      "expected a distinct module evaluation to simulate a second bundle/host",
    );

    const received = [];
    // Queue on bundle A, deliver on bundle B.
    dispatchSidebarAction({ type: "tab.select", index: 2 });
    const unsubB = secondBundle.registerSidebarActionListener((command) => received.push(command));
    t.after(unsubB);
    await Promise.resolve();
    assert.deepEqual(received, [{ type: "tab.select", index: 2 }]);

    // Mounted dispatch on bundle A reaches listener registered on bundle B.
    dispatchSidebarAction({ type: "tab.next" });
    assert.deepEqual(received, [
      { type: "tab.select", index: 2 },
      { type: "tab.next" },
    ]);

    unsubB();

    // Pending command queued on bundle B can be cleared by bundle A.
    secondBundle.dispatchSidebarAction({ type: "tab.create" });
    clearPendingSidebarAction();
    const afterClear = [];
    const unsubA = registerSidebarActionListener((command) => afterClear.push(command));
    t.after(unsubA);
    await Promise.resolve();
    assert.deepEqual(afterClear, []);
    unsubA();
  });

  test("sidebar action bus manages overlapping listener stacks on mount, unmount, and queued delivery", async (t) => {
    clearPendingSidebarAction();
    t.after(clearPendingSidebarAction);

    // Overlapping mount while a pending command is queued: only the newest top-of-stack listener receives it.
    const queuedA = [];
    const queuedB = [];
    dispatchSidebarAction({ type: "tab.select", index: 1 });
    const unsubQueuedA = registerSidebarActionListener((cmd) => queuedA.push(cmd));
    t.after(unsubQueuedA);
    const unsubQueuedB = registerSidebarActionListener((cmd) => queuedB.push(cmd));
    t.after(unsubQueuedB);
    await Promise.resolve();
    assert.deepEqual(queuedA, []);
    assert.deepEqual(queuedB, [{ type: "tab.select", index: 1 }]);
    unsubQueuedB();
    unsubQueuedA();

    const receivedA = [];
    const receivedB = [];

    const unsubA = registerSidebarActionListener((cmd) => receivedA.push(cmd));
    t.after(unsubA);
    const unsubB = registerSidebarActionListener((cmd) => receivedB.push(cmd));
    t.after(unsubB);

    // Top of stack (B) receives actions while both are mounted.
    dispatchSidebarAction({ type: "tab.next" });
    assert.deepEqual(receivedA, []);
    assert.deepEqual(receivedB, [{ type: "tab.next" }]);

    // Unmounting B restores A as active listener.
    unsubB();
    dispatchSidebarAction({ type: "tab.previous" });
    assert.deepEqual(receivedA, [{ type: "tab.previous" }]);
    assert.deepEqual(receivedB, [{ type: "tab.next" }]);

    // Re-stacking B and unmounting A first leaves B active.
    const unsubB2 = registerSidebarActionListener((cmd) => receivedB.push(cmd));
    t.after(unsubB2);
    unsubA();
    dispatchSidebarAction({ type: "attention.next" });
    assert.deepEqual(receivedA, [{ type: "tab.previous" }]);
    assert.deepEqual(receivedB, [{ type: "tab.next" }, { type: "attention.next" }]);

    unsubB2();
  });

  test("sidebar action bus handles StrictMode double-register/unsubscribe before microtask delivery", async (t) => {
    clearPendingSidebarAction();
    t.after(clearPendingSidebarAction);
    const receivedFirst = [];
    const receivedSecond = [];

    dispatchSidebarAction({ type: "tab.create" });

    // Simulate React StrictMode mount -> cleanup -> remount in the same synchronous tick.
    const unsubFirst = registerSidebarActionListener((cmd) => receivedFirst.push(cmd));
    t.after(unsubFirst);
    unsubFirst();
    const unsubSecond = registerSidebarActionListener((cmd) => receivedSecond.push(cmd));
    t.after(unsubSecond);

    await Promise.resolve();
    assert.deepEqual(receivedFirst, []);
    assert.deepEqual(receivedSecond, [{ type: "tab.create" }]);
    unsubSecond();

    // Unsubscribing before microtask with no replacement drops delivery for that listener
    // while keeping the pending command available for a later mount.
    const dropped = [];
    const later = [];
    dispatchSidebarAction({ type: "tab.next" });
    const unsubEarly = registerSidebarActionListener((cmd) => dropped.push(cmd));
    t.after(unsubEarly);
    unsubEarly();
    await Promise.resolve();
    assert.deepEqual(dropped, []);

    const unsubLater = registerSidebarActionListener((cmd) => later.push(cmd));
    t.after(unsubLater);
    await Promise.resolve();
    assert.deepEqual(later, [{ type: "tab.next" }]);
    unsubLater();
  });

  test("sidebar action bus drops expired pending commands after 15s TTL and delivers within TTL", async (t) => {
    clearPendingSidebarAction();
    t.after(clearPendingSidebarAction);
    let now = 1_000_000;
    t.mock.method(Date, "now", () => now);

    // Just within TTL (15_000ms) -> delivered.
    dispatchSidebarAction({ type: "tab.next" });
    now += 15_000;
    const withinTtl = [];
    const unsub1 = registerSidebarActionListener((cmd) => withinTtl.push(cmd));
    t.after(unsub1);
    await Promise.resolve();
    assert.deepEqual(withinTtl, [{ type: "tab.next" }]);
    unsub1();

    // Past TTL (15_001ms) -> silently dropped.
    dispatchSidebarAction({ type: "tab.previous" });
    now += 15_001;
    const expired = [];
    const unsub2 = registerSidebarActionListener((cmd) => expired.push(cmd));
    t.after(unsub2);
    await Promise.resolve();
    assert.deepEqual(expired, []);
    unsub2();
  });

  test("sidebar action bus clears pending command on ensureViewActive sync throw or async rejection without clobbering newer commands", async (t) => {
    clearPendingSidebarAction();
    t.after(clearPendingSidebarAction);

    // Sync throw does not propagate and clears pending command.
    assert.doesNotThrow(() => {
      dispatchSidebarAction({ type: "tab.next" }, () => {
        throw new Error("sidebar activation failed synchronously");
      });
    });
    const afterSyncThrow = [];
    const unsub1 = registerSidebarActionListener((cmd) => afterSyncThrow.push(cmd));
    t.after(unsub1);
    await Promise.resolve();
    assert.deepEqual(afterSyncThrow, []);
    unsub1();

    // Async rejection clears pending command once settled.
    dispatchSidebarAction({ type: "tab.previous" }, () => Promise.reject(new Error("async failure")));
    await Promise.resolve();
    await Promise.resolve();
    const afterAsyncReject = [];
    const unsub2 = registerSidebarActionListener((cmd) => afterAsyncReject.push(cmd));
    t.after(unsub2);
    await Promise.resolve();
    assert.deepEqual(afterAsyncReject, []);
    unsub2();

    // A stale rejection from an earlier dispatch must not clear a newer pending command.
    let rejectFirst;
    const firstPromise = new Promise((_, reject) => {
      rejectFirst = reject;
    });
    dispatchSidebarAction({ type: "tab.next" }, () => firstPromise);
    dispatchSidebarAction({ type: "tab.create" }, () => Promise.resolve());
    rejectFirst(new Error("stale activation failure"));
    await Promise.resolve();
    await Promise.resolve();

    const afterSupersede = [];
    const unsub3 = registerSidebarActionListener((cmd) => afterSupersede.push(cmd));
    t.after(unsub3);
    await Promise.resolve();
    assert.deepEqual(afterSupersede, [{ type: "tab.create" }]);
    unsub3();
  });
});

describe("workspace forest hierarchy (buildVisibleWorkspaceForest)", () => {
  function flattenForest(forest) {
    const visited = [];
    const walk = (nodes, depth) => {
      for (const node of nodes) {
        visited.push({ key: node.key, depth });
        const children = forest.childrenByParent.get(node.key);
        if (children) walk(children, depth + 1);
      }
    };
    walk(forest.roots, 0);
    return visited;
  }

  test("preserves depth >= 4 nesting, custom ordering at every level, and promotes children of hidden parents", () => {
    const nodes = [
      "r2",
      "orphan-child",
      "r1",
      "d1",
      "d2-first",
      "d2-second",
      "d3",
      "d4-first",
      "d4-second",
      "d5",
      "c-first",
      "c-second",
    ].map((key) => ({ key }));
    const byKey = new Map(nodes.map((n) => [n.key, n]));
    const hiddenChild = { key: "hidden-not-in-visible" };

    // Supply children reversed at depth 1, depth 2, and depth 4; include hidden child and hidden parent.
    const childrenByParentKey = new Map([
      ["hidden-parent", [byKey.get("orphan-child")]],
      ["r1", [hiddenChild, byKey.get("d1")]],
      ["d1", [byKey.get("d2-second"), byKey.get("d2-first")]],
      ["d2-first", [byKey.get("d3")]],
      ["d3", [byKey.get("d4-second"), byKey.get("d4-first")]],
      ["d4-first", [byKey.get("d5")]],
      ["r2", [byKey.get("c-second"), byKey.get("c-first")]],
    ]);

    const forest = buildVisibleWorkspaceForest(nodes, childrenByParentKey);
    const flat = flattenForest(forest);

    assert.deepEqual(
      forest.roots.map((n) => n.key),
      ["r2", "orphan-child", "r1"],
    );
    assert.deepEqual(flat, [
      { key: "r2", depth: 0 },
      { key: "c-first", depth: 1 },
      { key: "c-second", depth: 1 },
      { key: "orphan-child", depth: 0 },
      { key: "r1", depth: 0 },
      { key: "d1", depth: 1 },
      { key: "d2-first", depth: 2 },
      { key: "d3", depth: 3 },
      { key: "d4-first", depth: 4 },
      { key: "d5", depth: 5 },
      { key: "d4-second", depth: 4 },
      { key: "d2-second", depth: 2 },
    ]);
  });

  test("breaks self-cycles, 2-node cycles, root-attached cycles, and shared children without dropping or duplicating nodes", () => {
    const self = { key: "self" };
    const a = { key: "a" };
    const b = { key: "b" };
    const root = { key: "root" };
    const c1 = { key: "c1" };
    const c2 = { key: "c2" };
    const p1 = { key: "p1" };
    const p2 = { key: "p2" };
    const shared = { key: "shared" };
    const ordered = [self, a, b, root, c1, c2, p1, p2, shared];

    const childrenByParentKey = new Map([
      ["self", [self]],
      ["a", [b]],
      ["b", [a]],
      ["root", [c1]],
      ["c1", [c2]],
      ["c2", [c1]],
      ["p1", [shared]],
      ["p2", [shared]],
    ]);

    const forest = buildVisibleWorkspaceForest(ordered, childrenByParentKey);
    const flat = flattenForest(forest);

    assert.deepEqual(
      flat.map((entry) => entry.key).sort(),
      ordered.map((n) => n.key).sort(),
      "every visible workspace must be rendered even when parent links form cycles or DAG diamonds",
    );
    assert.equal(flat.length, ordered.length, "no workspace may be rendered more than once");
    assert.deepEqual(
      forest.roots.map((n) => n.key),
      ["self", "root", "p1", "p2", "a"],
    );
    assert.equal(forest.childrenByParent.has("self"), false);
    assert.deepEqual(
      forest.childrenByParent.get("a")?.map((n) => n.key),
      ["b"],
    );
    assert.equal(forest.childrenByParent.has("b"), false);
    assert.deepEqual(
      forest.childrenByParent.get("root")?.map((n) => n.key),
      ["c1"],
    );
    assert.deepEqual(
      forest.childrenByParent.get("c1")?.map((n) => n.key),
      ["c2"],
    );
    assert.equal(forest.childrenByParent.has("c2"), false);
    assert.deepEqual(
      forest.childrenByParent.get("p1")?.map((n) => n.key),
      ["shared"],
    );
    assert.equal(forest.childrenByParent.has("p2"), false);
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

  test("formats relative timestamps across all units and handles invalid, non-finite, or boundary inputs", () => {
    const now = Date.parse("2026-12-27T12:00:00Z");
    const dayMs = 24 * 60 * 60_000;
    assert.equal(getRelativeTimeParts(null, now), null);
    assert.equal(getRelativeTimeParts(undefined, now), null);
    assert.equal(getRelativeTimeParts("not-a-date", now), null);
    assert.equal(getRelativeTimeParts("2026-12-27T11:00:00Z", Number.NaN), null);
    assert.equal(getRelativeTimeParts("2026-12-27T11:00:00Z", Number.POSITIVE_INFINITY), null);
    assert.equal(getRelativeTimeParts("2026-12-27T11:00:00Z", Number.NEGATIVE_INFINITY), null);
    assert.deepEqual(getRelativeTimeParts("2026-12-27T12:05:00Z", now), { unit: "now", count: 0 });
    assert.deepEqual(getRelativeTimeParts("2026-12-27T11:59:30Z", now), { unit: "now", count: 0 });
    assert.deepEqual(getRelativeTimeParts("2026-12-27T11:45:00Z", now), { unit: "minutes", count: 15 });
    assert.deepEqual(getRelativeTimeParts("2026-12-27T09:00:00Z", now), { unit: "hours", count: 3 });
    assert.deepEqual(getRelativeTimeParts("2026-12-23T12:00:00Z", now), { unit: "days", count: 4 });
    assert.deepEqual(getRelativeTimeParts("2026-10-20T12:00:00Z", now), { unit: "months", count: 2 });
    // 360-364 days cap at 11 months so there is no "12mo" jump before 365 days ("1y").
    for (const days of [360, 362, 364]) {
      assert.deepEqual(
        getRelativeTimeParts(new Date(now - days * dayMs).toISOString(), now),
        { unit: "months", count: 11 },
      );
    }
    assert.deepEqual(
      getRelativeTimeParts(new Date(now - 365 * dayMs).toISOString(), now),
      { unit: "years", count: 1 },
    );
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
