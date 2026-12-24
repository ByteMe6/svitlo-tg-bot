# syntax=docker/dockerfile:1
# «Світло Запоріжжя ⚡» — 3-етапний Dockerfile: webapp -> build -> runtime (етап 8, ТЗ §11)

# ---------- ЕТАП 0: фронтенд мінізастосунка (Vite + React, src/webapp) ----------
FROM node:22-slim AS webapp
WORKDIR /app/webapp

# Спочатку маніфести — щоб npm ci кешувався окремо від вихідників.
COPY src/webapp/package.json src/webapp/package-lock.json ./
RUN npm ci

COPY src/webapp/tsconfig.json src/webapp/vite.config.ts src/webapp/index.html ./
COPY src/webapp/src ./src
# vite build кладе результат у /app/webapp/dist
RUN ./node_modules/.bin/vite build

# ---------- ЕТАП 1: build (залежності + компіляція TS) ----------
FROM node:22-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
# tsconfig виключає src/webapp — кореневий tsc бачить лише backend.
RUN npm run build

# ---------- ЕТАП 2: runtime ----------
FROM node:22-slim AS runtime
ENV NODE_ENV=production
ENV WEBAPP_DIST=/app/webapp-dist
WORKDIR /app

# non-root користувач svitlo (ТЗ §1.3)
RUN groupadd --system svitlo \
  && useradd --system --gid svitlo --create-home --home-dir /home/svitlo svitlo

# лише production-залежності
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build --chown=svitlo:svitlo /app/dist ./dist
# Шрифти для картинки-графіка каналу (Noto Sans, OFL)
COPY assets/fonts ./assets/fonts
COPY --from=webapp --chown=svitlo:svitlo /app/webapp/dist ./webapp-dist
USER svitlo

EXPOSE 3000

# healthcheck на /healthz (ТЗ §1.3, §15)
HEALTHCHECK --interval=60s --timeout=10s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/index.js"]
