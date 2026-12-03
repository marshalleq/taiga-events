/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 *
 * Copyright (c) 2021-present Kaleidos INC
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");

process.env.SECRET = "test-secret";
process.env.TAIGA_API_URL = "http://taiga-back:8000";
const { resolveRoutingKey } = require("../src/authorisation");

const token = jwt.sign({ user_id: 7, token_type: "access" }, process.env.SECRET);
const otherUsersToken = jwt.sign({ user_id: 999, token_type: "access" }, process.env.SECRET);

const stubApi = (responder, t) => {
  const calls = [];
  global.fetch = async (url, opts) => {
    calls.push({ url, authorization: opts.headers.Authorization });
    return { status: responder(url) };
  };
  t.after(() => delete global.fetch);
  return calls;
};

test("the public notifications channel is always allowed", async () => {
  assert.equal(await resolveRoutingKey(token, "notifications"), "notifications");
});

test("a user-scoped key is rewritten to the caller's own id, not the one requested", async () => {
  assert.equal(await resolveRoutingKey(token, "live_notifications.999"), "live_notifications.7");
  assert.equal(await resolveRoutingKey(token, "web_notifications.999"), "web_notifications.7");
});

test("a project-changes key is allowed once the Taiga API confirms access", async (t) => {
  const calls = stubApi(url => (url.endsWith("/42") ? 200 : 404), t);

  assert.equal(await resolveRoutingKey(token, "changes.project.42.userstories"), "changes.project.42.userstories");
  assert.equal(await resolveRoutingKey(otherUsersToken, "changes.project.42.userstories"), "changes.project.42.userstories");
  assert.equal(await resolveRoutingKey(token, "changes.project.7.userstories"), null);

  assert.deepEqual(calls[0], {
    url: "http://taiga-back:8000/api/v1/projects/42",
    authorization: `Bearer ${token}`
  });
});

test("refuses anything that is not one of the known key shapes, including RabbitMQ wildcards", async () => {
  for (const key of ["#", "*", "changes.project.42.userstories.extra", "anything-else"]) {
    assert.equal(await resolveRoutingKey(token, key), null);
  }
});

test("fails closed when the Taiga API cannot be reached", async (t) => {
  global.fetch = async () => {
    throw new Error("connection refused");
  };
  t.after(() => delete global.fetch);

  assert.equal(await resolveRoutingKey(token, "changes.project.42.userstories"), null);
});
