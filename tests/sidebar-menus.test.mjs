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

function itemIds(entries) {
  return entries.filter((entry) => entry.kind === "item").map((entry) => entry.id);
}

function assertCleanSeparators(entries) {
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
    if (entry.kind === "item") {
      assert.ok(entry.label.trim().length > 0, `menu item "${entry.id}" must have a non-empty label`);
    }
  }
}

describe("client/sidebar-menu-models", () => {
  test("buildProjectRootMenuItems enforces move bounds, archive-done enablement, and separator hygiene", () => {
    const cases = [
      { input: { projectIndex: 0, projectCount: 3, doneWorkspaceCount: 0 }, canUp: false, canDown: true },
      { input: { projectIndex: 1, projectCount: 3, doneWorkspaceCount: 2 }, canUp: true, canDown: true },
      { input: { projectIndex: 2, projectCount: 3, doneWorkspaceCount: 1 }, canUp: true, canDown: false },
      { input: { projectIndex: 0, projectCount: 1 }, canUp: false, canDown: false },
      { input: { projectIndex: -1, projectCount: 2 }, canUp: false, canDown: false },
      { input: { projectIndex: 5, projectCount: 2 }, canUp: false, canDown: false },
    ];

    for (const { input, canUp, canDown } of cases) {
      const entries = buildProjectRootMenuItems(input);
      assertCleanSeparators(entries);
      const ids = itemIds(entries);
      assert.ok(ids.includes("new-workspace"));
      assert.ok(ids.includes("copy-path"));
      assert.ok(ids.includes("archive-done"));
      assert.ok(ids.includes("move-to-tab"));
      assert.equal(ids.includes("move-up"), canUp);
      assert.equal(ids.includes("move-down"), canDown);
    }

    const emptyArchiveItem = buildProjectRootMenuItems({
      projectIndex: 0,
      projectCount: 1,
      doneWorkspaceCount: 0,
    }).find((entry) => entry.kind === "item" && entry.id === "archive-done");
    assert.equal(emptyArchiveItem?.disabled, true);

    const enabledArchiveItem = buildProjectRootMenuItems({
      projectIndex: 0,
      projectCount: 1,
      doneWorkspaceCount: 3,
    }).find((entry) => entry.kind === "item" && entry.id === "archive-done");
    assert.equal(enabledArchiveItem?.disabled, false);
    assert.ok(enabledArchiveItem?.label.includes("3"));
  });

  test("buildMoveToTabItems lists custom tabs plus Unassigned and checks/disables only the current tab", () => {
    const tabs = [
      { id: "work", name: "Work" },
      { id: "oss", name: "OSS" },
    ];

    const onWork = buildMoveToTabItems({ tabs, currentTabId: "work" });
    assert.deepEqual(
      onWork.map(({ tabId, checked, disabled }) => ({ tabId, checked, disabled })),
      [
        { tabId: "work", checked: true, disabled: true },
        { tabId: "oss", checked: false, disabled: false },
        { tabId: UNASSIGNED_TAB_ID, checked: false, disabled: false },
      ],
    );

    const onUnassigned = buildMoveToTabItems({
      tabs,
      currentTabId: UNASSIGNED_TAB_ID,
      unassignedLabel: "未分配",
    });
    assert.deepEqual(onUnassigned.at(-1), {
      tabId: UNASSIGNED_TAB_ID,
      label: "未分配",
      checked: true,
      disabled: true,
    });

    const emptyTabs = buildMoveToTabItems({ tabs: [], currentTabId: UNASSIGNED_TAB_ID });
    assert.equal(emptyTabs.length, 1);
    assert.equal(emptyTabs[0].tabId, UNASSIGNED_TAB_ID);
    assert.equal(emptyTabs[0].checked, true);
    assert.equal(emptyTabs[0].disabled, true);
  });

  test("buildWorkspaceRootMenuItems toggles branch copy, pin state, custom reorder bounds, and archive confirmation", () => {
    const withBranch = buildWorkspaceRootMenuItems({
      branch: "feat/native",
      isPinned: false,
      confirmArchive: false,
    });
    assertCleanSeparators(withBranch);
    assert.ok(itemIds(withBranch).includes("copy-branch"));
    assert.equal(itemIds(withBranch).includes("move-up"), false);
    assert.equal(itemIds(withBranch).includes("move-down"), false);
    const unpinnedIcon = withBranch.find((e) => e.kind === "item" && e.id === "toggle-pin")?.icon;

    for (const emptyBranch of [null, undefined, ""]) {
      const withoutBranch = buildWorkspaceRootMenuItems({
        branch: emptyBranch,
        isPinned: true,
        confirmArchive: false,
      });
      assertCleanSeparators(withoutBranch);
      assert.equal(itemIds(withoutBranch).includes("copy-branch"), false);
      const pinnedIcon = withoutBranch.find((e) => e.kind === "item" && e.id === "toggle-pin")?.icon;
      assert.notEqual(pinnedIcon, unpinnedIcon);
    }

    for (const [canMoveUp, canMoveDown] of [
      [true, true],
      [true, false],
      [false, true],
    ]) {
      const entries = buildWorkspaceRootMenuItems({
        branch: null,
        isPinned: false,
        confirmArchive: false,
        canMoveUp,
        canMoveDown,
      });
      assertCleanSeparators(entries);
      assert.equal(itemIds(entries).includes("move-up"), canMoveUp);
      assert.equal(itemIds(entries).includes("move-down"), canMoveDown);
    }

    const confirmEntries = buildWorkspaceRootMenuItems({
      branch: "main",
      isPinned: false,
      confirmArchive: true,
      archiving: false,
    });
    assertCleanSeparators(confirmEntries);
    const confirmItem = confirmEntries.at(-1);
    assert.equal(confirmItem?.kind, "item");
    assert.equal(confirmItem?.id, "confirm-archive");
    assert.equal(confirmItem?.danger, true);
    assert.equal(confirmItem?.dangerFilled, true);
    assert.equal(confirmItem?.loading, false);

    const archivingEntries = buildWorkspaceRootMenuItems({
      branch: "main",
      isPinned: false,
      confirmArchive: true,
      archiving: true,
    });
    assertCleanSeparators(archivingEntries);
    const archivingItem = archivingEntries.at(-1);
    assert.equal(archivingItem?.kind, "item");
    assert.equal(archivingItem?.id, "confirm-archive");
    assert.equal(archivingItem?.danger, true);
    assert.equal(archivingItem?.loading, true);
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
