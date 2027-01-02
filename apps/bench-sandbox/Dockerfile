ARG NODE_IMAGE=node:24.22.1-trixie-slim@sha256:89c5244bc22a9bc3287d89ebc7e49b9cb5bb84cd40e6175ac3421d5a9f68b95a
ARG DASH_HOOKS_VERSION=1.46.0
ARG CLAUDE_CODE_VERSION=2.1.353
ARG FLIGHT_RULES_COMMIT=9b0ab06a042da6ee62449a540c5c336942d42264

FROM ${NODE_IMAGE} AS dash-hooks-install
ARG DASH_HOOKS_VERSION
RUN --mount=type=secret,id=NODE_AUTH_TOKEN,env=NODE_AUTH_TOKEN,required=true \
    printf '%s\n' '@good-ground-collective:registry=https://npm.pkg.github.com' '//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}' > /root/.npmrc \
    && npm install --prefix /install --omit=dev --ignore-scripts --no-audit --no-fund "@good-ground-collective/dash-hooks@${DASH_HOOKS_VERSION}" \
    && rm /root/.npmrc

FROM scratch AS dash-hooks
COPY --from=dash-hooks-install /install/node_modules /node_modules

FROM scratch AS flight-rules
ARG FLIGHT_RULES_COMMIT
ADD https://github.com/Good-Ground-Collective/flight-rules.git#${FLIGHT_RULES_COMMIT}:dist/claude /flight-rules

FROM ${NODE_IMAGE} AS plugins
COPY plugins/dash-heartbeats /opt/dash/plugins/dash-heartbeats
COPY --from=dash-hooks /node_modules /opt/dash/plugins/dash-heartbeats/node_modules
COPY --from=flight-rules /flight-rules /opt/dash/plugins/flight-rules
RUN rm -f /opt/dash/plugins/dash-heartbeats/node_modules/@good-ground-collective/*/README.md \
    && chmod -R u=rwX,go=rX /opt/dash \
    && plugin=/opt/dash/plugins/dash-heartbeats \
    && . "$plugin/scripts/active-install.sh" \
    && { satisfies_pin "$plugin" "$plugin" && test -x "$plugin/node_modules/.bin/dash-hooks" \
         || { echo "the dash-hooks install does not satisfy the range in $plugin/package.json" >&2; exit 1; }; }

FROM ${NODE_IMAGE}
ARG CLAUDE_CODE_VERSION
ENV COREPACK_HOME=/opt/dash/corepack COREPACK_ENABLE_DOWNLOAD_PROMPT=0

ADD --checksum=sha256:6084d5d7bd8e288441e0e94fc6275570895da18e6751f70f057485dc2d1a811b --chmod=644 \
    https://cli.github.com/packages/githubcli-archive-keyring.gpg /etc/apt/keyrings/githubcli-archive-keyring.gpg
RUN apt-get update \
    && apt-get install --yes --no-install-recommends ca-certificates curl git nftables \
    && echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list \
    && apt-get update \
    && apt-get install --yes --no-install-recommends gh \
    && rm -rf /var/lib/apt/lists/* /var/cache/apt/*.bin

RUN HOME=/tmp/build npm install --global --cache /tmp/build/npm --no-audit --no-fund --allow-scripts=@anthropic-ai/claude-code "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" \
    && rm -rf /tmp/build /tmp/node-compile-cache /usr/local/lib/node_modules/npm/.npmrc

RUN --mount=type=bind,source=package.json,target=/tmp/repository/package.json \
    cd /tmp/repository \
    && export HOME=/tmp/build \
    && corepack enable \
    && corepack prepare --activate \
    && mkdir -p /tmp/build \
    && cd /tmp/build \
    && pnpm --version \
    && rm -f "$COREPACK_HOME"/v1/pnpm/*/CHANGELOG.md \
    && chmod -R a+rwX "$COREPACK_HOME" \
    && cd / \
    && rm -rf /tmp/build /tmp/node-compile-cache

COPY --from=plugins /opt/dash/plugins /opt/dash/plugins
RUN ln -s /opt/dash/plugins/flight-rules/bin/flight-rules.mjs /usr/local/bin/flight-rules \
    && groupadd --system sandbox \
    && useradd --system --gid sandbox --home-dir /opt/dash/home --no-create-home sandbox \
    && mkdir -m 1777 /opt/dash/home /opt/dash/pnpm-store

ENV HOME=/opt/dash/home DISABLE_UPDATES=1
ARG IMAGE_VERSION=dev
ARG IMAGE_REVISION=unknown
LABEL org.opencontainers.image.source=https://github.com/Good-Ground-Collective/dash \
      org.opencontainers.image.version=${IMAGE_VERSION} \
      org.opencontainers.image.revision=${IMAGE_REVISION} \
      dash.sandbox.base=1
USER sandbox
