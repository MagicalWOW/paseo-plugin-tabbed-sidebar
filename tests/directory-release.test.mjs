import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PERSONAL_PATH_RE = /(?:\/home\/|\/Users\/|C:\\Users\\)/;
const PRIVATE_WORKFLOW_LEAK_RE = /(?:^|[^A-Za-z0-9_])(?:\.paseo|internal-docs)(?:\/|\b)/;
const STABLE_SEMVER_RE = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const OVERVIEW_TRANSLATION_RE = /^OVERVIEW\.[A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*\.md$/;

const readJson = (relPath) => JSON.parse(readFileSync(path.join(REPO_ROOT, relPath), "utf8"));

function readPngDimensions(relPath) {
  const buf = readFileSync(path.join(REPO_ROOT, relPath));
  assert.ok(buf.length >= 24 && buf.subarray(0, 8).equals(PNG_SIGNATURE), `${relPath} must be a valid PNG`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/** Parses MP4 duration in seconds from moov/mvhd. */
function readMp4DurationSeconds(buf) {
  const findBox = (start, end, target) => {
    for (let off = start; off + 8 <= end;) {
      let size = buf.readUInt32BE(off);
      const type = buf.subarray(off + 4, off + 8).toString("ascii");
      let hdr = 8;
      if (size === 1 && off + 16 <= end) {
        size = Number(buf.readBigUInt64BE(off + 8));
        hdr = 16;
      } else if (size === 0) size = end - off;
      if (size < hdr || off + size > end) break;
      if (type === target) return { start: off + hdr, end: off + size };
      off += size;
    }
    return null;
  };
  const moov = findBox(0, buf.length, "moov");
  const mvhd = moov && findBox(moov.start, moov.end, "mvhd");
  if (!mvhd || mvhd.start + 20 > mvhd.end) return null;
  const v = buf[mvhd.start];
  const timescale = v === 0 ? buf.readUInt32BE(mvhd.start + 12) : v === 1 && mvhd.start + 32 <= mvhd.end ? buf.readUInt32BE(mvhd.start + 20) : 0;
  const duration = v === 0 ? buf.readUInt32BE(mvhd.start + 16) : v === 1 && mvhd.start + 32 <= mvhd.end ? Number(buf.readBigUInt64BE(mvhd.start + 24)) : 0;
  return timescale > 0 ? duration / timescale : null;
}

function stripYamlComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote) {
      if (ch === "\\" && quote === '"') i += 1;
      else if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') quote = ch;
    else if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i).trimEnd();
  }
  return line.trimEnd();
}

function parseYamlScalar(raw) {
  const s = raw.trim();
  if (s === "true") return true;
  if (s === "false") return false;
  if (s === "null" || s === "~") return null;
  if (s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
  if (s.startsWith('"') && s.endsWith('"')) return JSON.parse(s);
  if (s.startsWith("[") && s.endsWith("]")) {
    const inner = s.slice(1, -1).trim();
    return inner ? inner.split(",").map(parseYamlScalar) : [];
  }
  return s;
}

/** Minimal indentation-based YAML parser for GitHub Actions workflow files. */
function parseWorkflowYaml(text) {
  const lines = text.split(/\r?\n/).map((raw) => ({
    raw,
    indent: raw.match(/^ */)[0].length,
    content: stripYamlComment(raw).trim(),
  }));
  const splitKv = (s) => {
    const idx = s.indexOf(":");
    return idx === -1 ? null : { key: s.slice(0, idx).trim(), rest: s.slice(idx + 1).trim() };
  };
  const readValue = (rest, nextIdx, parentIndent, childMinIndent) => {
    if (rest === "|" || rest === "|-" || rest === ">") {
      const body = [];
      let blockIndent = null;
      let i = nextIdx;
      for (; i < lines.length; i += 1) {
        if (lines[i].raw.trim() === "") { body.push(""); continue; }
        if (lines[i].indent <= parentIndent) break;
        blockIndent ??= lines[i].indent;
        body.push(lines[i].raw.slice(Math.min(blockIndent, lines[i].raw.length)));
      }
      return { value: `${body.join("\n").replace(/\n+$/, "")}\n`, nextIndex: i };
    }
    return rest === "" ? parseNode(nextIdx, childMinIndent) : { value: parseYamlScalar(rest), nextIndex: nextIdx };
  };

  function parseNode(start, minIndent) {
    let i = start;
    while (i < lines.length && !lines[i].content) i += 1;
    if (i >= lines.length || lines[i].indent < minIndent) return { value: null, nextIndex: i };
    const base = lines[i].indent;

    if (lines[i].content === "-" || lines[i].content.startsWith("- ")) {
      const arr = [];
      while (i < lines.length) {
        if (!lines[i].content) { i += 1; continue; }
        if (lines[i].indent !== base || !(lines[i].content === "-" || lines[i].content.startsWith("- "))) break;
        const item = lines[i].content.slice(1).trim();
        const kv = item ? splitKv(item) : null;
        if (!item) {
          const child = parseNode(i + 1, base + 1);
          arr.push(child.value);
          i = child.nextIndex;
        } else if (kv) {
          const obj = {};
          const first = readValue(kv.rest, i + 1, base, base + 3);
          obj[kv.key] = first.value;
          i = first.nextIndex;
          while (i < lines.length) {
            if (!lines[i].content) { i += 1; continue; }
            if (lines[i].indent < base + 2) break;
            const nextKv = splitKv(lines[i].content);
            if (!nextKv) break;
            const nextVal = readValue(nextKv.rest, i + 1, lines[i].indent, lines[i].indent + 1);
            obj[nextKv.key] = nextVal.value;
            i = nextVal.nextIndex;
          }
          arr.push(obj);
        } else {
          arr.push(parseYamlScalar(item));
          i += 1;
        }
      }
      return { value: arr, nextIndex: i };
    }

    const obj = {};
    while (i < lines.length) {
      if (!lines[i].content) { i += 1; continue; }
      if (lines[i].indent !== base) break;
      const kv = splitKv(lines[i].content);
      if (!kv) break;
      const val = readValue(kv.rest, i + 1, base, base + 1);
      obj[kv.key] = val.value;
      i = val.nextIndex;
    }
    return { value: obj, nextIndex: i };
  }
  return parseNode(0, 0).value;
}

describe("Paseo directory and public npm release contracts", { concurrency: true }, () => {
  test("declares public scoped npm package identity, lockfile sync, matching one-sentence description, zero runtime dependencies, and zero funding links", () => {
    const manifest = readJson("paseo-plugin.json");
    const pkg = readJson("package.json");
    const lock = readJson("package-lock.json");

    assert.equal(pkg.name, "@magicalwow/paseo-tabbed-workspaces");
    assert.notEqual(pkg.private, true);
    assert.equal(pkg.publishConfig?.access, "public");
    assert.match(pkg.version, STABLE_SEMVER_RE);
    assert.equal(pkg.license, "MIT");
    assert.equal(pkg.repository?.type, "git");
    assert.equal(pkg.repository?.url, "git+https://github.com/MagicalWOW/paseo-plugin-tabbed-sidebar.git");

    assert.equal(lock.name, pkg.name);
    assert.equal(lock.version, pkg.version);
    assert.equal(lock.packages?.[""]?.name, pkg.name);
    assert.equal(lock.packages?.[""]?.version, pkg.version);

    const desc = manifest.description?.trim() ?? "";
    assert.ok(desc.length > 0);
    assert.equal(manifest.description, pkg.description);
    assert.equal(desc.includes("\u2014"), false);
    assert.equal(desc.split(/[.!?](?:\s+|$)/).filter(Boolean).length, 1);

    for (const field of ["dependencies", "optionalDependencies", "bundledDependencies", "bundleDependencies"]) {
      const value = pkg[field];
      const count = Array.isArray(value) ? value.length : value && typeof value === "object" ? Object.keys(value).length : 0;
      assert.equal(count, 0, `package.json must declare zero ${field}`);
    }

    assert.equal("funding" in manifest, false);
    assert.equal("funding" in pkg, false);
    assert.equal(existsSync(path.join(REPO_ROOT, ".github/FUNDING.yml")), false);
  });

  test("packs only allowlisted runtime, listing, and declared media files in npm pack dry-run", async () => {
    const manifest = readJson("paseo-plugin.json");
    const pkg = readJson("package.json");
    const allowedRoot = new Set(["package.json", "README.md", "paseo-plugin.json", "LICENSE", "OVERVIEW.md", "index.client.tsx", "index.server.ts"]);
    const allowedDirs = ["client/", "shared/", "assets/"];
    const forbiddenPrefixes = ["bin/", ".githooks/", ".github/", "tests/", "server/", "docs/"];
    const forbiddenExact = new Set(["AGENTS.md", "CLAUDE.md", "paseo.json", "shared/rpc.ts"]);
    const forbiddenRpcRe = /^shared\/rpc\.(?:[cm]?ts|tsx|[cm]?js|jsx|\*)$/i;
    const isForbidden = (p) =>
      forbiddenExact.has(p) || forbiddenRpcRe.test(p) || forbiddenPrefixes.some((pre) => p === pre.slice(0, -1) || p.startsWith(pre));
    const isSafeAllowed = (p) =>
      Boolean(p) &&
      !p.startsWith("/") &&
      !p.includes("\\") &&
      !p.split("/").some((s) => s === "." || s === "..") &&
      (allowedRoot.has(p) || OVERVIEW_TRANSLATION_RE.test(p) || allowedDirs.some((pre) => p.startsWith(pre)));

    assert.ok(Array.isArray(pkg.files) && pkg.files.length > 0, "package.json files field must be a non-empty array");
    for (const raw of pkg.files) {
      assert.equal(typeof raw, "string", `unexpected non-string entry in package.json files: ${String(raw)}`);
      const entry = raw.trim().replace(/^\.\//, "");
      assert.ok(
        entry && !isForbidden(entry) && (entry === "OVERVIEW.*.md" || allowedDirs.includes(`${entry}/`) || isSafeAllowed(entry)),
        `unexpected entry in package.json files: ${raw}`,
      );
    }

    const { stdout } = await execFileAsync("npm", ["pack", "--dry-run", "--ignore-scripts", "--json"], {
      cwd: REPO_ROOT,
      env: { ...process.env, npm_config_offline: "true" },
      encoding: "utf8",
    });
    const parsed = JSON.parse(stdout);
    const entry = Array.isArray(parsed) ? parsed[0] : Array.isArray(parsed?.files) ? parsed : Object.values(parsed ?? {})[0];
    const packedPaths = (entry?.files ?? []).map((f) => f.path);
    assert.ok(packedPaths.length > 0, "npm pack returned no files");

    const overviewFiles = readdirSync(REPO_ROOT).filter((n) => n === "OVERVIEW.md" || OVERVIEW_TRANSLATION_RE.test(n));
    const declaredAssets = new Set([manifest.icon, ...(manifest.media ?? [])].filter(Boolean));
    const required = ["package.json", "paseo-plugin.json", "LICENSE", "index.client.tsx", "index.server.ts", ...overviewFiles, ...declaredAssets];
    for (const req of required) assert.ok(packedPaths.includes(req), `missing required packaged file "${req}"`);
    assert.ok(packedPaths.some((p) => p.startsWith("client/")));
    assert.ok(packedPaths.some((p) => p.startsWith("shared/")));

    for (const packed of packedPaths) {
      assert.ok(!isForbidden(packed), `forbidden repo-only file in npm tarball: "${packed}"`);
      assert.ok(
        allowedRoot.has(packed) || OVERVIEW_TRANSLATION_RE.test(packed) || packed.startsWith("client/") || packed.startsWith("shared/") || declaredAssets.has(packed),
        `unexpected file outside npm tarball allowlist: "${packed}"`,
      );
    }
  });

  test("ships valid PNG icon, PNG hero thumbnail at media[0], and valid media files on disk", () => {
    const manifest = readJson("paseo-plugin.json");
    assert.ok(typeof manifest.icon === "string" && manifest.icon.endsWith(".png"));
    assert.deepEqual(readPngDimensions(manifest.icon), { width: 512, height: 512 });
    assert.ok(Array.isArray(manifest.media) && manifest.media.length >= 1 && manifest.media[0].endsWith(".png"));

    for (const relPath of manifest.media) {
      const fullPath = path.join(REPO_ROOT, relPath);
      assert.ok(existsSync(fullPath) && statSync(fullPath).isFile(), `missing media file ${relPath}`);
      if (relPath.endsWith(".png")) {
        const { width, height } = readPngDimensions(relPath);
        assert.ok(width > 0 && height > 0);
      } else if (relPath.endsWith(".mp4")) {
        const buf = readFileSync(fullPath);
        assert.equal(buf.subarray(4, 8).toString("ascii"), "ftyp");
        const duration = readMp4DurationSeconds(buf);
        assert.ok(duration !== null && duration > 0);
      }
    }
  });

  test("ships clean OVERVIEW files, npm install coordinate in README.md without broken local links, and zero private-path leaks across tracked files", async () => {
    const manifest = readJson("paseo-plugin.json");
    const pkg = readJson("package.json");
    const zh = manifest.translations?.["zh-CN"];
    assert.ok(zh?.name?.trim().length > 0 && zh?.description?.trim().length > 0 && !zh.description.includes("\u2014"));

    const overviewFiles = readdirSync(REPO_ROOT).filter((n) => n === "OVERVIEW.md" || OVERVIEW_TRANSLATION_RE.test(n));
    assert.ok(overviewFiles.includes("OVERVIEW.md"));
    for (const file of overviewFiles) {
      const content = readFileSync(path.join(REPO_ROOT, file), "utf8");
      assert.ok(content.trim().length > 0);
      assert.doesNotMatch(content, /img\.shields\.io|shields\.io\/badge/i);
      assert.doesNotMatch(content, /^##\s+(?:changelog|contributing|license)\b/im);
      assert.doesNotMatch(content, /\b(?:paseo\s+plugin\s+add|npm\s+install|npm\s+i(?:\s|$))/i);
    }

    const readme = readFileSync(path.join(REPO_ROOT, "README.md"), "utf8");
    assert.ok(readme.includes(`npm:${pkg.name}`));
    for (const [, target] of readme.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      if (!/^(?:https?:|mailto:|#)/i.test(target)) {
        assert.ok(existsSync(path.join(REPO_ROOT, target.split("#")[0])), `README.md links to missing "${target}"`);
      }
    }

    const { stdout: lsOut } = await execFileAsync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: REPO_ROOT, encoding: "utf8" });
    const repoFiles = lsOut
      .split("\n")
      .filter((rel) => rel && rel !== ".gitignore" && rel !== "package-lock.json" && !rel.startsWith("assets/") && !rel.startsWith("tests/"));
    for (const rel of repoFiles) {
      const content = readFileSync(path.join(REPO_ROOT, rel), "utf8");
      assert.doesNotMatch(content, PERSONAL_PATH_RE, `${rel} must not contain personal paths`);
      assert.doesNotMatch(content, PRIVATE_WORKFLOW_LEAK_RE, `${rel} must not leak private local paths`);
    }
  });

  test("configures a release-only OIDC npm publish workflow with provenance, protected environment, pinned actions, Node 24+, and verified tag identity", async (t) => {
    const workflowsDir = path.join(REPO_ROOT, ".github/workflows");
    assert.deepEqual(readdirSync(workflowsDir).sort(), ["release.yml"]);

    const rawYaml = readFileSync(path.join(workflowsDir, "release.yml"), "utf8");
    const workflow = parseWorkflowYaml(rawYaml);
    assert.deepEqual(Object.keys(workflow.on ?? {}), ["release"]);
    assert.deepEqual(workflow.on.release?.types, ["published"]);
    assert.deepEqual(workflow.permissions, { contents: "read", "id-token": "write" });
    assert.doesNotMatch(rawYaml.split(/\r?\n/).map(stripYamlComment).join("\n"), /\bNPM_TOKEN\b|\bNODE_AUTH_TOKEN\b|\bsecrets\./);

    const jobEntries = Object.entries(workflow.jobs ?? {});
    assert.equal(jobEntries.length, 1);
    const [, job] = jobEntries[0];
    assert.equal(job.permissions, undefined);
    assert.equal(typeof job.environment === "string" ? job.environment : job.environment?.name, "npm-release");
    assert.ok(
      job.if?.includes("github.repository == 'MagicalWOW/paseo-plugin-tabbed-sidebar'") ||
        job.if?.includes('github.repository == "MagicalWOW/paseo-plugin-tabbed-sidebar"'),
    );
    assert.ok(job.if?.includes("!github.event.release.prerelease"));

    const actionSteps = job.steps.filter((s) => typeof s.uses === "string");
    assert.ok(actionSteps.length >= 2);
    for (const step of actionSteps) assert.match(step.uses, /^[^@]+@[0-9a-f]{40}$/);

    const checkout = actionSteps.find((s) => s.uses.startsWith("actions/checkout@"));
    assert.equal(checkout?.with?.["persist-credentials"], false);

    const setupNode = actionSteps.find((s) => s.uses.startsWith("actions/setup-node@"));
    assert.equal(setupNode?.with?.["registry-url"], "https://registry.npmjs.org");
    assert.ok(Number.parseInt(String(setupNode?.with?.["node-version"] ?? ""), 10) >= 24);

    const publishIdx = job.steps.findIndex((s) => typeof s.run === "string" && /\bnpm\s+publish\b/.test(s.run));
    assert.ok(publishIdx > 0);
    for (const flag of ["--access public", "--provenance", "--ignore-scripts"]) {
      assert.ok(job.steps[publishIdx].run.includes(flag), `npm publish must set ${flag}`);
    }

    const verifyStep = job.steps.slice(0, publishIdx).find((s) => typeof s.run === "string" && s.run.includes("GITHUB_REF"));
    assert.ok(verifyStep, "missing release identity verification step before npm publish");

    const pkg = readJson("package.json");
    const wrongPkgDir = mkdtempSync(path.join(os.tmpdir(), "paseo-wf-verify-"));
    t.after(() => rmSync(wrongPkgDir, { recursive: true, force: true }));
    writeFileSync(path.join(wrongPkgDir, "package.json"), JSON.stringify({ name: "@other/wrong-name", version: pkg.version }));

    const cases = [
      [REPO_ROOT, `refs/tags/v${pkg.version}`, true, "valid tag ref"],
      [REPO_ROOT, "refs/tags/v999.0.0", false, "mismatched tag version"],
      [REPO_ROOT, "refs/heads/main", false, "non-tag GITHUB_REF"],
      [wrongPkgDir, `refs/tags/v${pkg.version}`, false, "mismatched package name"],
    ];
    await Promise.all(
      cases.map(async ([cwd, ref, shouldPass, label]) => {
        let ok = true;
        let stderr = "";
        try {
          await execFileAsync("bash", ["-euo", "pipefail", "-c", verifyStep.run], {
            cwd,
            env: { ...process.env, GITHUB_REF: ref },
            encoding: "utf8",
          });
        } catch (err) {
          ok = false;
          stderr = err.stderr ?? "";
        }
        assert.equal(ok, shouldPass, `verify step failed expectation for ${label}: ${stderr}`);
      }),
    );
  });
});
