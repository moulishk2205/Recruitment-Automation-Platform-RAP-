# syntax=docker/dockerfile:1

# ---- Build stage ------------------------------------------------------------
FROM node:20-alpine AS build
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY apps ./apps
COPY services ./services
COPY packages ./packages

RUN npm run build

# ---- Runtime stage ----------------------------------------------------------
FROM node:20-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev && npm cache clean --force

# tsconfig is needed at runtime for tsconfig-paths to resolve @rap/* aliases in dist.
COPY tsconfig.json ./
COPY --from=build /app/dist ./dist

EXPOSE 4000
# The API app is the default process. worker / workflow-service are started with
# their own commands (see package.json scripts) in separate containers.
CMD ["node", "-r", "tsconfig-paths/register", "dist/apps/api/src/main.js"]
