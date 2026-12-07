# Multi-stage build: compile TypeScript in a full image, then ship a lean
# production image with only runtime dependencies.

FROM node:22-alpine AS build
WORKDIR /app
# Install all deps (incl. devDeps) against the lockfile for a reproducible build.
COPY package.json package-lock.json ./
RUN npm ci
# Compile src → dist.
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
# Runtime dependencies only — no TypeScript toolchain in the shipped image.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
# Compiled output + the SQL migrations the server runs on startup.
# migrate.ts resolves ../../../migrations from dist/infrastructure/db → /app/migrations.
COPY --from=build /app/dist ./dist
COPY migrations ./migrations
EXPOSE 4000
USER node
# main.ts runs pending migrations before listening, so a fresh DB is ready.
CMD ["node", "dist/main.js"]
