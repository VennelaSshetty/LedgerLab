
# Stage 1: Build TypeScript
FROM node:22-bookworm-slim AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
COPY migrations ./migrations

RUN npm run build


# Stage 2: Production image
FROM node:22-bookworm-slim AS production

ENV NODE_ENV=production

WORKDIR /app

COPY package*.json ./
RUN npm ci --include=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/migrations ./migrations

COPY src ./src
COPY tests ./tests
COPY vitest.config.ts ./vitest.config.ts
COPY reports ./reports

EXPOSE 3000

CMD ["node", "dist/server.js"]
