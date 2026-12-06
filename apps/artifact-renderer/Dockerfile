ARG NODE_IMAGE=node:24.22.1-trixie-slim@sha256:89c5244bc22a9bc3287d89ebc7e49b9cb5bb84cd40e6175ac3421d5a9f68b95a

FROM ${NODE_IMAGE} AS build
ENV CI=1 COREPACK_ENABLE_DOWNLOAD_PROMPT=0
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN --mount=type=secret,id=NODE_AUTH_TOKEN,env=NODE_AUTH_TOKEN,required=true \
    echo '//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}' > "$HOME/.npmrc" \
    && pnpm fetch \
    && rm "$HOME/.npmrc"
COPY . .
RUN --mount=type=secret,id=NODE_AUTH_TOKEN,env=NODE_AUTH_TOKEN,required=true \
    echo '//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}' > "$HOME/.npmrc" \
    && pnpm install --frozen-lockfile --prefer-offline --filter '@dash/artifact-renderer...' \
    && pnpm --filter '@dash/artifact-renderer^...' run build \
    && pnpm --filter @dash/artifact-renderer deploy --prod --legacy --prefer-offline /srv/artifact-renderer \
    && rm "$HOME/.npmrc"

FROM ${NODE_IMAGE}
LABEL service="dash-artifact-renderer" \
      org.opencontainers.image.source="https://github.com/Good-Ground-Collective/dash" \
      org.opencontainers.image.description="Dash artifact renderer" \
      org.opencontainers.image.licenses="MIT"
# The artifact origin's frame wrapper is a workspace package under node_modules, where Node won't
# strip types. The dash-dist condition points its exports and #src imports at its stripped dist.
ENV NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=/ms-playwright NODE_OPTIONS=--conditions=dash-dist
WORKDIR /app
COPY --from=build /srv/artifact-renderer/package.json ./package.json
COPY --from=build /srv/artifact-renderer/node_modules ./node_modules
COPY --from=build /srv/artifact-renderer/src ./src
RUN node node_modules/playwright-core/cli.js install --with-deps --only-shell chromium \
    && rm -rf /var/lib/apt/lists/* \
    && chmod -R a+rX /ms-playwright
ARG APP_VERSION=dev
ARG APP_COMMIT=
ENV APP_VERSION=${APP_VERSION} APP_COMMIT=${APP_COMMIT}
USER node
CMD ["node", "src/main.ts"]
