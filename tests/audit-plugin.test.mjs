import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { auditPlugin } from "../scripts/audit-plugin.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const BASE_FILES = ["paseo-plugin.json", "LICENSE", "OVERVIEW.md", "index.client.tsx", "client/"];

function assertViolations(violations, expected) {
  for (const item of expected) {
    const parts = Array.isArray(item) ? item : [item];
    assert.ok(
      violations.some((v) => parts.every((part) => v.includes(part))),
      `expected violation matching ${JSON.stringify(parts)}, got:\n${violations.join("\n")}`,
    );
  }
}

function createTempPlugin(t, overrides = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "paseo-audit-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const manifest = {
    id: "fixture-plugin",
    name: "Fixture Plugin",
    description: "Tests static plugin audit checks.",
    requirements: { paseo: ">=0.21.0" },
    ...overrides.manifest,
  };
  const pkg = {
    name: "fixture-plugin",
    private: true,
    version: "0.1.0",
    license: "MIT",
    repository: { type: "git", url: "git+https://github.com/acme/fixture-plugin.git" },
    files: [...BASE_FILES],
    ...overrides.pkg,
  };

  writeFileSync(path.join(dir, "paseo-plugin.json"), JSON.stringify(manifest, null, 2));
  writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg, null, 2));
  writeFileSync(path.join(dir, "OVERVIEW.md"), overrides.overview ?? "# Fixture Plugin\n\nPlain description.\n");
  if (overrides.license !== null) writeFileSync(path.join(dir, "LICENSE"), overrides.license ?? "MIT License\n");

  mkdirSync(path.join(dir, "client"), { recursive: true });
  writeFileSync(path.join(dir, "index.client.tsx"), overrides.indexClient ?? "export default function contribute() { return () => {}; }\n");

  for (const [relPath, content] of Object.entries(overrides.files ?? {})) {
    const fullPath = path.join(dir, relPath);
    mkdirSync(path.dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, content);
  }
  return dir;
}

describe("scripts/audit-plugin.mjs", { concurrency: true }, () => {
  it("passes on the repository root", () => {
    assert.deepEqual(auditPlugin(REPO_ROOT), []);
  });

  it("rejects forbidden install commands and em dashes in OVERVIEW.md and translations", (t) => {
    const dir = createTempPlugin(t, {
      overview: ["# Fixture", "Run paseo plugin add acme/fixture.", "Also avoid npm install and npm i foo.", "Do not use an em dash \u2014 here."].join("\n"),
      files: { "OVERVIEW.zh-CN.md": ["Install via npm install or npm i foo.", "Or paseo plugin add acme/fixture \u2014 nope."].join("\n") },
    });
    assertViolations(auditPlugin(dir), [
      ["OVERVIEW.md:2", "paseo plugin add"],
      ["OVERVIEW.md:3", "npm install"],
      ["OVERVIEW.md:3", "npm i"],
      ["OVERVIEW.md:4", "em dash"],
      ["OVERVIEW.zh-CN.md:1", "npm install"],
      ["OVERVIEW.zh-CN.md:1", "npm i"],
      ["OVERVIEW.zh-CN.md:2", "paseo plugin add"],
      ["OVERVIEW.zh-CN.md:2", "em dash"],
    ]);
  });

  it("rejects invalid media, icon, funding, and translations entries in paseo-plugin.json", (t) => {
    const dir = createTempPlugin(t, {
      manifest: {
        icon: "assets/icon.svg",
        media: ["https://example.com/demo.svg", "assets/missing.png", "http://example.com/shot.png"],
        funding: [{ url: "http://example.com/sponsor" }],
        translations: { en: { name: "English override" }, "zh-cn": { description: "Non-canonical tag" } },
      },
    });
    assertViolations(auditPlugin(dir), [
      ["icon", "unsupported file extension"],
      ["media[0]", "must end with"],
      ["media[1]", "does not exist"],
      ["media[2]", "must use HTTPS"],
      ["funding[0].url", "must use HTTPS"],
      'translations key "en"',
      'translations key "zh-cn"',
    ]);
  });

  it("rejects client DOM globals, HTML JSX outside client/web.ts, and client-to-server imports", (t) => {
    const dir = createTempPlugin(t, {
      files: {
        "server/secret.ts": "export const secret = 1;\n",
        "client/bad.tsx": ['import { secret } from "../server/secret";', "export function Bad() {", "  const title = document.title;", "  return <div>{title}{secret}</div>;", "}"].join("\n"),
      },
    });
    assertViolations(auditPlugin(dir), ["client code cannot import server module", 'DOM global "document"', "HTML JSX element <div>"]);
  });

  it("rejects packages missing repository.url and missing files coverage", (t) => {
    const dir = createTempPlugin(t, {
      pkg: { repository: undefined, files: ["paseo-plugin.json"] },
    });
    assertViolations(auditPlugin(dir), ["repository.url", '"LICENSE"', '"OVERVIEW.md"', '"index.client.tsx"', '"client"']);
  });

  it("rejects missing LICENSE file and missing package.json license field", (t) => {
    const dir = createTempPlugin(t, { license: null, pkg: { license: undefined } });
    assertViolations(auditPlugin(dir), ["LICENSE: missing required license file", 'package.json: "license"']);
  });

  it("allows a minimal settings-only index.server.ts when covered by package.json files", (t) => {
    const dir = createTempPlugin(t, {
      pkg: { files: [...BASE_FILES, "index.server.ts", "shared/"] },
      files: {
        "shared/settings.ts": [
          'import { defineSettings } from "@getpaseo/plugin";',
          'import { z } from "zod";',
          'export const settings = defineSettings({ id: "fixture-settings", scope: "host", version: 1, schema: z.object({}) });',
        ].join("\n"),
        "index.server.ts": [
          'import type { PluginServerContext } from "@getpaseo/plugin/server";',
          'import { settings } from "./shared/settings";',
          "export default function contribute(server: PluginServerContext) { server.registerSettings(settings); return () => {}; }",
        ].join("\n"),
      },
    });
    assert.deepEqual(auditPlugin(dir), []);
  });

  it("rejects forbidden server/ directory and server helper imports", (t) => {
    const dir = createTempPlugin(t, {
      pkg: { files: [...BASE_FILES, "index.server.ts", "server/"] },
      files: {
        "server/host-bridge.ts": "export const bridge = true;\n",
        "index.server.ts": ['import { bridge } from "./server/host-bridge";', "export default function contribute() { return () => { void bridge; }; }"].join("\n"),
      },
    });
    assertViolations(auditPlugin(dir), [
      "server/: server/ directory is forbidden; keep index.server.ts limited to server.registerSettings()",
      'server code cannot import server helper "./server/host-bridge"',
    ]);
  });

  it("rejects Node built-ins, disallowed packages, client/React imports, process helpers, and non-registerSettings methods in index.server.ts", (t) => {
    const dir = createTempPlugin(t, {
      pkg: { files: [...BASE_FILES, "index.server.ts"] },
      files: {
        "index.server.ts": [
          'import { spawn } from "node:child_process";',
          'import fs from "fs";',
          'import something from "left-pad";',
          'import { z } from "zod";',
          'import React from "react";',
          'import "@getpaseo/plugin/client";',
          'import { execCommand, spawnProcess, terminateProcess, type PluginServerContext } from "@getpaseo/plugin/server";',
          "export default function contribute(server: PluginServerContext) {",
          '  server.handle("x", async () => ({}));',
          '  server.addHook("workspace.created", () => {});',
          '  server.on("legacy", () => {});',
          '  server.before("legacy", () => {});',
          "  return () => { void spawn; void fs; void something; void z; void React; void execCommand; void spawnProcess; void terminateProcess; };",
          "}",
        ].join("\n"),
      },
    });
    assertViolations(auditPlugin(dir), [
      'server code cannot import Node built-in "node:child_process"',
      'server code cannot import Node built-in "fs"',
      'server code cannot import disallowed package "left-pad"',
      'server code cannot import disallowed package "zod"',
      'server code cannot import client/React/internal module "react"',
      'server code cannot import client/React/internal module "@getpaseo/plugin/client"',
      'forbidden process-spawning server import "execCommand"',
      'forbidden process-spawning server import "spawnProcess"',
      'forbidden process-spawning server import "terminateProcess"',
      'forbidden server method "server.handle()"',
      'forbidden server method "server.addHook()"',
      'deprecated hook registration "server.on()"',
      'deprecated hook registration "server.before()"',
    ]);
  });

  it("rejects private and non-public Paseo imports in client and shared allowlists", (t) => {
    const dir = createTempPlugin(t, {
      pkg: { files: [...BASE_FILES, "shared/"] },
      files: {
        "client/private.ts": [
          'import "@getpaseo/plugin/client/host";',
          'import "@getpaseo/plugin/internal";',
          'import "@getpaseo/client";',
          'import "@getpaseo/protocol";',
          'import "@getpaseo/server";',
          'import "@paseo/plugin";',
          'import "@getpaseo/plugin/client/extra";',
        ].join("\n"),
        "shared/bad.ts": ['import "left-pad";', 'import "@getpaseo/plugin/client/ui";'].join("\n"),
      },
    });
    assertViolations(auditPlugin(dir), [
      'forbidden private host import "@getpaseo/plugin/client/host"',
      'client code cannot import unsupported package "@getpaseo/plugin/internal"',
      'client code cannot import unsupported package "@getpaseo/client"',
      'client code cannot import unsupported package "@getpaseo/protocol"',
      'client code cannot import unsupported package "@getpaseo/server"',
      'client code cannot import unsupported package "@paseo/plugin"',
      'client code cannot import unsupported package "@getpaseo/plugin/client/extra"',
      'shared code cannot import disallowed package "left-pad"',
      'shared code cannot import runtime-specific module "@getpaseo/plugin/client/ui"',
    ]);
  });

  it("rejects custom RPC bridge modules, defineRpc/useRpc imports and calls, and .rpc() calls", (t) => {
    const dir = createTempPlugin(t, {
      pkg: { files: [...BASE_FILES, "shared/"] },
      files: {
        "shared/rpc.ts": ['import { defineRpc } from "@getpaseo/plugin";', 'export const r = defineRpc({ name: "project.remove" });'].join("\n"),
        "client/rpc-caller.ts": [
          'import { useRpc } from "@getpaseo/plugin/client";',
          'export function call(client: { rpc: (name: string) => void }) { useRpc("system.open_in_file_manager"); client.rpc("project.config.write"); }',
        ].join("\n"),
      },
    });
    assertViolations(auditPlugin(dir), [
      "shared/rpc.ts: custom RPC bridge module is forbidden",
      'custom RPC import "defineRpc" is forbidden',
      'custom RPC call "defineRpc()" is forbidden',
      'custom RPC import "useRpc" is forbidden',
      'custom RPC call "useRpc()" is forbidden',
      'custom RPC call ".rpc()" is forbidden',
    ]);
  });

  it("requires lockfile and shrinkwrap/build for runtime dependencies and bans DOM in tsconfig.client.json", (t) => {
    const dir = createTempPlugin(t, {
      pkg: { dependencies: { "some-runtime-dep": "1.0.0" } },
      files: { "tsconfig.client.json": JSON.stringify({ compilerOptions: { lib: ["ES2023", "DOM"] } }) },
    });
    assertViolations(auditPlugin(dir), [
      "package-lock.json: required when package.json declares runtime dependencies",
      'runtime dependencies require either "npm-shrinkwrap.json"',
      'tsconfig.client.json: compilerOptions.lib must not include "DOM"',
    ]);
  });

  it("accepts a valid public scoped npm package with matching description, assets, and localized OVERVIEW files", (t) => {
    const dir = createTempPlugin(t, {
      manifest: { icon: "assets/icon.png", media: ["assets/hero.png"] },
      pkg: {
        name: "@acme/fixture-plugin",
        private: undefined,
        version: "1.0.0",
        description: "Tests static plugin audit checks.",
        publishConfig: { access: "public" },
        files: [...BASE_FILES, "OVERVIEW.*.md", "assets/"],
      },
      files: {
        "OVERVIEW.zh-CN.md": "# Fixture Plugin\n\nPlain localized overview.\n",
        "assets/icon.png": "png",
        "assets/hero.png": "png",
      },
    });
    assert.deepEqual(auditPlugin(dir), []);
  });

  it("rejects invalid public npm identity, description mismatch, publishConfig, non-GitHub repo, and uncovered assets or OVERVIEW translations", (t) => {
    const dir = createTempPlugin(t, {
      manifest: { icon: "assets/icon.png", media: ["assets/hero.png"] },
      pkg: {
        name: "@acme/fixture-plugin",
        private: false,
        version: "not-a-semver",
        description: "Different description from manifest.",
        publishConfig: { access: "restricted" },
        repository: { type: "git", url: "https://gitlab.com/acme/fixture-plugin.git" },
      },
      files: {
        "OVERVIEW.zh-CN.md": "# Fixture Plugin\n\nLocalized overview.\n",
        "assets/icon.png": "png",
        "assets/hero.png": "png",
      },
    });
    assertViolations(auditPlugin(dir), [
      ["package.json", "semver"],
      ["package.json", "description"],
      "publishConfig.access",
      ["repository.url", "GitHub"],
      '"OVERVIEW.zh-CN.md"',
      '"assets/icon.png"',
      '"assets/hero.png"',
    ]);

    const invalidNameDir = createTempPlugin(t, {
      pkg: { name: "Invalid Package Name", private: undefined, version: "1.0.0", description: "", publishConfig: { access: "invalid" } },
    });
    assertViolations(auditPlugin(invalidNameDir), [
      ["package.json", '"name"'],
      ["package.json", '"description"'],
      "publishConfig.access",
    ]);
  });

  it("requires npm-shrinkwrap.json for public npm packages with runtime dependencies even when manifest.build is present", (t) => {
    const publicDir = createTempPlugin(t, {
      manifest: { build: [["npm", "ci", "--omit=dev", "--ignore-scripts"]] },
      pkg: {
        name: "@acme/fixture-plugin",
        private: undefined,
        version: "1.0.0",
        description: "Tests static plugin audit checks.",
        publishConfig: { access: "public" },
        dependencies: { "some-runtime-dep": "1.0.0" },
      },
      files: { "package-lock.json": "{}" },
    });
    assertViolations(auditPlugin(publicDir), ["npm-shrinkwrap.json"]);

    const privateDir = createTempPlugin(t, {
      manifest: { build: [["npm", "ci", "--omit=dev", "--ignore-scripts"]] },
      pkg: { private: true, dependencies: { "some-runtime-dep": "1.0.0" } },
      files: { "package-lock.json": "{}" },
    });
    assert.deepEqual(auditPlugin(privateDir), []);
  });
});
