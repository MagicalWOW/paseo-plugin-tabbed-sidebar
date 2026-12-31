import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { computeContextMenuPosition } from "../client/context-menu-position.ts";
import { compareWorkspaces } from "../client/workspace-sort.ts";
import { formatError } from "../shared/errors.ts";

function makeWorkspace(overrides = {}) {
  return {
    pinnedAt: null,
    lastPromptAt: null,
    createdAt: null,
    title: null,
    name: "default",
    ...overrides,
  };
}

describe("client/workspace-sort compareWorkspaces", () => {
  test("pinned workspaces always precede unpinned across all sort modes", () => {
    const pinned = makeWorkspace({
      pinnedAt: "2026-01-01T00:00:00.000Z",
      lastPromptAt: "2026-01-01T00:00:00.000Z",
      name: "zzz",
    });
    const unpinned = makeWorkspace({
      lastPromptAt: "2026-12-31T00:00:00.000Z",
      name: "aaa",
    });

    for (const sortBy of ["custom", "recent", "name"]) {
      assert.ok(compareWorkspaces(pinned, unpinned, sortBy) < 0);
      assert.ok(compareWorkspaces(unpinned, pinned, sortBy) > 0);
    }
  });

  test("recent and custom sort by lastPromptAt ?? createdAt descending, tying by title/name", () => {
    const newestPrompt = makeWorkspace({
      lastPromptAt: "2026-05-03T10:00:00Z",
      createdAt: "2026-01-01T00:00:00Z",
      name: "z",
    });
    const fallbackCreated = makeWorkspace({
      lastPromptAt: null,
      createdAt: "2026-05-02T10:00:00Z",
      name: "a",
    });
    const tieAlpha = makeWorkspace({
      lastPromptAt: "2026-05-01T10:00:00Z",
      title: "Alpha",
      name: "z-name",
    });
    const tieBeta = makeWorkspace({
      lastPromptAt: "2026-05-01T10:00:00Z",
      title: "   ",
      name: "beta",
    });

    for (const sortBy of ["recent", "custom"]) {
      const sorted = [tieBeta, fallbackCreated, tieAlpha, newestPrompt].sort((a, b) =>
        compareWorkspaces(a, b, sortBy),
      );
      assert.deepEqual(sorted, [newestPrompt, fallbackCreated, tieAlpha, tieBeta]);
    }
  });

  test("name sort ignores timestamps and sorts case-insensitively by trimmed title or name", () => {
    const items = [
      makeWorkspace({ lastPromptAt: "2026-12-01T00:00:00Z", title: "  gamma  ", name: "aaa" }),
      makeWorkspace({ lastPromptAt: "2026-01-01T00:00:00Z", title: "   ", name: "Alpha" }),
      makeWorkspace({ lastPromptAt: "2026-06-01T00:00:00Z", title: "beta", name: "zzz" }),
    ];
    const sorted = [...items].sort((a, b) => compareWorkspaces(a, b, "name"));
    assert.deepEqual(
      sorted.map((item) => item.name),
      ["Alpha", "zzz", "aaa"],
    );
  });
});

describe("client/context-menu-position computeContextMenuPosition", () => {
  test("places below anchor by default for start and end alignment", () => {
    const start = computeContextMenuPosition({
      anchor: { rect: { x: 100, y: 100, width: 40, height: 24 }, align: "start", offset: 6 },
      contentSize: { width: 160, height: 120 },
      windowSize: { width: 800, height: 600 },
    });
    assert.deepEqual(start, { left: 100, top: 130, placement: "bottom" });

    const end = computeContextMenuPosition({
      anchor: { rect: { x: 300, y: 100, width: 40, height: 24 }, align: "end", offset: 6 },
      contentSize: { width: 160, height: 120 },
      windowSize: { width: 800, height: 600 },
    });
    assert.deepEqual(end, { left: 180, top: 130, placement: "bottom" });
  });

  test("flips to top when space below is insufficient and space above is larger", () => {
    const pos = computeContextMenuPosition({
      anchor: { rect: { x: 100, y: 500, width: 40, height: 24 }, align: "start", offset: 6 },
      contentSize: { width: 160, height: 120 },
      windowSize: { width: 800, height: 600 },
    });
    assert.deepEqual(pos, { left: 100, top: 374, placement: "top" });
  });

  test("stays bottom when cramped below but space above is not larger", () => {
    const pos = computeContextMenuPosition({
      anchor: { rect: { x: 50, y: 80, width: 40, height: 24 }, align: "start", offset: 6 },
      contentSize: { width: 160, height: 120 },
      windowSize: { width: 800, height: 200 },
    });
    assert.equal(pos.placement, "bottom");
    assert.equal(pos.top, 72);
  });

  test("clamps left and top to EDGE_PADDING = 8 on all edges and oversized content", () => {
    // Left and top overflow.
    const topLeft = computeContextMenuPosition({
      anchor: { rect: { x: -20, y: 0, width: 10, height: 10 }, align: "end", offset: 6 },
      contentSize: { width: 100, height: 100 },
      windowSize: { width: 500, height: 500 },
    });
    assert.equal(topLeft.left, 8);
    assert.equal(topLeft.top, 16);

    // Right edge clamp.
    const right = computeContextMenuPosition({
      anchor: { rect: { x: 480, y: 20, width: 10, height: 10 }, align: "start", offset: 4 },
      contentSize: { width: 150, height: 80 },
      windowSize: { width: 500, height: 500 },
    });
    assert.equal(right.left, 342);

    // Oversized content clamps to EDGE_PADDING.
    const oversized = computeContextMenuPosition({
      anchor: { rect: { x: 50, y: 50, width: 20, height: 20 }, align: "start", offset: 4 },
      contentSize: { width: 900, height: 900 },
      windowSize: { width: 400, height: 300 },
    });
    assert.equal(oversized.left, 8);
    assert.equal(oversized.top, 8);
  });
});

describe("shared/errors formatError", () => {
  test("extracts messages from Errors, plain error-like objects, and null-prototype objects without throwing", () => {
    assert.equal(formatError(new Error("disk full")), "disk full");
    assert.equal(formatError(new Error("")), "Error");

    const nameless = new Error("");
    nameless.name = "";
    assert.equal(formatError(nameless), "Unknown error");

    assert.equal(formatError({ message: "boom" }), "boom");
    assert.equal(formatError({ message: "" }), "[object Object]");

    const nullProto = Object.create(null);
    assert.equal(formatError(nullProto), "Unknown error");

    const nullProtoWithMsg = Object.assign(Object.create(null), { message: "null-proto boom" });
    assert.equal(formatError(nullProtoWithMsg), "null-proto boom");

    assert.equal(formatError("raw failure"), "raw failure");
  });
});
