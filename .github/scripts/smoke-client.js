// Runs inside the built image: authenticates over the websocket, subscribes, publishes through
// RabbitMQ and expects the event to arrive. Exits non-zero with a reason on any failure.
require("/taiga-events/node_modules/dotenv").config({ path: "/taiga-events/.env", quiet: true });
const WebSocket = require("/taiga-events/node_modules/ws");
const jwt = require("/taiga-events/node_modules/jsonwebtoken");
const { connect } = require("/taiga-events/node_modules/amqplib");

const key = "changes.project.1.userstories";
const fail = reason => {
  console.error(`FAILED: ${reason}`);
  process.exit(1);
};
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
setTimeout(() => fail("timed out"), 30000);

(async () => {
  const health = await fetch(`http://localhost:${process.env.APP_PORT}/healthz`);
  if (health.status !== 200) fail(`health check returned ${health.status}`);

  const ws = new WebSocket("ws://localhost:8888/events");
  const received = [];
  ws.on("message", data => received.push(JSON.parse(data.toString())));
  await new Promise((resolve, reject) => ws.on("open", resolve).on("error", reject));

  const token = jwt.sign({ user_id: 7 }, process.env.SECRET, { algorithm: "HS256" });
  ws.send(JSON.stringify({ cmd: "auth", data: { token, sessionId: "smoke" } }));
  ws.send(JSON.stringify({ cmd: "ping" }));
  ws.send(JSON.stringify({ cmd: "subscribe", routing_key: key }));
  await pause(2000);

  const rabbit = await connect(process.env.RABBITMQ_URL);
  const channel = await rabbit.createChannel();
  channel.publish("events", key, Buffer.from(JSON.stringify({ session_id: "someone-else", data: "hello" })));
  await pause(2000);

  if (!received.some(m => m.cmd === "pong")) fail("no pong");
  if (!received.some(m => m.routing_key === key && m.data === "hello")) fail("published event did not arrive");
  console.log("Smoke test passed");
  process.exit(0);
})().catch(error => fail(error.stack));
