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
