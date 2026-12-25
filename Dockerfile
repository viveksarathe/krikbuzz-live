FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps apps
COPY packages packages
RUN npm ci
RUN npm run build

FROM build AS runtime-dependencies
RUN npm prune --omit=dev

FROM node:24-bookworm-slim AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=runtime-dependencies /app/package.json ./
COPY --from=runtime-dependencies /app/node_modules node_modules
COPY apps/api apps/api
COPY packages/shared packages/shared
COPY database database
USER node
CMD ["node", "apps/api/src/server.js"]

FROM nginxinc/nginx-unprivileged:1.28-alpine AS web
COPY infra/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
