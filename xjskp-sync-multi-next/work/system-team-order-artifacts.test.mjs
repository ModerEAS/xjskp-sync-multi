import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const artifactModule = await import("./system/team-order-artifacts.mjs").catch(() => ({}));
const { isSafeTeamOrderHtmlName, listTeamOrderArtifacts } = artifactModule;

test("listTeamOrderArtifacts returns newest files with bounded pagination", async (t) => {
  assert.equal(typeof listTeamOrderArtifacts, "function");
  const dir = await mkdtemp(path.join(tmpdir(), "team-order-artifacts-page-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const runIds = [
    "111111111111111111111111",
    "222222222222222222222222",
    "333333333333333333333333",
    "444444444444444444444444",
    "555555555555555555555555",
  ];
  for (let index = 1; index <= 5; index += 1) {
    const runId = runIds[index - 1];
    await writeFile(path.join(dir, `${runId}.json`), JSON.stringify({
      runId,
      profileId: "p1",
      startedAt: `2026-07-2${index}T00:00:00.000Z`,
      finishedAt: index === 5 ? null : `2026-07-2${index}T00:01:00.000Z`,
      finalStatus: index === 5 ? "running" : "completed",
      serverOrderNum: index + 10,
      completedOrderCount: index + 9,
      paidRenewAvailable: index === 4,
      paidRenewSkipped: index === 4,
      htmlFile: `team-order-2026072${index}T000000000Z-${runId}.html`,
    }), "utf8");
  }

  const page = await listTeamOrderArtifacts(dir, { page: 2, pageSize: 2 });

  assert.deepEqual(page.items.map((item) => item.runId), [
    "333333333333333333333333",
    "222222222222222222222222",
  ]);
  assert.equal(page.page, 2);
  assert.equal(page.pageSize, 2);
  assert.equal(page.total, 5);
  assert.equal(page.items[0].serverOrderNum, 13);
  assert.equal(page.items[0].completedOrderCount, 12);
  assert.equal(page.summary.recent.paidRenewAvailable, true);
  assert.equal(page.summary.recent.paidRenewSkipped, true);
  assert.deepEqual({
    current: page.summary?.current?.runId,
    recent: page.summary?.recent?.runId,
  }, {
    current: undefined,
    recent: "444444444444444444444444",
  });

  const bounded = await listTeamOrderArtifacts(dir, { page: -100, pageSize: 500 });
  assert.equal(bounded.page, 1);
  assert.equal(bounded.pageSize, 50);

  const defaults = await listTeamOrderArtifacts(dir, { page: null, pageSize: null });
  assert.equal(defaults.page, 1);
  assert.equal(defaults.pageSize, 20);
});

test("listTeamOrderArtifacts keeps a damaged ledger as a readError item", async (t) => {
  assert.equal(typeof listTeamOrderArtifacts, "function");
  const dir = await mkdtemp(path.join(tmpdir(), "team-order-artifacts-damaged-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(path.join(dir, "666666666666666666666666.json"), "{not-json", "utf8");

  const page = await listTeamOrderArtifacts(dir, { page: 1, pageSize: 20 });

  assert.equal(page.total, 1);
  assert.equal(page.items[0].runId, "666666666666666666666666");
  assert.equal(page.items[0].readError, true);
  assert.equal(page.items[0].htmlName, null);
});

test("listTeamOrderArtifacts keeps an unknown server order number unknown", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "team-order-artifacts-unknown-order-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const runId = "777777777777777777777777";
  await writeFile(path.join(dir, `${runId}.json`), JSON.stringify({
    runId,
    profileId: "p1",
    startedAt: "2026-07-24T00:00:00.000Z",
    finishedAt: "2026-07-24T00:01:00.000Z",
    finalStatus: "completed",
    serverOrderNum: null,
    completedOrderCount: null,
    htmlFile: `team-order-20260724T000000000Z-${runId}.html`,
  }), "utf8");

  const page = await listTeamOrderArtifacts(dir);

  assert.equal(page.items[0].serverOrderNum, null);
  assert.equal(page.items[0].completedOrderCount, null);
});

test("listTeamOrderArtifacts does not count an inventory shortage as an error", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "team-order-artifacts-shortage-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const runId = "888888888888888888888888";
  await writeFile(path.join(dir, `${runId}.json`), JSON.stringify({
    runId,
    profileId: "p1",
    startedAt: "2026-07-24T00:00:00.000Z",
    finishedAt: "2026-07-24T00:01:00.000Z",
    finalStatus: "completed",
    htmlFile: `team-order-20260724T000000000Z-${runId}.html`,
    events: [
      {
        action: "inventory-shortage",
        status: "failure",
        inventoryShortage: true,
      },
      {
        action: "refresh",
        status: "success",
      },
    ],
  }), "utf8");

  const page = await listTeamOrderArtifacts(dir);

  assert.equal(page.items[0].refreshedCount, 1);
  assert.equal(page.items[0].inventoryShortageCount, 1);
  assert.equal(page.items[0].errorCount, 0);
});

test("listTeamOrderArtifacts never links mismatched JSON ledger and HTML identities", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "team-order-artifacts-identity-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(path.join(dir, "aaaaaaaaaaaaaaaaaaaaaaaa.json"), JSON.stringify({
    runId: "bbbbbbbbbbbbbbbbbbbbbbbb",
    profileId: "p1",
    startedAt: "2026-07-24T00:00:00.000Z",
    htmlFile: "team-order-20260724T000000000Z-bbbbbbbbbbbbbbbbbbbbbbbb.html",
  }), "utf8");
  await writeFile(path.join(dir, "cccccccccccccccccccccccc.json"), JSON.stringify({
    runId: "cccccccccccccccccccccccc",
    profileId: "p1",
    startedAt: "2026-07-25T00:00:00.000Z",
    htmlFile: "team-order-20260725T000000000Z-dddddddddddddddddddddddd.html",
  }), "utf8");

  const page = await listTeamOrderArtifacts(dir, { page: 1, pageSize: 20 });

  assert.equal(page.total, 2);
  assert.deepEqual(page.items.map((item) => item.runId), [
    "cccccccccccccccccccccccc",
    "aaaaaaaaaaaaaaaaaaaaaaaa",
  ]);
  assert.equal(page.items.every((item) => item.readError === true), true);
  assert.equal(page.items.every((item) => item.htmlName === null), true);
});

test("listTeamOrderArtifacts rejects an epoch HTML identity when startedAt is missing", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "team-order-artifacts-missing-time-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const runId = "eeeeeeeeeeeeeeeeeeeeeeee";
  await writeFile(path.join(dir, `${runId}.json`), JSON.stringify({
    runId,
    profileId: "p1",
    startedAt: null,
    htmlFile: `team-order-19700101T000000000Z-${runId}.html`,
  }), "utf8");

  const page = await listTeamOrderArtifacts(dir, { page: 1, pageSize: 20 });

  assert.equal(page.items[0].readError, true);
  assert.equal(page.items[0].htmlName, null);
});

test("isSafeTeamOrderHtmlName accepts only the strict archive HTML shape", () => {
  assert.equal(typeof isSafeTeamOrderHtmlName, "function");
  assert.equal(
    isSafeTeamOrderHtmlName("team-order-20260724T000000000Z-abcdef0123456789abcdef01.html"),
    true,
  );
  for (const name of [
    "../secret.html",
    "team-order-20260724T000000000Z-abcdef0123456789abcdef0.html",
    "team-order-20260724T000000000Z-abcdef0123456789abcdef01.htm",
    "team-order-2026-07-24T000000000Z-abcdef0123456789abcdef01.html",
  ]) {
    assert.equal(isSafeTeamOrderHtmlName(name), false, name);
  }
});

test("system UI keeps the newest selected profile when team-order responses finish out of order", async (t) => {
  const harness = await createUiHarness(t);
  harness.startRace();
  const { document, pending } = harness;
  const [p1Card, p2Card] = document.profileCards;
  p1Card.click();
  p2Card.click();
  await flushTasks();

  assert.equal(pending.has("p1:status"), true);
  assert.equal(pending.has("p1:team-orders"), true);
  assert.equal(pending.has("p2:status"), true);
  assert.equal(pending.has("p2:team-orders"), true);

  pending.get("p2:status").resolve(jsonResponse(profileStatus("p2")));
  pending.get("p2:team-orders").resolve(jsonResponse(teamOrderPage("p2", "new-p2")));
  await flushTasks();
  assert.match(document.getElementById("teamOrderArchiveList").innerHTML, /new-p2/);

  pending.get("p1:status").resolve(jsonResponse(profileStatus("p1")));
  pending.get("p1:team-orders").resolve(jsonResponse(teamOrderPage("p1", "stale-p1")));
  await flushTasks();
  assert.match(document.getElementById("teamOrderArchiveList").innerHTML, /new-p2/);
  assert.doesNotMatch(document.getElementById("teamOrderArchiveList").innerHTML, /stale-p1/);
  assert.match(document.getElementById("selectedProfileLabel").textContent, /P2/);
});

test("system UI clears p1 immediately and still renders p2 orders when p2 status fails", async (t) => {
  const harness = await createUiHarness(t);
  const { document, pending } = harness;
  assert.match(document.getElementById("teamOrderArchiveList").innerHTML, /boot-p1/);
  harness.startRace();

  document.profileCards[1].click();

  assert.doesNotMatch(document.getElementById("teamOrderArchiveList").innerHTML, /boot-p1/);
  pending.get("p2:status").reject(new Error("p2 status unavailable"));
  pending.get("p2:team-orders").resolve(jsonResponse(teamOrderPage("p2", "p2-orders-survive")));
  await flushTasks();
  assert.match(document.getElementById("teamOrderArchiveList").innerHTML, /p2-orders-survive/);
  assert.doesNotMatch(document.getElementById("teamOrderArchiveList").innerHTML, /boot-p1/);
});

test("system UI clears p1 and keeps it cleared when p2 team orders fail", async (t) => {
  const harness = await createUiHarness(t);
  const { document, pending } = harness;
  assert.match(document.getElementById("teamOrderArchiveList").innerHTML, /boot-p1/);
  harness.startRace();

  document.profileCards[1].click();

  assert.doesNotMatch(document.getElementById("teamOrderArchiveList").innerHTML, /boot-p1/);
  pending.get("p2:status").resolve(jsonResponse(profileStatus("p2")));
  pending.get("p2:team-orders").reject(new Error("p2 team orders unavailable"));
  await flushTasks();
  assert.doesNotMatch(document.getElementById("teamOrderArchiveList").innerHTML, /boot-p1/);
  assert.match(document.getElementById("teamOrderArchiveList").innerHTML, /加载失败|暂无/);
  assert.match(document.getElementById("selectedProfileLabel").textContent, /P2/);
});

test("system UI page changes replace only list items and keep account summaries", async (t) => {
  const current = teamOrderItem("p1", "account-current", null);
  const recent = teamOrderItem("p1", "account-recent", "2026-07-24T00:01:00.000Z");
  const harness = await createUiHarness(t, {
    bootTeamOrders: {
      page: 1,
      pageSize: 20,
      total: 21,
      items: [current, recent],
      summary: { current, recent },
    },
  });
  const { document, pending } = harness;
  assert.match(document.getElementById("teamOrderCurrent").innerHTML, /account-current/);
  assert.match(document.getElementById("teamOrderRecent").innerHTML, /account-recent/);
  harness.startRace();

  document.getElementById("teamOrderNextButton").click();
  await flushTasks();
  const pageTwoItem = teamOrderItem("p1", "page-two-item", null);
  const wrongSummary = teamOrderItem("p1", "wrong-page-summary", null);
  pending.get("p1:team-orders:2").resolve(jsonResponse({
    page: 2,
    pageSize: 20,
    total: 21,
    items: [pageTwoItem],
    summary: { current: wrongSummary, recent: null },
  }));
  await flushTasks();

  assert.match(document.getElementById("teamOrderArchiveList").innerHTML, /page-two-item/);
  assert.match(document.getElementById("teamOrderCurrent").innerHTML, /account-current/);
  assert.match(document.getElementById("teamOrderRecent").innerHTML, /account-recent/);
  assert.doesNotMatch(document.getElementById("teamOrderCurrent").innerHTML, /wrong-page-summary|page-two-item/);
});

test("system UI renders the calculated final reward stored by team-order archives", async (t) => {
  const recent = {
    ...teamOrderItem("p1", "rewarded-run", "2026-07-24T00:01:00.000Z"),
    reward: {
      calculated: {
        displayed: {
          2: 123,
          11: 456,
        },
      },
    },
  };
  const harness = await createUiHarness(t, {
    bootTeamOrders: {
      page: 1,
      pageSize: 20,
      total: 1,
      items: [recent],
      summary: { current: null, recent },
    },
  });

  const html = harness.document.getElementById("teamOrderRecent").innerHTML;
  assert.match(html, /金币 456/);
  assert.match(html, /经验 123/);
});

class FakeElement {
  constructor(id = "", ownerDocument = null) {
    this.id = id;
    this.ownerDocument = ownerDocument;
    this.dataset = {};
    this.listeners = new Map();
    this.classList = {
      add() {},
      remove() {},
      toggle() {},
    };
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.value = "";
    this.textContent = "";
    this._innerHTML = "";
  }

  set innerHTML(value) {
    this._innerHTML = String(value);
    if (this.id === "profiles") {
      this.ownerDocument.updateProfileCards(this._innerHTML);
    }
  }

  get innerHTML() {
    return this._innerHTML;
  }

  addEventListener(event, handler) {
    const handlers = this.listeners.get(event) || [];
    handlers.push(handler);
    this.listeners.set(event, handlers);
  }

  click() {
    for (const handler of this.listeners.get("click") || []) {
      handler({ target: this });
    }
  }

  showModal() {}
  close() {}
}

class FakeDocument {
  constructor() {
    this.elements = new Map();
    this.profileCards = [];
  }

  getElementById(id) {
    if (!this.elements.has(id)) {
      this.elements.set(id, new FakeElement(id, this));
    }
    return this.elements.get(id);
  }

  querySelectorAll(selector) {
    if (selector === ".profile-card") return this.profileCards;
    return [];
  }

  addEventListener() {}

  updateProfileCards(html) {
    const ids = Array.from(new Set(
      Array.from(html.matchAll(/data-profile-id="([^"]+)"/g), (match) => match[1]),
    ));
    this.profileCards = ids.map((profileId) => {
      const card = new FakeElement("", this);
      card.dataset.profileId = profileId;
      return card;
    });
  }
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function jsonResponse(data, status = 200) {
  const text = JSON.stringify(data);
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return data;
    },
    async text() {
      return text;
    },
  };
}

function profileStatus(profileId) {
  return {
    summary: { profileId },
    gardenStatus: { data: null },
    orderStatus: { data: null },
    logs: [],
  };
}

function teamOrderPage(profileId, runId) {
  const item = teamOrderItem(profileId, runId, null);
  return {
    page: 1,
    pageSize: 20,
    total: 1,
    items: [item],
    summary: { current: item, recent: null },
  };
}

function teamOrderItem(profileId, runId, finishedAt) {
  return {
    runId,
    profileId,
    startedAt: "2026-07-24T00:00:00.000Z",
    finishedAt,
    finalStatus: finishedAt ? "completed" : "running",
    htmlName: "team-order-20260724T000000000Z-aaaaaaaaaaaaaaaaaaaaaaaa.html",
    readError: false,
  };
}

async function flushTasks() {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
}

async function createUiHarness(t, options = {}) {
  const originalDocument = globalThis.document;
  const originalFetch = globalThis.fetch;
  const originalSetInterval = globalThis.setInterval;
  const document = new FakeDocument();
  const pending = new Map();
  let raceMode = false;
  globalThis.document = document;
  globalThis.setInterval = () => 0;
  globalThis.fetch = async (url) => {
    const pathname = String(url);
    if (raceMode) {
      const match = pathname.match(/^\/api\/profiles\/(p1|p2)\/(status|team-orders)/);
      if (match) {
        const page = new URL(pathname, "http://local").searchParams.get("page");
        const key = page && page !== "1"
          ? `${match[1]}:${match[2]}:${page}`
          : `${match[1]}:${match[2]}`;
        const request = deferred();
        pending.set(key, request);
        return request.promise;
      }
    }
    if (pathname === "/api/runtime") {
      return jsonResponse({ activeTasks: [], activeByProfile: {}, lastTaskExits: {}, runningCount: 0 });
    }
    if (pathname === "/api/profiles") {
      return jsonResponse({
        profiles: [
          { id: "p1", label: "P1", hasCredentials: true, settings: {} },
          { id: "p2", label: "P2", hasCredentials: true, settings: {} },
        ],
      });
    }
    if (pathname === "/api/migration/legacy-credentials") {
      return jsonResponse({ exists: false, complete: false });
    }
    if (pathname === "/api/profiles/p1/status") {
      return jsonResponse(profileStatus("p1"));
    }
    if (pathname === "/api/profiles/p1/team-orders?page=1&pageSize=20") {
      return jsonResponse(options.bootTeamOrders || teamOrderPage("p1", "boot-p1"));
    }
    throw new Error(`Unexpected fetch ${pathname}`);
  };
  t.after(() => {
    globalThis.document = originalDocument;
    globalThis.fetch = originalFetch;
    globalThis.setInterval = originalSetInterval;
  });

  await import(`./system/public/app.js?team-order-ui=${Date.now()}-${Math.random()}`);
  return {
    document,
    pending,
    startRace() {
      raceMode = true;
    },
  };
}
