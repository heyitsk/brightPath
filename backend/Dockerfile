# BrightPath backend image. One image runs three roles (see deploy/docker-compose.prod.yml):
#   api (default CMD), worker (`bun run src/worker.ts`), migrate (`bunx prisma migrate deploy`).
# All dependencies are installed, not just production ones: the Prisma CLI (a devDependency)
# is needed at runtime for `migrate deploy`, and the one-off scripts (seed, loaders) run here too.
FROM oven/bun:1.3.13

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY tsconfig.json prisma.config.ts ./
COPY prisma ./prisma
COPY scripts ./scripts
COPY src ./src

# prisma.config.ts reads DATABASE_URL; generating the client needs no real database.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build bunx prisma generate \
  && chown -R bun:bun /app

USER bun
ENV NODE_ENV=production
EXPOSE 4000

# The image has no curl; Bun's fetch does the check. The worker turns this off in compose.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:4000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["bun", "run", "src/index.ts"]
