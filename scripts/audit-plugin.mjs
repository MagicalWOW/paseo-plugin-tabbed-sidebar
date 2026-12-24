#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire, isBuiltin } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_PATH = fileURLToPath(import.meta.url);

const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]*$/;

const ALLOWED_ROOT_CODE_FILES = new Set([
  "index.client.ts",
  "index.client.tsx",
  "index.server.ts",
  "index.server.tsx",
]);

const CODE_FILE_EXT_RE = /\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/i;
const TS_FILE_EXT_RE = /\.(?:[cm]?ts|tsx)$/i;
const MEDIA_EXT_RE = /\.(?:png|jpe?g|webp|gif|mp4|webm)$/i;
const ICON_EXT_RE = /\.png$/i;

const BANNED_DOM_GLOBALS = new Set([
  "window",
  "document",
  "localStorage",
  "sessionStorage",
  "navigator",
  "HTMLElement",
]);

const BANNED_DOM_MEMBERS = new Set([
  "addEventListener",
  "getBoundingClientRect",
]);

const BANNED_WEB_JSX_ATTRS = new Set(["className", "onClick"]);

const BANNED_CLIENT_PACKAGES = new Set([
  "lucide-react-native",
  "react-native-svg",
  "@getpaseo/plugin/client/host",
]);

const ALLOWED_CLIENT_PASEO = new Set([
  "@getpaseo/plugin",
  "@getpaseo/plugin/client",
  "@getpaseo/plugin/client/ui",
]);
const ALLOWED_CLIENT_PACKAGE_ROOTS = new Set(["react", "react-native", "@tanstack/react-query", "zod"]);
const ALLOWED_SERVER_PASEO = new Set(["@getpaseo/plugin", "@getpaseo/plugin/server"]);
const ALLOWED_SHARED_PASEO = new Set(["@getpaseo/plugin"]);
const FORBIDDEN_SERVER_PROCESS_IMPORTS = new Set(["execCommand", "spawnProcess", "terminateProcess"]);
const FORBIDDEN_RPC_IMPORTS = new Set(["defineRpc", "useRpc"]);

const BANNED_OVERVIEW_PATTERNS = [
  { label: "paseo plugin add", regex: /\bpaseo\s+plugin\s+add\b/i },
  { label: "npm install", regex: /\bnpm\s+install\b/i },
  { label: "npm i", regex: /\bnpm\s+i(?:\s|$)/i },
];

const ALLOWED_TRANSLATION_FIELDS = new Set(["name", "description", "media"]);
const ALLOWED_FUNDING_FIELDS = new Set(["url", "platform", "label"]);

const RPC_NAME_RE = /^[a-z][a-z0-9._-]*$/;
const SETTINGS_ID_RE = /^[a-z][a-z0-9_-]*$/;

function usage() {
  console.error("Usage: node scripts/audit-plugin.mjs [plugin-dir]");
}

function loadTypeScript(pluginDir) {
  const candidates = [path.join(pluginDir, "package.json"), import.meta.url];
  for (const from of candidates) {
    try {
      const req = createRequire(from);
      const ts = req("typescript");
      if (ts && typeof ts.createSourceFile === "function") {
        return ts;
      }
    } catch {
      // Try next candidate.
    }
  }
  return null;
}

function toPosix(p) {
  return p.split(path.sep).join("/");
}

function getLineCol(sourceFile, pos) {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(pos);
  return `${line + 1}:${character + 1}`;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function collectFilesRecursive(dir) {
  const results = [];
  if (!existsSync(dir)) return results;

  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    const entries = readdirSync(current, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && CODE_FILE_EXT_RE.test(entry.name)) {
        results.push(fullPath);
      }
    }
  }
  return results.sort();
}

function matchesPackage(specifier, pkgName) {
  return specifier === pkgName || specifier.startsWith(`${pkgName}/`);
}

function isAllowedClientPackage(specifier) {
  if (specifier === "@getpaseo/plugin" || specifier.startsWith("@getpaseo/plugin/")) {
    return ALLOWED_CLIENT_PASEO.has(specifier);
  }
  for (const allowed of ALLOWED_CLIENT_PACKAGE_ROOTS) {
    if (matchesPackage(specifier, allowed)) return true;
  }
  return false;
}

function isNodeSpecifier(specifier) {
  return specifier.startsWith("node:") || isBuiltin(specifier);
}

function classifyRelativeTarget(pluginDir, filePath, specifier) {
  const resolved = path.resolve(path.dirname(filePath), specifier);
  const rel = toPosix(path.relative(pluginDir, resolved));
  if (rel === ".." || rel.startsWith("../")) {
    return "outside";
  }
  if (
    rel === "server" ||
    rel.startsWith("server/") ||
    rel === "index.server" ||
    rel === "index.server.ts" ||
    rel === "index.server.tsx"
  ) {
    return "server";
  }
  if (
    rel === "client" ||
    rel.startsWith("client/") ||
    rel === "index.client" ||
    rel === "index.client.ts" ||
    rel === "index.client.tsx"
  ) {
    return "client";
  }
  if (rel === "shared" || rel.startsWith("shared/")) {
    return "shared";
  }
  return "other";
}

function extractModuleSpecifiers(ts, sourceFile) {
  const specs = [];

  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      specs.push({ specifier: node.moduleSpecifier.text, node: node.moduleSpecifier });
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      specs.push({ specifier: node.moduleSpecifier.text, node: node.moduleSpecifier });
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      ts.isStringLiteralLike(node.moduleReference.expression)
    ) {
      specs.push({
        specifier: node.moduleReference.expression.text,
        node: node.moduleReference.expression,
      });
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteralLike(node.argument.literal)
    ) {
      specs.push({ specifier: node.argument.literal.text, node: node.argument.literal });
    } else if (ts.isCallExpression(node) && node.arguments.length > 0) {
      const firstArg = node.arguments[0];
      if (
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === "require")) &&
        ts.isStringLiteralLike(firstArg)
      ) {
        specs.push({ specifier: firstArg.text, node: firstArg });
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return specs;
}

function isPlatformOsAccess(ts, expr) {
  return (
    ts.isPropertyAccessExpression(expr) &&
    ts.isIdentifier(expr.expression) &&
    expr.expression.text === "Platform" &&
    expr.name.text === "OS"
  );
}

function isWebStringLiteral(ts, expr) {
  return ts.isStringLiteralLike(expr) && expr.text === "web";
}

function hasPlatformWebGuard(ts, sourceFile) {
  let found = false;

  function visit(node) {
    if (found) return;
    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind;
      if (
        op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        op === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
        op === ts.SyntaxKind.EqualsEqualsToken ||
        op === ts.SyntaxKind.ExclamationEqualsToken
      ) {
        if (
          (isPlatformOsAccess(ts, node.left) && isWebStringLiteral(ts, node.right)) ||
          (isWebStringLiteral(ts, node.left) && isPlatformOsAccess(ts, node.right))
        ) {
          found = true;
          return;
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return found;
}

function isNonReferenceIdentifier(ts, node) {
  const parent = node.parent;
  if (!parent) return false;

  if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
    return !(ts.isIdentifier(parent.expression) && parent.expression.text === "globalThis");
  }
  if (ts.isQualifiedName(parent) && parent.right === node) {
    return !(ts.isIdentifier(parent.left) && parent.left.text === "globalThis");
  }
  if (
    (ts.isPropertyAssignment(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isMethodSignature(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent) ||
      ts.isEnumMember(parent) ||
      ts.isJsxAttribute(parent) ||
      ts.isParameter(parent) ||
      ts.isVariableDeclaration(parent) ||
      ts.isFunctionDeclaration(parent) ||
      ts.isInterfaceDeclaration(parent) ||
      ts.isTypeAliasDeclaration(parent) ||
      ts.isClassDeclaration(parent)) &&
    parent.name === node
  ) {
    return true;
  }
  if (ts.isBindingElement(parent) && (parent.propertyName === node || parent.name === node)) {
    return true;
  }
  if (ts.isLabeledStatement(parent) && parent.label === node) {
    return true;
  }
  if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)) {
    return true;
  }
  return false;
}

function checkImportBoundaries(ts, pluginDir, filePath, relPath, role, sourceFile, addViolation) {
  const specs = extractModuleSpecifiers(ts, sourceFile);

  for (const { specifier, node } of specs) {
    const loc = getLineCol(sourceFile, node.getStart(sourceFile));

    if (matchesPackage(specifier, "@getpaseo/plugin/client/host")) {
      addViolation(`${relPath}:${loc}: forbidden private host import "${specifier}"`);
      continue;
    }

    if (
      specifier.startsWith("./") ||
      specifier.startsWith("../") ||
      specifier === "." ||
      specifier === ".."
    ) {
      const targetZone = classifyRelativeTarget(pluginDir, filePath, specifier);
      if (targetZone === "outside") {
        addViolation(
          `${relPath}:${loc}: relative import "${specifier}" escapes the plugin directory`,
        );
      } else if (role === "client" && targetZone === "server") {
        addViolation(`${relPath}:${loc}: client code cannot import server module "${specifier}"`);
      } else if (role === "server" && targetZone === "client") {
        addViolation(`${relPath}:${loc}: server code cannot import client module "${specifier}"`);
      } else if (role === "server" && targetZone === "server") {
        addViolation(`${relPath}:${loc}: server code cannot import server helper "${specifier}"`);
      } else if (role === "shared" && (targetZone === "client" || targetZone === "server")) {
        addViolation(
          `${relPath}:${loc}: shared code cannot import ${targetZone} module "${specifier}"`,
        );
      }
      continue;
    }

    if (role === "client") {
      if (isNodeSpecifier(specifier)) {
        addViolation(`${relPath}:${loc}: client code cannot import Node built-in "${specifier}"`);
      } else if (
        BANNED_CLIENT_PACKAGES.has(specifier) ||
        matchesPackage(specifier, "lucide-react-native") ||
        matchesPackage(specifier, "react-native-svg")
      ) {
        addViolation(`${relPath}:${loc}: client code cannot import banned package "${specifier}"`);
      } else if (!isAllowedClientPackage(specifier)) {
        addViolation(
          `${relPath}:${loc}: client code cannot import unsupported package "${specifier}"`,
        );
      }
    } else if (role === "server") {
      if (isNodeSpecifier(specifier)) {
        addViolation(
          `${relPath}:${loc}: server code cannot import Node built-in "${specifier}" (settings-only server entry must not use Node APIs)`,
        );
      } else if (
        matchesPackage(specifier, "react") ||
        matchesPackage(specifier, "react-native") ||
        matchesPackage(specifier, "@getpaseo/plugin/client") ||
        matchesPackage(specifier, "@getpaseo/plugin/internal")
      ) {
        addViolation(
          `${relPath}:${loc}: server code cannot import client/React/internal module "${specifier}"`,
        );
      } else if (!ALLOWED_SERVER_PASEO.has(specifier)) {
        addViolation(`${relPath}:${loc}: server code cannot import disallowed package "${specifier}"`);
      }
    } else if (role === "shared") {
      if (isNodeSpecifier(specifier)) {
        addViolation(`${relPath}:${loc}: shared code cannot import Node built-in "${specifier}"`);
      } else if (
        matchesPackage(specifier, "react") ||
        matchesPackage(specifier, "react-native") ||
        matchesPackage(specifier, "@getpaseo/plugin/client") ||
        matchesPackage(specifier, "@getpaseo/plugin/server") ||
        matchesPackage(specifier, "@getpaseo/plugin/internal") ||
        matchesPackage(specifier, "lucide-react-native") ||
        matchesPackage(specifier, "react-native-svg")
      ) {
        addViolation(
          `${relPath}:${loc}: shared code cannot import runtime-specific module "${specifier}"`,
        );
      } else if (!ALLOWED_SHARED_PASEO.has(specifier) && !matchesPackage(specifier, "zod")) {
        addViolation(`${relPath}:${loc}: shared code cannot import disallowed package "${specifier}"`);
      }
    }
  }
}

function checkCrossPlatformSafety(ts, relPath, sourceFile, rawText, addViolation) {
  for (const ref of sourceFile.libReferenceDirectives ?? []) {
    const libName = String(ref.fileName ?? "").toLowerCase();
    if (libName === "dom" || libName.startsWith("dom.")) {
      const loc = getLineCol(sourceFile, ref.pos);
      addViolation(`${relPath}:${loc}: forbidden triple-slash DOM reference (lib="${ref.fileName}")`);
    }
  }

  const domRefMatch = rawText.match(/\/\/\/\s*<reference\s+lib=["']dom(?:\.[^"']*)?["']\s*\/>/i);
  if (domRefMatch && (sourceFile.libReferenceDirectives ?? []).length === 0) {
    addViolation(`${relPath}: forbidden triple-slash DOM reference "${domRefMatch[0]}"`);
  }

  if (relPath === "client/web.ts") {
    if (!hasPlatformWebGuard(ts, sourceFile)) {
      addViolation(
        `${relPath}: client/web.ts must guard web-only code with Platform.OS === "web" (or !== "web")`,
      );
    }
    return;
  }

  function visit(node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      if (ts.isIdentifier(node.tagName) && /^[a-z]/.test(node.tagName.text)) {
        const loc = getLineCol(sourceFile, node.tagName.getStart(sourceFile));
        addViolation(
          `${relPath}:${loc}: HTML JSX element <${node.tagName.text}> is not allowed in cross-platform client code`,
        );
      }
    } else if (ts.isJsxAttribute(node)) {
      if (ts.isIdentifier(node.name) && BANNED_WEB_JSX_ATTRS.has(node.name.text)) {
        const loc = getLineCol(sourceFile, node.name.getStart(sourceFile));
        addViolation(
          `${relPath}:${loc}: web-only JSX attribute "${node.name.text}" is not allowed in cross-platform client code`,
        );
      }
    } else if (ts.isPropertyAccessExpression(node) && BANNED_DOM_MEMBERS.has(node.name.text)) {
      const loc = getLineCol(sourceFile, node.name.getStart(sourceFile));
      addViolation(
        `${relPath}:${loc}: DOM method "${node.name.text}" is not allowed outside client/web.ts`,
      );
    } else if (
      ts.isElementAccessExpression(node) &&
      ts.isStringLiteralLike(node.argumentExpression) &&
      BANNED_DOM_MEMBERS.has(node.argumentExpression.text)
    ) {
      const loc = getLineCol(sourceFile, node.argumentExpression.getStart(sourceFile));
      addViolation(
        `${relPath}:${loc}: DOM method "${node.argumentExpression.text}" is not allowed outside client/web.ts`,
      );
    } else if (ts.isIdentifier(node)) {
      if (BANNED_DOM_GLOBALS.has(node.text) && !isNonReferenceIdentifier(ts, node)) {
        const loc = getLineCol(sourceFile, node.getStart(sourceFile));
        addViolation(
          `${relPath}:${loc}: DOM global "${node.text}" is not allowed outside client/web.ts`,
        );
      } else if (BANNED_DOM_MEMBERS.has(node.text) && !isNonReferenceIdentifier(ts, node)) {
        const loc = getLineCol(sourceFile, node.getStart(sourceFile));
        addViolation(
          `${relPath}:${loc}: DOM API "${node.text}" is not allowed outside client/web.ts`,
        );
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
}

function collectServerContextParamNames(ts, sourceFile, relPath) {
  const names = new Set(["server"]);

  function inspectParams(params) {
    for (const param of params) {
      if (!ts.isIdentifier(param.name)) continue;
      if (
        param.type &&
        ts.isTypeReferenceNode(param.type) &&
        ts.isIdentifier(param.type.typeName) &&
        param.type.typeName.text === "PluginServerContext"
      ) {
        names.add(param.name.text);
      }
    }
  }

  function visit(node) {
    if (ts.isFunctionLike(node) && node.parameters) {
      inspectParams(node.parameters);
      if (
        relPath === "index.server.ts" &&
        node.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword) &&
        node.parameters.length > 0 &&
        ts.isIdentifier(node.parameters[0].name)
      ) {
        names.add(node.parameters[0].name.text);
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return names;
}

function checkServerSettingsOnly(ts, relPath, sourceFile, addViolation) {
  const serverNames = collectServerContextParamNames(ts, sourceFile, relPath);

  function visit(node) {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteralLike(node.moduleSpecifier) &&
      node.moduleSpecifier.text === "@getpaseo/plugin/server" &&
      node.importClause?.namedBindings &&
      ts.isNamedImports(node.importClause.namedBindings)
    ) {
      for (const el of node.importClause.namedBindings.elements) {
        const name = el.propertyName?.text ?? el.name.text;
        if (FORBIDDEN_SERVER_PROCESS_IMPORTS.has(name)) {
          addViolation(`${relPath}:${getLineCol(sourceFile, el.getStart(sourceFile))}: forbidden process-spawning server import "${name}"`);
        }
      }
    } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      const target = node.expression.expression;
      if (ts.isIdentifier(target) && serverNames.has(target.text) && method !== "registerSettings") {
        const loc = getLineCol(sourceFile, node.expression.getStart(sourceFile));
        if (method === "on" || method === "before") {
          addViolation(`${relPath}:${loc}: deprecated hook registration "${target.text}.${method}()" is forbidden; settings-only index.server.ts may only call "${target.text}.registerSettings()"`);
        } else {
          addViolation(`${relPath}:${loc}: forbidden server method "${target.text}.${method}()" (settings-only index.server.ts may only call "${target.text}.registerSettings()")`);
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
}

function checkNoCustomRpc(ts, relPath, sourceFile, addViolation) {
  function visit(node) {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteralLike(node.moduleSpecifier) &&
      matchesPackage(node.moduleSpecifier.text, "@getpaseo/plugin") &&
      node.importClause?.namedBindings &&
      ts.isNamedImports(node.importClause.namedBindings)
    ) {
      for (const el of node.importClause.namedBindings.elements) {
        const name = el.propertyName?.text ?? el.name.text;
        if (FORBIDDEN_RPC_IMPORTS.has(name)) {
          addViolation(`${relPath}:${getLineCol(sourceFile, el.getStart(sourceFile))}: custom RPC import "${name}" is forbidden`);
        }
      }
    } else if (ts.isCallExpression(node)) {
      if (ts.isIdentifier(node.expression) && FORBIDDEN_RPC_IMPORTS.has(node.expression.text)) {
        addViolation(`${relPath}:${getLineCol(sourceFile, node.expression.getStart(sourceFile))}: custom RPC call "${node.expression.text}()" is forbidden`);
      } else if (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "rpc") {
        addViolation(`${relPath}:${getLineCol(sourceFile, node.expression.getStart(sourceFile))}: custom RPC call ".rpc()" is forbidden`);
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
}

function getObjectLiteralProp(ts, objExpr, propName) {
  for (const prop of objExpr.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    const nameNode = prop.name;
    if (
      (ts.isIdentifier(nameNode) && nameNode.text === propName) ||
      (ts.isStringLiteralLike(nameNode) && nameNode.text === propName)
    ) {
      return prop.initializer;
    }
  }
  return null;
}

function checkSharedIdentifiers(ts, relPath, sourceFile, seenRpcNames, seenSettingsIds, addViolation) {
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const callee = node.expression.text;
      const firstArg = node.arguments[0];

      if (
        (callee === "defineRpc" || callee === "defineSubscription") &&
        firstArg &&
        ts.isObjectLiteralExpression(firstArg)
      ) {
        const nameInit = getObjectLiteralProp(ts, firstArg, "name");
        if (nameInit && ts.isStringLiteralLike(nameInit)) {
          const nameValue = nameInit.text;
          const loc = getLineCol(sourceFile, nameInit.getStart(sourceFile));
          if (!RPC_NAME_RE.test(nameValue)) {
            addViolation(
              `${relPath}:${loc}: invalid ${callee} name "${nameValue}" (must match ${RPC_NAME_RE})`,
            );
          } else if (seenRpcNames.has(nameValue)) {
            addViolation(
              `${relPath}:${loc}: duplicate RPC/subscription name "${nameValue}" (already defined at ${seenRpcNames.get(nameValue)})`,
            );
          } else {
            seenRpcNames.set(nameValue, `${relPath}:${loc}`);
          }
        }
      } else if (callee === "defineSettings" && firstArg && ts.isObjectLiteralExpression(firstArg)) {
        const idInit = getObjectLiteralProp(ts, firstArg, "id");
        if (idInit && ts.isStringLiteralLike(idInit)) {
          const loc = getLineCol(sourceFile, idInit.getStart(sourceFile));
          if (!SETTINGS_ID_RE.test(idInit.text)) {
            addViolation(
              `${relPath}:${loc}: invalid defineSettings id "${idInit.text}" (must match ${SETTINGS_ID_RE})`,
            );
          } else if (seenSettingsIds.has(idInit.text)) {
            addViolation(
              `${relPath}:${loc}: duplicate settings id "${idInit.text}" (already defined at ${seenSettingsIds.get(idInit.text)})`,
            );
          } else {
            seenSettingsIds.set(idInit.text, `${relPath}:${loc}`);
          }
        }

        const scopeInit = getObjectLiteralProp(ts, firstArg, "scope");
        if (
          scopeInit &&
          ts.isStringLiteralLike(scopeInit) &&
          scopeInit.text !== "host" &&
          scopeInit.text !== "device"
        ) {
          const loc = getLineCol(sourceFile, scopeInit.getStart(sourceFile));
          addViolation(
            `${relPath}:${loc}: invalid defineSettings scope "${scopeInit.text}" (expected "host" or "device")`,
          );
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
}

function checkTsconfigs(ts, pluginDir, addViolation) {
  for (const filename of ["tsconfig.json", "tsconfig.client.json"]) {
    const fullPath = path.join(pluginDir, filename);
    if (!existsSync(fullPath)) continue;

    const raw = readFileSync(fullPath, "utf8");
    const parsed = ts.parseConfigFileTextToJson(fullPath, raw);
    if (parsed.error) {
      addViolation(`${filename}: invalid JSON/tsconfig syntax`);
      continue;
    }

    const libs = parsed.config?.compilerOptions?.lib;
    if (Array.isArray(libs)) {
      for (const lib of libs) {
        if (typeof lib !== "string") continue;
        const normalized = lib.toLowerCase();
        if (normalized === "dom" || normalized.startsWith("dom.")) {
          addViolation(
            `${filename}: compilerOptions.lib must not include "${lib}" (breaks cross-platform client type safety)`,
          );
        }
      }
    }
  }
}

function isSafeRelativeAssetPath(assetPath) {
  if (typeof assetPath !== "string" || assetPath.length === 0) return false;
  if (assetPath.includes("\\") || assetPath.startsWith("/")) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(assetPath)) return false;
  const segments = assetPath.split("/");
  if (segments.some((segment) => segment === "" || segment === "..")) return false;
  return true;
}

function validateRelativeAssetFile(pluginDir, fieldLabel, assetPath, extRe, localAssetPaths, addViolation) {
  if (!isSafeRelativeAssetPath(assetPath)) {
    addViolation(
      `paseo-plugin.json: ${fieldLabel} "${assetPath}" must be a relative forward-slash path inside the plugin directory`,
    );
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
  for (let i = 0; i < media.length; i += 1) {
    const entry = media[i];
    const itemLabel = `${fieldLabel}[${i}]`;
    if (typeof entry !== "string" || entry.trim().length === 0) {
      addViolation(`paseo-plugin.json: ${itemLabel} must be a non-empty string`);
      continue;
    }
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(entry)) {
      let parsedUrl;
      try {
        parsedUrl = new URL(entry);
      } catch {
        addViolation(`paseo-plugin.json: ${itemLabel} "${entry}" is not a valid URL`);
        continue;
      }
      if (parsedUrl.protocol !== "https:") {
        addViolation(`paseo-plugin.json: ${itemLabel} "${entry}" must use HTTPS`);
        continue;
      }
      if (!MEDIA_EXT_RE.test(parsedUrl.pathname)) {
        addViolation(
          `paseo-plugin.json: ${itemLabel} "${entry}" must end with png, jpg, jpeg, webp, gif, mp4, or webm`,
        );
      }
      continue;
    }
    validateRelativeAssetFile(pluginDir, itemLabel, entry, MEDIA_EXT_RE, localAssetPaths, addViolation);
  }
}

function validateFunding(funding, addViolation) {
  if (!Array.isArray(funding)) {
    addViolation('paseo-plugin.json: "funding" must be an array');
    return;
  }
  for (let i = 0; i < funding.length; i += 1) {
    const entry = funding[i];
    const itemLabel = `funding[${i}]`;
    if (!isPlainObject(entry)) {
      addViolation(`paseo-plugin.json: ${itemLabel} must be an object`);
      continue;
    }
    for (const key of Object.keys(entry)) {
      if (!ALLOWED_FUNDING_FIELDS.has(key)) {
        addViolation(`paseo-plugin.json: ${itemLabel}.${key} is not a supported funding field`);
      }
    }
    if (typeof entry.url !== "string" || entry.url.trim().length === 0) {
      addViolation(`paseo-plugin.json: ${itemLabel}.url must be a non-empty HTTPS URL`);
    } else {
      let parsedUrl = null;
      try {
        parsedUrl = new URL(entry.url);
      } catch {
        addViolation(`paseo-plugin.json: ${itemLabel}.url "${entry.url}" is not a valid URL`);
      }
      if (parsedUrl && parsedUrl.protocol !== "https:") {
        addViolation(`paseo-plugin.json: ${itemLabel}.url "${entry.url}" must use HTTPS`);
      }
    }
    if (entry.platform !== undefined && (typeof entry.platform !== "string" || entry.platform.trim().length === 0)) {
      addViolation(`paseo-plugin.json: ${itemLabel}.platform must be a non-empty string`);
    }
    if (entry.label !== undefined && (typeof entry.label !== "string" || entry.label.trim().length === 0)) {
      addViolation(`paseo-plugin.json: ${itemLabel}.label must be a non-empty string`);
    }
  }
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
      addViolation(
        `paseo-plugin.json: translations key "${tag}" must be a canonical language tag other than "en"`,
      );
    }
    if (!isPlainObject(entry)) {
      addViolation(`paseo-plugin.json: translations["${tag}"] must be an object`);
      continue;
    }
    for (const key of Object.keys(entry)) {
      if (!ALLOWED_TRANSLATION_FIELDS.has(key)) {
        addViolation(
          `paseo-plugin.json: translations["${tag}"].${key} is not allowed (only name, description, media)`,
        );
      }
    }
    if (entry.name !== undefined && (typeof entry.name !== "string" || entry.name.trim().length === 0)) {
      addViolation(`paseo-plugin.json: translations["${tag}"].name must be a non-empty string`);
    }
    if (
      entry.description !== undefined &&
      (typeof entry.description !== "string" || entry.description.trim().length === 0)
    ) {
      addViolation(
        `paseo-plugin.json: translations["${tag}"].description must be a non-empty string`,
      );
    }
    if (entry.media !== undefined) {
      validateMediaEntries(
        pluginDir,
        `translations["${tag}"].media`,
        entry.media,
        localAssetPaths,
        addViolation,
      );
      if (Array.isArray(entry.media) && entry.media.length > 0 && defaultMediaCount === 0) {
        addViolation(
          `paseo-plugin.json: translations["${tag}"].media cannot be non-empty when default "media" is empty`,
        );
      }
    }
  }
}

function globToRegExp(pattern) {
  let regex = "^";
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === "*") {
      if (pattern[i + 1] === "*") {
        regex += ".*";
        i += 1;
      } else {
        regex += "[^/]*";
      }
    } else if (ch === "?") {
      regex += "[^/]";
    } else {
      regex += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  regex += "$";
  return new RegExp(regex);
}

function isPathCoveredByFiles(targetPosixPath, filesList) {
  const normalizedTarget = targetPosixPath.replace(/^\.\//, "").replace(/\/+$/, "");
  for (const rawEntry of filesList) {
    if (typeof rawEntry !== "string") continue;
    const entry = rawEntry.trim().replace(/^\.\//, "");
    if (!entry || entry.startsWith("!")) continue;
    const cleanEntry = entry.replace(/\/+$/, "");
    if (cleanEntry === normalizedTarget) return true;
    if (normalizedTarget.startsWith(`${cleanEntry}/`)) return true;
    if (entry.endsWith("/") && cleanEntry.startsWith(`${normalizedTarget}/`)) return false;
    if (cleanEntry.includes("*") || cleanEntry.includes("?")) {
      if (globToRegExp(cleanEntry).test(normalizedTarget)) return true;
    }
  }
  return false;
}

function hasManifestNpmCiBuild(build) {
  if (!Array.isArray(build)) return false;
  for (const cmd of build) {
    if (
      Array.isArray(cmd) &&
      cmd.length === 4 &&
      cmd[0] === "npm" &&
      cmd[1] === "ci" &&
      cmd[2] === "--omit=dev" &&
      cmd[3] === "--ignore-scripts"
    ) {
      return true;
    }
    if (typeof cmd === "string" && /\bnpm\s+ci\s+--omit=dev\s+--ignore-scripts\b/.test(cmd)) {
      return true;
    }
  }
  return false;
}

function checkManifestAndPackage(pluginDir, addViolation) {
  const manifestPath = path.join(pluginDir, "paseo-plugin.json");
  let manifestVersion = null;
  let manifest = null;
  const localAssetPaths = new Set();

  if (!existsSync(manifestPath)) {
    addViolation("paseo-plugin.json: missing required plugin manifest");
  } else {
    try {
      const parsed = JSON.parse(readFileSync(manifestPath, "utf8"));
      if (!isPlainObject(parsed)) {
        addViolation("paseo-plugin.json: root must be a JSON object");
      } else {
        manifest = parsed;
        if (typeof manifest.id !== "string" || manifest.id.trim().length === 0) {
          addViolation('paseo-plugin.json: "id" must be a non-empty string');
        } else if (!PLUGIN_ID_RE.test(manifest.id)) {
          addViolation(`paseo-plugin.json: "id" ("${manifest.id}") must match ${PLUGIN_ID_RE}`);
        }

        if (typeof manifest.name !== "string" || manifest.name.trim().length === 0) {
          addViolation('paseo-plugin.json: "name" must be a non-empty string');
        }

        if (typeof manifest.description !== "string" || manifest.description.trim().length === 0) {
          addViolation('paseo-plugin.json: "description" must be a non-empty string');
        }

        if (manifest.version !== undefined) {
          if (typeof manifest.version !== "string" || manifest.version.trim().length === 0) {
            addViolation('paseo-plugin.json: "version" must be a non-empty string when present');
          } else {
            manifestVersion = manifest.version.trim();
          }
        }

        if (
          !isPlainObject(manifest.requirements) ||
          typeof manifest.requirements.paseo !== "string" ||
          manifest.requirements.paseo.trim().length === 0
        ) {
          addViolation('paseo-plugin.json: "requirements.paseo" must be a non-empty string');
        }

        if (manifest.icon !== undefined) {
          validateRelativeAssetFile(
            pluginDir,
            "icon",
            manifest.icon,
            ICON_EXT_RE,
            localAssetPaths,
            addViolation,
          );
        }

        let defaultMediaCount = 0;
        if (manifest.media !== undefined) {
          validateMediaEntries(pluginDir, "media", manifest.media, localAssetPaths, addViolation);
          if (Array.isArray(manifest.media)) {
            defaultMediaCount = manifest.media.length;
          }
        }

        if (manifest.translations !== undefined) {
          validateTranslations(
            pluginDir,
            manifest.translations,
            defaultMediaCount,
            localAssetPaths,
            addViolation,
          );
        }

        if (manifest.funding !== undefined) {
          validateFunding(manifest.funding, addViolation);
        }
      }
    } catch (error) {
      addViolation(`paseo-plugin.json: invalid JSON (${error.message})`);
    }
  }

  const licensePath = path.join(pluginDir, "LICENSE");
  if (!existsSync(licensePath) || !statSync(licensePath).isFile()) {
    addViolation("LICENSE: missing required license file");
  } else if (readFileSync(licensePath, "utf8").trim().length === 0) {
    addViolation("LICENSE: must not be empty");
  }

  const pkgPath = path.join(pluginDir, "package.json");
  let pkgVersion = null;
  const declaredRuntimeDeps = new Set();

  if (!existsSync(pkgPath)) {
    addViolation("package.json: missing required package manifest");
  } else {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      if (!isPlainObject(pkg)) {
        addViolation("package.json: root must be a JSON object");
      } else {
        if (typeof pkg.version === "string" && pkg.version.trim().length > 0) {
          pkgVersion = pkg.version.trim();
        }
        if (typeof pkg.license !== "string" || pkg.license.trim().length === 0) {
          addViolation('package.json: "license" must be a non-empty string');
        }
        if (isPlainObject(pkg.dependencies)) {
          for (const depName of Object.keys(pkg.dependencies)) {
            declaredRuntimeDeps.add(depName);
          }
        }
        const repoUrl =
          typeof pkg.repository === "string"
            ? pkg.repository.trim()
            : isPlainObject(pkg.repository) && typeof pkg.repository.url === "string"
              ? pkg.repository.url.trim()
              : "";
        if (!repoUrl) {
          addViolation(
            'package.json: must declare "repository.url" for GitHub source ownership',
          );
        }
        if (!Array.isArray(pkg.files)) {
          addViolation('package.json: "files" must be an array listing published plugin files');
        } else {
          const requiredPaths = ["paseo-plugin.json", "LICENSE", "OVERVIEW.md"];
          for (const entryFile of ALLOWED_ROOT_CODE_FILES) {
            if (existsSync(path.join(pluginDir, entryFile))) {
              requiredPaths.push(entryFile);
            }
          }
          for (const dirName of ["client", "server", "shared"]) {
            if (existsSync(path.join(pluginDir, dirName))) {
              requiredPaths.push(dirName);
            }
          }
          for (const assetRel of localAssetPaths) {
            requiredPaths.push(assetRel);
          }
          for (const required of requiredPaths) {
            if (!isPathCoveredByFiles(required, pkg.files)) {
              addViolation(`package.json: "files" does not cover required path "${required}"`);
            }
          }
        }
      }
    } catch (error) {
      addViolation(`package.json: invalid JSON (${error.message})`);
    }
  }

  if (!manifestVersion && !pkgVersion) {
    addViolation('paseo-plugin.json / package.json: missing non-empty "version" field');
  }

  if (declaredRuntimeDeps.size > 0) {
    const hasLock = existsSync(path.join(pluginDir, "package-lock.json"));
    const hasShrinkwrap = existsSync(path.join(pluginDir, "npm-shrinkwrap.json"));
    const hasBuildCi = Boolean(manifest && hasManifestNpmCiBuild(manifest.build));
    if (!hasLock) {
      addViolation(
        "package-lock.json: required when package.json declares runtime dependencies",
      );
    }
    if (!hasShrinkwrap && !hasBuildCi) {
      addViolation(
        'paseo-plugin.json / npm-shrinkwrap.json: runtime dependencies require either "npm-shrinkwrap.json" (npm) or manifest build ["npm", "ci", "--omit=dev", "--ignore-scripts"] (Git)',
      );
    }
  }

  return { declaredRuntimeDeps };
}

function checkOverview(pluginDir, addViolation) {
  const overviewPath = path.join(pluginDir, "OVERVIEW.md");
  if (!existsSync(overviewPath)) {
    addViolation("OVERVIEW.md: missing required plugin overview file");
    return;
  }

  const overviewFiles = ["OVERVIEW.md"];
  for (const entry of readdirSync(pluginDir, { withFileTypes: true })) {
    if (entry.isFile() && /^OVERVIEW\..+\.md$/.test(entry.name)) {
      overviewFiles.push(entry.name);
    }
  }

  for (const filename of overviewFiles.sort()) {
    const content = readFileSync(path.join(pluginDir, filename), "utf8");
    if (content.trim().length === 0) {
      addViolation(`${filename}: must not be empty`);
      continue;
    }

    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      for (const { label, regex } of BANNED_OVERVIEW_PATTERNS) {
        if (regex.test(line)) {
          addViolation(`${filename}:${i + 1}: forbidden install instruction ("${label}")`);
        }
      }
      if (line.includes("\u2014")) {
        addViolation(`${filename}:${i + 1}: em dash is not allowed in listing overview`);
      }
    }
  }
}

function checkRootCodeFiles(pluginDir, addViolation) {
  const entries = readdirSync(pluginDir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!CODE_FILE_EXT_RE.test(entry.name)) continue;
    if (!ALLOWED_ROOT_CODE_FILES.has(entry.name)) {
      addViolation(
        `${entry.name}: stray code file in plugin root (move into client/, server/, or shared/)`,
      );
    }
  }
}

export function auditPlugin(pluginDir) {
  const resolvedDir = path.resolve(pluginDir);
  if (!existsSync(resolvedDir) || !statSync(resolvedDir).isDirectory()) {
    throw new Error(`Plugin directory not found: ${pluginDir}`);
  }

  const ts = loadTypeScript(resolvedDir);
  if (!ts) {
    throw new Error(
      "Could not locate TypeScript compiler package in plugin node_modules. Run npm ci first.",
    );
  }

  const violations = [];
  const addViolation = (message) => violations.push(message);

  checkRootCodeFiles(resolvedDir, addViolation);
  checkManifestAndPackage(resolvedDir, addViolation);
  checkTsconfigs(ts, resolvedDir, addViolation);
  checkOverview(resolvedDir, addViolation);

  if (existsSync(path.join(resolvedDir, "server"))) {
    addViolation("server/: server/ directory is forbidden; keep index.server.ts limited to server.registerSettings()");
  }
  const sharedDir = path.join(resolvedDir, "shared");
  if (existsSync(sharedDir)) {
    for (const name of readdirSync(sharedDir).sort()) {
      if (/^rpc\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/i.test(name)) {
        addViolation(`shared/${name}: custom RPC bridge module is forbidden`);
      }
    }
  }

  const filesToAudit = [];

  for (const rootEntry of ["index.client.ts", "index.client.tsx"]) {
    const fullPath = path.join(resolvedDir, rootEntry);
    if (existsSync(fullPath) && statSync(fullPath).isFile()) {
      filesToAudit.push({ fullPath, role: "client" });
    }
  }

  for (const rootEntry of ["index.server.ts", "index.server.tsx"]) {
    const fullPath = path.join(resolvedDir, rootEntry);
    if (existsSync(fullPath) && statSync(fullPath).isFile()) {
      filesToAudit.push({ fullPath, role: "server" });
    }
  }

  for (const [subdir, role] of [
    ["client", "client"],
    ["server", "server"],
    ["shared", "shared"],
  ]) {
    for (const fullPath of collectFilesRecursive(path.join(resolvedDir, subdir))) {
      filesToAudit.push({ fullPath, role });
    }
  }

  const seenRpcNames = new Map();
  const seenSettingsIds = new Map();

  for (const { fullPath, role } of filesToAudit) {
    const relPath = toPosix(path.relative(resolvedDir, fullPath));
    const rawText = readFileSync(fullPath, "utf8");
    const scriptKind = fullPath.endsWith(".tsx")
      ? ts.ScriptKind.TSX
      : fullPath.endsWith(".jsx")
        ? ts.ScriptKind.JSX
        : TS_FILE_EXT_RE.test(fullPath)
          ? ts.ScriptKind.TS
          : ts.ScriptKind.JS;

    const sourceFile = ts.createSourceFile(
      fullPath,
      rawText,
      ts.ScriptTarget.Latest,
      true,
      scriptKind,
    );

    checkImportBoundaries(ts, resolvedDir, fullPath, relPath, role, sourceFile, addViolation);
    checkNoCustomRpc(ts, relPath, sourceFile, addViolation);

    if (role === "client" || role === "shared") {
      checkCrossPlatformSafety(ts, relPath, sourceFile, rawText, addViolation);
    }

    if (role === "server") {
      checkServerSettingsOnly(ts, relPath, sourceFile, addViolation);
    }

    if (role === "shared") {
      checkSharedIdentifiers(
        ts,
        relPath,
        sourceFile,
        seenRpcNames,
        seenSettingsIds,
        addViolation,
      );
    }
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

function main() {
  const args = process.argv.slice(2);
  if (args.includes("-h") || args.includes("--help")) {
    usage();
    process.exit(0);
  }
  if (args.length > 1) {
    usage();
    process.exit(2);
  }
  const target = args[0] ?? ".";
  const label = path.basename(path.resolve(target));
  try {
    const violations = auditPlugin(target);
    if (violations.length > 0) {
      console.error(
        `FAIL ${label} (${violations.length} violation${violations.length === 1 ? "" : "s"}):`,
      );
      for (const violation of violations) {
        console.error(`  - ${violation}`);
      }
      process.exit(1);
    }
    console.log(`PASS ${label}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }
}

if (isDirectRun()) {
  main();
}
