# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.
#
# Copyright (c) 2021-present Kaleidos INC

FROM node:24-alpine
LABEL org.opencontainers.image.source="https://github.com/marshalleq/taiga-events"

WORKDIR /taiga-events
COPY package.json package-lock.json ./

# grab su-exec for easy step-down from root
# https://github.com/ncopa/su-exec
RUN set -eux; \
    apk upgrade --no-cache; \
    apk add --no-cache gettext su-exec; \
    npm ci --omit=dev; \
    # npm is only needed to install the dependencies, and bundles packages of its own
    rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn* /root/.npm

COPY . .

RUN set -eux; \
    chmod +x docker/entrypoint.sh; \
    addgroup -g 99 -S taiga; \
    adduser -u 99 -S -D -G taiga -H -h /taiga-events -s /bin/sh taiga; \
    chown -R taiga:taiga /taiga-events

EXPOSE 8888
ENTRYPOINT ["./docker/entrypoint.sh"]
