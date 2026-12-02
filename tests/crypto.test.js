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
const { getUserId, verify } = require("../src/crypto");

const sign = (claims = {}, opts) =>
  jwt.sign({ user_id: 7, token_type: "access", ...claims }, process.env.SECRET, opts);

test("verify accepts a current access token", () => {
  assert.equal(verify(sign()), true);
});

test("verify rejects an expired token", () => {
  assert.equal(verify(sign({ exp: Math.floor(Date.now() / 1000) - 10 })), false);
});

test("verify rejects a refresh token", () => {
  assert.equal(verify(sign({ token_type: "refresh" })), false);
});

test("verify rejects a token signed with a different key", () => {
  assert.equal(verify(jwt.sign({ user_id: 7, token_type: "access" }, "a-different-secret")), false);
});

test("verify rejects a token that declares no signature algorithm", () => {
  const unsigned = jwt.sign({ user_id: 7, token_type: "access" }, "", { algorithm: "none" });
  assert.equal(verify(unsigned), false);
});

test("verify rejects a missing or empty token", () => {
  assert.equal(verify(null), false);
  assert.equal(verify(""), false);
});

test("getUserId returns the claim from a valid access token, null otherwise", () => {
  assert.equal(getUserId(sign()), 7);
  assert.equal(getUserId(sign({ token_type: "refresh" })), null);
  assert.equal(getUserId(null), null);
});
