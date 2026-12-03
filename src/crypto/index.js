/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 *
 * Copyright (c) 2021-present Kaleidos INC
 */

const { logger } = require('../logger');
const jwt = require('jsonwebtoken');

const secret = process.env.SECRET;
const options = {
  // An explicit allow-list, not the single "algorithm" option: that one is only a default
  // for signing and jsonwebtoken still accepts any algorithm the token itself names.
  algorithms: [process.env.ALGORITHM || 'HS256'],
  audience: process.env.AUDIENCE || '',
  issuer: process.env.ISSUER || ''
};
const userIdClaim = process.env.USER_ID_CLAIM || 'user_id';
const tokenTypeClaim = process.env.TOKEN_TYPE_CLAIM || 'token_type';
const accessTokenType = process.env.ACCESS_TOKEN_TYPE || 'access';

/**
 * Decodes and verifies a token, returning its payload only if the signature and expiry are
 * valid and it is an access token: Taiga's refresh tokens are signed with the same key, and
 * must not themselves open a connection here.
 * @param token
 * @return {object|null}
 */
const decodeAccessToken = token => {
  if (!token) {
    return null;
  }

  try {
    const payload = jwt.verify(token, secret, options);
    return payload[tokenTypeClaim] === accessTokenType ? payload : null;
  } catch (err) {
    logger.error(`crypto: ${err.name}: ${err.message}`);
    return null;
  }
};

/**
 * Getting user Id from a JWT Token
 * @param token
 * @return {*}
 */
const getUserId = token => {
  const payload = decodeAccessToken(token);
  return payload ? payload[userIdClaim] : null;
};

/**
 * The token's own expiry, in epoch seconds, or null if it is not a valid access token.
 * @param token
 * @return {number|null}
 */
const getExpiry = token => {
  const payload = decodeAccessToken(token);
  return payload ? payload.exp : null;
};

/**
 * Verify a JWT token
 * @param token
 * @return {boolean}
 */
const verify = token => decodeAccessToken(token) !== null;

module.exports = { getUserId, verify, getExpiry };
