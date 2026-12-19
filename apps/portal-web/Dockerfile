# syntax=docker/dockerfile:1.7
FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@12.23.0 --activate
WORKDIR /app

FROM base AS deps
COPY pnpm-workspace.yaml package.json turbo.json ./
COPY packages/config/package.json packages/config/
COPY packages/shared/package.json packages/shared/
COPY packages/api-client/package.json packages/api-client/
COPY apps/portal-web/package.json apps/portal-web/
RUN pnpm install --frozen-lockfile || pnpm install

FROM deps AS build
ARG NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
COPY packages/config packages/config
COPY packages/shared packages/shared
COPY packages/api-client packages/api-client
COPY apps/portal-web apps/portal-web
RUN pnpm --filter @anexticket/shared build
RUN pnpm --filter @anexticket/api-client build
RUN pnpm --filter @anexticket/portal-web build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -S appgroup && adduser -S appuser -G appgroup
COPY --from=build /app/apps/portal-web/.next/standalone ./
COPY --from=build /app/apps/portal-web/.next/static ./apps/portal-web/.next/static
USER appuser
EXPOSE 3000
ENV PORT=3000
HEALTHCHECK --interval=15s --timeout=5s --retries=3 CMD wget -qO- http://localhost:3000/api/health >/dev/null 2>&1 || exit 1
CMD ["node", "apps/portal-web/server.js"]
