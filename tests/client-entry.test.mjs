import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import { PluginTranslationRuntime } from "../node_modules/@getpaseo/plugin/dist/client/translations.js";
import {
  ACTION_IDS,
  clearPendingSidebarAction,
  registerSidebarActionListener,
  SIDEBAR_VIEW_ID,
  TAB_SELECT_NUMBERS,
} from "../client/sidebar-actions.ts";
import {
  buildProjectRootMenuItems,
  buildWorkspaceRootMenuItems,
} from "../client/sidebar-menu-models.ts";
import * as settingsModule from "../shared/settings.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const INDEX_CLIENT_URL = pathToFileURL(path.join(REPO_ROOT, "index.client.tsx")).href;
const STUB_COMPONENTS_URL =
  "data:text/javascript,export function TabbedSidebarSettingsScreen(){} export function TabbedSidebarView(){}";
const TRANSLATIONS_SDK_URL = pathToFileURL(
  path.join(REPO_ROOT, "node_modules/@getpaseo/plugin/dist/client/translations.js"),
).href;

let contributePromise = null;

function loadClientEntry() {
  if (!contributePromise) {
    registerHooks({
      resolve(specifier, context, nextResolve) {
        if (context.parentURL === INDEX_CLIENT_URL) {
          if (specifier === "./client/settings-screen" || specifier === "./client/tabbed-sidebar-view") {
            return { url: STUB_COMPONENTS_URL, shortCircuit: true };
          }
          if (specifier === "@getpaseo/plugin/client") {
            return { url: TRANSLATIONS_SDK_URL, shortCircuit: true };
          }
        }
        if (
          specifier === "@getpaseo/plugin/client" &&
          context.parentURL?.endsWith("/client/translations.ts")
        ) {
          return { url: TRANSLATIONS_SDK_URL, shortCircuit: true };
        }
        return nextResolve(specifier, context);
      },
      load(url, context, nextLoad) {
        if (url === INDEX_CLIENT_URL) {
          const source = readFileSync(fileURLToPath(url), "utf8");
          const transpiled = ts.transpileModule(source, {
            compilerOptions: {
              module: ts.ModuleKind.ESNext,
              jsx: ts.JsxEmit.ReactJSX,
              target: ts.ScriptTarget.ES2022,
            },
          });
          return { format: "module", source: transpiled.outputText, shortCircuit: true };
        }
        return nextLoad(url, context);
      },
    });
    contributePromise = import(INDEX_CLIENT_URL).then((mod) => mod.default);
  }
  return contributePromise;
}

function resolveText(text, locale) {
  const runtime = new PluginTranslationRuntime({
    getLocale: () => locale,
    subscribe: () => () => {},
  });
  const value = runtime.resolve(text);
  runtime.dispose();
  return value;
}

// Paseo requires sidebar view, settings screen, and Command Center item IDs to start
// with a lowercase letter and contain only lowercase letters, numbers, and hyphens.
const PASEO_HYPHENATED_ID_RE = /^[a-z][a-z0-9-]*$/;
// Paseo action IDs use lowercase dot-separated words where each segment starts with a lowercase letter.
const PASEO_ACTION_ID_RE = /^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*)*$/;

function createContributionRecorder() {
  const sidebarViews = [];
  const settingsScreens = [];
  const actions = [];
  const keybindings = [];
  const commandItems = [];
  const seenActionIds = new Set();
  const outOfOrderActionRefs = [];
  const disposed = [];
  const selectedViews = [];
  const toggledViews = [];

  const makeCleanup = (label) => () => {
    disposed.push(label);
  };

  const client = {
    sidebarView: {
      isActive: () => false,
      select: async (viewId) => {
        selectedViews.push(viewId);
      },
      selectDefault: async () => {},
      toggle: async (viewId) => {
        toggledViews.push(viewId);
      },
      subscribe: () => () => {},
    },
    addSidebarView: (item) => {
      sidebarViews.push(item);
      return makeCleanup(`sidebar:${item.id}`);
    },
    addSettingsScreen: (item) => {
      settingsScreens.push(item);
      return makeCleanup(`settings:${item.id}`);
    },
    addAction: (item) => {
      actions.push(item);
      seenActionIds.add(item.id);
      return makeCleanup(`action:${item.id}`);
    },
    addKeybinding: (item) => {
      keybindings.push(item);
      if (!seenActionIds.has(item.action)) {
        outOfOrderActionRefs.push(`keybinding(${item.combo}) -> ${item.action}`);
      }
      return makeCleanup(`keybinding:${item.id ?? item.action}`);
    },
    addCommandCenterItem: (item) => {
      commandItems.push(item);
      if (typeof item.action === "string" && !seenActionIds.has(item.action)) {
        outOfOrderActionRefs.push(`commandCenterItem(${item.id}) -> ${item.action}`);
      }
      return makeCleanup(`command:${item.id}`);
    },
  };

  return {
    client,
    sidebarViews,
    settingsScreens,
    actions,
    keybindings,
    commandItems,
    outOfOrderActionRefs,
    disposed,
    selectedViews,
    toggledViews,
  };
}

describe("index.client.tsx contribution contract", () => {
  test("validates Paseo ID rules, uniqueness, and action references across all registered contributions", async () => {
    clearPendingSidebarAction();
    const contribute = await loadClientEntry();
    const {
      client,
      sidebarViews,
      settingsScreens,
      actions,
      keybindings,
      commandItems,
      outOfOrderActionRefs,
    } = createContributionRecorder();

    const cleanup = contribute(client);
    try {
      assert.ok(sidebarViews.length > 0, "expected at least one sidebar view registration");
      assert.ok(settingsScreens.length > 0, "expected at least one settings screen registration");
      assert.equal(actions.length, 14, "expected all 14 actions to be registered");
      assert.equal(keybindings.length, 14, "expected all 14 keybindings to be registered");
      assert.equal(commandItems.length, 14, "expected all 14 Command Center items to be registered");

      for (const view of sidebarViews) {
        assert.match(
          view.id,
          PASEO_HYPHENATED_ID_RE,
          `invalid sidebar view id "${view.id}" (must match ${PASEO_HYPHENATED_ID_RE})`,
        );
      }
      assert.equal(
        new Set(sidebarViews.map((v) => v.id)).size,
        sidebarViews.length,
        "sidebar view IDs must be unique",
      );

      for (const screen of settingsScreens) {
        assert.match(
          screen.id,
          PASEO_HYPHENATED_ID_RE,
          `invalid settings screen id "${screen.id}" (must match ${PASEO_HYPHENATED_ID_RE})`,
        );
      }
      assert.equal(
        new Set(settingsScreens.map((s) => s.id)).size,
        settingsScreens.length,
        "settings screen IDs must be unique",
      );

      for (const action of actions) {
        assert.match(
          action.id,
          PASEO_ACTION_ID_RE,
          `invalid action id "${action.id}" (must match ${PASEO_ACTION_ID_RE})`,
        );
      }
      const registeredActionIds = new Set(actions.map((a) => a.id));
      assert.equal(registeredActionIds.size, actions.length, "action IDs must be unique");

      for (const item of commandItems) {
        assert.match(
          item.id,
          PASEO_HYPHENATED_ID_RE,
          `invalid Command Center item id "${item.id}" (must match ${PASEO_HYPHENATED_ID_RE})`,
        );
        assert.ok(
          typeof item.action === "string" && registeredActionIds.has(item.action),
          `Command Center item "${item.id}" must reference a registered action (got "${String(item.action)}")`,
        );
      }
      assert.equal(
        new Set(commandItems.map((c) => c.id)).size,
        commandItems.length,
        "Command Center item IDs must be unique",
      );

      for (const binding of keybindings) {
        assert.ok(
          registeredActionIds.has(binding.action),
          `keybinding "${binding.combo}" references unregistered action "${binding.action}"`,
        );
        if (binding.id !== undefined) {
          assert.match(
            binding.id,
            PASEO_ACTION_ID_RE,
            `invalid keybinding id "${binding.id}" (must match ${PASEO_ACTION_ID_RE})`,
          );
        }
      }
      assert.equal(
        new Set(keybindings.map((k) => k.id ?? k.action)).size,
        keybindings.length,
        "keybinding IDs must be unique",
      );
      assert.deepEqual(
        outOfOrderActionRefs,
        [],
        "actions must be registered before keybindings and Command Center items that reference them",
      );
    } finally {
      cleanup?.();
    }
  });

  test("registers sidebar view, settings screen, all 14 actions/keybindings/Command Center items, handles execution, and cleans up completely", async () => {
    clearPendingSidebarAction();
    const contribute = await loadClientEntry();
    const {
      client,
      sidebarViews,
      settingsScreens,
      actions,
      keybindings,
      commandItems,
      disposed,
      selectedViews,
      toggledViews,
    } = createContributionRecorder();

    const cleanup = contribute(client);
    assert.equal(typeof cleanup, "function");

    // Sidebar view and settings screen registrations use localized PluginMessage titles.
    assert.equal(sidebarViews.length, 1);
    assert.equal(SIDEBAR_VIEW_ID, "tabbed-sidebar");
    assert.equal(sidebarViews[0].id, SIDEBAR_VIEW_ID);
    assert.equal(typeof sidebarViews[0].Component, "function");
    assert.notEqual(
      resolveText(sidebarViews[0].title, "en"),
      resolveText(sidebarViews[0].title, "zh-CN"),
    );
    assert.notEqual(
      resolveText(sidebarViews[0].description, "en"),
      resolveText(sidebarViews[0].description, "de"),
    );

    assert.equal(settingsScreens.length, 1);
    assert.equal(settingsScreens[0].id, "general");
    assert.equal(typeof settingsScreens[0].Component, "function");
    assert.notEqual(
      resolveText(settingsScreens[0].title, "en"),
      resolveText(settingsScreens[0].title, "de"),
    );

    // Every required user action has a global action, unique keybinding combo, and Command Center row.
    const expectedActionIds = [
      ACTION_IDS.nextTab,
      ACTION_IDS.previousTab,
      ...TAB_SELECT_NUMBERS.map((n) => ACTION_IDS.selectTab(n)),
      ACTION_IDS.nextAttention,
      ACTION_IDS.createTab,
      ACTION_IDS.toggleSidebar,
    ];
    assert.deepEqual(
      actions.map((a) => a.id),
      expectedActionIds,
    );
    assert.deepEqual(
      keybindings.map((k) => k.action),
      expectedActionIds,
    );
    assert.equal(
      new Set(keybindings.map((k) => k.combo)).size,
      expectedActionIds.length,
      "every keybinding combo must be unique",
    );
    assert.deepEqual(
      commandItems.map((c) => c.action),
      expectedActionIds,
    );

    for (const action of actions) {
      assert.equal(action.context, "global");
      assert.equal(typeof action.run, "function");
      const enTitle = resolveText(action.title, "en");
      const zhTitle = resolveText(action.title, "zh-CN");
      const deTitle = resolveText(action.title, "de");
      assert.ok(enTitle.length > 0 && zhTitle.length > 0 && deTitle.length > 0);
      assert.notEqual(enTitle, zhTitle);
      assert.notEqual(enTitle, deTitle);
    }

    const byId = new Map(actions.map((a) => [a.id, a]));

    // Toggle sidebar works directly even while TabbedSidebarView is unmounted (e.g. from Default view).
    await byId.get(ACTION_IDS.toggleSidebar).run();
    assert.deepEqual(toggledViews, [SIDEBAR_VIEW_ID]);

    // Tab 4 action activates sidebar when unmounted and queues 0-based index 3 for delivery on mount.
    await byId.get(ACTION_IDS.selectTab(4)).run();
    assert.deepEqual(selectedViews, [SIDEBAR_VIEW_ID]);

    const received = [];
    const unsubListener = registerSidebarActionListener((cmd) => received.push(cmd));
    await Promise.resolve();
    assert.deepEqual(received, [{ type: "tab.select", index: 3 }]);

    // While mounted, tab actions dispatch immediately without re-selecting the sidebar view.
    await byId.get(ACTION_IDS.nextTab).run();
    await byId.get(ACTION_IDS.previousTab).run();
    await byId.get(ACTION_IDS.nextAttention).run();
    await byId.get(ACTION_IDS.createTab).run();
    assert.deepEqual(selectedViews, [SIDEBAR_VIEW_ID]);
    assert.deepEqual(received, [
      { type: "tab.select", index: 3 },
      { type: "tab.next" },
      { type: "tab.previous" },
      { type: "attention.next" },
      { type: "tab.create" },
    ]);
    unsubListener();

    // Cleanup disposes every registration and drops any queued pending command.
    await byId.get(ACTION_IDS.createTab).run();
    cleanup();
    const expectedTotalRegistrations =
      sidebarViews.length +
      settingsScreens.length +
      actions.length +
      keybindings.length +
      commandItems.length;
    assert.equal(disposed.length, expectedTotalRegistrations);
    assert.equal(new Set(disposed).size, expectedTotalRegistrations);

    const afterCleanup = [];
    const unsubAfter = registerSidebarActionListener((cmd) => afterCleanup.push(cmd));
    await Promise.resolve();
    assert.deepEqual(afterCleanup, []);
    unsubAfter();
  });
});

// Verified canonical Lucide icon names (PascalCase) permitted across client UI and settings.
// Rejects non-existent names (e.g. FolderOff) and deprecated Lucide aliases (e.g. MoreVertical, Home).
const LEGACY_OR_INVALID_LUCIDE_ICONS = new Map([
  ["FolderOff", "FolderX"],
  ["MoreVertical", "EllipsisVertical"],
  ["MoreHorizontal", "Ellipsis"],
  ["Home", "House"],
  ["Edit", "SquarePen"],
  ["Edit2", "Pen"],
  ["Edit3", "PenLine"],
  ["CheckCircle", "CircleCheck"],
  ["XCircle", "CircleX"],
  ["AlertCircle", "CircleAlert"],
  ["AlertTriangle", "TriangleAlert"],
  ["Sliders", "SlidersVertical"],
  ["Sidebar", "PanelLeft"],
]);

const CANONICAL_LUCIDE_ICONS = new Set([
  "Archive",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "Bell",
  "BookOpen",
  "Briefcase",
  "Check",
  "ChevronDown",
  "ChevronLeft",
  "ChevronRight",
  "Code",
  "Copy",
  "Cpu",
  "Crosshair",
  "Database",
  "Ellipsis",
  "EllipsisVertical",
  "Flame",
  "FlaskConical",
  "Folder",
  "FolderInput",
  "FolderKanban",
  "FolderOpen",
  "FolderPlus",
  "FolderX",
  "GitBranch",
  "Globe",
  "Heart",
  "House",
  "Inbox",
  "Layers",
  "PanelLeft",
  "Pencil",
  "Pin",
  "PinOff",
  "Plus",
  "Rocket",
  "Server",
  "Shield",
  "Slash",
  "SlidersHorizontal",
  "Sparkles",
  "Star",
  "Tag",
  "Terminal",
  "Trash2",
  "Wrench",
]);

function collectStringLiterals(node, out, localInitializers, seenIdentifiers = new Set()) {
  if (!node) return;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    out.push(node.text);
    return;
  }
  if (ts.isIdentifier(node)) {
    if (seenIdentifiers.has(node.text)) return;
    const init = localInitializers.get(node.text);
    if (init) {
      seenIdentifiers.add(node.text);
      collectStringLiterals(init, out, localInitializers, seenIdentifiers);
    }
    return;
  }
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) {
    collectStringLiterals(node.expression, out, localInitializers, seenIdentifiers);
    return;
  }
  if (ts.isConditionalExpression(node)) {
    collectStringLiterals(node.whenTrue, out, localInitializers, seenIdentifiers);
    collectStringLiterals(node.whenFalse, out, localInitializers, seenIdentifiers);
    return;
  }
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if (op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.BarBarToken) {
      collectStringLiterals(node.left, out, localInitializers, seenIdentifiers);
      collectStringLiterals(node.right, out, localInitializers, seenIdentifiers);
    } else if (op === ts.SyntaxKind.AmpersandAmpersandToken) {
      collectStringLiterals(node.right, out, localInitializers, seenIdentifiers);
    }
  }
}

function listTsFilesRecursively(relDir) {
  const results = [];
  const walk = (dir) => {
    for (const entry of readdirSync(path.join(REPO_ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        walk(rel);
      } else if (entry.isFile() && /\.(?:ts|tsx)$/.test(entry.name)) {
        results.push(rel);
      }
    }
  };
  walk(relDir);
  return results.sort();
}

function extractLucideIconUsages(relPath) {
  const fullPath = path.join(REPO_ROOT, relPath);
  const source = readFileSync(fullPath, "utf8");
  const scriptKind = relPath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fullPath, source, ts.ScriptTarget.ES2022, true, scriptKind);
  const localInitializers = new Map();
  const usages = [];

  const indexLocals = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      if (!localInitializers.has(node.name.text)) {
        localInitializers.set(node.name.text, node.initializer);
      }
    }
    ts.forEachChild(node, indexLocals);
  };
  indexLocals(sf);

  const recordFromExpr = (expr, nodeForPos) => {
    const names = [];
    collectStringLiterals(expr, names, localInitializers);
    if (names.length === 0) return;
    const { line } = sf.getLineAndCharacterOfPosition(nodeForPos.getStart(sf));
    for (const name of names) {
      usages.push({ file: relPath, line: line + 1, name });
    }
  };

  const visit = (node) => {
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      const tagName = node.tagName.getText(sf);
      for (const prop of node.attributes.properties) {
        if (!ts.isJsxAttribute(prop) || !prop.initializer) continue;
        const propName = prop.name.getText(sf);
        const isIconAttr =
          (tagName === "Icon" && propName === "name") ||
          propName === "icon" ||
          propName === "trailingIcon";
        if (!isIconAttr) continue;
        if (ts.isStringLiteral(prop.initializer)) {
          recordFromExpr(prop.initializer, prop);
        } else if (ts.isJsxExpression(prop.initializer) && prop.initializer.expression) {
          recordFromExpr(prop.initializer.expression, prop);
        }
      }
    } else if (ts.isPropertyAssignment(node)) {
      const propName = ts.isIdentifier(node.name) || ts.isStringLiteral(node.name) ? node.name.text : null;
      if (propName === "icon" || propName === "trailingIcon") {
        recordFromExpr(node.initializer, node);
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return usages;
}

function validateLucideIconName(name, loc) {
  if (!/^[A-Z][A-Za-z0-9]*$/.test(name)) {
    return `${loc}: icon "${name}" is not PascalCase`;
  }
  if (LEGACY_OR_INVALID_LUCIDE_ICONS.has(name)) {
    return `${loc}: icon "${name}" is invalid or a legacy Lucide alias (use "${LEGACY_OR_INVALID_LUCIDE_ICONS.get(name)}")`;
  }
  if (!CANONICAL_LUCIDE_ICONS.has(name)) {
    return `${loc}: icon "${name}" is not in the verified canonical Lucide icon set`;
  }
  return null;
}

describe("Lucide icon hygiene across client and settings", () => {
  test("every Lucide icon name across index.client.tsx, client/**, runtime registrations, menu models, and shared/settings.ts is canonical", async () => {
    // Sanity-check that the validator catches non-existent and legacy Lucide icon names.
    assert.match(validateLucideIconName("FolderOff", "test") ?? "", /FolderX/);
    assert.match(validateLucideIconName("MoreVertical", "test") ?? "", /EllipsisVertical/);
    assert.match(validateLucideIconName("Home", "test") ?? "", /House/);
    assert.match(validateLucideIconName("folder-open", "test") ?? "", /PascalCase/);

    // 1. Static AST scan across index.client.tsx, all files under client/**, and shared/settings.ts.
    const sourceFiles = ["index.client.tsx", ...listTsFilesRecursively("client"), "shared/settings.ts"];
    const staticUsages = sourceFiles.flatMap(extractLucideIconUsages);
    assert.ok(
      staticUsages.length >= 25,
      `expected static AST scanner to discover icon usages across client/index sources (found ${staticUsages.length})`,
    );

    const allUsages = [...staticUsages];

    // 2. Runtime contributions from index.client.tsx.
    const contribute = await loadClientEntry();
    const { client, settingsScreens, actions } = createContributionRecorder();
    const cleanup = contribute(client);
    try {
      for (const screen of settingsScreens) {
        if (typeof screen.icon === "string") {
          allUsages.push({ file: `index.client.tsx (settingsScreen:${screen.id})`, line: 0, name: screen.icon });
        }
      }
      for (const action of actions) {
        if (typeof action.icon === "string") {
          allUsages.push({ file: `index.client.tsx (action:${action.id})`, line: 0, name: action.icon });
        }
      }
    } finally {
      cleanup?.();
    }

    // 3. Runtime menu-model icons across all project and workspace menu states.
    const menuEntries = [
      ...buildProjectRootMenuItems({ projectIndex: 1, projectCount: 3, doneWorkspaceCount: 2 }),
      ...buildWorkspaceRootMenuItems({
        branch: "main",
        isPinned: false,
        confirmArchive: false,
        canMoveUp: true,
        canMoveDown: true,
      }),
      ...buildWorkspaceRootMenuItems({
        branch: null,
        isPinned: true,
        confirmArchive: true,
        archiving: true,
      }),
    ];
    for (const entry of menuEntries) {
      if (entry.kind !== "item") continue;
      allUsages.push({ file: `client/sidebar-menu-models.ts (${entry.id}.icon)`, line: 0, name: entry.icon });
      if (entry.trailingIcon) {
        allUsages.push({
          file: `client/sidebar-menu-models.ts (${entry.id}.trailingIcon)`,
          line: 0,
          name: entry.trailingIcon,
        });
      }
    }

    // 4. All exported icon constants/arrays from shared/settings.ts (including TAB_ICON_NAMES).
    for (const [exportName, exportValue] of Object.entries(settingsModule)) {
      if (!/ICON/i.test(exportName)) continue;
      if (typeof exportValue === "string") {
        allUsages.push({ file: `shared/settings.ts (${exportName})`, line: 0, name: exportValue });
      } else if (Array.isArray(exportValue)) {
        for (const item of exportValue) {
          if (typeof item === "string") {
            allUsages.push({ file: `shared/settings.ts (${exportName})`, line: 0, name: item });
          }
        }
      }
    }

    const problems = [];
    for (const { file, line, name } of allUsages) {
      const loc = line > 0 ? `${file}:${line}` : file;
      const problem = validateLucideIconName(name, loc);
      if (problem) problems.push(problem);
    }

    assert.deepEqual(problems, []);
  });
});
