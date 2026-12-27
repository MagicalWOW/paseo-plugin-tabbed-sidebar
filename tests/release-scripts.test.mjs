import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  accessSync,
  appendFileSync,
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
const PATH_DIRS = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);

async function runCmd(cmd, args, opts = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, { encoding: "utf8", ...opts });
    return { status: 0, stdout, stderr };
  } catch (err) {
    return {
      status: typeof err.code === "number" ? err.code : 1,
      stdout: err.stdout ?? "",
      stderr: err.stderr ?? "",
    };
  }
}

async function git(cwd, ...args) {
  const { stdout } = await execFileAsync("git", args, { cwd, encoding: "utf8", env: GIT_ENV });
  return stdout.trim();
}

function findInPath(bin) {
  for (const dir of PATH_DIRS) {
    const candidate = path.join(dir, bin);
    try {
      accessSync(candidate, constants.X_OK);
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // Continue searching PATH.
    }
  }
  return null;
}

function buildPathWithoutGh(dir) {
  for (const tool of ["bash", "sh", "cat", "dirname", "env", "git", "node", "rm", "tr"]) {
    const resolved = findInPath(tool);
    if (resolved) symlinkSync(resolved, path.join(dir, tool));
  }
  return dir;
}

function readGhCalls(ghLogPath) {
  if (!existsSync(ghLogPath)) return [];
  return readFileSync(ghLogPath, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split("\t"));
}

const flagValue = (argv, flag) => {
  const idx = argv.indexOf(flag);
  return idx >= 0 ? argv[idx + 1] : undefined;
};

async function createReleaseSandbox(t, options = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), "paseo-release-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const originDir = path.join(root, "origin.git");
  const repoDir = path.join(root, "repo");
  const fakeBinDir = path.join(root, "fake-bin");
  const ghLogPath = path.join(root, "gh-args.tsv");
  const checkLogPath = path.join(root, "check.log");

  for (const dir of [originDir, path.join(repoDir, "bin"), path.join(repoDir, ".githooks"), fakeBinDir]) {
    mkdirSync(dir, { recursive: true });
  }

  await Promise.all([git(originDir, "init", "--bare", "-b", "main"), git(repoDir, "init", "-b", "main")]);
  appendFileSync(
    path.join(repoDir, ".git/config"),
    `\n[user]\n\tname = Test Maintainer\n\temail = maintainer@example.com\n[commit]\n\tgpgsign = false\n[tag]\n\tgpgsign = false\n[core]\n\thooksPath = .githooks\n[remote "origin"]\n\turl = ${originDir}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`,
  );

  for (const rel of ["bin/release", "bin/deploy", ".githooks/pre-push"]) {
    const dest = path.join(repoDir, rel);
    copyFileSync(path.join(REPO_ROOT, rel), dest);
    chmodSync(dest, 0o755);
  }

  const checkPath = path.join(repoDir, "bin/check");
  writeFileSync(
    checkPath,
    `#!/usr/bin/env bash
set -euo pipefail
echo "offline=\${npm_config_offline:-}" >> ${JSON.stringify(checkLogPath)}
[[ "\${TEST_FAIL_CHECK:-0}" == "1" ]] && { echo "stub check failed" >&2; exit 1; }
[[ "\${TEST_SKIP_STAMP:-0}" == "1" ]] && exit 0
if [[ -z "$(git status --porcelain)" ]]; then
  git rev-parse HEAD > "$(git rev-parse --git-dir)/check-passed"
else
  rm -f "$(git rev-parse --git-dir)/check-passed"
fi
`,
  );
  chmodSync(checkPath, 0o755);

  const version = options.version ?? "1.0.0";
  const name = "@magicalwow/paseo-tabbed-workspaces";
  writeFileSync(path.join(repoDir, "package.json"), `${JSON.stringify({ name, version, license: "MIT", publishConfig: { access: "public" } }, null, 2)}\n`);
  writeFileSync(
    path.join(repoDir, "package-lock.json"),
    `${JSON.stringify({ name, version, lockfileVersion: 3, requires: true, packages: { "": { name, version, license: "MIT" } } }, null, 2)}\n`,
  );

  let envPath;
  if (options.hideGh) {
    envPath = buildPathWithoutGh(fakeBinDir);
  } else {
    const ghPath = path.join(fakeBinDir, "gh");
    writeFileSync(
      ghPath,
      `#!/usr/bin/env bash
set -euo pipefail
(IFS=$'\\t'; printf '%s\\n' "$*") >> ${JSON.stringify(ghLogPath)}
[[ "\${TEST_FAIL_GH:-0}" == "1" ]] && { echo "gh release failed" >&2; exit 1; }
exit 0
`,
    );
    chmodSync(ghPath, 0o755);
    envPath = `${fakeBinDir}:${process.env.PATH}`;
  }

  await git(repoDir, "add", ".");
  await git(repoDir, "commit", "-m", "Initial commit");
  const headSha = await git(repoDir, "rev-parse", "HEAD");
  writeFileSync(path.join(repoDir, ".git/check-passed"), `${headSha}\n`);
  await git(repoDir, "push", "-u", "origin", "main");
  rmSync(path.join(repoDir, ".git/check-passed"), { force: true });

  return { root, originDir, repoDir, ghLogPath, checkLogPath, env: { ...GIT_ENV, PATH: envPath } };
}

describe("release and deploy scripts", { concurrency: true }, () => {
  test("paseo.json wires verification, merge, deploy, and dry-run-safe release scripts to executable bin/ commands", () => {
    const paseo = JSON.parse(readFileSync(path.join(REPO_ROOT, "paseo.json"), "utf8"));
    for (const key of ["dev", "check", "deploy", "merge", "release"]) {
      const command = paseo.scripts?.[key]?.command;
      assert.equal(typeof command, "string", `paseo.json missing scripts.${key}.command`);
      const scriptPath = path.join(REPO_ROOT, command.split(/\s+/)[0]);
      assert.ok(existsSync(scriptPath) && (statSync(scriptPath).mode & 0o111) !== 0, `${scriptPath} must exist and be executable`);
    }
    assert.ok(paseo.scripts.release.command.includes("--dry-run"));
  });

  test("bin/release rejects missing/extra arguments, unknown flags, leading v, prereleases, and multi-digit semver downgrades", async (t) => {
    const { repoDir, env } = await createReleaseSandbox(t, { version: "1.10.0" });
    const opts = { cwd: repoDir, env };
    const [help, empty, upgrade, ...bad] = await Promise.all([
      runCmd("./bin/release", ["--help"], opts),
      runCmd("./bin/release", [], opts),
      runCmd("./bin/release", ["--dry-run", "1.11.0"], opts),
      ...[["patch", "minor"], ["--bogus"], ["--dry-run", "v1.10.1"], ["--dry-run", "1.10.1-alpha.1"], ["--dry-run", "1.2.0"]].map((a) =>
        runCmd("./bin/release", a, opts),
      ),
    ]);
    assert.equal(help.status, 0);
    assert.equal(empty.status, 2);
    assert.equal(upgrade.status, 0);
    for (const res of bad) assert.notEqual(res.status, 0);
  });

  test("bin/release --dry-run calculates patch, minor, major, security, and same-version targets offline without mutating git or manifests", async (t) => {
    const { repoDir, checkLogPath, env } = await createReleaseSandbox(t);
    await git(repoDir, "checkout", "-b", "feat/dry-run-check");
    const headBefore = await git(repoDir, "rev-parse", "HEAD");
    const cases = [["patch", "1.0.1"], ["security", "1.0.1"], ["minor", "1.1.0"], ["major", "2.0.0"], ["1.0.0", "1.0.0"]];

    const results = await Promise.all(cases.map(([arg]) => runCmd("./bin/release", ["--dry-run", arg], { cwd: repoDir, env })));
    results.forEach((res, i) => {
      const [arg, expected] = cases[i];
      assert.equal(res.status, 0, `dry-run ${arg} failed: ${res.stderr}`);
      assert.ok(res.stdout.includes(expected) && res.stdout.includes(`v${expected}`));
    });

    assert.equal(await git(repoDir, "rev-parse", "HEAD"), headBefore);
    assert.equal(await git(repoDir, "tag", "--list"), "");
    assert.equal(JSON.parse(readFileSync(path.join(repoDir, "package.json"), "utf8")).version, "1.0.0");
    assert.deepEqual(readFileSync(checkLogPath, "utf8").trim().split("\n"), Array(cases.length).fill("offline=true"));
  });

  test("bin/release enforces clean synced main and rejects duplicate local or remote tags", async (t) => {
    const { repoDir, originDir, env } = await createReleaseSandbox(t);

    await git(repoDir, "checkout", "-b", "feat/not-main");
    assert.notEqual((await runCmd("./bin/release", ["patch"], { cwd: repoDir, env })).status, 0);
    await git(repoDir, "checkout", "main");

    writeFileSync(path.join(repoDir, "dirty.tmp"), "dirty\n");
    assert.notEqual((await runCmd("./bin/release", ["patch"], { cwd: repoDir, env })).status, 0);
    await git(repoDir, "add", "dirty.tmp");
    assert.notEqual((await runCmd("./bin/release", ["patch"], { cwd: repoDir, env })).status, 0);
    await git(repoDir, "reset", "--hard", "HEAD");

    await git(repoDir, "tag", "-a", "v1.0.0", "-m", "existing local");
    assert.notEqual((await runCmd("./bin/release", ["1.0.0"], { cwd: repoDir, env })).status, 0);
    await git(repoDir, "tag", "-d", "v1.0.0");

    await git(originDir, "update-ref", "refs/tags/v1.0.0", await git(repoDir, "rev-parse", "HEAD"));
    assert.notEqual((await runCmd("./bin/release", ["1.0.0"], { cwd: repoDir, env })).status, 0);
    await git(originDir, "update-ref", "-d", "refs/tags/v1.0.0");

    writeFileSync(path.join(repoDir, "extra.txt"), "ahead\n");
    await git(repoDir, "add", "extra.txt");
    await git(repoDir, "commit", "-m", "ahead of origin");
    assert.notEqual((await runCmd("./bin/release", ["patch"], { cwd: repoDir, env })).status, 0);
  });

  test("bin/release tags and pushes the current version without an extra bump commit through .githooks/pre-push", async (t) => {
    const { repoDir, originDir, ghLogPath, env } = await createReleaseSandbox(t);
    const headBefore = await git(repoDir, "rev-parse", "HEAD");

    const res = await runCmd("./bin/release", ["1.0.0"], { cwd: repoDir, env });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(await git(repoDir, "rev-parse", "HEAD"), headBefore);
    assert.equal(await git(originDir, "rev-parse", "refs/tags/v1.0.0^{commit}"), headBefore);
    assert.equal(await git(originDir, "cat-file", "-t", "refs/tags/v1.0.0"), "tag");

    const [args] = readGhCalls(ghLogPath);
    assert.deepEqual(args.slice(0, 3), ["release", "create", "v1.0.0"]);
    assert.equal(flagValue(args, "--repo"), "MagicalWOW/paseo-plugin-tabbed-sidebar");
    assert.equal(flagValue(args, "--title"), "Release v1.0.0");
    assert.ok(args.includes("--verify-tag") && args.includes("--generate-notes"));
  });

  test("bin/release bumps patch, minor, and security versions cleanly across both manifests and passes .githooks/pre-push", async (t) => {
    const { repoDir, originDir, ghLogPath, env } = await createReleaseSandbox(t);
    const cases = [
      ["patch", "1.0.1", "Release"],
      ["security", "1.0.2", "Security release"],
      ["minor", "1.1.0", "Release"],
    ];

    for (const [arg, version] of cases) {
      const res = await runCmd("./bin/release", [arg], { cwd: repoDir, env });
      assert.equal(res.status, 0, `${arg} failed: ${res.stderr}`);
      const head = await git(repoDir, "rev-parse", "HEAD");
      assert.deepEqual((await git(repoDir, "diff-tree", "--no-commit-id", "--name-only", "-r", head)).split("\n").sort(), ["package-lock.json", "package.json"]);
      const pkg = JSON.parse(readFileSync(path.join(repoDir, "package.json"), "utf8"));
      const lock = JSON.parse(readFileSync(path.join(repoDir, "package-lock.json"), "utf8"));
      assert.equal(pkg.version, version);
      assert.equal(lock.version, version);
      assert.equal(lock.packages[""].version, version);
      assert.equal(await git(originDir, "rev-parse", "refs/heads/main"), head);
      assert.equal(await git(originDir, "rev-parse", `refs/tags/v${version}^{commit}`), head);
    }

    const calls = readGhCalls(ghLogPath);
    assert.equal(calls.length, cases.length);
    cases.forEach(([, version, prefix], i) => {
      assert.deepEqual(calls[i].slice(0, 3), ["release", "create", `v${version}`]);
      assert.equal(flagValue(calls[i], "--title"), `${prefix} v${version}`);
      assert.ok(calls[i].includes("--verify-tag"));
    });
  });

  test("bin/release aborts before tagging or pushing when bin/check fails or fails to stamp HEAD", async (t) => {
    const [checkFail, noStamp] = await Promise.all([createReleaseSandbox(t), createReleaseSandbox(t)]);
    const [originBefore, originNoStamp] = await Promise.all([
      git(checkFail.originDir, "rev-parse", "refs/heads/main"),
      git(noStamp.originDir, "rev-parse", "refs/heads/main"),
    ]);

    const [failRes, stampRes] = await Promise.all([
      runCmd("./bin/release", ["patch"], { cwd: checkFail.repoDir, env: { ...checkFail.env, TEST_FAIL_CHECK: "1" } }),
      runCmd("./bin/release", ["1.0.0"], { cwd: noStamp.repoDir, env: { ...noStamp.env, TEST_SKIP_STAMP: "1" } }),
    ]);

    assert.notEqual(failRes.status, 0);
    assert.equal(await git(checkFail.repoDir, "tag", "--list"), "");
    assert.equal(await git(checkFail.originDir, "tag", "--list"), "");
    assert.equal(await git(checkFail.originDir, "rev-parse", "refs/heads/main"), originBefore);
    assert.equal(await git(checkFail.repoDir, "status", "--porcelain"), "");
    assert.equal(readGhCalls(checkFail.ghLogPath).length, 0);

    assert.notEqual(stampRes.status, 0);
    assert.equal(await git(noStamp.originDir, "tag", "--list"), "");
    assert.equal(await git(noStamp.originDir, "rev-parse", "refs/heads/main"), originNoStamp);
  });

  test("bin/release pushes the tag and prints manual GitHub Release fallback URL when gh is missing or fails", async (t) => {
    const [noGh, failGh] = await Promise.all([createReleaseSandbox(t, { hideGh: true }), createReleaseSandbox(t)]);
    const [missingRes, failRes] = await Promise.all([
      runCmd("./bin/release", ["patch"], { cwd: noGh.repoDir, env: noGh.env }),
      runCmd("./bin/release", ["1.0.0"], { cwd: failGh.repoDir, env: { ...failGh.env, TEST_FAIL_GH: "1" } }),
    ]);

    assert.notEqual(missingRes.status, 0);
    assert.equal(await git(noGh.originDir, "tag", "--list"), "v1.0.1");
    assert.ok(missingRes.stderr.includes("https://github.com/MagicalWOW/paseo-plugin-tabbed-sidebar/releases/new?tag=v1.0.1"));

    assert.notEqual(failRes.status, 0);
    assert.equal(await git(failGh.originDir, "tag", "--list"), "v1.0.0");
    assert.ok(failRes.stderr.includes("https://github.com/MagicalWOW/paseo-plugin-tabbed-sidebar/releases/new?tag=v1.0.0"));
  });

  test("bin/deploy supports dry-run offline checks, enforces clean synced main, propagates check failures, and adapts tag guidance", async (t) => {
    const { repoDir, checkLogPath, env } = await createReleaseSandbox(t);

    assert.equal((await runCmd("./bin/deploy", ["--help"], { cwd: repoDir, env })).status, 0);
    assert.equal((await runCmd("./bin/deploy", ["--bogus"], { cwd: repoDir, env })).status, 2);

    await git(repoDir, "checkout", "-b", "feat/deploy-test");
    assert.notEqual((await runCmd("./bin/deploy", [], { cwd: repoDir, env })).status, 0);

    writeFileSync(path.join(repoDir, "dirty.tmp"), "dirty\n");
    const dry = await runCmd("./bin/deploy", ["--dry-run"], { cwd: repoDir, env });
    assert.equal(dry.status, 0, dry.stderr);
    assert.ok(dry.stdout.includes("paseo plugin add npm:@magicalwow/paseo-tabbed-workspaces@1.0.0"));
    assert.ok(dry.stdout.includes("npm:@magicalwow/paseo-tabbed-workspaces"));
    assert.ok(readFileSync(checkLogPath, "utf8").includes("offline=true"));

    await git(repoDir, "checkout", "main");
    assert.notEqual((await runCmd("./bin/deploy", [], { cwd: repoDir, env })).status, 0);
    rmSync(path.join(repoDir, "dirty.tmp"));

    assert.notEqual((await runCmd("./bin/deploy", [], { cwd: repoDir, env: { ...env, TEST_FAIL_CHECK: "1" } })).status, 0);

    const beforeTag = await runCmd("./bin/deploy", [], { cwd: repoDir, env });
    assert.equal(beforeTag.status, 0, beforeTag.stderr);
    assert.ok(beforeTag.stdout.includes("./bin/release 1.0.0"));

    await git(repoDir, "tag", "-a", "v1.0.0", "-m", "Release v1.0.0");
    const afterTag = await runCmd("./bin/deploy", [], { cwd: repoDir, env });
    assert.equal(afterTag.status, 0, afterTag.stderr);
    assert.ok(!afterTag.stdout.includes("./bin/release 1.0.0") && afterTag.stdout.includes("./bin/release"));

    writeFileSync(path.join(repoDir, "ahead.txt"), "ahead\n");
    await git(repoDir, "add", "ahead.txt");
    await git(repoDir, "commit", "-m", "ahead");
    assert.notEqual((await runCmd("./bin/deploy", [], { cwd: repoDir, env })).status, 0);

    writeFileSync(path.join(repoDir, ".git/check-passed"), `${await git(repoDir, "rev-parse", "HEAD")}\n`);
    await git(repoDir, "push", "origin", "main");
    await git(repoDir, "reset", "--hard", "HEAD~1");
    assert.notEqual((await runCmd("./bin/deploy", [], { cwd: repoDir, env })).status, 0);
  });
});
