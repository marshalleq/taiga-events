/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 *
 * Copyright (c) 2021-present Kaleidos INC
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const EventEmitter = require("node:events");
const jwt = require("jsonwebtoken");

process.env.SECRET = "test-secret";
const { createClient } = require("../src/ws/client");

const sign = (claims = {}) =>
  jwt.sign({ user_id: 7, token_type: "access", ...claims }, process.env.SECRET);

const fakeSocket = () => {
  const ws = new EventEmitter();
  ws.send = () => {};
  ws.close = () => ws.emit("close");
  return ws;
};

test("a connection is closed once its token's own expiry passes, even if it stays open", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });

  const ws = fakeSocket();
  createClient(ws);
  const token = sign({ exp: Math.floor(Date.now() / 1000) + 60 });
  ws.emit("message", JSON.stringify({ cmd: "auth", data: { token, sessionId: "s" } }));

  let closed = false;
  ws.on("close", () => (closed = true));

  t.mock.timers.tick(59_000);
  assert.equal(closed, false, "closed before the token expired");

  t.mock.timers.tick(2_000);
  assert.equal(closed, true, "still open after the token expired");
});

test("re-authenticating as a different user closes the connection instead of swapping identity", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });

  const ws = fakeSocket();
  createClient(ws);
  const first = sign({ user_id: 7, exp: Math.floor(Date.now() / 1000) + 3600 });
  ws.emit("message", JSON.stringify({ cmd: "auth", data: { token: first, sessionId: "s" } }));

  let closed = false;
  ws.on("close", () => (closed = true));

  const second = sign({ user_id: 99, exp: Math.floor(Date.now() / 1000) + 3600 });
  ws.emit("message", JSON.stringify({ cmd: "auth", data: { token: second, sessionId: "s" } }));

  assert.equal(closed, true);
});

test("re-authenticating replaces the earlier expiry, not adds to it", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });

  const ws = fakeSocket();
  createClient(ws);
  const soon = sign({ exp: Math.floor(Date.now() / 1000) + 10 });
  ws.emit("message", JSON.stringify({ cmd: "auth", data: { token: soon, sessionId: "s" } }));

  let closed = false;
  ws.on("close", () => (closed = true));

  const later = sign({ exp: Math.floor(Date.now() / 1000) + 3600 });
  ws.emit("message", JSON.stringify({ cmd: "auth", data: { token: later, sessionId: "s" } }));

  t.mock.timers.tick(20_000);
  assert.equal(closed, false, "closed on the replaced token's old, shorter expiry");
});
