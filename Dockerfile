# syntax=docker/dockerfile:1
# «Світло Запоріжжя ⚡» — 2-етапний Dockerfile: build -> runtime (PLAN.md, ТЗ §1.3)

# ---------- ЕТАП 1: build (залежності + компіляція TS) ----------
FROM node:22-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ---------- ЕТАП 2: runtime ----------
FROM node:22-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app

# non-root користувач svitlo (ТЗ §1.3)
RUN groupadd --system svitlo \
  && useradd --system --gid svitlo --create-home --home-dir /home/svitlo svitlo

# лише production-залежності
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build --chown=svitlo:svitlo /app/dist ./dist
USER svitlo

EXPOSE 3000

# healthcheck на /healthz (ТЗ §1.3, §15)
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/index.js"]
