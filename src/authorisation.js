/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 *
 * Copyright (c) 2021-present Kaleidos INC
 */

const { logger } = require("./logger");
const { getUserId } = require("./crypto");

const USER_SCOPED = /^(live_notifications|web_notifications)\.\d+$/;
const PROJECT_CHANGES = /^changes\.project\.(\d+)\.[a-z_]+$/;

/**
 * Resolves the routing key a client may actually subscribe to for the key it asked for, or
 * null if the request is not allowed.
 *
 *  - "notifications" is a public channel, open to anyone connected.
 *  - A user-scoped key ("live_notifications.<id>" / "web_notifications.<id>") is rewritten to
 *    the authenticated user's own id, so a client can never read another user's notifications
 *    by asking for their id.
 *  - A project-changes key is allowed only once the Taiga API confirms this user may view that
 *    project: the same permission check the regular API already applies.
 *  - Anything else, including the RabbitMQ wildcards "#" and "*", is refused.
 *
 * @param token
 * @param requestedKey
 * @return {Promise<string|null>}
 */
const resolveRoutingKey = async (token, requestedKey) => {
  if (requestedKey === "notifications") {
    return requestedKey;
  }

  if (USER_SCOPED.test(requestedKey)) {
    const userId = getUserId(token);
    return userId ? requestedKey.replace(/\d+$/, userId) : null;
  }

  const project = PROJECT_CHANGES.exec(requestedKey);
  if (project && (await mayViewProject(token, project[1]))) {
    return requestedKey;
  }

  return null;
};

/**
 * Asks the Taiga API whether this token may view this project. Any failure to reach the API
 * refuses the subscription: a network problem must never widen access.
 * @param token
 * @param projectId
 * @return {Promise<boolean>}
 */
const mayViewProject = async (token, projectId) => {
  const apiUrl = process.env.TAIGA_API_URL;
  try {
    const response = await fetch(`${apiUrl}/api/v1/projects/${projectId}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10000)
    });
    return response.status === 200;
  } catch (error) {
    logger.error(`authorisation: could not reach the Taiga API at ${apiUrl}: ${error.message}`);
    return false;
  }
};

module.exports = { resolveRoutingKey };
