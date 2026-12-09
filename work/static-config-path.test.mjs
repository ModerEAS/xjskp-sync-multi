import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  findLatestStaticConfigPath,
  parseStaticConfigVersion,
  requirePackageReferencedStaticConfigFile,
} from "./static-config-path.mjs";

test("parseStaticConfigVersion extracts numeric and hex-like versions", () => {
  assert.equal(parseStaticConfigVersion("work/g-data.29829.text"), 29829);
  assert.equal(parseStaticConfigVersion("C:/tmp/g-data.69b61.text"), 0x69b61);
  assert.equal(parseStaticConfigVersion("work/not-data.text"), null);
});

test("findLatestStaticConfigPath selects the highest local g-data version", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xjskp-static-config-"));
  try {
    fs.writeFileSync(path.join(dir, "g-data.29829.text"), "{}", "utf8");
    fs.writeFileSync(path.join(dir, "g-data.69b61.text"), "{}", "utf8");
    fs.writeFileSync(path.join(dir, "g-data.00010.text"), "{}", "utf8");
    fs.writeFileSync(path.join(dir, "g-data.bad-version.json"), "{}", "utf8");

    assert.equal(
      findLatestStaticConfigPath({ dir }),
      path.join(dir, "g-data.69b61.text"),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("findLatestStaticConfigPath prefers current package referenced g-data over higher stale local version", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xjskp-static-config-package-"));
  try {
    const tarDir = path.join(dir, "game-pkg-latest", "tar");
    fs.mkdirSync(tarDir, { recursive: true });
    fs.writeFileSync(
      path.join(tarDir, "modules.json"),
      JSON.stringify({ main: ["assets/resources/index.bce02.js"] }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(dir, "resources-config-bce02.json"),
      JSON.stringify({
        paths: {
          2975: ["mo/zh/data/g-data", 0, 1],
        },
        versions: {
          native: [2975, "6cfce"],
        },
      }),
      "utf8",
    );
    fs.writeFileSync(path.join(dir, "g-data.6cfce.text"), "{}", "utf8");
    fs.writeFileSync(path.join(dir, "g-data.fe15e.text"), "{}", "utf8");

    assert.equal(
      findLatestStaticConfigPath({ dir }),
      path.join(dir, "g-data.6cfce.text"),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("findLatestStaticConfigPath prefers the verified active data pointer over the local package", () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "xjskp-static-config-active-"));
  const dir = path.join(rootDir, "work");
  try {
    const tarDir = path.join(dir, "game-pkg-latest", "tar");
    fs.mkdirSync(tarDir, { recursive: true });
    fs.writeFileSync(
      path.join(tarDir, "modules.json"),
      JSON.stringify({ main: ["assets/resources/index.bce02.js"] }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(dir, "resources-config-bce02.json"),
      JSON.stringify({
        paths: { 2975: ["mo/zh/data/g-data", 0, 1] },
        versions: { native: [2975, "6cfce"] },
      }),
      "utf8",
    );
    fs.writeFileSync(path.join(dir, "g-data.6cfce.text"), "{}", "utf8");
    writeActiveBundleSync(rootDir, "2f3f6");

    assert.equal(
      findLatestStaticConfigPath({ dir, rootDir }),
      path.join(rootDir, "runtime", "game-data", "versions", "2f3f6", "g-data.2f3f6.text"),
    );
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test("findLatestStaticConfigPath falls back when the active pointer is incomplete", () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "xjskp-static-config-invalid-active-"));
  const dir = path.join(rootDir, "work");
  try {
    fs.mkdirSync(path.join(rootDir, "runtime", "status"), { recursive: true });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(rootDir, "runtime", "status", "game-data-active.json"),
      JSON.stringify({ schemaVersion: 1, activeDataVersion: "missing" }),
      "utf8",
    );
    fs.writeFileSync(path.join(dir, "g-data.69b61.text"), "{}", "utf8");

    assert.equal(
      findLatestStaticConfigPath({ dir, rootDir }),
      path.join(dir, "g-data.69b61.text"),
    );
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test("findLatestStaticConfigPath falls back to the bundled baseline", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xjskp-static-config-empty-"));
  try {
    assert.equal(
      findLatestStaticConfigPath({ dir }),
      path.join(dir, "g-data.69b61.text"),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// 回归：包引用可解析、但本地缺那份 g-data 时，绝不能退回"按 token 取最大"去冒充基线
// （2026-12-09 巡检里 fe15e 就是这样把控制台数据兼容性误报成 incompatible 的）。
test("strict resolution refuses to guess a baseline when the package-referenced g-data is missing", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xjskp-static-config-missing-ref-"));
  try {
    const tarDir = path.join(dir, "game-pkg-latest", "tar");
    fs.mkdirSync(tarDir, { recursive: true });
    fs.writeFileSync(
      path.join(tarDir, "modules.json"),
      JSON.stringify({ main: ["assets/resources/index.5447a.js"] }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(dir, "resources-config-5447a.json"),
      JSON.stringify({
        paths: { 4271: ["mo/zh/data/g-data", 0, 1] },
        versions: { native: [4271, "35eb7"] },
      }),
      "utf8",
    );
    // 只放一份"token 更大"的陈旧数据，包引用的 35eb7 缺席。
    fs.writeFileSync(path.join(dir, "g-data.fe15e.text"), "{}", "utf8");

    // 宽松解析保持旧行为（向后兼容），供业务默认值链路使用。
    assert.equal(
      findLatestStaticConfigPath({ dir }),
      path.join(dir, "g-data.fe15e.text"),
    );

    // 严格解析必须失败，并说清楚缺的是哪个文件。
    assert.throws(
      () => requirePackageReferencedStaticConfigFile(dir),
      (error) => error?.code === "STATIC_CONFIG_PACKAGE_REFERENCE_MISSING"
        && String(error.message).includes("g-data.35eb7.text"),
    );
    assert.throws(
      () => findLatestStaticConfigPath({ dir, strictPackageReference: true }),
      (error) => error?.code === "STATIC_CONFIG_PACKAGE_REFERENCE_MISSING",
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("strict resolution still returns the package-referenced file and tolerates missing package metadata", () => {
  const withReference = fs.mkdtempSync(path.join(os.tmpdir(), "xjskp-static-config-strict-ok-"));
  const withoutMetadata = fs.mkdtempSync(path.join(os.tmpdir(), "xjskp-static-config-strict-legacy-"));
  try {
    const tarDir = path.join(withReference, "game-pkg-latest", "tar");
    fs.mkdirSync(tarDir, { recursive: true });
    fs.writeFileSync(
      path.join(tarDir, "modules.json"),
      JSON.stringify({ main: ["assets/resources/index.5447a.js"] }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(withReference, "resources-config-5447a.json"),
      JSON.stringify({
        paths: { 4271: ["mo/zh/data/g-data", 0, 1] },
        versions: { native: [4271, "35eb7"] },
      }),
      "utf8",
    );
    fs.writeFileSync(path.join(withReference, "g-data.35eb7.text"), "{}", "utf8");
    fs.writeFileSync(path.join(withReference, "g-data.fe15e.text"), "{}", "utf8");
    assert.equal(
      requirePackageReferencedStaticConfigFile(withReference),
      "g-data.35eb7.text",
    );
    assert.equal(
      findLatestStaticConfigPath({ dir: withReference, strictPackageReference: true }),
      path.join(withReference, "g-data.35eb7.text"),
    );

    // 没有任何包元信息时，严格模式也不能报错，继续走既有 token 兜底。
    fs.writeFileSync(path.join(withoutMetadata, "g-data.29829.text"), "{}", "utf8");
    assert.equal(
      requirePackageReferencedStaticConfigFile(withoutMetadata),
      "g-data.29829.text",
    );
  } finally {
    fs.rmSync(withReference, { recursive: true, force: true });
    fs.rmSync(withoutMetadata, { recursive: true, force: true });
  }
});

function writeActiveBundleSync(rootDir, dataVersion) {
  const versionDir = path.join(rootDir, "runtime", "game-data", "versions", dataVersion);
  fs.mkdirSync(versionDir, { recursive: true });
  fs.mkdirSync(path.join(rootDir, "runtime", "status"), { recursive: true });
  const configFile = `g-data.${dataVersion}.text`;
  const configText = "{}";
  const flowerNamesText = "{}";
  const compatibilityReportText = JSON.stringify({ schemaVersion: 1, dataVersion, status: "compatible" });
  fs.writeFileSync(path.join(versionDir, configFile), configText, "utf8");
  fs.writeFileSync(path.join(versionDir, "flower-names.json"), flowerNamesText, "utf8");
  fs.writeFileSync(
    path.join(versionDir, "compatibility-report.json"),
    compatibilityReportText,
    "utf8",
  );
  fs.writeFileSync(
    path.join(versionDir, "manifest.json"),
    JSON.stringify({
      schemaVersion: 1,
      dataVersion,
      sourceCodeVersion: "400.0.15",
      configFile,
      flowerNamesFile: "flower-names.json",
      compatibilityReportFile: "compatibility-report.json",
      compatibilityStatus: "compatible",
      files: {
        [configFile]: fileEvidence(configText),
        "flower-names.json": fileEvidence(flowerNamesText),
        "compatibility-report.json": fileEvidence(compatibilityReportText),
      },
    }),
    "utf8",
  );
  fs.writeFileSync(
    path.join(rootDir, "runtime", "status", "game-data-active.json"),
    JSON.stringify({ schemaVersion: 1, activeDataVersion: dataVersion }),
    "utf8",
  );
}

function fileEvidence(text) {
  return {
    bytes: Buffer.byteLength(text),
    sha256: crypto.createHash("sha256").update(text).digest("hex"),
  };
}
