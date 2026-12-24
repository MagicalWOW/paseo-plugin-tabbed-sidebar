# Tabbed Workspaces

Tabbed Workspaces is an MIT-licensed Paseo plugin distributed via GitHub that organizes projects across connected hosts into custom sidebar tabs with drag-and-drop and synced display preferences.

## Directory layout

- `index.client.tsx` and `client/` - client runtime (React Native primitives for desktop, web, iOS, and Android).
- `index.server.ts` - minimal daemon entry that only registers host-scoped settings (`server.registerSettings(tabbedWorkspacesSettings)`). No `server/` directory, custom RPCs, hooks, or shell/SSH/filesystem code.
- `shared/` - Zod settings schemas and pure shared helpers (no runtime-specific imports and no custom RPC contracts).
- `tests/` - Node test runner suites (`*.test.mjs`), including static plugin audit tests.
- `scripts/` - `test-ts-loader.mjs` and `audit-plugin.mjs`.
- `bin/` and `.githooks/` - portable macOS and Linux verification, dev, deploy, merge scripts, and Git hooks.
- `LICENSE` - MIT License (`package.json` `"license": "MIT"`).
- `paseo-plugin.json` - Paseo plugin manifest (`id`: `tabbed-workspaces`, `requirements.paseo`: `>=0.21.0`).
- `OVERVIEW.md` - listing overview for the Paseo plugin directory.

`CLAUDE.md` is a symlink to this file so compatible coding tools read the same repository guidance.

## Distribution and license

- Licensed under MIT (`LICENSE`, `"license": "MIT"` in `package.json`).
- Distributed through GitHub installation only (`paseo plugin add git:MagicalWOW/paseo-plugin-tabbed-sidebar`), not npm.
- Keep `"private": true` in `package.json` to prevent accidental npm publication. No npm publishing workflow or npm credentials are used.

## Paseo plugin runtime boundaries

- Client code may import only the public Paseo SDK specifiers `@getpaseo/plugin`, `@getpaseo/plugin/client`, and `@getpaseo/plugin/client/ui`, plus `react`, `react-native`, `@tanstack/react-query`, `zod`, and relative modules inside `client/` or `shared/`.
- Put DOM globals and browser-only helpers strictly in `client/web.ts`, gated on `Platform.OS === "web"`. Do not add `DOM` to `tsconfig.json` or `tsconfig.client.json`, and do not add `node` to `tsconfig.client.json`.
- `index.server.ts` exists solely for `server.registerSettings(tabbedWorkspacesSettings)` (required by Paseo for `scope: "host"` settings). It must not import Node built-ins (`child_process`, `fs`, etc.), import process-spawning SDK helpers (`execCommand`, `spawnProcess`, `terminateProcess`), register custom RPCs/hooks/providers, or use a `server/` folder.
- Stay strictly within the public Paseo API: no private Paseo imports (`@getpaseo/plugin/client/host`, `@getpaseo/plugin/internal/*`, `@getpaseo/client*`, `@getpaseo/protocol*`, `@getpaseo/server*`), no custom RPC bridge (`defineRpc`, `useRpc`, `shared/rpc.*`), and zero runtime `dependencies` in `package.json`.
- Put no extra code modules in the repository root besides `index.client.tsx` and `index.server.ts`.

## Verification and workflow

Local `./bin/check` paired with `.githooks/pre-push` commit-stamp verification is the sole verification gate. There is no GitHub Actions CI.

Enable tracked hooks once per clone or worktree (configured automatically by `paseo.json` `worktree.setup`):

```bash
git config core.hooksPath .githooks
```

Scripts in `bin/` (portable across Linux and macOS):

- `./bin/check` - checks shell and Node syntax, `CLAUDE.md` symlink, `LICENSE`, JSON files, `npm run audit` (including public-SDK-only, settings-only server, and no-RPC-bridge rules), `npm run typecheck`, `npm run test`, and the offline packaged file list against `package.json` `files`. Stamps the checked `HEAD` commit on a clean working tree so `.githooks/pre-push` allows the push.
- `./bin/dev [--dry-run] [--status] [--logs] [--id <id>] [--host <url>]` - ensures dependencies are installed, typechecks, and installs or reloads this checkout in Paseo. Refuses to overwrite an installation from a different directory so saved settings stay safe.
- `./bin/deploy [--dry-run]` - enforces clean pushed `main`, runs `./bin/check`, checks whether tag `v<version>` exists at `HEAD`, and prints the verified GitHub release summary and manual tag/install/submission steps. Never executes arbitrary commands, publishes to npm, or opens pull requests.
- `./bin/merge [<branch>]` - merges a branch into `main` locally under a portable lock (`flock` when available, atomic `mkdir` fallback on macOS), runs `./bin/check` on the merged `main`, pushes `origin main`, and deletes the merged branch.

Hooks in `.githooks/`:

- `pre-commit` - delegates to a configured global `pre-commit` hook if present, otherwise falls back to local `gitleaks` when installed, and exits 0 cleanly when neither is available.
- `pre-push` - rejects pushes unless `./bin/check` stamped the exact commit being pushed.

## Paseo directory publishing rules

- Keep `OVERVIEW.md` (and any `OVERVIEW.<locale>.md` translations) in plain factual sentence case with no em dashes and no installation commands (`paseo plugin add`, `npm install`, or `npm i`).
- Declare local PNG `icon` and `media` assets (PNG, JPG, JPEG, WebP, GIF, MP4, or WebM; no SVG) inside `paseo-plugin.json` and keep their directory listed in `package.json` `files`.
- Add HTTPS `funding` links only in `paseo-plugin.json`, `package.json`, or `.github/FUNDING.yml`.
- Keep all Paseo host libraries and type-only packages in `devDependencies`, with zero runtime `dependencies` in `package.json`.
