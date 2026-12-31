import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

describe("index.client.tsx contribution contract", () => {
  test("registers sidebar view, settings screen, all 14 actions/keybindings/Command Center items, handles execution, and cleans up completely", async () => {
    clearPendingSidebarAction();
    const contribute = await loadClientEntry();

    const sidebarViews = [];
    const settingsScreens = [];
    const actions = [];
    const keybindings = [];
    const commandItems = [];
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
        return makeCleanup(`action:${item.id}`);
      },
      addKeybinding: (item) => {
        keybindings.push(item);
        return makeCleanup(`keybinding:${item.action}`);
      },
      addCommandCenterItem: (item) => {
        commandItems.push(item);
        return makeCleanup(`command:${item.id}`);
      },
    };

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
