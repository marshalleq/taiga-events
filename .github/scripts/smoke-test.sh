#!/usr/bin/env bash
# Starts the built image against a real RabbitMQ and checks that an event gets through.
set -euo pipefail
image=$1
net=smoke-events
cleanup() {
  docker rm -f smoke-events-app smoke-events-mq smoke-events-api >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null 2>&1 || true
}
trap 'docker logs smoke-events-mq 2>&1 | tail -15; docker logs smoke-events-api 2>&1 | tail -15; docker logs smoke-events-app 2>&1 | tail -30; cleanup' EXIT
cleanup
docker network create "$net" >/dev/null
docker run -d --name smoke-events-mq --network "$net" -e RABBITMQ_DEFAULT_USER=taiga -e RABBITMQ_DEFAULT_PASS=smoke -e RABBITMQ_DEFAULT_VHOST=taiga rabbitmq:4-alpine >/dev/null
# Wait on the log: running a rabbitmq command too early creates the Erlang cookie as root and kills the broker.
started() { docker logs smoke-events-mq 2>&1 | grep -q 'Server startup complete'; }
for _ in $(seq 1 60); do
  started && break
  sleep 2
done
started || { echo "FAILED: RabbitMQ did not start"; exit 1; }
docker run -d --name smoke-events-api --network "$net" -v "$(dirname "$0")/fake-taiga-api.js":/tmp/fake-taiga-api.js:ro node:24-alpine node /tmp/fake-taiga-api.js >/dev/null
docker run -d --name smoke-events-app --network "$net" -e RABBITMQ_USER=taiga -e RABBITMQ_PASS=smoke -e TAIGA_EVENTS_RABBITMQ_HOST=smoke-events-mq -e TAIGA_SECRET_KEY=smoke-test-key -e TAIGA_API_URL=http://smoke-events-api:8000 "$image" >/dev/null
sleep 5
docker cp "$(dirname "$0")/smoke-client.js" smoke-events-app:/tmp/smoke-client.js
docker exec smoke-events-app node /tmp/smoke-client.js
