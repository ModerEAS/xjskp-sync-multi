import test from "node:test";
import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  auditGameCodeCompatibility,
  collectProductionInterfaceReferences,
  extractGameSchemas,
} from "./game-code-compatibility.mjs";

test("extracts production interfaces while excluding tests and packaged artifacts", async (t) => {
  const sourceDir = await fsp.mkdtemp(path.join(os.tmpdir(), "xjskp-code-compat-"));
  t.after(() => fsp.rm(sourceDir, { recursive: true, force: true }));
  await fsp.mkdir(path.join(sourceDir, "runtime"));
  await fsp.mkdir(path.join(sourceDir, "feature"));
  await fsp.writeFile(path.join(sourceDir, "feature", "run.mjs"), 'call("gs.usrLand.plant"); call(`gs.freeWater.recv`);', "utf8");
  await fsp.writeFile(path.join(sourceDir, "feature", "run.test.mjs"), 'call("gs.test.only")', "utf8");
  await fsp.writeFile(path.join(sourceDir, "runtime", "old.js"), 'call("gs.runtime.old")', "utf8");

  assert.deepEqual(collectProductionInterfaceReferences({ sourceDir }), ["gs.freeWater.recv", "gs.usrLand.plant"]);
});

test("fails closed when a production interface is removed but accepts a dynamic interface proven by IArg schema", () => {
  const baseline = gameSource({
    interfaces: ["gs.usrLand.plant"],
    schemas: baseSchemas(),
  });
  const removed = gameSource({ schemas: baseSchemas() });
  const removedAudit = auditGameCodeCompatibility({
    baselineGameJsSource: baseline,
    candidateGameJsSource: removed,
    interfaces: ["gs.usrLand.plant"],
    requiredSchemas: ["G.ISyncData"],
  });
  assert.equal(removedAudit.status, "incompatible");
  assert.match(removedAudit.reasons.join("\n"), /removed-interface:gs\.usrLand\.plant/);

  const dynamic = gameSource({
    schemas: {
      ...baseSchemas(),
      "G.GS.usrLandIface.IArg_plant": { landId: 0, flowerId: 1 },
    },
  });
  const dynamicAudit = auditGameCodeCompatibility({
    baselineGameJsSource: baseline,
    candidateGameJsSource: dynamic,
    interfaces: ["gs.usrLand.plant"],
    requiredSchemas: ["G.ISyncData"],
  });
  assert.equal(dynamicAudit.status, "compatible");
  assert.equal(dynamicAudit.interfaces.provenByIArg.includes("gs.usrLand.plant"), true);
});

test("fails on required or reachable schema removal and field index or type drift", () => {
  const baselineSchemas = baseSchemas();
  for (const [label, mutate, reasonPattern] of [
    ["root removed", (schemas) => delete schemas["G.ISyncData"], /missing-schema:G\.ISyncData/],
    ["dependency removed", (schemas) => delete schemas["G.IUsr"], /missing-schema:G\.IUsr/],
    ["index changed", (schemas) => { schemas["G.IUsr"].level = "9:number"; }, /schema-field-index-changed:G\.IUsr\.level/],
    ["type changed", (schemas) => { schemas["G.IUsr"].level = "1:string"; }, /schema-field-type-changed:G\.IUsr\.level/],
  ]) {
    const candidateSchemas = structuredClone(baselineSchemas);
    mutate(candidateSchemas);
    const audit = auditGameCodeCompatibility({
      baselineGameJsSource: gameSource({ schemas: baselineSchemas }),
      candidateGameJsSource: gameSource({ schemas: candidateSchemas }),
      interfaces: [],
      requiredSchemas: ["G.ISyncData"],
    });
    assert.equal(audit.status, "incompatible", label);
    assert.match(audit.reasons.join("\n"), reasonPattern, label);
  }
});

test("allows additive interfaces, schemas, and fields without weakening existing contracts", () => {
  const candidateSchemas = {
    ...baseSchemas(),
    "G.IAdded": { id: 0 },
  };
  candidateSchemas["G.IUsr"].nickname = "2:string";
  const audit = auditGameCodeCompatibility({
    baselineGameJsSource: gameSource({ schemas: baseSchemas() }),
    candidateGameJsSource: gameSource({ interfaces: ["gs.newFeature.enter"], schemas: candidateSchemas }),
    interfaces: [],
    requiredSchemas: ["G.ISyncData"],
  });
  assert.equal(audit.status, "compatible");
  assert.deepEqual(audit.reasons, []);
});

// 回归：契约里 evidence==="reference" 的接口是本工程内部"权威快照"标识符，
// 从不发送请求，客户端包里必然既无字面量也无 IArg schema（见 automation-game-contract.mjs 注释）。
// 旧实现在 auditGameCodeCompatibility 里没有排除它们，导致任何一对新旧包都恒为 incompatible，
// 版本升级门禁（game-release-candidate-sync）实际上永远过不去。这里钉死"必须排除"。
test("reference-only contract interfaces never count as unverified", () => {
  const source = gameSource({ schemas: baseSchemas() });
  const audit = auditGameCodeCompatibility({
    baselineGameJsSource: source,
    candidateGameJsSource: source,
    interfaces: ["gs.orderCustomer.enter"],
    referenceInterfaces: ["gs.orderCustomer.enter"],
    requiredSchemas: ["G.ISyncData"],
  });
  assert.equal(audit.status, "compatible");
  assert.deepEqual(audit.reasons, []);
  assert.deepEqual(audit.interfaces.unverified, []);
  assert.deepEqual(audit.interfaces.reference, ["gs.orderCustomer.enter"]);

  // 未列入 reference 的同一接口仍必须按"包里查不到"判不兼容（不能靠接口名白名单放水）。
  const strict = auditGameCodeCompatibility({
    baselineGameJsSource: source,
    candidateGameJsSource: source,
    interfaces: ["gs.orderCustomer.enter"],
    requiredSchemas: ["G.ISyncData"],
  });
  assert.equal(strict.status, "incompatible");
  assert.match(strict.reasons.join("\n"), /unverified-interface:gs\.orderCustomer\.enter/);
});

// 真实案例（530.0.16，为紫打call）：客户端 ActYzCallCtrl 在 ctor_b 里设 this._ifaceName="actYzCall"，
// dailyRecv 里用 request2("gs."+this._ifaceName+".dailyRecv",{batchId:e},…) 动态拼接口名，
// 客户端包里没有连续字面量、也没有同名 IArg schema。契约里标记 evidence==="composed" 的接口
// 只按「_ifaceName 赋值 + 动态拼接口名」验证；没标记的接口仍按字面量/schema 判定，不能放水。
test("composed interfaces are verified by controller _ifaceName evidence, not literal or IArg schema", () => {
  const composed = composedSource("actYzCall");
  const baseline = gameSource({ interfaces: ["gs.usrLand.plant"], schemas: baseSchemas() }) + composed;
  const options = {
    interfaces: ["gs.usrLand.plant", "gs.actYzCall.dailyRecv"],
    composedInterfaces: ["gs.actYzCall.dailyRecv"],
    requiredSchemas: ["G.ISyncData"],
  };
  const ok = auditGameCodeCompatibility({
    baselineGameJsSource: baseline,
    candidateGameJsSource: baseline,
    ...options,
  });
  assert.equal(ok.status, "compatible");
  assert.deepEqual(ok.reasons, []);
  assert.deepEqual(ok.interfaces.composed, ["gs.actYzCall.dailyRecv"]);

  const removed = auditGameCodeCompatibility({
    baselineGameJsSource: baseline,
    candidateGameJsSource: gameSource({ interfaces: ["gs.usrLand.plant"], schemas: baseSchemas() }),
    ...options,
  });
  assert.equal(removed.status, "incompatible");
  assert.match(removed.reasons.join("\n"), /removed-interface:gs\.actYzCall\.dailyRecv/);

  const strict = auditGameCodeCompatibility({
    baselineGameJsSource: baseline,
    candidateGameJsSource: baseline,
    interfaces: ["gs.actYzCall.dailyRecv"],
    requiredSchemas: ["G.ISyncData"],
  });
  assert.equal(strict.status, "incompatible");
  assert.match(strict.reasons.join("\n"), /unverified-interface:gs\.actYzCall\.dailyRecv/);
});

test("extractGameSchemas fails closed on malformed required schema declarations", () => {
  const source = 'mo.DS.setSingle("G.ISyncData",{usr:"0:G.IUsr"});';
  assert.deepEqual(extractGameSchemas(source)["G.ISyncData"], { usr: "0:G.IUsr" });
  const audit = auditGameCodeCompatibility({
    baselineGameJsSource: source,
    candidateGameJsSource: 'mo.DS.setSingle("G.ISyncData",notAStandaloneObject);',
    interfaces: [],
    requiredSchemas: ["G.ISyncData"],
  });
  assert.equal(audit.status, "incompatible");
  assert.match(audit.reasons.join("\n"), /missing-schema:G\.ISyncData/);
});

function baseSchemas() {
  return {
    "G.ISyncData": { usr: "0:G.IUsr" },
    "G.IUsr": { id: "0:number", level: "1:number" },
  };
}

function gameSource({ interfaces = [], schemas = {} } = {}) {
  return [
    ...interfaces.map((value) => `register(${JSON.stringify(value)});`),
    ...Object.entries(schemas).map(([name, value]) => `mo.DS.setSingle(${JSON.stringify(name)},${JSON.stringify(value)});`),
  ].join("");
}

function composedSource(ifaceName) {
  return `function C(){this._ifaceName=${JSON.stringify(ifaceName)}}C.prototype.dailyRecv=function(e,r,n){this.request2("gs."+this._ifaceName+".dailyRecv",{batchId:e},r,n)};`;
}
