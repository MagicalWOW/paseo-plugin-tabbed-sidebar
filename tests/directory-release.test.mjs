import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const EXPECTED_PACKAGE = "@presswow/paseo-tabbed-sidebar";
const EXPECTED_PLUGIN_ID = "tabbed-sidebar";
const EXPECTED_PLUGIN_NAME = "Tabbed Sidebar";
const EXPECTED_REPO = "PressWOW/paseo-plugin-tabbed-sidebar";
const [EXPECTED_ORG, EXPECTED_SLUG] = EXPECTED_REPO.toLowerCase().split("/");
const LEGACY_ORG = "magical" + "wow";
const LEGACY_ORG_RE = new RegExp(LEGACY_ORG, "i");
const LEGACY_PLUGIN_ID = "tabbed" + "-workspaces";
const LEGACY_NAME_RE = new RegExp(
  `(?:${"tabbed" + "[-_ ]?workspaces"}|${"tab" + "-workspaces"}|${"标签页" + "工作区"})`,
  "i",
);
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const FORBIDDEN_PNG_CHUNKS = new Set(["eXIf", "tEXt", "iTXt", "zTXt", "tIME"]);
const PERSONAL_PATH_RE = /(?:\/home\/|\/Users\/|C:\\Users\\)/;
const PRIVATE_LEAK_RE = /(?:^|[^A-Za-z0-9_])(?:\.paseo|internal-docs)(?:\/|\b)/;
const MAINTAINER_DOC_PATTERNS = [
  /\bbin\/release\b/i,
  /\bbin\/deploy\b/i,
  /\bbin\/merge\b/i,
  /submit-plugin\.yml/i,
  /\bnpm-release\b/i,
  /\btrusted\s+publisher\b/i,
];
const STABLE_SEMVER_RE = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const OVERVIEW_TR_RE = /^OVERVIEW\.[A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*\.md$/;

const readJson = (rel) => JSON.parse(readFileSync(path.join(REPO_ROOT, rel), "utf8"));

function readPngDimensions(rel) {
  const buf = readFileSync(path.join(REPO_ROOT, rel));
  assert.ok(buf.length >= 24 && buf.subarray(0, 8).equals(PNG_SIG), `${rel} must be a valid PNG`);
  let sawIend = false;
  for (let off = 8; off + 12 <= buf.length;) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString("ascii");
    const next = off + 12 + len;
    assert.ok(next <= buf.length, `${rel} has truncated PNG chunk "${type}"`);
    assert.equal(FORBIDDEN_PNG_CHUNKS.has(type), false, `${rel} must not contain PNG metadata chunk "${type}"`);
    off = next;
    if (type === "IEND") { sawIend = true; break; }
  }
  assert.ok(sawIend, `${rel} is missing PNG IEND chunk`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function assertCleanMp4Metadata(buf, rel) {
  for (let off = 0; off + 8 <= buf.length;) {
    let size = buf.readUInt32BE(off);
    let hdr = 8;
    if (size === 1 && off + 16 <= buf.length) { size = Number(buf.readBigUInt64BE(off + 8)); hdr = 16; }
    else if (size === 0) size = buf.length - off;
    if (size < hdr || off + size > buf.length) break;
    const type = buf.subarray(off + 4, off + 8).toString("ascii");
    if (type !== "mdat") {
      const meta = buf.subarray(off + hdr, off + size).toString("utf8");
      assert.doesNotMatch(meta, PERSONAL_PATH_RE, `${rel} box "${type}" leaks personal path`);
      assert.doesNotMatch(meta, PRIVATE_LEAK_RE, `${rel} box "${type}" leaks private path`);
      assert.doesNotMatch(meta, LEGACY_ORG_RE, `${rel} box "${type}" references legacy org`);
      assert.doesNotMatch(meta, LEGACY_NAME_RE, `${rel} box "${type}" references legacy plugin name`);
    }
    off += size;
  }
}

function readMp4DurationSeconds(buf) {
  const findBox = (start, end, target) => {
    for (let off = start; off + 8 <= end;) {
      let size = buf.readUInt32BE(off);
      let hdr = 8;
      if (size === 1 && off + 16 <= end) { size = Number(buf.readBigUInt64BE(off + 8)); hdr = 16; }
      else if (size === 0) size = end - off;
      if (size < hdr || off + size > end) break;
      if (buf.subarray(off + 4, off + 8).toString("ascii") === target) return { start: off + hdr, end: off + size };
      off += size;
    }
    return null;
  };
  const moov = findBox(0, buf.length, "moov");
  const mvhd = moov && findBox(moov.start, moov.end, "mvhd");
  if (!mvhd || mvhd.start + 20 > mvhd.end) return null;
  const v = buf[mvhd.start];
  if (v === 0) return buf.readUInt32BE(mvhd.start + 12) > 0 ? buf.readUInt32BE(mvhd.start + 16) / buf.readUInt32BE(mvhd.start + 12) : null;
  if (v === 1 && mvhd.start + 32 <= mvhd.end) return buf.readUInt32BE(mvhd.start + 20) > 0 ? Number(buf.readBigUInt64BE(mvhd.start + 24)) / buf.readUInt32BE(mvhd.start + 20) : null;
  return null;
}

function stripComment(line) {
  let q = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (q) { if (ch === "\\" && q === '"') i += 1; else if (ch === q) q = null; }
    else if (ch === "'" || ch === '"') q = ch;
    else if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i).trimEnd();
  }
  return line.trimEnd();
}

const stripComments = (text) => text.split(/\r?\n/).map(stripComment).join("\n");

function parseYamlScalar(raw) {
  const s = raw.trim();
  if (s === "true" || s === "false") return s === "true";
  if (s === "null" || s === "~") return null;
  if (s === "{}") return {};
  if (s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
  if (s.startsWith('"') && s.endsWith('"')) return JSON.parse(s);
  if (s.startsWith("[") && s.endsWith("]")) return s.slice(1, -1).trim() ? s.slice(1, -1).split(",").map(parseYamlScalar) : [];
  return s;
}

function parseWorkflowYaml(text) {
  const lines = text.split(/\r?\n/).map((raw) => ({ raw, indent: raw.search(/\S|$/), content: stripComment(raw).trim() }));
  const skip = (i) => { while (i < lines.length && !lines[i].content) i += 1; return i; };
  const splitKv = (s) => { const idx = s.indexOf(":"); return idx < 0 ? null : [s.slice(0, idx).trim(), s.slice(idx + 1).trim()]; };

  const readVal = (rest, i, parentIndent, minChild) => {
    if (/^[|>][+-]?$/.test(rest)) {
      const body = [];
      let blockIndent = null;
      for (; i < lines.length && (!lines[i].raw.trim() || lines[i].indent > parentIndent); i += 1) {
        if (!lines[i].raw.trim()) { body.push(""); continue; }
        blockIndent ??= lines[i].indent;
        body.push(lines[i].raw.slice(blockIndent));
      }
      return [`${body.join("\n").replace(/\n+$/, "")}\n`, i];
    }
    return rest === "" ? parseNode(i, minChild) : [parseYamlScalar(rest), i];
  };

  const parseMap = (i, base, obj = {}) => {
    for (; (i = skip(i)) < lines.length && lines[i].indent === base;) {
      const kv = splitKv(lines[i].content);
      if (!kv) break;
      [obj[kv[0]], i] = readVal(kv[1], i + 1, base, base + 1);
    }
    return [obj, i];
  };

  const parseNode = (i, minIndent) => {
    i = skip(i);
    if (i >= lines.length || lines[i].indent < minIndent) return [null, i];
    const base = lines[i].indent;
    if (lines[i].content !== "-" && !lines[i].content.startsWith("- ")) return parseMap(i, base);
    const arr = [];
    for (; (i = skip(i)) < lines.length && lines[i].indent === base && (lines[i].content === "-" || lines[i].content.startsWith("- "));) {
      const item = lines[i].content.slice(1).trim();
      const kv = item ? splitKv(item) : null;
      let val;
      if (!item) [val, i] = parseNode(i + 1, base + 1);
      else if (kv) {
        const obj = {};
        [obj[kv[0]], i] = readVal(kv[1], i + 1, base, base + 3);
        const next = skip(i);
        const mapIndent = next < lines.length && lines[next].indent >= base + 2 ? lines[next].indent : base + 2;
        [val, i] = parseMap(i, mapIndent, obj);
      } else { val = parseYamlScalar(item); i += 1; }
      arr.push(val);
    }
    return [arr, i];
  };
  return parseNode(0, 0)[0];
}

async function runBash(script, cwd, env) {
  try {
    const { stdout, stderr } = await execFileAsync("bash", ["-euo", "pipefail", "-c", script], { cwd, env, encoding: "utf8" });
    return { status: 0, stdout, stderr };
  } catch (err) {
    return { status: typeof err.code === "number" ? err.code : 1, stdout: err.stdout ?? "", stderr: err.stderr ?? "" };
  }
}

const MD_TARGET = String.raw`\(\s*<?([^>\s)]+)>?(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)`;
const MD_IMG_RE = new RegExp(`!\\[[^\\]]*\\]${MD_TARGET}`, "g");
const MD_LINK_RE = new RegExp(`\\[[^\\]]*\\]${MD_TARGET}`, "g");

function extractReadmeTargets(md) {
  const text = md.replace(/^([`~]{3,})[^\r\n]*\r?\n[\s\S]*?^\1[ \t]*\r?$/gm, "").replace(/`[^`\r\n]+`/g, "");
  const out = [];
  const imgRefs = new Set([...text.matchAll(/!\[([^\]]+)\](?:\[([^\]]*)\])?(?!\()/g)].map(([, a, r]) => (r?.trim() || a.trim()).toLowerCase()));
  const noImgs = text.replace(MD_IMG_RE, (_, t) => (out.push(["image", t]), "IMG"));
  for (const [, t] of noImgs.matchAll(MD_LINK_RE)) out.push(["link", t]);
  for (const [, ref, t] of text.matchAll(/^[ \t]*\[([^\]]+)\]:[ \t]*<?([^>\s]+)>?/gm)) {
    out.push([imgRefs.has(ref.trim().toLowerCase()) ? "image" : "link", t]);
  }
  for (const [, tag, attrs] of text.matchAll(/<(a|img|video|source)\b([^>]*)>/gi)) {
    const isA = tag.toLowerCase() === "a";
    for (const [, dq, sq] of attrs.matchAll(isA ? /\bhref=(?:"([^"]+)"|'([^']+)')/gi : /\b(?:src|poster)=(?:"([^"]+)"|'([^']+)')/gi)) {
      out.push([isA ? "link" : "image", dq ?? sq]);
    }
  }
  return out;
}

function assertNpmSafeReadmeTarget(kind, target) {
  if (kind === "link" && /^(?:#|mailto:)/i.test(target)) return;
  const url = URL.parse(target);
  assert.equal(url?.protocol, "https:", `README ${kind} "${target}" must be an absolute https:// URL`);
  const isRaw = url.hostname === "raw.githubusercontent.com";
  if (!isRaw && url.hostname !== "github.com") return;
  const parts = url.pathname.split("/").filter(Boolean);
  if (!isRaw && kind === "image") {
    assert.ok(parts[2] === "raw" || (parts[2] === "blob" && /^(?:true|1)$/.test(url.searchParams.get("raw") ?? "")), `README image "${target}" on github.com must use /raw/ or /blob/...?raw=true`);
  }
  if (parts[0]?.toLowerCase() !== EXPECTED_ORG && parts[1]?.toLowerCase() !== EXPECTED_SLUG) return;
  assert.equal(`${parts[0]}/${parts[1]}`, EXPECTED_REPO, `README ${kind} "${target}" must point to ${EXPECTED_REPO}`);
  const fileParts = isRaw ? parts.slice(2) : parts[2] === "blob" || parts[2] === "raw" ? parts.slice(3) : null;
  if (!fileParts) return;
  const [ref, ...relParts] = fileParts[0] === "refs" && (fileParts[1] === "heads" || fileParts[1] === "tags") ? fileParts.slice(2) : fileParts;
  assert.equal(ref, "main", `README ${kind} "${target}" must reference branch "main", got "${ref ?? ""}"`);
  const rel = decodeURIComponent(relParts.join("/"));
  const full = path.resolve(REPO_ROOT, rel);
  assert.ok(rel && full.startsWith(`${REPO_ROOT}${path.sep}`) && existsSync(full) && statSync(full).isFile(), `README ${kind} "${target}" references missing repo file "${rel}"`);
}

describe("Paseo directory and public npm release contracts", { concurrency: true }, () => {
  const manifest = readJson("paseo-plugin.json");
  const pkg = readJson("package.json");
  const rawWorkflow = readFileSync(path.join(REPO_ROOT, ".github/workflows/release.yml"), "utf8");
  const workflow = parseWorkflowYaml(rawWorkflow);

  test("declares public scoped npm package identity, lockfile sync, matching one-sentence description, zero runtime dependencies, and zero funding links", () => {
    const lock = readJson("package-lock.json");

    assert.equal(manifest.id, EXPECTED_PLUGIN_ID);
    assert.equal(manifest.name, EXPECTED_PLUGIN_NAME);
    assert.equal(pkg.name, EXPECTED_PACKAGE);
    assert.notEqual(pkg.private, true);
    assert.equal(pkg.publishConfig?.access, "public");
    assert.match(pkg.version, STABLE_SEMVER_RE);
    assert.equal(pkg.license, "MIT");
    assert.equal(pkg.homepage, `https://github.com/${EXPECTED_REPO}#readme`);
    assert.equal(pkg.bugs?.url, `https://github.com/${EXPECTED_REPO}/issues`);
    assert.equal(pkg.repository?.type, "git");
    assert.equal(pkg.repository?.url, `git+https://github.com/${EXPECTED_REPO}.git`);
    assert.deepEqual([lock.name, lock.version, lock.packages?.[""]?.name, lock.packages?.[""]?.version], [pkg.name, pkg.version, pkg.name, pkg.version]);

    const desc = manifest.description?.trim() ?? "";
    assert.ok(desc.length > 0 && manifest.description === pkg.description && !desc.includes("\u2014"));
    assert.equal(desc.split(/[.!?](?:\s+|$)/).filter(Boolean).length, 1);

    for (const field of ["dependencies", "optionalDependencies", "bundledDependencies", "bundleDependencies"]) {
      const v = pkg[field];
      assert.equal(Array.isArray(v) ? v.length : v && typeof v === "object" ? Object.keys(v).length : 0, 0, `expected zero ${field}`);
    }
    assert.equal("funding" in manifest || "funding" in pkg || existsSync(path.join(REPO_ROOT, ".github/FUNDING.yml")), false);
  });

  test("packs only allowlisted runtime, listing, and declared media files in npm pack dry-run", async () => {
    const allowedRoot = new Set(["package.json", "README.md", "paseo-plugin.json", "LICENSE", "OVERVIEW.md", "index.client.tsx", "index.server.ts"]);
    const allowedDirs = ["client/", "shared/", "assets/"];
    const forbiddenPrefixes = ["bin/", ".githooks/", ".github/", "tests/", "server/", "docs/"];
    const forbiddenExact = new Set(["AGENTS.md", "CLAUDE.md", "paseo.json", "shared/rpc.ts"]);
    const isForbidden = (p) =>
      forbiddenExact.has(p) ||
      /^shared\/rpc\.(?:[cm]?ts|tsx|[cm]?js|jsx|\*)$/i.test(p) ||
      forbiddenPrefixes.some((pre) => p === pre.slice(0, -1) || p.startsWith(pre));
    const isSafe = (p) =>
      Boolean(p) && !p.startsWith("/") && !p.includes("\\") && !p.split("/").some((s) => s === "." || s === "..") &&
      (allowedRoot.has(p) || OVERVIEW_TR_RE.test(p) || allowedDirs.some((pre) => p.startsWith(pre)));

    assert.ok(Array.isArray(pkg.files) && pkg.files.length > 0);
    for (const raw of pkg.files) {
      assert.equal(typeof raw, "string");
      const entry = raw.trim().replace(/^\.\//, "");
      assert.ok(entry && !isForbidden(entry) && (entry === "OVERVIEW.*.md" || allowedDirs.includes(`${entry}/`) || isSafe(entry)), `unexpected files entry: ${raw}`);
    }

    const { stdout } = await execFileAsync("npm", ["pack", "--dry-run", "--ignore-scripts", "--json"], {
      cwd: REPO_ROOT,
      env: { ...process.env, npm_config_offline: "true", npm_config_update_notifier: "false", npm_config_fund: "false", npm_config_audit: "false" },
      encoding: "utf8",
    });
    const parsed = JSON.parse(stdout);
    const entry = Array.isArray(parsed) ? parsed[0] : Array.isArray(parsed?.files) ? parsed : Object.values(parsed ?? {})[0];
    const packedPaths = (entry?.files ?? []).map((f) => f.path);
    assert.ok(packedPaths.length > 0, "npm pack returned no files");
    const overviews = readdirSync(REPO_ROOT).filter((n) => n === "OVERVIEW.md" || OVERVIEW_TR_RE.test(n));
    const declaredAssets = new Set([manifest.icon, ...(manifest.media ?? [])].filter(Boolean));
    for (const req of ["package.json", "README.md", "paseo-plugin.json", "LICENSE", "index.client.tsx", "index.server.ts", ...overviews, ...declaredAssets]) {
      assert.ok(packedPaths.includes(req), `missing required packaged file "${req}"`);
    }
    assert.ok(packedPaths.some((p) => p.startsWith("client/")) && packedPaths.some((p) => p.startsWith("shared/")));
    for (const packed of packedPaths) {
      assert.ok(!isForbidden(packed), `forbidden file in tarball: "${packed}"`);
      assert.ok(allowedRoot.has(packed) || OVERVIEW_TR_RE.test(packed) || packed.startsWith("client/") || packed.startsWith("shared/") || declaredAssets.has(packed), `unexpected tarball file: "${packed}"`);
    }
  });

  test("ships valid PNG icon, PNG hero thumbnail at media[0], and valid media files on disk", () => {
    assert.ok(typeof manifest.icon === "string" && manifest.icon.endsWith(".png"));
    assert.deepEqual(readPngDimensions(manifest.icon), { width: 512, height: 512 });
    assert.ok(Array.isArray(manifest.media) && manifest.media.length >= 1 && manifest.media[0].endsWith(".png"));

    for (const rel of manifest.media) {
      const full = path.join(REPO_ROOT, rel);
      assert.ok(existsSync(full) && statSync(full).isFile(), `missing media file ${rel}`);
      if (rel.endsWith(".png")) {
        const { width, height } = readPngDimensions(rel);
        assert.ok(width > 0 && height > 0);
      } else if (rel.endsWith(".mp4")) {
        const buf = readFileSync(full);
        assert.equal(buf.subarray(4, 8).toString("ascii"), "ftyp");
        assert.ok((readMp4DurationSeconds(buf) ?? 0) > 0);
        assertCleanMp4Metadata(buf, rel);
      }
    }
  });

  test("ships clean OVERVIEW files, npm-safe README links and images, zero legacy name or org references, and zero private-path leaks across tracked files", async () => {
    const zh = manifest.translations?.["zh-CN"];
    assert.ok(zh?.name?.trim() && zh?.description?.trim() && !zh.description.includes("\u2014"));

    const overviews = readdirSync(REPO_ROOT).filter((n) => n === "OVERVIEW.md" || OVERVIEW_TR_RE.test(n));
    assert.ok(overviews.includes("OVERVIEW.md"));
    for (const file of overviews) {
      const text = readFileSync(path.join(REPO_ROOT, file), "utf8");
      assert.ok(text.trim().length > 0);
      assert.doesNotMatch(text, /img\.shields\.io|shields\.io\/badge/i);
      assert.doesNotMatch(text, /^##\s+(?:changelog|contributing|license)\b/im);
      assert.doesNotMatch(text, /\b(?:paseo\s+plugin\s+add|npm\s+install|npm\s+i(?:\s|$))/i);
    }

    const readme = readFileSync(path.join(REPO_ROOT, "README.md"), "utf8");
    assert.ok(readme.includes(`npm:${pkg.name}`), `README.md must show npm:${pkg.name}`);
    assert.ok(readme.includes(`git:${EXPECTED_REPO}`), `README.md must show git:${EXPECTED_REPO}`);
    const targets = extractReadmeTargets(readme);
    assert.ok(targets.some(([k]) => k === "image") && targets.some(([k]) => k === "link"), "README.md should include at least one image and link");
    for (const [kind, target] of targets) assertNpmSafeReadmeTarget(kind, target);

    const { stdout } = await execFileAsync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: REPO_ROOT, encoding: "utf8" });
    for (const rel of stdout.split("\0").filter((r) => r && !r.startsWith("assets/"))) {
      const text = readFileSync(path.join(REPO_ROOT, rel), "utf8");
      assert.doesNotMatch(text, LEGACY_ORG_RE, `${rel} still references legacy org`);
      assert.doesNotMatch(text, LEGACY_NAME_RE, `${rel} still references legacy plugin name`);
      if (rel !== ".gitignore" && rel !== "package-lock.json" && !rel.startsWith("tests/")) {
        assert.doesNotMatch(text, PERSONAL_PATH_RE, `${rel} leaks personal path`);
        assert.doesNotMatch(text, PRIVATE_LEAK_RE, `${rel} leaks private path`);
      }
    }
  });

  test("excludes maintainer release, deploy, merge, and directory submission instructions from public docs and AGENTS.md", () => {
    const overviews = readdirSync(REPO_ROOT).filter((n) => n === "OVERVIEW.md" || OVERVIEW_TR_RE.test(n));
    assert.ok(overviews.includes("OVERVIEW.md"));
    const publicDocs = ["README.md", "AGENTS.md", ...overviews];
    for (const rel of publicDocs) {
      const text = readFileSync(path.join(REPO_ROOT, rel), "utf8");
      for (const pattern of MAINTAINER_DOC_PATTERNS) {
        assert.doesNotMatch(text, pattern, `${rel} must not contain maintainer release/submission reference matching ${pattern}`);
      }
    }
  });

  test("configures a tag-triggered OIDC npm publish workflow with minimal job-scoped permissions, prerelease rejection, and verified package identity", async (t) => {
    assert.deepEqual(readdirSync(path.join(REPO_ROOT, ".github/workflows")).sort(), ["release.yml"]);
    assert.deepEqual(workflow.on, { push: { tags: ["v[0-9]+.[0-9]+.[0-9]+"] } });
    assert.deepEqual(workflow.permissions, {});
    assert.doesNotMatch(stripComments(rawWorkflow), /\bNPM_TOKEN\b|\bNODE_AUTH_TOKEN\b|\bsecrets\s*[.\[]/);
    assert.deepEqual(Object.keys(workflow.jobs ?? {}).sort(), ["publish", "release"]);

    for (const [name, job] of Object.entries(workflow.jobs)) {
      for (const s of job.steps ?? []) {
        if (typeof s.uses !== "string") continue;
        assert.match(s.uses, /^[^@]+@[0-9a-f]{40}$/, `${name} action must be SHA-pinned`);
        if (s.uses.startsWith("actions/checkout@")) assert.equal(s.with?.["persist-credentials"], false);
      }
    }

    const pub = workflow.jobs.publish;
    assert.deepEqual(pub.permissions, { contents: "read", "id-token": "write" });
    assert.equal(typeof pub.environment === "string" ? pub.environment : pub.environment?.name, "npm-release");
    const guard = String(pub.if ?? "");
    assert.equal(guard.includes("||"), false);
    const clauses = guard.split("&&").map((c) => c.trim());
    assert.ok(clauses.includes(`github.repository == '${EXPECTED_REPO}'`) || clauses.includes(`github.repository == "${EXPECTED_REPO}"`));
    assert.ok(clauses.includes("!github.event.deleted"));

    const checkoutIdx = pub.steps.findIndex((s) => s.uses?.startsWith("actions/checkout@"));
    const nodeIdx = pub.steps.findIndex((s) => s.uses?.startsWith("actions/setup-node@"));
    assert.ok(checkoutIdx >= 0 && nodeIdx >= 0);
    const setupNode = pub.steps[nodeIdx];
    assert.equal(setupNode.with?.["registry-url"], "https://registry.npmjs.org");
    assert.equal(setupNode.with?.["package-manager-cache"], false);
    assert.ok(Number.parseInt(String(setupNode.with?.["node-version"] ?? ""), 10) >= 24);

    const publishIndices = pub.steps.map((s, i) => (typeof s.run === "string" && /\bnpm\s+publish\b/.test(stripComments(s.run)) ? i : -1)).filter((i) => i >= 0);
    assert.deepEqual(publishIndices.length, 1);
    const publishIdx = publishIndices[0];
    const publishCmd = stripComments(pub.steps[publishIdx].run);
    for (const flag of [/--access(?:=|\s+)public\b/, /--provenance\b/, /--ignore-scripts\b/]) assert.match(publishCmd, flag);

    const verifyIdx = pub.steps.findIndex((s) => typeof s.run === "string" && s.run.includes("GITHUB_REF"));
    assert.ok(verifyIdx > checkoutIdx && verifyIdx > nodeIdx && verifyIdx < publishIdx);
    const verifyStep = pub.steps[verifyIdx];
    assert.notEqual(verifyStep["continue-on-error"], true);

    const tmp = mkdtempSync(path.join(os.tmpdir(), "paseo-wf-verify-"));
    t.after(() => rmSync(tmp, { recursive: true, force: true }));
    const fx = (name, data) => {
      const dir = path.join(tmp, name);
      mkdirSync(dir);
      writeFileSync(path.join(dir, "package.json"), JSON.stringify(data));
      return dir;
    };
    const cases = [
      [REPO_ROOT, `refs/tags/v${pkg.version}`, true, "valid tag"],
      [REPO_ROOT, "refs/tags/v999.0.0", false, "mismatched tag"],
      [REPO_ROOT, "refs/heads/main", false, "non-tag ref"],
      [fx("legacy-org", { name: `@${LEGACY_ORG}/paseo-tabbed-sidebar`, version: pkg.version }), `refs/tags/v${pkg.version}`, false, "legacy org package name"],
      [fx("legacy-pkg", { name: `@presswow/paseo-${LEGACY_PLUGIN_ID}`, version: pkg.version }), `refs/tags/v${pkg.version}`, false, "legacy plugin package name"],
      [fx("prerelease", { name: pkg.name, version: "1.0.0-alpha.1" }), "refs/tags/v1.0.0-alpha.1", false, "prerelease"],
      [fx("build-meta", { name: pkg.name, version: "1.0.0+build.1" }), "refs/tags/v1.0.0+build.1", false, "build metadata"],
      [fx("leading-zero", { name: pkg.name, version: "01.0.0" }), "refs/tags/v01.0.0", false, "leading zero"],
      [fx("missing-version", { name: pkg.name }), "refs/tags/vundefined", false, "missing version"],
    ];
    await Promise.all(cases.map(async ([cwd, ref, ok, label]) => {
      const res = await runBash(verifyStep.run, cwd, { ...process.env, GITHUB_REF: ref });
      assert.equal(res.status === 0, ok, `verify failed for ${label}: ${res.stderr}`);
    }));
  });

  test("creates the GitHub Release idempotently with readable summary notes and versioned npm link in a separate least-privilege job after npm publish", async (t) => {
    const rel = workflow.jobs.release;
    assert.deepEqual(Array.isArray(rel.needs) ? rel.needs : [rel.needs], ["publish"]);
    assert.ok(rel.if === undefined || /^(?:\$\{\{\s*)?success\(\)(?:\s*\}\})?$/.test(String(rel.if).trim()));
    assert.deepEqual(rel.permissions, { contents: "write" });
    assert.equal(rel.environment, undefined);
    assert.ok(rel.steps.every((s) => typeof s.run !== "string" || !/\bnpm\s+publish\b/.test(s.run)));

    const step = rel.steps.find((s) => typeof s.run === "string" && /\bgh\s+release\b/.test(s.run));
    const stepEnv = { ...(rel.env ?? {}), ...(step?.env ?? {}) };
    assert.ok(step && (stepEnv.GH_TOKEN === "${{ github.token }}" || stepEnv.GITHUB_TOKEN === "${{ github.token }}"));

    const sandbox = mkdtempSync(path.join(os.tmpdir(), "paseo-wf-release-"));
    t.after(() => rmSync(sandbox, { recursive: true, force: true }));
    const fakeGh = path.join(sandbox, "gh");
    writeFileSync(
      fakeGh,
      `#!/usr/bin/env bash
set -euo pipefail
[[ -n "\${GH_TOKEN:-}" ]] || exit 1
{ printf '%s\\0' "$@"; printf '\\036'; } >> "$TEST_GH_LOG"
case "$1 $2" in
  "release view") [[ "\${TEST_RELEASE_EXISTS:-0}" == 1 ]] ;;
  "release create") [[ "\${TEST_CREATE_FAIL:-0}" != 1 ]] ;;
  *) exit 1 ;;
esac
`,
    );
    chmodSync(fakeGh, 0o755);

    const runCase = async (name, extra) => {
      const log = path.join(sandbox, `${name}.bin`);
      const res = await runBash(step.run, sandbox, {
        ...process.env, PATH: `${sandbox}:${process.env.PATH}`, GH_TOKEN: "test-token",
        GITHUB_REF_NAME: "v1.2.3", GITHUB_REPOSITORY: EXPECTED_REPO, TEST_GH_LOG: log, ...extra,
      });
      const calls = existsSync(log) ? readFileSync(log, "utf8").split("\x1e").filter(Boolean).map((r) => r.split("\0").slice(0, -1)) : [];
      return { ...res, calls };
    };
    const flag = (argv, name) => {
      const i = argv.indexOf(name);
      return i >= 0 ? argv[i + 1] : argv.find((a) => a.startsWith(`${name}=`))?.slice(name.length + 1);
    };

    const [createdPatch, createdFuture, existing, failed] = await Promise.all([
      runCase("missing-101", { GITHUB_REF_NAME: "v1.0.1", TEST_RELEASE_EXISTS: "0" }),
      runCase("missing-123", { GITHUB_REF_NAME: "v1.2.3", TEST_RELEASE_EXISTS: "0" }),
      runCase("exists", { TEST_RELEASE_EXISTS: "1" }),
      runCase("fail", { TEST_RELEASE_EXISTS: "0", TEST_CREATE_FAIL: "1" }),
    ]);

    const templates = [[createdPatch, "1.0.1"], [createdFuture, "1.2.3"]].map(([res, version]) => {
      assert.equal(res.status, 0, res.stderr);
      assert.equal(res.calls.length, 2);
      const [view, create] = res.calls;
      assert.deepEqual(view.slice(0, 3), ["release", "view", `v${version}`]);
      assert.deepEqual(create.slice(0, 3), ["release", "create", `v${version}`]);
      assert.deepEqual([flag(view, "--repo"), flag(create, "--repo")], [EXPECTED_REPO, EXPECTED_REPO]);
      assert.ok(create.includes("--verify-tag") && create.includes("--generate-notes"));
      assert.ok(!create.includes("--draft") && !create.includes("--prerelease"));
      const notes = flag(create, "--notes");
      assert.equal(typeof notes, "string", "release create must provide custom release notes via --notes");
      assert.ok(notes.includes(`https://www.npmjs.com/package/${EXPECTED_PACKAGE}/v/${version}`));
      assert.ok(notes.replace(/\[[^\]]*\]\([^)]+\)|https?:\/\/\S+/g, "").trim().length >= 20, "release notes must include readable summary prose");
      assert.doesNotMatch(notes, LEGACY_ORG_RE);
      assert.doesNotMatch(notes, LEGACY_NAME_RE);
      return notes.replaceAll(version, "<VERSION>");
    });
    assert.equal(templates[0], templates[1], "release notes should be version-templated without a 1.0.1 special case");

    assert.equal(existing.status, 0, existing.stderr);
    assert.equal(existing.calls.length, 1);
    assert.deepEqual(existing.calls[0].slice(0, 3), ["release", "view", "v1.2.3"]);

    assert.notEqual(failed.status, 0);
    assert.equal(failed.calls.length, 2);
  });
});
