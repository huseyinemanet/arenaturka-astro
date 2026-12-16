FROM node:24.23.0-bookworm-slim AS build
WORKDIR /app
ARG SITE_ENV=production
ARG PUBLIC_SITE_URL=https://arenaturka.com
ENV SITE_ENV=$SITE_ENV PUBLIC_SITE_URL=$PUBLIC_SITE_URL ASTRO_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=nucleo_license_key,required=true \
    NUCLEO_LICENSE_KEY="$(cat /run/secrets/nucleo_license_key)" npm ci --no-audit --no-fund \
    && NUCLEO_LICENSE_KEY="$(cat /run/secrets/nucleo_license_key)" node node_modules/nucleo-ui-outline-12/account-check.js
COPY astro.config.mjs tsconfig.json ./
COPY src ./src
COPY public ./public
COPY scripts ./scripts
ARG RUN_RELEASE_GATES=1
RUN if [ "$RUN_RELEASE_GATES" = "1" ]; then npm run verify:release; \
    else DATA_DIR="$(mktemp -d)" npm run build:production; fi
FROM node:24.23.0-bookworm-slim
LABEL ai.arenaturka.application="astro"
# Apply Debian security fixes that the official base has not rebuilt yet.
RUN apt-get update && apt-get install -y --no-install-recommends --only-upgrade login passwd libpam0g libpam-modules libpam-modules-bin libpam-runtime libzstd1 zlib1g libc6 libc-bin bsdutils libblkid1 libmount1 libsmartcols1 libuuid1 mount util-linux util-linux-extra \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4321 DATA_DIR=/data ASTRO_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node scripts ./scripts
COPY --from=build --chown=node:node /app/src/lib ./src/lib
EXPOSE 4321
USER node
HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 CMD ["node","scripts/healthcheck.mjs"]
CMD ["node","scripts/start-production.mjs"]
