import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { auditPlugin } from "../scripts/audit-plugin.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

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
    repository: {
      type: "git",
      url: "git+https://github.com/acme/fixture-plugin.git",
    },
    files: [
      "paseo-plugin.json",
      "LICENSE",
      "OVERVIEW.md",
      "index.client.tsx",
      "client/",
    ],
    ...overrides.pkg,
  };
  const overview = overrides.overview ?? "# Fixture Plugin\n\nPlain description.\n";

  writeFileSync(path.join(dir, "paseo-plugin.json"), JSON.stringify(manifest, null, 2));
  writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg, null, 2));
  writeFileSync(path.join(dir, "OVERVIEW.md"), overview);
  if (overrides.license !== null) {
    writeFileSync(path.join(dir, "LICENSE"), overrides.license ?? "MIT License\n");
  }

  mkdirSync(path.join(dir, "client"), { recursive: true });
  writeFileSync(
    path.join(dir, "index.client.tsx"),
    overrides.indexClient ?? "export default function contribute() { return () => {}; }\n",
  );

  for (const [relPath, content] of Object.entries(overrides.files ?? {})) {
    const fullPath = path.join(dir, relPath);
    mkdirSync(path.dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, content);
  }

  return dir;
}

describe("scripts/audit-plugin.mjs", () => {
  it("passes on the repository root", () => {
    const violations = auditPlugin(REPO_ROOT);
    assert.deepEqual(violations, []);
  });

  it("rejects forbidden install commands and em dashes in OVERVIEW.md and translations", (t) => {
    const dir = createTempPlugin(t, {
      overview: [
        "# Fixture",
        "Run paseo plugin add acme/fixture.",
        "Also avoid npm install and npm i foo.",
        "Do not use an em dash \u2014 here.",
      ].join("\n"),
      files: {
        "OVERVIEW.zh-CN.md": "Install via npm install now.\n",
      },
    });

    const violations = auditPlugin(dir);
    assert.ok(violations.some((v) => v.includes('OVERVIEW.md:2') && v.includes("paseo plugin add")));
    assert.ok(violations.some((v) => v.includes('OVERVIEW.md:3') && v.includes("npm install")));
    assert.ok(violations.some((v) => v.includes('OVERVIEW.md:3') && v.includes("npm i")));
    assert.ok(violations.some((v) => v.includes('OVERVIEW.md:4') && v.includes("em dash")));
    assert.ok(violations.some((v) => v.includes('OVERVIEW.zh-CN.md:1') && v.includes("npm install")));
  });

  it("rejects invalid media, icon, funding, and translations entries in paseo-plugin.json", (t) => {
    const dir = createTempPlugin(t, {
      manifest: {
        icon: "assets/icon.svg",
        media: [
          "https://example.com/demo.svg",
          "assets/missing.png",
          "http://example.com/shot.png",
        ],
        funding: [{ url: "http://example.com/sponsor" }],
        translations: {
          en: { name: "English override" },
          "zh-cn": { description: "Non-canonical tag" },
        },
      },
    });

    const violations = auditPlugin(dir);
    assert.ok(violations.some((v) => v.includes("icon") && v.includes("unsupported file extension")));
    assert.ok(violations.some((v) => v.includes("media[0]") && v.includes("must end with")));
    assert.ok(violations.some((v) => v.includes("media[1]") && v.includes("does not exist")));
    assert.ok(violations.some((v) => v.includes("media[2]") && v.includes("must use HTTPS")));
    assert.ok(violations.some((v) => v.includes("funding[0].url") && v.includes("must use HTTPS")));
    assert.ok(violations.some((v) => v.includes('translations key "en"')));
    assert.ok(violations.some((v) => v.includes('translations key "zh-cn"')));
  });

  it("rejects client DOM globals, HTML JSX outside client/web.ts, and client-to-server imports", (t) => {
    const dir = createTempPlugin(t, {
      files: {
        "server/secret.ts": "export const secret = 1;\n",
        "client/bad.tsx": [
          'import { secret } from "../server/secret";',
          "export function Bad() {",
          "  const title = document.title;",
          "  return <div>{title}{secret}</div>;",
          "}",
        ].join("\n"),
      },
    });

    const violations = auditPlugin(dir);
    assert.ok(violations.some((v) => v.includes("client code cannot import server module")));
    assert.ok(violations.some((v) => v.includes('DOM global "document"')));
    assert.ok(violations.some((v) => v.includes("HTML JSX element <div>")));
  });

  it("rejects packages missing repository.url and missing files coverage", (t) => {
    const dir = createTempPlugin(t, {
      pkg: {
        name: "fixture-plugin",
        private: true,
        version: "0.1.0",
        license: "MIT",
        repository: undefined,
        files: ["paseo-plugin.json"],
      },
    });

    const violations = auditPlugin(dir);
    assert.ok(violations.some((v) => v.includes("repository.url")));
    assert.ok(violations.some((v) => v.includes('"LICENSE"')));
    assert.ok(violations.some((v) => v.includes('"OVERVIEW.md"')));
    assert.ok(violations.some((v) => v.includes('"index.client.tsx"')));
    assert.ok(violations.some((v) => v.includes('"client"')));
  });

  it("rejects missing LICENSE file and missing package.json license field", (t) => {
    const dir = createTempPlugin(t, {
      license: null,
      pkg: {
        license: undefined,
      },
    });

    const violations = auditPlugin(dir);
    assert.ok(violations.some((v) => v.includes("LICENSE: missing required license file")));
    assert.ok(violations.some((v) => v.includes('package.json: "license"')));
  });

  it("allows a minimal settings-only index.server.ts when covered by package.json files", (t) => {
    const dir = createTempPlugin(t, {
      pkg: {
        files: [
          "paseo-plugin.json",
          "LICENSE",
          "OVERVIEW.md",
          "index.client.tsx",
          "index.server.ts",
          "client/",
          "shared/",
        ],
      },
      files: {
        "shared/settings.ts": [
          'import { defineSettings } from "@getpaseo/plugin";',
          'import { z } from "zod";',
          "export const settings = defineSettings({",
          '  id: "fixture-settings",',
          '  scope: "host",',
          "  version: 1,",
          "  schema: z.object({}),",
          "});",
        ].join("\n"),
        "index.server.ts": [
          'import type { PluginServerContext } from "@getpaseo/plugin/server";',
          'import { settings } from "./shared/settings";',
          "export default function contribute(server: PluginServerContext) {",
          "  server.registerSettings(settings);",
          "  return () => {};",
          "}",
        ].join("\n"),
      },
    });

    assert.deepEqual(auditPlugin(dir), []);
  });

  it("rejects forbidden server/ directory and server helper imports", (t) => {
    const dir = createTempPlugin(t, {
      pkg: {
        files: [
          "paseo-plugin.json",
          "LICENSE",
          "OVERVIEW.md",
          "index.client.tsx",
          "index.server.ts",
          "client/",
          "server/",
        ],
      },
      files: {
        "server/host-bridge.ts": "export const bridge = true;\n",
        "index.server.ts": [
          'import { bridge } from "./server/host-bridge";',
          "export default function contribute() { return () => { void bridge; }; }",
        ].join("\n"),
      },
    });

    const violations = auditPlugin(dir);
    assert.ok(
      violations.some((v) =>
        v.includes("server/: server/ directory is forbidden; keep index.server.ts limited to server.registerSettings()"),
      ),
    );
    assert.ok(
      violations.some((v) => v.includes('server code cannot import server helper "./server/host-bridge"')),
    );
  });

  it("rejects Node built-ins, disallowed packages, client/React imports, process helpers, and non-registerSettings methods in index.server.ts", (t) => {
    const dir = createTempPlugin(t, {
      pkg: {
        files: [
          "paseo-plugin.json",
          "LICENSE",
          "OVERVIEW.md",
          "index.client.tsx",
          "index.server.ts",
          "client/",
        ],
      },
      files: {
        "index.server.ts": [
          'import { spawn } from "node:child_process";',
          'import fs from "fs";',
          'import something from "left-pad";',
          'import { z } from "zod";',
          'import React from "react";',
          'import "@getpaseo/plugin/client";',
          'import {',
          "  execCommand,",
          "  spawnProcess,",
          "  terminateProcess,",
          "  type PluginServerContext,",
          '} from "@getpaseo/plugin/server";',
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

    const violations = auditPlugin(dir);
    assert.ok(violations.some((v) => v.includes('server code cannot import Node built-in "node:child_process"')));
    assert.ok(violations.some((v) => v.includes('server code cannot import Node built-in "fs"')));
    assert.ok(violations.some((v) => v.includes('server code cannot import disallowed package "left-pad"')));
    assert.ok(violations.some((v) => v.includes('server code cannot import disallowed package "zod"')));
    assert.ok(violations.some((v) => v.includes('server code cannot import client/React/internal module "react"')));
    assert.ok(
      violations.some((v) =>
        v.includes('server code cannot import client/React/internal module "@getpaseo/plugin/client"'),
      ),
    );
    assert.ok(violations.some((v) => v.includes('forbidden process-spawning server import "execCommand"')));
    assert.ok(violations.some((v) => v.includes('forbidden process-spawning server import "spawnProcess"')));
    assert.ok(violations.some((v) => v.includes('forbidden process-spawning server import "terminateProcess"')));
    assert.ok(violations.some((v) => v.includes('forbidden server method "server.handle()"')));
    assert.ok(violations.some((v) => v.includes('forbidden server method "server.addHook()"')));
    assert.ok(violations.some((v) => v.includes('deprecated hook registration "server.on()"')));
    assert.ok(violations.some((v) => v.includes('deprecated hook registration "server.before()"')));
  });

  it("rejects private and non-public Paseo imports in client and shared allowlists", (t) => {
    const dir = createTempPlugin(t, {
      pkg: {
        files: [
          "paseo-plugin.json",
          "LICENSE",
          "OVERVIEW.md",
          "index.client.tsx",
          "client/",
          "shared/",
        ],
      },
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
        "shared/bad.ts": [
          'import "left-pad";',
          'import "@getpaseo/plugin/client/ui";',
        ].join("\n"),
      },
    });

    const violations = auditPlugin(dir);
    assert.ok(violations.some((v) => v.includes('forbidden private host import "@getpaseo/plugin/client/host"')));
    assert.ok(violations.some((v) => v.includes('client code cannot import unsupported package "@getpaseo/plugin/internal"')));
    assert.ok(violations.some((v) => v.includes('client code cannot import unsupported package "@getpaseo/client"')));
    assert.ok(violations.some((v) => v.includes('client code cannot import unsupported package "@getpaseo/protocol"')));
    assert.ok(violations.some((v) => v.includes('client code cannot import unsupported package "@getpaseo/server"')));
    assert.ok(violations.some((v) => v.includes('client code cannot import unsupported package "@paseo/plugin"')));
    assert.ok(
      violations.some((v) =>
        v.includes('client code cannot import unsupported package "@getpaseo/plugin/client/extra"'),
      ),
    );
    assert.ok(violations.some((v) => v.includes('shared code cannot import disallowed package "left-pad"')));
    assert.ok(
      violations.some((v) =>
        v.includes('shared code cannot import runtime-specific module "@getpaseo/plugin/client/ui"'),
      ),
    );
  });

  it("rejects custom RPC bridge modules, defineRpc/useRpc imports and calls, and .rpc() calls", (t) => {
    const dir = createTempPlugin(t, {
      pkg: {
        files: [
          "paseo-plugin.json",
          "LICENSE",
          "OVERVIEW.md",
          "index.client.tsx",
          "client/",
          "shared/",
        ],
      },
      files: {
        "shared/rpc.ts": [
          'import { defineRpc } from "@getpaseo/plugin";',
          'export const r = defineRpc({ name: "project.remove" });',
        ].join("\n"),
        "client/rpc-caller.ts": [
          'import { useRpc } from "@getpaseo/plugin/client";',
          "export function call(client: { rpc: (name: string) => void }) {",
          '  useRpc("system.open_in_file_manager");',
          '  client.rpc("project.config.write");',
          "}",
        ].join("\n"),
      },
    });

    const violations = auditPlugin(dir);
    assert.ok(violations.some((v) => v.includes("shared/rpc.ts: custom RPC bridge module is forbidden")));
    assert.ok(violations.some((v) => v.includes('custom RPC import "defineRpc" is forbidden')));
    assert.ok(violations.some((v) => v.includes('custom RPC call "defineRpc()" is forbidden')));
    assert.ok(violations.some((v) => v.includes('custom RPC import "useRpc" is forbidden')));
    assert.ok(violations.some((v) => v.includes('custom RPC call "useRpc()" is forbidden')));
    assert.ok(violations.some((v) => v.includes('custom RPC call ".rpc()" is forbidden')));
  });

  it("requires lockfile and shrinkwrap/build for runtime dependencies and bans DOM in tsconfig.client.json", (t) => {
    const dir = createTempPlugin(t, {
      pkg: {
        dependencies: {
          "some-runtime-dep": "1.0.0",
        },
      },
      files: {
        "tsconfig.client.json": JSON.stringify({
          compilerOptions: {
            lib: ["ES2023", "DOM"],
          },
        }),
      },
    });

    const violations = auditPlugin(dir);
    assert.ok(
      violations.some((v) =>
        v.includes("package-lock.json: required when package.json declares runtime dependencies"),
      ),
    );
    assert.ok(
      violations.some((v) => v.includes('runtime dependencies require either "npm-shrinkwrap.json"')),
    );
    assert.ok(
      violations.some((v) =>
        v.includes('tsconfig.client.json: compilerOptions.lib must not include "DOM"'),
      ),
    );
  });
});
