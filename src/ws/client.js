/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 *
 * Copyright (c) 2021-present Kaleidos INC
 */

const { randomUUID } = require("crypto");

const { SubscriptionManager } = require("../rabbitmq");
const { logger } = require("../logger");
const { verify, getExpiry, getUserId } = require("../crypto");
const { resolveRoutingKey } = require("../authorisation");

let clients = {};

/**
 * Common WS client
 */
class Client {
  /**
   * @constructor
   * @param ws  WebSocket instance
   */
  constructor(ws) {
    this.ws = ws;
    this.id = randomUUID();
    // Each client's own subscribe/unsubscribe requests are handled one at a time, in order,
    // so a permission check in flight is never raced by a later request from the same client.
    this.pending = Promise.resolve();
    this.handleEvents();
  }

  /**
   * Events handler
   * @return {*}
   */
  handleEvents() {
    this.ws.on("message", this.handleMessage.bind(this));
    return this.ws.on("error", this.handleError);
  }

  /**
   * Error handler
   * @param error
   * @return {*}
   */
  handleError(error) {
    const { headers } = this.ws.upgradeReq;
    logger.error(
      "evt=client_errorx_forwarded_for=%s",
      headers["x-forwarded-for"]
    );
    return logger.error(error);
  }

  /**
   * Messages handler
   * @param message
   * @return {null|{sessionId}|{token}|*}
   */
  handleMessage(message) {
    let msg;
    try {
      msg = JSON.parse(message);
    } catch {
      logger.error("Error parsing message");
      return null;
    }

    if (msg.cmd === "ping") {
      logger.debug("PING");
      return this.sendPong();
    }

    // Never log the raw message: the "auth" command carries the user's token.
    logger.info(`${msg.cmd}${typeof msg.routing_key === "string" ? `: ${msg.routing_key}` : ""}`);

    if (msg.cmd === "auth" && msg.data) {
      return this.authUser(msg.data);
    } else if (msg.cmd === "subscribe" && typeof msg.routing_key === "string" && this.auth) {
      return this.enqueue(() => this.subscribeTo(msg.routing_key, msg.options));
    } else if (msg.cmd === "unsubscribe" && typeof msg.routing_key === "string") {
      return this.enqueue(() => this.removeSubscription(msg.routing_key));
    }
  }

  /**
   * Runs a subscribe/unsubscribe step after this client's earlier ones have settled.
   * @param task
   * @return {Promise}
   */
  enqueue(task) {
    this.pending = this.pending.then(task).catch(error => logger.error(error.stack));
    return this.pending;
  }

  /**
   * Resolves the requested routing key against this client's own access, then subscribes.
   * @param requestedKey
   * @param options
   * @return {Promise<*>}
   */
  async subscribeTo(requestedKey, options) {
    const routingKey = await resolveRoutingKey(this.auth.token, requestedKey);
    if (!routingKey) {
      logger.warn(`subscribe refused: ${requestedKey}`);
      return;
    }
    return this.addSubscription(routingKey, options);
  }

  /**
   * Auth user. Schedules this connection to close once the token's own expiry passes, so a
   * subscription made while the token was valid cannot outlive it just by staying connected.
   * A later "auth" call for the same user (a token refresh) replaces the pending close with
   * one for its own token. A later "auth" call for a DIFFERENT user closes the connection
   * instead of swapping identity on it: this connection's existing subscriptions were checked
   * against the first user, and must not go on delivering to whoever authenticates next.
   * @param auth
   * @return {{sessionId}|{token}|*}
   */
  authUser(auth) {
    if (auth.token && auth.sessionId && verify(auth.token)) {
      if (this.auth && getUserId(auth.token) !== getUserId(this.auth.token)) {
        logger.warn(`ws-connection-close: ${this.id} (re-authenticated as a different user)`);
        return this.ws.close();
      }
      this.auth = auth;
      clearTimeout(this.expiryTimer);
      const msUntilExpiry = getExpiry(auth.token) * 1000 - Date.now();
      this.expiryTimer = setTimeout(() => {
        logger.info(`ws-connection-close: ${this.id} (token expired)`);
        this.ws.close();
      }, Math.max(msUntilExpiry, 0));
      return this.auth;
    }
  }

  /**
   * Register client
   * @param routing_key
   * @param options
   * @return {*}
   */
  addSubscription(routing_key, options) {
    if (this.auth) {
      if (!this.subscriptionManager) {
        this.subscriptionManager = new SubscriptionManager(
          this.id,
          this.auth,
          this.ws
        );
      }
      return this.subscriptionManager.add(routing_key, options);
    }
  }

  /**
   * Unregister client
   * @param routing_key
   * @return {*}
   */
  removeSubscription(routing_key) {
    if (this.subscriptionManager) {
      return this.subscriptionManager.remove(routing_key);
    }
  }

  /**
   * Sending Pong event to client
   * @return {*}
   */
  sendPong() {
    try {
      return this.ws.send(
        JSON.stringify({
          cmd: "pong"
        })
      );
    } catch (error) {
      return logger.error(error);
    }
  }

  /**
   * Close connections
   */
  close() {
    clearTimeout(this.expiryTimer);
    if (this.subscriptionManager) {
      return this.subscriptionManager.destroy();
    }
  }
}

/**
 * Creating new client with onClose listener
 * @param ws
 * @return {*}
 */
const createClient = ws => {
  const client = new Client(ws);
  clients[client.id] = client;
  logger.info(`ws-connection-open: ${client.id}`);

  return client.ws.on("close", function() {
    client.close();
    logger.info(`ws-connection-close: ${client.id}`);
    return delete clients[client.id];
  });
};

module.exports = { createClient };
