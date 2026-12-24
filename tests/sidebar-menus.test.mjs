import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  archiveWorkspace,
  buildMoveToTabItems,
  buildProjectRootMenuItems,
  buildWorkspaceRootMenuItems,
  mergeWorkspaceLabels,
} from "../client/sidebar-menu-models.ts";
import { UNASSIGNED_TAB_ID } from "../shared/settings.ts";

const FORBIDDEN_LABEL_PATTERNS = [
  /finder/i,
  /file explorer/i,
  /file manager/i,
  /open.*folder/i,
  /\breveal\b/i,
  /project settings/i,
  /remove project/i,
  /delete project/i,
  /remove.*folder/i,
  /delete.*folder/i,
  /remove.*directory/i,
  /delete.*directory/i,
];

function signature(entries) {
  return entries.map((entry) => (entry.kind === "separator" ? "---" : entry.label));
}

function assertCleanEntries(entries) {
  assert.ok(entries.length > 0);
  assert.notEqual(entries[0].kind, "separator", "menu must not start with a separator");
  assert.notEqual(
    entries[entries.length - 1].kind,
    "separator",
    "menu must not end with a separator",
  );
  for (let i = 1; i < entries.length; i += 1) {
    assert.ok(
      !(entries[i - 1].kind === "separator" && entries[i].kind === "separator"),
      "menu must not contain consecutive separators",
    );
  }
  for (const entry of entries) {
    if (entry.kind !== "item") continue;
    for (const pattern of FORBIDDEN_LABEL_PATTERNS) {
      assert.equal(
        pattern.test(entry.label),
        false,
        `unexpected forbidden menu label "${entry.label}" matching ${pattern}`,
      );
    }
  }
}

describe("client/sidebar-menu-models", () => {
  test("buildProjectRootMenuItems emits exact items, valid move bounds, and no forbidden actions or obsolete separators", () => {
    const cases = [
      {
        input: { projectIndex: 0, projectCount: 3 },
        expected: ["New workspace", "Copy path", "---", "Move to tab", "Move down"],
      },
      {
        input: { projectIndex: 1, projectCount: 3 },
        expected: ["New workspace", "Copy path", "---", "Move to tab", "Move up", "Move down"],
      },
      {
        input: { projectIndex: 2, projectCount: 3 },
        expected: ["New workspace", "Copy path", "---", "Move to tab", "Move up"],
      },
      {
        input: { projectIndex: 0, projectCount: 1 },
        expected: ["New workspace", "Copy path", "---", "Move to tab"],
      },
      {
        input: { projectIndex: -1, projectCount: 2 },
        expected: ["New workspace", "Copy path", "---", "Move to tab"],
      },
      {
        input: { projectIndex: 5, projectCount: 2 },
        expected: ["New workspace", "Copy path", "---", "Move to tab"],
      },
    ];

    for (const { input, expected } of cases) {
      const entries = buildProjectRootMenuItems(input);
      assertCleanEntries(entries);
      assert.deepEqual(signature(entries), expected);
    }

    const middle = buildProjectRootMenuItems({ projectIndex: 1, projectCount: 3 });
    assert.deepEqual(
      middle.filter((entry) => entry.kind === "separator").map((entry) => entry.id),
      ["tab-actions"],
    );
  });

  test("buildMoveToTabItems lists custom tabs plus Unassigned and checks/disables only the current tab", () => {
    const tabs = [
      { id: "work", name: "Work" },
      { id: "oss", name: "OSS" },
    ];

    assert.deepEqual(buildMoveToTabItems({ tabs, currentTabId: "work" }), [
      { tabId: "work", label: "Work", checked: true, disabled: true },
      { tabId: "oss", label: "OSS", checked: false, disabled: false },
      { tabId: UNASSIGNED_TAB_ID, label: "Unassigned", checked: false, disabled: false },
    ]);

    assert.deepEqual(buildMoveToTabItems({ tabs, currentTabId: UNASSIGNED_TAB_ID }), [
      { tabId: "work", label: "Work", checked: false, disabled: false },
      { tabId: "oss", label: "OSS", checked: false, disabled: false },
      { tabId: UNASSIGNED_TAB_ID, label: "Unassigned", checked: true, disabled: true },
    ]);

    assert.deepEqual(buildMoveToTabItems({ tabs: [], currentTabId: UNASSIGNED_TAB_ID }), [
      { tabId: UNASSIGNED_TAB_ID, label: "Unassigned", checked: true, disabled: true },
    ]);
  });

  test("buildWorkspaceRootMenuItems emits exact items for branch, pin, archive confirmation, and loading states", () => {
    const withBranch = buildWorkspaceRootMenuItems({
      branch: "feat/native",
      isPinned: false,
      confirmArchive: false,
    });
    assertCleanEntries(withBranch);
    assert.deepEqual(signature(withBranch), [
      "Copy path",
      "Copy branch name",
      "Rename",
      "Pin",
      "Labels",
      "---",
      "Archive",
    ]);
    assert.deepEqual(
      withBranch.filter((entry) => entry.kind === "separator").map((entry) => entry.id),
      ["archive-section"],
    );

    for (const emptyBranch of [null, undefined, ""]) {
      const entries = buildWorkspaceRootMenuItems({
        branch: emptyBranch,
        isPinned: true,
        confirmArchive: false,
      });
      assertCleanEntries(entries);
      assert.deepEqual(signature(entries), [
        "Copy path",
        "Rename",
        "Unpin",
        "Labels",
        "---",
        "Archive",
      ]);
    }

    const confirmEntries = buildWorkspaceRootMenuItems({
      branch: "main",
      isPinned: false,
      confirmArchive: true,
      archiving: false,
    });
    assertCleanEntries(confirmEntries);
    assert.deepEqual(confirmEntries.at(-1), {
      kind: "item",
      id: "confirm-archive",
      label: "Are you sure?",
      icon: "Archive",
      danger: true,
      dangerFilled: true,
      loading: false,
      accessibilityLabel: "Confirm archive workspace",
    });

    const archivingEntries = buildWorkspaceRootMenuItems({
      branch: "main",
      isPinned: false,
      confirmArchive: true,
      archiving: true,
    });
    assertCleanEntries(archivingEntries);
    assert.deepEqual(archivingEntries.at(-1), {
      kind: "item",
      id: "confirm-archive",
      label: "Archiving…",
      icon: "Archive",
      danger: true,
      dangerFilled: true,
      loading: true,
      accessibilityLabel: "Confirm archive workspace",
    });
  });

  test("mergeWorkspaceLabels merges assigned and host labels, deduplicates exact keys, drops blanks, and sorts case-insensitively", () => {
    assert.deepEqual(
      mergeWorkspaceLabels(["beta", "Alpha"], ["", "Alpha", "gamma", "beta"]),
      ["Alpha", "beta", "gamma"],
    );
    assert.deepEqual(
      mergeWorkspaceLabels(["zeta"], ["Alpha", "beta"]),
      ["Alpha", "beta", "zeta"],
    );
    assert.deepEqual(mergeWorkspaceLabels([], ["", ""]), []);
  });

  test("archiveWorkspace resolves when no error is returned and throws on result.error or rejection", async () => {
    await archiveWorkspace(async () => undefined);
    await archiveWorkspace(async () => ({}));
    await archiveWorkspace(async () => ({ error: null }));
    await archiveWorkspace(async () => ({ error: "" }));

    await assert.rejects(
      () => archiveWorkspace(async () => ({ error: "Worktree busy" })),
      /Worktree busy/,
    );
    await assert.rejects(
      () => archiveWorkspace(async () => Promise.reject(new Error("RPC failed"))),
      /RPC failed/,
    );
  });
});
