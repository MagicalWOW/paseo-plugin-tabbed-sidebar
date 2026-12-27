#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire, isBuiltin } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]*$/;
const NPM_PACKAGE_NAME_RE = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const GITHUB_REPO_RE = /^(?:(?:git\+)?https:\/\/github\.com\/|github:)[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?\/?$/;
const ALLOWED_ROOT_CODE_FILES = new Set(["index.client.ts", "index.client.tsx", "index.server.ts", "index.server.tsx"]);
const CODE_FILE_EXT_RE = /\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/i;
const TS_FILE_EXT_RE = /\.(?:[cm]?ts|tsx)$/i;
const MEDIA_EXT_RE = /\.(?:png|jpe?g|webp|gif|mp4|webm)$/i;
const ICON_EXT_RE = /\.png$/i;
const OVERVIEW_TRANSLATION_RE = /^OVERVIEW\..+\.md$/;
const RPC_FILE_RE = /^rpc\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/i;
const RPC_NAME_RE = /^[a-z][a-z0-9._-]*$/;
const SETTINGS_ID_RE = /^[a-z][a-z0-9_-]*$/;

const BANNED_DOM_GLOBALS = new Set(["window", "document", "localStorage", "sessionStorage", "navigator", "HTMLElement"]);
const BANNED_DOM_MEMBERS = new Set(["addEventListener", "getBoundingClientRect"]);
const BANNED_WEB_JSX_ATTRS = new Set(["className", "onClick"]);
const BANNED_CLIENT_PACKAGES = ["lucide-react-native", "react-native-svg", "@getpaseo/plugin/client/host"];
const ALLOWED_CLIENT_PASEO = new Set(["@getpaseo/plugin", "@getpaseo/plugin/client", "@getpaseo/plugin/client/ui"]);
const ALLOWED_CLIENT_ROOTS = ["react", "react-native", "@tanstack/react-query", "zod"];
const ALLOWED_SERVER_PASEO = new Set(["@getpaseo/plugin", "@getpaseo/plugin/server"]);
const FORBIDDEN_SERVER_MODULES = ["react", "react-native", "@getpaseo/plugin/client", "@getpaseo/plugin/internal"];
const FORBIDDEN_SHARED_MODULES = [
  "react", "react-native", "@getpaseo/plugin/client", "@getpaseo/plugin/server",
  "@getpaseo/plugin/internal", "lucide-react-native", "react-native-svg",
];
const FORBIDDEN_SERVER_PROCESS_IMPORTS = new Set(["execCommand", "spawnProcess", "terminateProcess"]);
const FORBIDDEN_RPC_IMPORTS = new Set(["defineRpc", "useRpc"]);
const BANNED_OVERVIEW_PATTERNS = [
  { label: "paseo plugin add", regex: /\bpaseo\s+plugin\s+add\b/i },
  { label: "npm install", regex: /\bnpm\s+install\b/i },
  { label: "npm i", regex: /\bnpm\s+i(?:\s|$)/i },
];
const ALLOWED_TRANSLATION_FIELDS = new Set(["name", "description", "media"]);
const ALLOWED_FUNDING_FIELDS = new Set(["url", "platform", "label"]);

const tsCache = new Map();
let fallbackTs;

const toPosix = (p) => p.split(path.sep).join("/");
const isPlainObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const isNonEmptyString = (v) => typeof v === "string" && v.trim().length > 0;
const matchesPackage = (spec, pkg) => spec === pkg || spec.startsWith(`${pkg}/`);
const matchesAnyPackage = (spec, pkgs) => pkgs.some((pkg) => matchesPackage(spec, pkg));
const isNodeSpecifier = (spec) => spec.startsWith("node:") || isBuiltin(spec);
const isRelativeSpecifier = (spec) => spec === "." || spec === ".." || spec.startsWith("./") || spec.startsWith("../");

function getLineCol(sf, pos) {
  const { line, character } = sf.getLineAndCharacterOfPosition(pos);
  return `${line + 1}:${character + 1}`;
}

function loadTypeScript(pluginDir) {
  if (tsCache.has(pluginDir)) return tsCache.get(pluginDir);
  for (const from of [path.join(pluginDir, "package.json"), import.meta.url]) {
    if (from === import.meta.url && fallbackTs !== undefined) {
      tsCache.set(pluginDir, fallbackTs);
      return fallbackTs;
    }
    try {
      const ts = createRequire(from)("typescript");
      if (ts && typeof ts.createSourceFile === "function") {
        if (from === import.meta.url) fallbackTs = ts;
        tsCache.set(pluginDir, ts);
        return ts;
      }
    } catch {
      // Try next candidate.
    }
  }
  return null;
}

function collectFilesRecursive(dir) {
  const results = [];
  if (!existsSync(dir)) return results;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(fullPath);
      else if (entry.isFile() && CODE_FILE_EXT_RE.test(entry.name)) results.push(fullPath);
    }
  }
  return results.sort();
}

function classifyRelativeTarget(pluginDir, filePath, specifier) {
  const rel = toPosix(path.relative(pluginDir, path.resolve(path.dirname(filePath), specifier)));
  if (rel === ".." || rel.startsWith("../")) return "outside";
  if (rel === "server" || rel.startsWith("server/") || /^index\.server(?:\.tsx?)?$/.test(rel)) return "server";
  if (rel === "client" || rel.startsWith("client/") || /^index\.client(?:\.tsx?)?$/.test(rel)) return "client";
  if (rel === "shared" || rel.startsWith("shared/")) return "shared";
  return "other";
}

function isAllowedClientPackage(spec) {
  if (matchesPackage(spec, "@getpaseo/plugin")) return ALLOWED_CLIENT_PASEO.has(spec);
  return matchesAnyPackage(spec, ALLOWED_CLIENT_ROOTS);
}

function checkModuleSpecifier(pluginDir, filePath, relPath, role, specifier, loc, addViolation) {
  if (matchesPackage(specifier, "@getpaseo/plugin/client/host")) {
    addViolation(`${relPath}:${loc}: forbidden private host import "${specifier}"`);
    return;
  }
  if (isRelativeSpecifier(specifier)) {
    const zone = classifyRelativeTarget(pluginDir, filePath, specifier);
    if (zone === "outside") addViolation(`${relPath}:${loc}: relative import "${specifier}" escapes the plugin directory`);
    else if (role === "client" && zone === "server") addViolation(`${relPath}:${loc}: client code cannot import server module "${specifier}"`);
    else if (role === "server" && zone === "client") addViolation(`${relPath}:${loc}: server code cannot import client module "${specifier}"`);
    else if (role === "server" && zone === "server") addViolation(`${relPath}:${loc}: server code cannot import server helper "${specifier}"`);
    else if (role === "shared" && (zone === "client" || zone === "server")) {
      addViolation(`${relPath}:${loc}: shared code cannot import ${zone} module "${specifier}"`);
    }
    return;
  }
  if (role === "client") {
    if (isNodeSpecifier(specifier)) addViolation(`${relPath}:${loc}: client code cannot import Node built-in "${specifier}"`);
    else if (matchesAnyPackage(specifier, BANNED_CLIENT_PACKAGES)) addViolation(`${relPath}:${loc}: client code cannot import banned package "${specifier}"`);
    else if (!isAllowedClientPackage(specifier)) addViolation(`${relPath}:${loc}: client code cannot import unsupported package "${specifier}"`);
  } else if (role === "server") {
    if (isNodeSpecifier(specifier)) {
      addViolation(`${relPath}:${loc}: server code cannot import Node built-in "${specifier}" (settings-only server entry must not use Node APIs)`);
    } else if (matchesAnyPackage(specifier, FORBIDDEN_SERVER_MODULES)) {
      addViolation(`${relPath}:${loc}: server code cannot import client/React/internal module "${specifier}"`);
    } else if (!ALLOWED_SERVER_PASEO.has(specifier)) {
      addViolation(`${relPath}:${loc}: server code cannot import disallowed package "${specifier}"`);
    }
  } else if (role === "shared") {
    if (isNodeSpecifier(specifier)) addViolation(`${relPath}:${loc}: shared code cannot import Node built-in "${specifier}"`);
    else if (matchesAnyPackage(specifier, FORBIDDEN_SHARED_MODULES)) addViolation(`${relPath}:${loc}: shared code cannot import runtime-specific module "${specifier}"`);
    else if (specifier !== "@getpaseo/plugin" && !matchesPackage(specifier, "zod")) {
      addViolation(`${relPath}:${loc}: shared code cannot import disallowed package "${specifier}"`);
    }
  }
}

function isNonReferenceIdentifier(ts, node) {
  const p = node.parent;
  if (!p) return false;
  if (ts.isPropertyAccessExpression(p) && p.name === node) {
    return !(ts.isIdentifier(p.expression) && p.expression.text === "globalThis");
  }
  if (ts.isQualifiedName(p) && p.right === node) {
    return !(ts.isIdentifier(p.left) && p.left.text === "globalThis");
  }
  if (ts.isBindingElement(p)) return p.propertyName === node || p.name === node;
  if (ts.isLabeledStatement(p)) return p.label === node;
  if (ts.isImportSpecifier(p) || ts.isExportSpecifier(p)) return true;
  return (
    (ts.isPropertyAssignment(p) || ts.isPropertySignature(p) || ts.isPropertyDeclaration(p) ||
      ts.isMethodDeclaration(p) || ts.isMethodSignature(p) || ts.isGetAccessorDeclaration(p) ||
      ts.isSetAccessorDeclaration(p) || ts.isEnumMember(p) || ts.isJsxAttribute(p) ||
      ts.isParameter(p) || ts.isVariableDeclaration(p) || ts.isFunctionDeclaration(p) ||
      ts.isInterfaceDeclaration(p) || ts.isTypeAliasDeclaration(p) || ts.isClassDeclaration(p)) &&
    p.name === node
  );
}

function getObjectLiteralProp(ts, objExpr, propName) {
  for (const prop of objExpr.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    const n = prop.name;
    if ((ts.isIdentifier(n) || ts.isStringLiteralLike(n)) && n.text === propName) return prop.initializer;
  }
  return null;
}

function auditSourceFile(ts, pluginDir, fullPath, relPath, role, rawText, seenRpcNames, seenSettingsIds, addViolation) {
  const scriptKind = fullPath.endsWith(".tsx")
    ? ts.ScriptKind.TSX
    : fullPath.endsWith(".jsx")
      ? ts.ScriptKind.JSX
      : TS_FILE_EXT_RE.test(fullPath)
        ? ts.ScriptKind.TS
        : ts.ScriptKind.JS;
  const sf = ts.createSourceFile(fullPath, rawText, ts.ScriptTarget.Latest, true, scriptKind);

  const checkCrossPlatform = role === "client" || role === "shared";
  const isWebShim = relPath === "client/web.ts";
  let foundPlatformWebGuard = false;
  const serverNames = role === "server" ? new Set(["server"]) : null;
  const serverCalls = role === "server" ? [] : null;

  if (checkCrossPlatform) {
    for (const ref of sf.libReferenceDirectives ?? []) {
      const lib = String(ref.fileName ?? "").toLowerCase();
      if (lib === "dom" || lib.startsWith("dom.")) {
        addViolation(`${relPath}:${getLineCol(sf, ref.pos)}: forbidden triple-slash DOM reference (lib="${ref.fileName}")`);
      }
    }
    if ((sf.libReferenceDirectives ?? []).length === 0) {
      const domRef = rawText.match(/\/\/\/\s*<reference\s+lib=["']dom(?:\.[^"']*)?["']\s*\/>/i);
      if (domRef) addViolation(`${relPath}: forbidden triple-slash DOM reference "${domRef[0]}"`);
    }
  }

  const isPlatformOs = (expr) =>
    ts.isPropertyAccessExpression(expr) &&
    ts.isIdentifier(expr.expression) &&
    expr.expression.text === "Platform" &&
    expr.name.text === "OS";
  const isWebLit = (expr) => ts.isStringLiteralLike(expr) && expr.text === "web";
  const checkSpec = (node) =>
    checkModuleSpecifier(pluginDir, fullPath, relPath, role, node.text, getLineCol(sf, node.getStart(sf)), addViolation);

  function visit(node) {
    // 1. Module specifiers & named imports
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text;
      checkSpec(node.moduleSpecifier);
      const bindings = node.importClause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings)) {
        const isPaseo = matchesPackage(spec, "@getpaseo/plugin");
        const isServerPaseo = role === "server" && spec === "@getpaseo/plugin/server";
        if (isPaseo || isServerPaseo) {
          for (const el of bindings.elements) {
            const name = el.propertyName?.text ?? el.name.text;
            if (isPaseo && FORBIDDEN_RPC_IMPORTS.has(name)) {
              addViolation(`${relPath}:${getLineCol(sf, el.getStart(sf))}: custom RPC import "${name}" is forbidden`);
            }
            if (isServerPaseo && FORBIDDEN_SERVER_PROCESS_IMPORTS.has(name)) {
              addViolation(`${relPath}:${getLineCol(sf, el.getStart(sf))}: forbidden process-spawning server import "${name}"`);
            }
          }
        }
      }
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
      checkSpec(node.moduleSpecifier);
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      ts.isStringLiteralLike(node.moduleReference.expression)
    ) {
      checkSpec(node.moduleReference.expression);
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteralLike(node.argument.literal)
    ) {
      checkSpec(node.argument.literal);
    }

    // 2. Call expressions: dynamic import/require, custom RPC, server methods, shared define*
    if (ts.isCallExpression(node)) {
      const firstArg = node.arguments[0];
      if (
        firstArg &&
        ts.isStringLiteralLike(firstArg) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === "require"))
      ) {
        checkSpec(firstArg);
      }
      if (ts.isIdentifier(node.expression)) {
        const callee = node.expression.text;
        if (FORBIDDEN_RPC_IMPORTS.has(callee)) {
          addViolation(`${relPath}:${getLineCol(sf, node.expression.getStart(sf))}: custom RPC call "${callee}()" is forbidden`);
        }
        if (role === "shared" && firstArg && ts.isObjectLiteralExpression(firstArg)) {
          if (callee === "defineRpc" || callee === "defineSubscription") {
            const nameInit = getObjectLiteralProp(ts, firstArg, "name");
            if (nameInit && ts.isStringLiteralLike(nameInit)) {
              const loc = getLineCol(sf, nameInit.getStart(sf));
              if (!RPC_NAME_RE.test(nameInit.text)) {
                addViolation(`${relPath}:${loc}: invalid ${callee} name "${nameInit.text}" (must match ${RPC_NAME_RE})`);
              } else if (seenRpcNames.has(nameInit.text)) {
                addViolation(`${relPath}:${loc}: duplicate RPC/subscription name "${nameInit.text}" (already defined at ${seenRpcNames.get(nameInit.text)})`);
              } else {
                seenRpcNames.set(nameInit.text, `${relPath}:${loc}`);
              }
            }
          } else if (callee === "defineSettings") {
            const idInit = getObjectLiteralProp(ts, firstArg, "id");
            if (idInit && ts.isStringLiteralLike(idInit)) {
              const loc = getLineCol(sf, idInit.getStart(sf));
              if (!SETTINGS_ID_RE.test(idInit.text)) {
                addViolation(`${relPath}:${loc}: invalid defineSettings id "${idInit.text}" (must match ${SETTINGS_ID_RE})`);
              } else if (seenSettingsIds.has(idInit.text)) {
                addViolation(`${relPath}:${loc}: duplicate settings id "${idInit.text}" (already defined at ${seenSettingsIds.get(idInit.text)})`);
              } else {
                seenSettingsIds.set(idInit.text, `${relPath}:${loc}`);
              }
            }
            const scopeInit = getObjectLiteralProp(ts, firstArg, "scope");
            if (scopeInit && ts.isStringLiteralLike(scopeInit) && scopeInit.text !== "host" && scopeInit.text !== "device") {
              addViolation(`${relPath}:${getLineCol(sf, scopeInit.getStart(sf))}: invalid defineSettings scope "${scopeInit.text}" (expected "host" or "device")`);
            }
          }
        }
      } else if (ts.isPropertyAccessExpression(node.expression)) {
        const method = node.expression.name.text;
        if (method === "rpc") {
          addViolation(`${relPath}:${getLineCol(sf, node.expression.getStart(sf))}: custom RPC call ".rpc()" is forbidden`);
        }
        if (serverCalls && ts.isIdentifier(node.expression.expression) && method !== "registerSettings") {
          serverCalls.push({ target: node.expression.expression.text, method, pos: node.expression.getStart(sf) });
        }
      }
    }

    // 3. Server context parameter discovery
    if (serverNames && ts.isFunctionLike(node) && node.parameters) {
      for (const param of node.parameters) {
        if (
          ts.isIdentifier(param.name) &&
          param.type &&
          ts.isTypeReferenceNode(param.type) &&
          ts.isIdentifier(param.type.typeName) &&
          param.type.typeName.text === "PluginServerContext"
        ) {
          serverNames.add(param.name.text);
        }
      }
      if (
        relPath === "index.server.ts" &&
        node.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword) &&
        node.parameters.length > 0 &&
        ts.isIdentifier(node.parameters[0].name)
      ) {
        serverNames.add(node.parameters[0].name.text);
      }
    }

    // 4. Cross-platform safety
    if (checkCrossPlatform) {
      if (isWebShim) {
        if (!foundPlatformWebGuard && ts.isBinaryExpression(node)) {
          const op = node.operatorToken.kind;
          if (
            (op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
              op === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
              op === ts.SyntaxKind.EqualsEqualsToken ||
              op === ts.SyntaxKind.ExclamationEqualsToken) &&
            ((isPlatformOs(node.left) && isWebLit(node.right)) || (isWebLit(node.left) && isPlatformOs(node.right)))
          ) {
            foundPlatformWebGuard = true;
          }
        }
      } else if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && ts.isIdentifier(node.tagName) && /^[a-z]/.test(node.tagName.text)) {
        addViolation(`${relPath}:${getLineCol(sf, node.tagName.getStart(sf))}: HTML JSX element <${node.tagName.text}> is not allowed in cross-platform client code`);
      } else if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name) && BANNED_WEB_JSX_ATTRS.has(node.name.text)) {
        addViolation(`${relPath}:${getLineCol(sf, node.name.getStart(sf))}: web-only JSX attribute "${node.name.text}" is not allowed in cross-platform client code`);
      } else if (ts.isPropertyAccessExpression(node) && BANNED_DOM_MEMBERS.has(node.name.text)) {
        addViolation(`${relPath}:${getLineCol(sf, node.name.getStart(sf))}: DOM method "${node.name.text}" is not allowed outside client/web.ts`);
      } else if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && BANNED_DOM_MEMBERS.has(node.argumentExpression.text)) {
        addViolation(`${relPath}:${getLineCol(sf, node.argumentExpression.getStart(sf))}: DOM method "${node.argumentExpression.text}" is not allowed outside client/web.ts`);
      } else if (ts.isIdentifier(node) && !isNonReferenceIdentifier(ts, node)) {
        if (BANNED_DOM_GLOBALS.has(node.text)) {
          addViolation(`${relPath}:${getLineCol(sf, node.getStart(sf))}: DOM global "${node.text}" is not allowed outside client/web.ts`);
        } else if (BANNED_DOM_MEMBERS.has(node.text)) {
          addViolation(`${relPath}:${getLineCol(sf, node.getStart(sf))}: DOM API "${node.text}" is not allowed outside client/web.ts`);
        }
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sf);

  if (isWebShim && !foundPlatformWebGuard) {
    addViolation(`${relPath}: client/web.ts must guard web-only code with Platform.OS === "web" (or !== "web")`);
  }
  if (serverCalls) {
    for (const { target, method, pos } of serverCalls) {
      if (!serverNames.has(target)) continue;
      const loc = getLineCol(sf, pos);
      const prefix = method === "on" || method === "before"
        ? `deprecated hook registration "${target}.${method}()" is forbidden;`
        : `forbidden server method "${target}.${method}()" (`;
      const suffix = method === "on" || method === "before"
        ? ` settings-only index.server.ts may only call "${target}.registerSettings()"`
        : `settings-only index.server.ts may only call "${target}.registerSettings()")`;
      addViolation(`${relPath}:${loc}: ${prefix}${suffix}`);
    }
  }
}

function checkTsconfigs(ts, pluginDir, addViolation) {
  for (const filename of ["tsconfig.json", "tsconfig.client.json"]) {
    const fullPath = path.join(pluginDir, filename);
    if (!existsSync(fullPath)) continue;
    const parsed = ts.parseConfigFileTextToJson(fullPath, readFileSync(fullPath, "utf8"));
    if (parsed.error) {
      addViolation(`${filename}: invalid JSON/tsconfig syntax`);
      continue;
    }
    for (const lib of parsed.config?.compilerOptions?.lib ?? []) {
      if (typeof lib === "string" && (lib.toLowerCase() === "dom" || lib.toLowerCase().startsWith("dom."))) {
        addViolation(`${filename}: compilerOptions.lib must not include "${lib}" (breaks cross-platform client type safety)`);
      }
    }
  }
}

function parseHttpsUrl(value, label, addViolation) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    addViolation(`paseo-plugin.json: ${label} "${value}" is not a valid URL`);
    return null;
  }
  if (parsed.protocol !== "https:") {
    addViolation(`paseo-plugin.json: ${label} "${value}" must use HTTPS`);
    return null;
  }
  return parsed;
}

function validateRelativeAssetFile(pluginDir, fieldLabel, assetPath, extRe, localAssetPaths, addViolation) {
  const safe =
    typeof assetPath === "string" &&
    assetPath.length > 0 &&
    !assetPath.includes("\\") &&
    !assetPath.startsWith("/") &&
    !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(assetPath) &&
    !assetPath.split("/").some((seg) => seg === "" || seg === "..");
  if (!safe) {
    addViolation(`paseo-plugin.json: ${fieldLabel} "${assetPath}" must be a relative forward-slash path inside the plugin directory`);
    return;
  }
  const normalized = path.posix.normalize(assetPath).replace(/^\.\//, "");
  if (!extRe.test(normalized)) {
    addViolation(`paseo-plugin.json: ${fieldLabel} "${assetPath}" has an unsupported file extension`);
    return;
  }
  const fullPath = path.resolve(pluginDir, normalized);
  const relFromRoot = toPosix(path.relative(pluginDir, fullPath));
  if (relFromRoot === ".." || relFromRoot.startsWith("../")) {
    addViolation(`paseo-plugin.json: ${fieldLabel} "${assetPath}" escapes the plugin directory`);
    return;
  }
  if (!existsSync(fullPath) || !statSync(fullPath).isFile()) {
    addViolation(`paseo-plugin.json: ${fieldLabel} "${assetPath}" does not exist on disk`);
    return;
  }
  localAssetPaths.add(relFromRoot);
}

function validateMediaEntries(pluginDir, fieldLabel, media, localAssetPaths, addViolation) {
  if (!Array.isArray(media)) {
    addViolation(`paseo-plugin.json: ${fieldLabel} must be an array`);
    return;
  }
  media.forEach((entry, i) => {
    const label = `${fieldLabel}[${i}]`;
    if (!isNonEmptyString(entry)) {
      addViolation(`paseo-plugin.json: ${label} must be a non-empty string`);
    } else if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(entry)) {
      const parsed = parseHttpsUrl(entry, label, addViolation);
      if (parsed && !MEDIA_EXT_RE.test(parsed.pathname)) {
        addViolation(`paseo-plugin.json: ${label} "${entry}" must end with png, jpg, jpeg, webp, gif, mp4, or webm`);
      }
    } else {
      validateRelativeAssetFile(pluginDir, label, entry, MEDIA_EXT_RE, localAssetPaths, addViolation);
    }
  });
}

function validateFunding(funding, addViolation) {
  if (!Array.isArray(funding)) {
    addViolation('paseo-plugin.json: "funding" must be an array');
    return;
  }
  funding.forEach((entry, i) => {
    const label = `funding[${i}]`;
    if (!isPlainObject(entry)) {
      addViolation(`paseo-plugin.json: ${label} must be an object`);
      return;
    }
    for (const key of Object.keys(entry)) {
      if (!ALLOWED_FUNDING_FIELDS.has(key)) addViolation(`paseo-plugin.json: ${label}.${key} is not a supported funding field`);
    }
    if (!isNonEmptyString(entry.url)) addViolation(`paseo-plugin.json: ${label}.url must be a non-empty HTTPS URL`);
    else parseHttpsUrl(entry.url, `${label}.url`, addViolation);
    for (const field of ["platform", "label"]) {
      if (entry[field] !== undefined && !isNonEmptyString(entry[field])) {
        addViolation(`paseo-plugin.json: ${label}.${field} must be a non-empty string`);
      }
    }
  });
}

function validateTranslations(pluginDir, translations, defaultMediaCount, localAssetPaths, addViolation) {
  if (!isPlainObject(translations)) {
    addViolation('paseo-plugin.json: "translations" must be an object');
    return;
  }
  for (const [tag, entry] of Object.entries(translations)) {
    let canonical = null;
    try {
      [canonical] = Intl.getCanonicalLocales(tag);
    } catch {
      canonical = null;
    }
    if (!canonical || canonical !== tag || tag === "en") {
      addViolation(`paseo-plugin.json: translations key "${tag}" must be a canonical language tag other than "en"`);
    }
    if (!isPlainObject(entry)) {
      addViolation(`paseo-plugin.json: translations["${tag}"] must be an object`);
      continue;
    }
    for (const key of Object.keys(entry)) {
      if (!ALLOWED_TRANSLATION_FIELDS.has(key)) {
        addViolation(`paseo-plugin.json: translations["${tag}"].${key} is not allowed (only name, description, media)`);
      }
    }
    for (const field of ["name", "description"]) {
      if (entry[field] !== undefined && !isNonEmptyString(entry[field])) {
        addViolation(`paseo-plugin.json: translations["${tag}"].${field} must be a non-empty string`);
      }
    }
    if (entry.media !== undefined) {
      validateMediaEntries(pluginDir, `translations["${tag}"].media`, entry.media, localAssetPaths, addViolation);
      if (Array.isArray(entry.media) && entry.media.length > 0 && defaultMediaCount === 0) {
        addViolation(`paseo-plugin.json: translations["${tag}"].media cannot be non-empty when default "media" is empty`);
      }
    }
  }
}

function isPathCoveredByFiles(targetPosixPath, filesList) {
  const target = targetPosixPath.replace(/^\.\//, "").replace(/\/+$/, "");
  for (const raw of filesList) {
    if (typeof raw !== "string") continue;
    const entry = raw.trim().replace(/^\.\//, "");
    if (!entry || entry.startsWith("!")) continue;
    const clean = entry.replace(/\/+$/, "");
    if (clean === target || target.startsWith(`${clean}/`)) return true;
    if (entry.endsWith("/") && clean.startsWith(`${target}/`)) return false;
    if (clean.includes("*") || clean.includes("?")) {
      const re = new RegExp(`^${clean.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, ".*").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]")}$`);
      if (re.test(target)) return true;
    }
  }
  return false;
}

function hasManifestNpmCiBuild(build) {
  return Array.isArray(build) && build.some((cmd) => {
    const joined = Array.isArray(cmd) ? cmd.join(" ") : typeof cmd === "string" ? cmd : "";
    return Array.isArray(cmd)
      ? cmd.length === 4 && joined === "npm ci --omit=dev --ignore-scripts"
      : /\bnpm\s+ci\s+--omit=dev\s+--ignore-scripts\b/.test(joined);
  });
}

function readJsonFile(filePath, label, addViolation) {
  if (!existsSync(filePath)) {
    addViolation(`${label}: missing required ${label === "paseo-plugin.json" ? "plugin" : "package"} manifest`);
    return null;
  }
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8"));
    if (!isPlainObject(parsed)) {
      addViolation(`${label}: root must be a JSON object`);
      return null;
    }
    return parsed;
  } catch (error) {
    addViolation(`${label}: invalid JSON (${error.message})`);
    return null;
  }
}

function checkManifestAndPackage(pluginDir, rootEntries, addViolation) {
  const localAssetPaths = new Set();
  const manifest = readJsonFile(path.join(pluginDir, "paseo-plugin.json"), "paseo-plugin.json", addViolation);
  let manifestVersion = null;

  if (manifest) {
    if (!isNonEmptyString(manifest.id)) addViolation('paseo-plugin.json: "id" must be a non-empty string');
    else if (!PLUGIN_ID_RE.test(manifest.id)) addViolation(`paseo-plugin.json: "id" ("${manifest.id}") must match ${PLUGIN_ID_RE}`);
    if (!isNonEmptyString(manifest.name)) addViolation('paseo-plugin.json: "name" must be a non-empty string');
    if (!isNonEmptyString(manifest.description)) addViolation('paseo-plugin.json: "description" must be a non-empty string');
    if (manifest.version !== undefined) {
      if (!isNonEmptyString(manifest.version)) addViolation('paseo-plugin.json: "version" must be a non-empty string when present');
      else manifestVersion = manifest.version.trim();
    }
    if (!isPlainObject(manifest.requirements) || !isNonEmptyString(manifest.requirements.paseo)) {
      addViolation('paseo-plugin.json: "requirements.paseo" must be a non-empty string');
    }
    if (manifest.icon !== undefined) validateRelativeAssetFile(pluginDir, "icon", manifest.icon, ICON_EXT_RE, localAssetPaths, addViolation);
    let defaultMediaCount = 0;
    if (manifest.media !== undefined) {
      validateMediaEntries(pluginDir, "media", manifest.media, localAssetPaths, addViolation);
      if (Array.isArray(manifest.media)) defaultMediaCount = manifest.media.length;
    }
    if (manifest.translations !== undefined) validateTranslations(pluginDir, manifest.translations, defaultMediaCount, localAssetPaths, addViolation);
    if (manifest.funding !== undefined) validateFunding(manifest.funding, addViolation);
  }

  const licensePath = path.join(pluginDir, "LICENSE");
  if (!existsSync(licensePath) || !statSync(licensePath).isFile()) addViolation("LICENSE: missing required license file");
  else if (readFileSync(licensePath, "utf8").trim().length === 0) addViolation("LICENSE: must not be empty");

  const pkg = readJsonFile(path.join(pluginDir, "package.json"), "package.json", addViolation);
  let pkgVersion = null;
  let isPublicNpm = false;
  const declaredRuntimeDeps = new Set();

  if (pkg) {
    isPublicNpm = pkg.private !== true;
    const pkgName = typeof pkg.name === "string" ? pkg.name.trim() : "";
    if (!pkgName || !NPM_PACKAGE_NAME_RE.test(pkgName)) addViolation('package.json: "name" must be a valid npm package name');
    if (isNonEmptyString(pkg.version)) pkgVersion = pkg.version.trim();
    if (isPublicNpm) {
      if (!pkgVersion || !SEMVER_RE.test(pkgVersion)) addViolation('package.json: public npm package must declare a valid semver "version"');
      if (!isNonEmptyString(pkg.description)) addViolation('package.json: public npm package must declare a non-empty "description"');
      else if (manifest && isNonEmptyString(manifest.description) && pkg.description.trim() !== manifest.description.trim()) {
        addViolation('package.json: "description" must match paseo-plugin.json "description"');
      }
    }
    if (pkg.publishConfig !== undefined) {
      if (!isPlainObject(pkg.publishConfig)) addViolation('package.json: "publishConfig" must be an object');
      else if (pkg.publishConfig.access !== undefined && pkg.publishConfig.access !== "public" && pkg.publishConfig.access !== "restricted") {
        addViolation('package.json: "publishConfig.access" must be "public" or "restricted"');
      }
    }
    if (isPublicNpm && pkgName.startsWith("@") && (!isPlainObject(pkg.publishConfig) || pkg.publishConfig.access !== "public")) {
      addViolation('package.json: scoped public npm package must set publishConfig.access to "public"');
    }
    if (!isNonEmptyString(pkg.license)) addViolation('package.json: "license" must be a non-empty string');
    if (isPlainObject(pkg.dependencies)) {
      for (const depName of Object.keys(pkg.dependencies)) declaredRuntimeDeps.add(depName);
    }
    const repoUrl = typeof pkg.repository === "string"
      ? pkg.repository.trim()
      : isPlainObject(pkg.repository) && typeof pkg.repository.url === "string"
        ? pkg.repository.url.trim()
        : "";
    if (!repoUrl) addViolation('package.json: must declare "repository.url" for GitHub source ownership');
    else if (isPublicNpm && !GITHUB_REPO_RE.test(repoUrl)) {
      addViolation(`package.json: "repository.url" ("${repoUrl}") must point to a GitHub repository for npm listing ownership`);
    }
    if (!Array.isArray(pkg.files)) {
      addViolation('package.json: "files" must be an array listing published plugin files');
    } else {
      const requiredPaths = ["paseo-plugin.json", "LICENSE", "OVERVIEW.md", ...localAssetPaths];
      for (const entry of rootEntries) {
        if (entry.isFile() && (OVERVIEW_TRANSLATION_RE.test(entry.name) || ALLOWED_ROOT_CODE_FILES.has(entry.name))) {
          requiredPaths.push(entry.name);
        } else if (entry.isDirectory() && (entry.name === "client" || entry.name === "server" || entry.name === "shared")) {
          requiredPaths.push(entry.name);
        }
      }
      for (const req of requiredPaths) {
        if (!isPathCoveredByFiles(req, pkg.files)) addViolation(`package.json: "files" does not cover required path "${req}"`);
      }
    }
  }

  if (!manifestVersion && !pkgVersion) addViolation('paseo-plugin.json / package.json: missing non-empty "version" field');

  if (declaredRuntimeDeps.size > 0) {
    if (!existsSync(path.join(pluginDir, "package-lock.json"))) {
      addViolation("package-lock.json: required when package.json declares runtime dependencies");
    }
    const hasShrinkwrap = existsSync(path.join(pluginDir, "npm-shrinkwrap.json"));
    if (isPublicNpm && !hasShrinkwrap) {
      addViolation("npm-shrinkwrap.json: required for public npm packages with runtime dependencies");
    } else if (!isPublicNpm && !hasShrinkwrap && !hasManifestNpmCiBuild(manifest?.build)) {
      addViolation('paseo-plugin.json / npm-shrinkwrap.json: runtime dependencies require either "npm-shrinkwrap.json" (npm) or manifest build ["npm", "ci", "--omit=dev", "--ignore-scripts"] (Git)');
    }
  }
}

function checkOverview(pluginDir, rootEntries, addViolation) {
  const overviewFiles = rootEntries
    .filter((e) => e.isFile() && (e.name === "OVERVIEW.md" || OVERVIEW_TRANSLATION_RE.test(e.name)))
    .map((e) => e.name)
    .sort();
  if (!overviewFiles.includes("OVERVIEW.md")) {
    addViolation("OVERVIEW.md: missing required plugin overview file");
    return;
  }
  for (const filename of overviewFiles) {
    const content = readFileSync(path.join(pluginDir, filename), "utf8");
    if (content.trim().length === 0) {
      addViolation(`${filename}: must not be empty`);
      continue;
    }
    content.split(/\r?\n/).forEach((line, idx) => {
      for (const { label, regex } of BANNED_OVERVIEW_PATTERNS) {
        if (regex.test(line)) addViolation(`${filename}:${idx + 1}: forbidden install instruction ("${label}")`);
      }
      if (line.includes("\u2014")) addViolation(`${filename}:${idx + 1}: em dash is not allowed in listing overview`);
    });
  }
}

export function auditPlugin(pluginDir) {
  const resolvedDir = path.resolve(pluginDir);
  if (!existsSync(resolvedDir) || !statSync(resolvedDir).isDirectory()) {
    throw new Error(`Plugin directory not found: ${pluginDir}`);
  }
  const ts = loadTypeScript(resolvedDir);
  if (!ts) throw new Error("Could not locate TypeScript compiler package in plugin node_modules. Run npm ci first.");

  const violations = [];
  const addViolation = (message) => violations.push(message);
  const rootEntries = readdirSync(resolvedDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of rootEntries) {
    if (entry.isFile() && CODE_FILE_EXT_RE.test(entry.name) && !ALLOWED_ROOT_CODE_FILES.has(entry.name)) {
      addViolation(`${entry.name}: stray code file in plugin root (move into client/, server/, or shared/)`);
    }
  }

  checkManifestAndPackage(resolvedDir, rootEntries, addViolation);
  checkTsconfigs(ts, resolvedDir, addViolation);
  checkOverview(resolvedDir, rootEntries, addViolation);

  if (rootEntries.some((e) => e.name === "server")) {
    addViolation("server/: server/ directory is forbidden; keep index.server.ts limited to server.registerSettings()");
  }
  const sharedDir = path.join(resolvedDir, "shared");
  if (existsSync(sharedDir)) {
    for (const name of readdirSync(sharedDir).sort()) {
      if (RPC_FILE_RE.test(name)) addViolation(`shared/${name}: custom RPC bridge module is forbidden`);
    }
  }

  const filesToAudit = [];
  for (const entry of rootEntries) {
    if (!entry.isFile()) continue;
    if (entry.name === "index.client.ts" || entry.name === "index.client.tsx") {
      filesToAudit.push({ fullPath: path.join(resolvedDir, entry.name), role: "client" });
    } else if (entry.name === "index.server.ts" || entry.name === "index.server.tsx") {
      filesToAudit.push({ fullPath: path.join(resolvedDir, entry.name), role: "server" });
    }
  }
  for (const role of ["client", "server", "shared"]) {
    for (const fullPath of collectFilesRecursive(path.join(resolvedDir, role))) {
      filesToAudit.push({ fullPath, role });
    }
  }

  const seenRpcNames = new Map();
  const seenSettingsIds = new Map();
  for (const { fullPath, role } of filesToAudit) {
    const relPath = toPosix(path.relative(resolvedDir, fullPath));
    auditSourceFile(ts, resolvedDir, fullPath, relPath, role, readFileSync(fullPath, "utf8"), seenRpcNames, seenSettingsIds, addViolation);
  }
  return violations;
}

function isDirectRun() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(SCRIPT_PATH);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(SCRIPT_PATH);
  }
}

if (isDirectRun()) {
  const args = process.argv.slice(2);
  if (args.includes("-h") || args.includes("--help") || args.length > 1) {
    console.error("Usage: node scripts/audit-plugin.mjs [plugin-dir]");
    process.exit(args.length > 1 ? 2 : 0);
  }
  const target = args[0] ?? ".";
  const label = path.basename(path.resolve(target));
  try {
    const violations = auditPlugin(target);
    if (violations.length > 0) {
      console.error(`FAIL ${label} (${violations.length} violation${violations.length === 1 ? "" : "s"}):`);
      for (const violation of violations) console.error(`  - ${violation}`);
      process.exit(1);
    }
    console.log(`PASS ${label}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }
}
