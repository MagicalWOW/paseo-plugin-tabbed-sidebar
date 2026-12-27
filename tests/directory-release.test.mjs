import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PERSONAL_PATH_RE = /(?:\/home\/|\/Users\/|C:\\Users\\)/;

function readJson(relPath) {
  return JSON.parse(readFileSync(path.join(REPO_ROOT, relPath), "utf8"));
}

function readPngDimensions(relPath) {
  const buf = readFileSync(path.join(REPO_ROOT, relPath));
  assert.ok(buf.length >= 24, `${relPath} is too small to be a valid PNG`);
  assert.ok(
    buf.subarray(0, 8).equals(PNG_SIGNATURE),
    `${relPath} does not start with a valid PNG signature`,
  );
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

/** Parses MP4 duration in seconds from the movie header (mvhd) box inside moov. */
function readMp4DurationSeconds(buf) {
  function findBox(start, end, targetType) {
    let offset = start;
    while (offset + 8 <= end) {
      let size = buf.readUInt32BE(offset);
      const type = buf.subarray(offset + 4, offset + 8).toString("ascii");
      let headerLen = 8;
      if (size === 1 && offset + 16 <= end) {
        size = Number(buf.readBigUInt64BE(offset + 8));
        headerLen = 16;
      } else if (size === 0) {
        size = end - offset;
      }
      if (size < headerLen || offset + size > end) break;
      if (type === targetType) {
        return { contentStart: offset + headerLen, end: offset + size };
      }
      offset += size;
    }
    return null;
  }

  const moov = findBox(0, buf.length, "moov");
  if (!moov) return null;
  const mvhd = findBox(moov.contentStart, moov.end, "mvhd");
  if (!mvhd || mvhd.contentStart + 20 > mvhd.end) return null;
  const version = buf[mvhd.contentStart];
  if (version === 0) {
    const timescale = buf.readUInt32BE(mvhd.contentStart + 12);
    const duration = buf.readUInt32BE(mvhd.contentStart + 16);
    return timescale > 0 ? duration / timescale : null;
  }
  if (version === 1 && mvhd.contentStart + 32 <= mvhd.end) {
    const timescale = buf.readUInt32BE(mvhd.contentStart + 20);
    const duration = Number(buf.readBigUInt64BE(mvhd.contentStart + 24));
    return timescale > 0 ? duration / timescale : null;
  }
  return null;
}

describe("Paseo directory release contracts", () => {
  test("declares matching one-sentence description, zero runtime dependencies, and zero funding links", () => {
    const manifest = readJson("paseo-plugin.json");
    const pkg = readJson("package.json");

    assert.equal(typeof manifest.description, "string");
    const desc = manifest.description.trim();
    assert.ok(desc.length > 0);
    assert.equal(
      manifest.description,
      pkg.description,
      "paseo-plugin.json and package.json must share the exact same English description",
    );
    assert.equal(desc.includes("\u2014"), false, "description must not contain em dashes");
    assert.equal(
      desc.split(/[.!?](?:\s+|$)/).filter(Boolean).length,
      1,
      "listing description must be a single sentence",
    );
    assert.equal(pkg.private, true);
    assert.equal(pkg.license, "MIT");
    assert.equal(
      pkg.dependencies === undefined || Object.keys(pkg.dependencies).length === 0,
      true,
      "package.json must declare zero runtime dependencies",
    );

    // Zero funding links anywhere in the repository.
    assert.equal("funding" in manifest, false, "paseo-plugin.json must not declare funding links");
    assert.equal("funding" in pkg, false, "package.json must not declare funding links");
    assert.equal(
      existsSync(path.join(REPO_ROOT, ".github/FUNDING.yml")),
      false,
      ".github/FUNDING.yml must not exist",
    );
  });

  test("ships a valid 512x512 PNG icon, PNG hero thumbnail at media[0], high-res 16:10 showcase cards, and 15-25s MP4 demo", () => {
    const manifest = readJson("paseo-plugin.json");

    assert.equal(manifest.icon, "assets/icon.png");
    const icon = readPngDimensions(manifest.icon);
    assert.equal(icon.width, 512);
    assert.equal(icon.height, 512);

    assert.ok(Array.isArray(manifest.media) && manifest.media.length >= 2);
    assert.ok(
      manifest.media[0].endsWith(".png"),
      `media[0] (${manifest.media[0]}) must be a PNG hero thumbnail`,
    );

    let mp4Count = 0;
    for (const relPath of manifest.media) {
      const fullPath = path.join(REPO_ROOT, relPath);
      assert.ok(existsSync(fullPath) && statSync(fullPath).isFile(), `missing media file ${relPath}`);
      if (relPath.endsWith(".png")) {
        const dims = readPngDimensions(relPath);
        assert.ok(dims.width >= 1200, `${relPath} width (${dims.width}) should be high resolution`);
        assert.ok(
          Math.abs(dims.width / dims.height - 1.6) < 0.02,
          `${relPath} (${dims.width}x${dims.height}) must be 16:10`,
        );
      } else if (relPath.endsWith(".mp4")) {
        const buf = readFileSync(fullPath);
        assert.equal(
          buf.subarray(4, 8).toString("ascii"),
          "ftyp",
          `${relPath} must have a valid MP4 ftyp header`,
        );
        const duration = readMp4DurationSeconds(buf);
        assert.ok(
          duration !== null && duration >= 15 && duration <= 25,
          `${relPath} duration (${duration}s) must be between 15s and 25s`,
        );
        mp4Count += 1;
      } else {
        assert.fail(`unexpected media format in manifest.media: ${relPath}`);
      }
    }
    assert.ok(mp4Count >= 1, "manifest.media must include an MP4 demo video");
  });

  test("ships zh-CN manifest translation, clean OVERVIEW.md + OVERVIEW.zh-CN.md, and README.md with zero broken local links", () => {
    const manifest = readJson("paseo-plugin.json");
    assert.ok(manifest.translations?.["zh-CN"], 'paseo-plugin.json must declare translations["zh-CN"]');
    assert.ok(manifest.translations["zh-CN"].name?.trim().length > 0);
    assert.ok(manifest.translations["zh-CN"].description?.trim().length > 0);
    assert.equal(manifest.translations["zh-CN"].description.includes("\u2014"), false);

    for (const filename of ["OVERVIEW.md", "OVERVIEW.zh-CN.md"]) {
      const fullPath = path.join(REPO_ROOT, filename);
      assert.ok(existsSync(fullPath), `missing required ${filename}`);
      const content = readFileSync(fullPath, "utf8");
      assert.ok(content.trim().length > 0);
      assert.equal(PERSONAL_PATH_RE.test(content), false, `${filename} must not contain personal paths`);
      assert.equal(/img\.shields\.io|shields\.io\/badge/i.test(content), false, `${filename} must not contain badges`);
      assert.equal(/^##\s+(?:changelog|contributing|license)\b/im.test(content), false, `${filename} must not have changelog/contributing/license sections`);
    }

    const readmePath = path.join(REPO_ROOT, "README.md");
    assert.ok(existsSync(readmePath), "README.md must exist");
    const readme = readFileSync(readmePath, "utf8");
    assert.equal(PERSONAL_PATH_RE.test(readme), false, "README.md must not contain personal paths");

    // Verify every relative markdown link/image target in README.md resolves to an existing file.
    const localTargets = Array.from(readme.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g))
      .map((m) => m[1])
      .filter((target) => !/^(?:https?:|mailto:|#)/i.test(target));
    assert.ok(localTargets.length > 0, "README.md should reference local showcase assets");
    for (const target of localTargets) {
      const cleanTarget = target.split("#")[0];
      assert.ok(
        existsSync(path.join(REPO_ROOT, cleanTarget)),
        `README.md links to missing local file "${cleanTarget}"`,
      );
    }
  });
});
