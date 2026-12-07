import assert from "node:assert/strict";
import test from "node:test";

import {
  capturedCredentialFields,
  planCapturedCredentialWrite,
} from "./system/alipay-credential-merge.mjs";

const CAPTURED = {
  ctoken: "bigfish_ctoken_new",
  pcUserId: "9000000000000001",
  pcToken: "pc-token-new",
};

test("扫码只能读到三项时，BABI_TOKEN / OPEN_ID 沿用档案旧值", () => {
  const plan = planCapturedCredentialWrite({
    captured: CAPTURED,
    existing: {
      CTOKEN: "bigfish_ctoken_old",
      PC_USER_ID: "9000000000000001",
      PC_TOKEN: "pc-token-old",
      BABI_TOKEN: "babi-old",
      OPEN_ID: "open-id-old",
    },
  });

  assert.deepEqual(plan.credentials, {
    CTOKEN: "bigfish_ctoken_new",
    PC_USER_ID: "9000000000000001",
    PC_TOKEN: "pc-token-new",
    BABI_TOKEN: "babi-old",
    OPEN_ID: "open-id-old",
  });
  assert.deepEqual(plan.capturedFields, ["CTOKEN", "PC_USER_ID", "PC_TOKEN"]);
  assert.deepEqual(plan.preservedFields, ["BABI_TOKEN", "OPEN_ID"]);
  assert.deepEqual(plan.derivedFields, []);
  assert.deepEqual(plan.missingFields, []);
});

test("档案缺 BABI_TOKEN / OPEN_ID 时才用现场换发结果补齐", () => {
  const plan = planCapturedCredentialWrite({
    captured: CAPTURED,
    existing: { CTOKEN: "old", PC_USER_ID: "9000000000000001", PC_TOKEN: "old" },
    derived: { babiToken: "babi-derived", openId: "open-derived" },
  });

  assert.equal(plan.credentials.BABI_TOKEN, "babi-derived");
  assert.equal(plan.credentials.OPEN_ID, "open-derived");
  assert.deepEqual(plan.derivedFields, ["BABI_TOKEN", "OPEN_ID"]);
  assert.deepEqual(plan.missingFields, []);
});

test("档案已有旧值时优先保留旧值，不被换发结果覆盖", () => {
  const plan = planCapturedCredentialWrite({
    captured: CAPTURED,
    existing: { BABI_TOKEN: "babi-old", OPEN_ID: "open-old" },
    derived: { babiToken: "babi-derived", openId: "open-derived" },
  });

  assert.equal(plan.credentials.BABI_TOKEN, "babi-old");
  assert.equal(plan.credentials.OPEN_ID, "open-old");
  assert.deepEqual(plan.derivedFields, []);
});

test("换发结果为空时不写入空值，并如实报告缺失字段", () => {
  const plan = planCapturedCredentialWrite({
    captured: CAPTURED,
    existing: {},
    derived: { babiToken: "", openId: undefined },
  });

  assert.deepEqual(Object.keys(plan.credentials).sort(), ["CTOKEN", "PC_TOKEN", "PC_USER_ID"]);
  for (const value of Object.values(plan.credentials)) {
    assert.ok(String(value).trim(), "凭据字段不允许是空字符串");
  }
  assert.deepEqual(plan.missingFields, ["BABI_TOKEN", "OPEN_ID"]);
});

test("页面某个字段读空时保留旧值，不把旧值写成空", () => {
  const plan = planCapturedCredentialWrite({
    captured: { ctoken: "", pcUserId: "9000000000000001", pcToken: "  " },
    existing: {
      CTOKEN: "bigfish_ctoken_old",
      PC_USER_ID: "9000000000000001",
      PC_TOKEN: "pc-token-old",
      BABI_TOKEN: "babi-old",
      OPEN_ID: "open-id-old",
    },
  });

  assert.equal(plan.credentials.CTOKEN, "bigfish_ctoken_old");
  assert.equal(plan.credentials.PC_TOKEN, "pc-token-old");
  assert.deepEqual(plan.capturedFields, ["PC_USER_ID"]);
  assert.deepEqual(plan.missingFields, []);
});

test("全新账号且换发失败时，缺失字段被完整报告出来", () => {
  const plan = planCapturedCredentialWrite({ captured: CAPTURED });
  assert.deepEqual(plan.missingFields, ["BABI_TOKEN", "OPEN_ID"]);
  assert.equal(plan.credentials.BABI_TOKEN, undefined);
  assert.equal(plan.credentials.OPEN_ID, undefined);
});

test("capturedCredentialFields 只映射页面真实存在的三项并去掉空白", () => {
  assert.deepEqual(capturedCredentialFields(CAPTURED), {
    CTOKEN: "bigfish_ctoken_new",
    PC_USER_ID: "9000000000000001",
    PC_TOKEN: "pc-token-new",
  });
  assert.deepEqual(capturedCredentialFields({}), {});
  assert.deepEqual(capturedCredentialFields({ ctoken: " a ", pcUserId: "", pcToken: "b" }), {
    CTOKEN: "a",
    PC_TOKEN: "b",
  });
});
