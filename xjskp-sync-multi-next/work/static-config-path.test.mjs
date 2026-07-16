import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  findLatestStaticConfigPath,
  parseStaticConfigVersion,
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
