import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { accessSync, appendFileSync, chmodSync, constants, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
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
    return { status: typeof err.code === "number" ? err.code : 1, stdout: err.stdout ?? "", stderr: err.stderr ?? "" };
  }
}

const git = async (cwd, ...args) => (await execFileAsync("git", args, { cwd, encoding: "utf8", env: GIT_ENV })).stdout.trim();
const readLog = (p) => (existsSync(p) ? readFileSync(p, "utf8").trim().split("\n").filter(Boolean) : []);

function findInPath(bin) {
  for (const dir of PATH_DIRS) {
    const p = path.join(dir, bin);
    try { accessSync(p, constants.X_OK); if (statSync(p).isFile()) return p; } catch { /* next */ }
  }
  return null;
}

describe("release and deploy scripts", { concurrency: true }, () => {
  let suiteRoot, templateDir, noGhBinDir, ghBinDir;

  before(async () => {
    suiteRoot = mkdtempSync(path.join(os.tmpdir(), "paseo-release-suite-"));
    templateDir = path.join(suiteRoot, "template");
    noGhBinDir = path.join(suiteRoot, "no-gh-bin");
    ghBinDir = path.join(suiteRoot, "gh-bin");
    const originDir = path.join(templateDir, "origin.git");
    const repoDir = path.join(templateDir, "repo");

    for (const d of [originDir, path.join(repoDir, "bin"), path.join(repoDir, ".githooks"), noGhBinDir, ghBinDir]) {
      mkdirSync(d, { recursive: true });
    }
    for (const tool of ["bash", "sh", "cat", "dirname", "env", "git", "mv", "node", "rm", "tr"]) {
      const resolved = findInPath(tool);
      if (resolved) symlinkSync(resolved, path.join(noGhBinDir, tool));
    }

    const fakeGh = path.join(ghBinDir, "gh");
    writeFileSync(fakeGh, `#!/usr/bin/env bash\nset -euo pipefail\n[[ -n "\${TEST_GH_LOG:-}" ]] && (IFS=$'\\t'; printf '%s\\n' "$*") >> "$TEST_GH_LOG"\necho "unexpected gh: $*" >&2\nexit 1\n`);
    chmodSync(fakeGh, 0o755);

    await Promise.all([git(originDir, "init", "--bare", "-b", "main"), git(repoDir, "init", "-b", "main")]);
    appendFileSync(
      path.join(repoDir, ".git/config"),
      `\n[user]\n\tname = Test Maintainer\n\temail = maintainer@example.com\n[commit]\n\tgpgsign = false\n[tag]\n\tgpgsign = false\n[core]\n\thooksPath = .githooks\n[remote "origin"]\n\turl = ../origin.git\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`,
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
[[ -n "\${TEST_CHECK_LOG:-}" ]] && echo "offline=\${npm_config_offline:-}" >> "$TEST_CHECK_LOG"
[[ "\${TEST_FAIL_CHECK:-0}" == 1 ]] && { echo "stub check failed" >&2; exit 1; }
[[ "\${TEST_SKIP_STAMP:-0}" == 1 ]] && exit 0
gdir="$(git rev-parse --git-dir)"
if [[ -z "$(git status --porcelain)" ]]; then
  git rev-parse HEAD > "$gdir/check-passed.$$" && mv "$gdir/check-passed.$$" "$gdir/check-passed"
else
  rm -f "$gdir/check-passed"
fi
`,
    );
    chmodSync(checkPath, 0o755);

    const pkg = { name: "@presswow/paseo-tabbed-sidebar", version: "1.0.0", license: "MIT", publishConfig: { access: "public" } };
    writeFileSync(path.join(repoDir, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
    writeFileSync(path.join(repoDir, "package-lock.json"), `${JSON.stringify({ name: pkg.name, version: "1.0.0", lockfileVersion: 3, requires: true, packages: { "": { name: pkg.name, version: "1.0.0", license: "MIT" } } }, null, 2)}\n`);

    await git(repoDir, "add", ".");
    await git(repoDir, "commit", "-m", "Initial commit");
    writeFileSync(path.join(repoDir, ".git/check-passed"), `${await git(repoDir, "rev-parse", "HEAD")}\n`);
    await git(repoDir, "push", "-u", "origin", "main");
    rmSync(path.join(repoDir, ".git/check-passed"), { force: true });
  });

  after(() => rmSync(suiteRoot, { recursive: true, force: true }));

  function makeSandbox(opts = {}) {
    const root = mkdtempSync(path.join(suiteRoot, "sb-"));
    cpSync(templateDir, root, { recursive: true });
    const repoDir = path.join(root, "repo");
    const originDir = path.join(root, "origin.git");
    const checkLogPath = path.join(root, "check.log");
    const ghLogPath = path.join(root, "gh.tsv");
    if (opts.version) {
      for (const f of ["package.json", "package-lock.json"]) {
        const p = path.join(repoDir, f);
        writeFileSync(p, readFileSync(p, "utf8").replaceAll('"1.0.0"', JSON.stringify(opts.version)));
      }
    }
    const env = { ...GIT_ENV, PATH: opts.hideGh ? noGhBinDir : `${ghBinDir}:${process.env.PATH}`, TEST_CHECK_LOG: checkLogPath, TEST_GH_LOG: ghLogPath };
    return {
      root, repoDir, originDir, checkLogPath, ghLogPath, env,
      release: (args, extra) => runCmd("./bin/release", args, { cwd: repoDir, env: extra ? { ...env, ...extra } : env }),
      deploy: (args = [], extra) => runCmd("./bin/deploy", args, { cwd: repoDir, env: extra ? { ...env, ...extra } : env }),
      git: (...args) => git(repoDir, ...args),
      originGit: (...args) => git(originDir, ...args),
    };
  }

  test("paseo.json wires verification, merge, deploy, and dry-run-safe release scripts to executable bin/ commands", () => {
    const paseo = JSON.parse(readFileSync(path.join(REPO_ROOT, "paseo.json"), "utf8"));
    for (const key of ["dev", "check", "deploy", "merge", "release"]) {
      const cmd = paseo.scripts?.[key]?.command;
      assert.equal(typeof cmd, "string", `missing scripts.${key}.command`);
      const p = path.join(REPO_ROOT, cmd.split(/\s+/)[0]);
      assert.ok(existsSync(p) && (statSync(p).mode & 0o111) !== 0, `${p} must be executable`);
    }
    assert.ok(paseo.scripts.release.command.includes("--dry-run"));
  });

  test("bin/release rejects missing/extra arguments, unknown flags, leading v, prereleases, build metadata, leading zeros, and multi-digit semver downgrades", async () => {
    const sb = makeSandbox({ version: "1.10.0" });
    const [help, empty, dryMissing, upgrade, ...bad] = await Promise.all([
      sb.release(["--help"]),
      sb.release([]),
      sb.release(["--dry-run"]),
      sb.release(["--dry-run", "1.11.0"]),
      ...[[""], ["patch", "minor"], ["--bogus"], ["--dry-run", "v1.10.1"], ["--dry-run", "1.10.1-alpha.1"], ["--dry-run", "1.10.1+build.1"], ["--dry-run", "01.10.1"], ["--dry-run", "1.2.0"]].map((a) =>
        sb.release(a),
      ),
    ]);
    assert.deepEqual([help.status, empty.status, dryMissing.status, upgrade.status], [0, 2, 2, 0]);
    for (const res of bad) assert.notEqual(res.status, 0);
  });

  test("bin/release --dry-run calculates patch, minor, major, security, and same-version targets offline without mutating git or manifests", async () => {
    const sb = makeSandbox();
    await sb.git("checkout", "-b", "feat/dry-run-check");
    const headBefore = await sb.git("rev-parse", "HEAD");
    const cases = [["patch", "1.0.1"], ["security", "1.0.1"], ["minor", "1.1.0"], ["major", "2.0.0"], ["1.0.0", "1.0.0"]];

    const [dryFail, ...results] = await Promise.all([
      sb.release(["--dry-run", "patch"], { TEST_FAIL_CHECK: "1" }),
      ...cases.map(([arg]) => sb.release(["--dry-run", arg])),
    ]);
    assert.notEqual(dryFail.status, 0);
    results.forEach((res, i) => {
      const [arg, expected] = cases[i];
      assert.equal(res.status, 0, `dry-run ${arg} failed: ${res.stderr}`);
      assert.ok(res.stdout.includes(expected) && res.stdout.includes(`v${expected}`));
    });
    assert.equal(await sb.git("rev-parse", "HEAD"), headBefore);
    assert.equal(await sb.git("tag", "--list"), "");
    assert.equal(JSON.parse(readFileSync(path.join(sb.repoDir, "package.json"), "utf8")).version, "1.0.0");
    assert.deepEqual(readLog(sb.checkLogPath), Array(cases.length + 1).fill("offline=true"));
    assert.equal(readLog(sb.ghLogPath).length, 0);
  });

  test("bin/release enforces clean synced main, rejects duplicate local or remote tags, and aborts if ls-remote fails", async () => {
    const realGit = findInPath("git");
    await Promise.all([
      (async () => {
        const sb = makeSandbox();
        await sb.git("checkout", "-b", "feat/not-main");
        assert.notEqual((await sb.release(["patch"])).status, 0);
      })(),
      (async () => {
        const sb = makeSandbox();
        writeFileSync(path.join(sb.repoDir, "dirty.tmp"), "dirty\n");
        assert.notEqual((await sb.release(["patch"])).status, 0);
        await sb.git("add", "dirty.tmp");
        assert.notEqual((await sb.release(["patch"])).status, 0);
      })(),
      (async () => {
        const sb = makeSandbox();
        await sb.git("tag", "-a", "v1.0.0", "-m", "local");
        assert.notEqual((await sb.release(["1.0.0"])).status, 0);
        await sb.git("tag", "-d", "v1.0.0");
        await sb.originGit("update-ref", "refs/tags/v1.0.0", await sb.git("rev-parse", "HEAD"));
        assert.notEqual((await sb.release(["1.0.0"])).status, 0);
      })(),
      (async () => {
        const sb = makeSandbox();
        const wrapDir = path.join(sb.root, "fail-ls-remote");
        mkdirSync(wrapDir);
        writeFileSync(path.join(wrapDir, "git"), `#!/usr/bin/env bash\n[[ "\${1:-}" == ls-remote ]] && exit 128\nexec ${JSON.stringify(realGit)} "$@"\n`);
        chmodSync(path.join(wrapDir, "git"), 0o755);
        assert.notEqual((await sb.release(["1.0.0"], { PATH: `${wrapDir}:${sb.env.PATH}` })).status, 0);
        assert.equal(await sb.git("tag", "--list"), "");
        assert.equal(await sb.originGit("tag", "--list"), "");
      })(),
      (async () => {
        const sb = makeSandbox();
        writeFileSync(path.join(sb.repoDir, "extra.txt"), "ahead\n");
        await sb.git("add", "extra.txt");
        await sb.git("commit", "-m", "ahead");
        assert.notEqual((await sb.release(["patch"])).status, 0);
        writeFileSync(path.join(sb.repoDir, ".git/check-passed"), `${await sb.git("rev-parse", "HEAD")}\n`);
        await sb.git("push", "origin", "main");
        await sb.git("reset", "--hard", "HEAD~1");
        assert.notEqual((await sb.release(["patch"])).status, 0);
      })(),
    ]);
  });

  test("bin/release tags and pushes the current version without an extra bump commit through .githooks/pre-push and without requiring gh", async () => {
    const sb = makeSandbox({ hideGh: true });
    const headBefore = await sb.git("rev-parse", "HEAD");
    const res = await sb.release(["1.0.0"]);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(await sb.git("rev-parse", "HEAD"), headBefore);
    assert.equal(await sb.originGit("rev-parse", "refs/tags/v1.0.0^{commit}"), headBefore);
    assert.equal(await sb.originGit("cat-file", "-t", "refs/tags/v1.0.0"), "tag");
    assert.equal(await sb.originGit("for-each-ref", "--format=%(contents:subject)", "refs/tags/v1.0.0"), "Release v1.0.0");
    assert.deepEqual(readLog(sb.checkLogPath), ["offline=true"]);
    assert.ok(res.stdout.includes("https://github.com/PressWOW/paseo-plugin-tabbed-sidebar/actions/workflows/release.yml"));
  });

  test("bin/release bumps patch, security, minor, and major versions cleanly across both manifests, pushes atomically, and never invokes gh", async () => {
    const verifyBump = async (sb, arg, version, prefix) => {
      const res = await sb.release([arg]);
      assert.equal(res.status, 0, `${arg} failed: ${res.stderr}`);
      const head = await sb.git("rev-parse", "HEAD");
      assert.deepEqual((await sb.git("diff-tree", "--no-commit-id", "--name-only", "-r", head)).split("\n").sort(), ["package-lock.json", "package.json"]);
      assert.equal(await sb.git("log", "-1", "--format=%s"), `${prefix} v${version}`);
      const pkg = JSON.parse(readFileSync(path.join(sb.repoDir, "package.json"), "utf8"));
      const lock = JSON.parse(readFileSync(path.join(sb.repoDir, "package-lock.json"), "utf8"));
      assert.deepEqual([pkg.version, lock.version, lock.packages[""].version], [version, version, version]);
      assert.equal(await sb.originGit("rev-parse", "refs/heads/main"), head);
      assert.equal(await sb.originGit("rev-parse", `refs/tags/v${version}^{commit}`), head);
      assert.equal(await sb.originGit("cat-file", "-t", `refs/tags/v${version}`), "tag");
      assert.equal(await sb.originGit("for-each-ref", "--format=%(contents:subject)", `refs/tags/v${version}`), `${prefix} v${version}`);
      assert.equal(readLog(sb.ghLogPath).length, 0);
    };

    await Promise.all([
      (async () => {
        const sb = makeSandbox();
        await verifyBump(sb, "patch", "1.0.1", "Release");
        await verifyBump(sb, "security", "1.0.2", "Security release");
      })(),
      verifyBump(makeSandbox(), "minor", "1.1.0", "Release"),
      verifyBump(makeSandbox(), "major", "2.0.0", "Release"),
    ]);
  });

  test("bin/release blocks remote updates when bin/check fails or pre-push rejects atomic push and cleans up the local tag", async () => {
    const checkFail = makeSandbox();
    const noStamp = makeSandbox();
    const [originBefore, originNoStamp] = await Promise.all([
      checkFail.originGit("rev-parse", "refs/heads/main"),
      noStamp.originGit("rev-parse", "refs/heads/main"),
    ]);

    const [failRes, stampRes] = await Promise.all([
      checkFail.release(["patch"], { TEST_FAIL_CHECK: "1" }),
      noStamp.release(["patch"], { TEST_SKIP_STAMP: "1" }),
    ]);

    assert.notEqual(failRes.status, 0);
    assert.equal(await checkFail.git("tag", "--list"), "");
    assert.equal(await checkFail.originGit("tag", "--list"), "");
    assert.equal(await checkFail.originGit("rev-parse", "refs/heads/main"), originBefore);
    assert.equal(await checkFail.git("status", "--porcelain"), "");
    assert.equal(readLog(checkFail.ghLogPath).length, 0);

    assert.notEqual(stampRes.status, 0);
    assert.equal(await noStamp.git("tag", "--list"), "");
    assert.equal(await noStamp.originGit("tag", "--list"), "");
    assert.equal(await noStamp.originGit("rev-parse", "refs/heads/main"), originNoStamp);
    assert.equal(readLog(noStamp.ghLogPath).length, 0);
  });

  test("bin/deploy works without gh, rejects bad/empty args, supports dry-run offline checks, enforces clean synced main, and prints neutral verification output", async () => {
    const assertNeutralDeployOutput = (stdout, shortSha) => {
      assert.ok(
        stdout.includes(`Verified @presswow/paseo-tabbed-sidebar@1.0.0 (${shortSha})`),
        `expected verified package line for ${shortSha}, got:\n${stdout}`,
      );
      assert.doesNotMatch(stdout, /submit-plugin\.yml/i);
      assert.doesNotMatch(stdout, /\.\/bin\/release|\bbin\/release\b/i);
    };

    await Promise.all([
      (async () => {
        const sb = makeSandbox({ hideGh: true });
        const shortSha = await sb.git("rev-parse", "--short", "HEAD");
        const [help, bogus, emptyArg] = await Promise.all([sb.deploy(["--help"]), sb.deploy(["--bogus"]), sb.deploy([""])]);
        assert.deepEqual([help.status, bogus.status, emptyArg.status], [0, 2, 2]);
        await sb.git("checkout", "-b", "feat/deploy-test");
        assert.notEqual((await sb.deploy()).status, 0);
        writeFileSync(path.join(sb.repoDir, "dirty.tmp"), "dirty\n");
        const dry = await sb.deploy(["--dry-run"]);
        assert.equal(dry.status, 0, dry.stderr);
        assertNeutralDeployOutput(dry.stdout, shortSha);
        assert.ok(readLog(sb.checkLogPath).includes("offline=true"));
      })(),
      (async () => {
        const sb = makeSandbox({ hideGh: true });
        const shortSha = await sb.git("rev-parse", "--short", "HEAD");
        writeFileSync(path.join(sb.repoDir, "dirty.tmp"), "dirty\n");
        assert.notEqual((await sb.deploy()).status, 0);
        rmSync(path.join(sb.repoDir, "dirty.tmp"));
        assert.notEqual((await sb.deploy([], { TEST_FAIL_CHECK: "1" })).status, 0);
        const beforeTag = await sb.deploy();
        assert.equal(beforeTag.status, 0, beforeTag.stderr);
        assertNeutralDeployOutput(beforeTag.stdout, shortSha);
        await sb.git("tag", "-a", "v1.0.0", "-m", "Release v1.0.0");
        const afterTag = await sb.deploy();
        assert.equal(afterTag.status, 0, afterTag.stderr);
        assertNeutralDeployOutput(afterTag.stdout, shortSha);
      })(),
      (async () => {
        const sb = makeSandbox({ hideGh: true });
        writeFileSync(path.join(sb.repoDir, "ahead.txt"), "ahead\n");
        await sb.git("add", "ahead.txt");
        await sb.git("commit", "-m", "ahead");
        assert.notEqual((await sb.deploy()).status, 0);
        writeFileSync(path.join(sb.repoDir, ".git/check-passed"), `${await sb.git("rev-parse", "HEAD")}\n`);
        await sb.git("push", "origin", "main");
        await sb.git("reset", "--hard", "HEAD~1");
        assert.notEqual((await sb.deploy()).status, 0);
      })(),
    ]);
  });
});
