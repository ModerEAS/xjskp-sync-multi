import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";

import { createLocalRequestGuard } from "./system/local-request-guard.mjs";

function request({ host = "127.0.0.1:43722", origin, fetchSite, contentType = "application/json", token, body = "{}" } = {}) {
  const req = Readable.from([Buffer.from(body)]);
  req.headers = {
    host,
    ...(origin ? { origin } : {}),
    ...(fetchSite ? { "sec-fetch-site": fetchSite } : {}),
    ...(contentType ? { "content-type": contentType } : {}),
    ...(token ? { "x-xjskp-session-token": token } : {}),
  };
  return req;
}

test("local request guard accepts a valid local JSON mutation", async () => {
  const guard = createLocalRequestGuard({ token: "fixed-token" });
  const req = request({ origin: "http://127.0.0.1:43722", token: "fixed-token" });
  guard.assertMutation(req, 43722);
  assert.deepEqual(await guard.readJsonBody(req), {});
});

test("local request guard allows a private 10.x LAN host", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token" });
  assert.doesNotThrow(() => guard.assertLocalHost(request({ host: "10.1.2.3:43722" }), 43722));
});

test("local request guard allows private 172.16-31.x LAN hosts", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token" });
  assert.doesNotThrow(() => guard.assertLocalHost(request({ host: "172.16.0.1:43722" }), 43722));
  assert.doesNotThrow(() => guard.assertLocalHost(request({ host: "172.31.255.254:43722" }), 43722));
});

test("local request guard rejects out-of-range 172.x LAN hosts", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token" });
  assert.throws(
    () => guard.assertLocalHost(request({ host: "172.15.1.1:43722" }), 43722),
    (err) => err.statusCode === 403 && err.code === "LOCAL_REQUEST_FORBIDDEN",
  );
  assert.throws(
    () => guard.assertLocalHost(request({ host: "172.32.1.1:43722" }), 43722),
    (err) => err.statusCode === 403 && err.code === "LOCAL_REQUEST_FORBIDDEN",
  );
});

test("local request guard allows a private 192.168.x LAN host", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token" });
  assert.doesNotThrow(() => guard.assertLocalHost(request({ host: "192.168.1.100:43722" }), 43722));
});

test("local request guard rejects a public IP host", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token" });
  assert.throws(
    () => guard.assertLocalHost(request({ host: "8.8.8.8:43722" }), 43722),
    (err) => err.statusCode === 403 && err.code === "LOCAL_REQUEST_FORBIDDEN",
  );
});

test("local request guard rejects a LAN IP with a mismatched port", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token" });
  assert.throws(
    () => guard.assertLocalHost(request({ host: "192.168.1.100:43723" }), 43722),
    (err) => err.statusCode === 403 && err.code === "LOCAL_REQUEST_FORBIDDEN",
  );
});

test("local request guard rejects a domain-style host even on the same port", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token" });
  assert.throws(
    () => guard.assertLocalHost(request({ host: "attacker.invalid:43722" }), 43722),
    (err) => err.statusCode === 403 && err.code === "LOCAL_REQUEST_FORBIDDEN",
  );
});

test("local request guard accepts a LAN-hosted JSON mutation with matching origin", async () => {
  const guard = createLocalRequestGuard({ token: "fixed-token" });
  const req = request({ host: "192.168.1.100:43722", origin: "http://192.168.1.100:43722", token: "fixed-token" });
  guard.assertMutation(req, 43722);
  assert.deepEqual(await guard.readJsonBody(req), {});
});

test("local request guard rejects a cross-site origin", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token" });
  assert.throws(
    () => guard.assertMutation(request({ origin: "https://attacker.example", token: "fixed-token" }), 43722),
    (err) => err.statusCode === 403 && err.code === "LOCAL_REQUEST_FORBIDDEN",
  );
});

test("local request guard rejects cross-site fetch metadata", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token" });
  assert.throws(
    () => guard.assertMutation(request({ fetchSite: "cross-site", token: "fixed-token" }), 43722),
    (err) => err.statusCode === 403 && err.code === "LOCAL_REQUEST_FORBIDDEN",
  );
});

test("local request guard rejects form posts without a session token", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token" });
  assert.throws(
    () => guard.assertMutation(request({ contentType: "application/x-www-form-urlencoded", token: null }), 43722),
    (err) => err.statusCode === 415 && err.code === "JSON_CONTENT_TYPE_REQUIRED",
  );
});

test("local request guard rejects bodies larger than 256 KiB", async () => {
  const guard = createLocalRequestGuard({ token: "fixed-token", maxBodyBytes: 256 * 1024 });
  const req = request({ token: "fixed-token", body: "x".repeat(256 * 1024 + 1) });
  await assert.rejects(
    () => guard.readJsonBody(req),
    (err) => err.statusCode === 413 && err.code === "REQUEST_BODY_TOO_LARGE",
  );
});

test("local request guard reports malformed JSON as a 400", async () => {
  const guard = createLocalRequestGuard({ token: "fixed-token" });
  const req = request({ token: "fixed-token", body: "{" });
  await assert.rejects(
    () => guard.readJsonBody(req),
    (err) => err.statusCode === 400 && err.code === "INVALID_JSON_BODY",
  );
});

test("local request guard whitelist entry with exact port allows only that port", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token", allowedHosts: ["100.110.1.2:43722"] });
  assert.doesNotThrow(() => guard.assertLocalHost(request({ host: "100.110.1.2:43722" }), 43722));
  assert.throws(
    () => guard.assertLocalHost(request({ host: "100.110.1.2:9999" }), 43722),
    (err) => err.statusCode === 403 && err.code === "LOCAL_REQUEST_FORBIDDEN",
  );
});

test("local request guard portless whitelist entry allows any port", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token", allowedHosts: ["100.110.1.2"] });
  assert.doesNotThrow(() => guard.assertLocalHost(request({ host: "100.110.1.2:43722" }), 43722));
  assert.doesNotThrow(() => guard.assertLocalHost(request({ host: "100.110.1.2:8888" }), 43722));
});

test("local request guard whitelists a domain host case-insensitively", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token", allowedHosts: ["xxx.jdxb.com:43722"] });
  assert.doesNotThrow(() => guard.assertLocalHost(request({ host: "xxx.jdxb.com:43722" }), 43722));
  assert.doesNotThrow(() => guard.assertLocalHost(request({ host: "XXX.JDXB.COM:43722" }), 43722));
});

test("local request guard portless whitelist entry matches a portless host", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token", allowedHosts: ["xxx.jdxb.com"] });
  assert.doesNotThrow(() => guard.assertLocalHost(request({ host: "xxx.jdxb.com" }), 43722));
  assert.doesNotThrow(() => guard.assertLocalHost(request({ host: "xxx.jdxb.com:8080" }), 43722));
});

test("local request guard keeps rejecting CGN hosts not on the whitelist", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token", allowedHosts: ["100.110.1.2:43722"] });
  assert.throws(
    () => guard.assertLocalHost(request({ host: "100.110.1.3:43722" }), 43722),
    (err) => err.statusCode === 403 && err.code === "LOCAL_REQUEST_FORBIDDEN",
  );
});

test("local request guard keeps rejecting CGN hosts when no whitelist is configured", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token" });
  assert.throws(
    () => guard.assertLocalHost(request({ host: "100.110.1.2:43722" }), 43722),
    (err) => err.statusCode === 403 && err.code === "LOCAL_REQUEST_FORBIDDEN",
  );
});

test("local request guard allows a whitelisted CGN host mutation with matching origin", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token", allowedHosts: ["100.110.1.2:43722"] });
  const req = request({ host: "100.110.1.2:43722", origin: "http://100.110.1.2:43722", token: "fixed-token" });
  assert.doesNotThrow(() => guard.assertMutation(req, 43722));
});

test("local request guard setAllowedHosts applies a new whitelist immediately", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token" });
  assert.throws(
    () => guard.assertLocalHost(request({ host: "100.110.1.2:43722" }), 43722),
    (err) => err.statusCode === 403 && err.code === "LOCAL_REQUEST_FORBIDDEN",
  );
  guard.setAllowedHosts(["100.110.1.2"]);
  assert.doesNotThrow(() => guard.assertLocalHost(request({ host: "100.110.1.2:43722" }), 43722));
});

test("local request guard setAllowedHosts with an empty list restores rejection", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token", allowedHosts: ["100.110.1.2"] });
  assert.doesNotThrow(() => guard.assertLocalHost(request({ host: "100.110.1.2:43722" }), 43722));
  guard.setAllowedHosts([]);
  assert.throws(
    () => guard.assertLocalHost(request({ host: "100.110.1.2:43722" }), 43722),
    (err) => err.statusCode === 403 && err.code === "LOCAL_REQUEST_FORBIDDEN",
  );
});
