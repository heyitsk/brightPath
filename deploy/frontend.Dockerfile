# BrightPath frontend image (React Router 7, server-side rendered). Built from ../frontend by docker-compose.prod.yml.
# It lives in deploy/ so the frontend folder stays the frontend developer's own (frontend/CLAUDE.md).
#
# VITE_API_URL is baked into the browser bundle at BUILD time (the public API address the browser calls).
# API_URL is read at RUN time by the server-side loaders; in compose it is the internal address http://api:4000.

FROM oven/bun:1.3.13 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
ARG VITE_API_URL
RUN test -n "$VITE_API_URL" || (echo "VITE_API_URL build argument is required" && exit 1)
ENV VITE_API_URL=$VITE_API_URL
# Optional: the AI counsellor chat window script. Empty = no chat window.
ARG VITE_COUNSELLOR_WIDGET_URL=""
ENV VITE_COUNSELLOR_WIDGET_URL=$VITE_COUNSELLOR_WIDGET_URL
RUN bun run build

FROM oven/bun:1.3.13 AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY package.json ./
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/build ./build
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/').then(r => process.exit(r.status < 500 ? 0 : 1)).catch(() => process.exit(1))"
CMD ["npx", "react-router-serve", "./build/server/index.js"]
