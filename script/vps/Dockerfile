ARG BASE_IMAGE=alwakeelo-web:stage
FROM $BASE_IMAGE
ARG RELEASE_COMMIT
ENV RENDER_GIT_COMMIT=$RELEASE_COMMIT RENDER_GIT_BRANCH=vps-release

WORKDIR /app
RUN sha256sum package-lock.json > /tmp/vps-base-package-lock.sha256
RUN rm -rf server shared client dist
COPY package.json package-lock.json tsconfig.json vite.config.ts ./
RUN if ! sha256sum -c --status /tmp/vps-base-package-lock.sha256; then npm ci --no-audit --no-fund; fi
COPY server/ server/
COPY shared/ shared/
COPY client/ client/
COPY migrations/ migrations/
COPY script/build-vps-server.ts script/
COPY script/vps/refine-legacy-urls.ts script/vps/
RUN NODE_OPTIONS=--max-old-space-size=2048 ./node_modules/.bin/vite build \
 && ./node_modules/.bin/tsx script/build-vps-server.ts
