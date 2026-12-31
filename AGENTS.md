# Tabbed Sidebar

Tabbed Sidebar is an MIT-licensed Paseo plugin distributed via npm and GitHub that organizes projects across connected hosts into custom sidebar tabs with drag-and-drop and synced display preferences.

## Directory layout

- `index.client.tsx` and `client/` - client runtime (React Native primitives for desktop, web, iOS, and Android).
- `index.server.ts` - minimal daemon entry that only registers host-scoped settings (`server.registerSettings(tabbedSidebarSettings)`). No `server/` directory, custom RPCs, hooks, or shell/SSH/filesystem code.
- `shared/` - Zod settings schemas and pure shared helpers (no runtime-specific imports and no custom RPC contracts).
- `tests/` - Node test runner suites (`*.test.mjs`), including static plugin audit tests.
- `scripts/` - `test-ts-loader.mjs` and `audit-plugin.mjs`.
- `bin/` and `.githooks/` - local development and verification tools for macOS and Linux.
- `LICENSE` - MIT License (`package.json` `"license": "MIT"`).
- `paseo-plugin.json` - Paseo plugin manifest (`id`: `tabbed-sidebar`, `requirements.paseo`: `>=0.21.0`).
- `OVERVIEW.md` - listing overview for the Paseo plugin directory.

`CLAUDE.md` is a symlink to this file so compatible coding tools read the same repository guidance.

## Paseo plugin runtime boundaries

- Client code may import only the public Paseo SDK specifiers `@getpaseo/plugin`, `@getpaseo/plugin/client`, and `@getpaseo/plugin/client/ui`, plus `react`, `react-native`, `@tanstack/react-query`, `zod`, and relative modules inside `client/` or `shared/`.
- Put DOM globals and browser-only helpers strictly in `client/web.ts`, gated on `Platform.OS === "web"`. Do not add `DOM` to `tsconfig.json` or `tsconfig.client.json`, and do not add `node` to `tsconfig.client.json`.
- `index.server.ts` exists solely for `server.registerSettings(tabbedSidebarSettings)` (required by Paseo for `scope: "host"` settings). It must not import Node built-ins (`child_process`, `fs`, etc.), import process-spawning SDK helpers (`execCommand`, `spawnProcess`, `terminateProcess`), register custom RPCs/hooks/providers, or use a `server/` folder.
- Stay strictly within the public Paseo API: no private Paseo imports (`@getpaseo/plugin/client/host`, `@getpaseo/plugin/internal/*`, `@getpaseo/client*`, `@getpaseo/protocol*`, `@getpaseo/server*`), no custom RPC bridge (`defineRpc`, `useRpc`, `shared/rpc.*`), and zero runtime `dependencies` in `package.json`. Keep host libraries and type-only packages in `devDependencies`.
- Put no extra code modules in the repository root besides `index.client.tsx` and `index.server.ts`.

## Local development and verification

- Run `./bin/dev --dry-run` to preview setup. `./bin/dev` installs dependencies as needed, typechecks, and installs or reloads this checkout in Paseo. It refuses to overwrite an installation from another directory.
- Run `npm run audit` for plugin boundaries and listing checks, `npm run typecheck` for TypeScript, and `npm run test` for the Node test suites.
- Run `./bin/check` for all three checks plus script syntax, JSON, license, and symlink verification. On a clean tree it stamps the checked commit for the pre-push hook.

## Paseo directory listing quality

- Use factual sentence case in `OVERVIEW.md` and `OVERVIEW.<locale>.md` translations. Omit em dashes and installation commands.
- Declare a local PNG icon and local media in `paseo-plugin.json`. Use PNG, JPG, JPEG, WebP, GIF, MP4, or WebM for media. Include the asset directory in the `package.json` files list.
- Keep the same single-sentence description in both manifests. Omit funding links.
