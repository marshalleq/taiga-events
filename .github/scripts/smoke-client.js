// Runs inside the built image: authenticates over the websocket, subscribes, publishes through
// RabbitMQ and expects the event to arrive. Also checks that a project the user cannot view,
// and another user's own notification channel, are refused rather than delivered. Exits
// non-zero with a reason on any failure.
require("/taiga-events/node_modules/dotenv").config({ path: "/taiga-events/.env", quiet: true });
const WebSocket = require("/taiga-events/node_modules/ws");
const jwt = require("/taiga-events/node_modules/jsonwebtoken");
const { connect } = require("/taiga-events/node_modules/amqplib");

const fail = reason => {
  console.error(`FAILED: ${reason}`);
  process.exit(1);
};
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
setTimeout(() => fail("timed out"), 30000);

const connectAndAuth = async token => {
  const ws = new WebSocket("ws://localhost:8888/events");
  const received = [];
  ws.on("message", data => received.push(JSON.parse(data.toString())));
  await new Promise((resolve, reject) => ws.on("open", resolve).on("error", reject));
  ws.send(JSON.stringify({ cmd: "auth", data: { token, sessionId: "smoke" } }));
  return { ws, received };
};

(async () => {
  const health = await fetch(`http://localhost:${process.env.APP_PORT}/healthz`);
  if (health.status !== 200) fail(`health check returned ${health.status}`);

  const userId = 7;
  // Real Taiga access tokens always carry exp; matches ACCESS_TOKEN_LIFETIME.
  const token = jwt.sign({ user_id: userId, token_type: "access" }, process.env.SECRET, { algorithm: "HS256", expiresIn: "1h" });
  const { ws, received } = await connectAndAuth(token);

  const viewableKey = "changes.project.1.userstories";
  const otherProjectKey = "changes.project.2.userstories";
  const ownNotifications = `web_notifications.${userId}`;
  const someoneElsesNotifications = "web_notifications.99";

  ws.send(JSON.stringify({ cmd: "ping" }));
  for (const key of [viewableKey, otherProjectKey, someoneElsesNotifications]) {
    ws.send(JSON.stringify({ cmd: "subscribe", routing_key: key }));
  }
  await pause(2000);

  const rabbit = await connect(process.env.RABBITMQ_URL);
  const channel = await rabbit.createChannel();
  for (const key of [viewableKey, otherProjectKey, someoneElsesNotifications, ownNotifications]) {
    channel.publish("events", key, Buffer.from(JSON.stringify({ session_id: "someone-else", data: key })));
  }
  await pause(2000);

  if (!received.some(m => m.cmd === "pong")) fail("no pong");
  if (!received.some(m => m.routing_key === viewableKey)) fail("an event for a viewable project did not arrive");
  if (received.some(m => m.routing_key === otherProjectKey)) fail("received an event for a project this user cannot view");
  if (received.some(m => m.routing_key === someoneElsesNotifications)) fail("received another user's notifications");
  // A request for "web_notifications.99" must be served from the caller's own id instead, never refused outright.
  if (!received.some(m => m.routing_key === ownNotifications)) fail("the caller's own notification channel did not arrive");

  console.log("Smoke test passed");
  process.exit(0);
})().catch(error => fail(error.stack));
