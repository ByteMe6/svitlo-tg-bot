# Світло Запоріжжя ⚡ — Graph of power outages (ЗОЕ)

Telegram bot + mini app + data pipeline for power outage schedules (ГПВ) in
Zaporizhzhia. Requirements: [`TZ.md`](./TZ.md), work plan: [`PLAN.md`](./PLAN.md).

## Quick Start

1. Get a bot token from [@BotFather](https://t.me/BotFather).
2. Configure `.env`:

   ```bash
   cp .env.example .env
   # set BOT_TOKEN=... (other values have defaults)
   ```

3. Start:

   ```bash
   docker compose up -d --build
   ```

4. Check:

   ```bash
   curl http://localhost:3000/healthz   # {"status":"ok","db":"up"}
   docker compose logs -f bot
   ```

## Development

```bash
npm install
npm run dev        # tsx watch (needs local PostgreSQL)
npm run build      # tsc -> dist/
npm test           # vitest
```

PostgreSQL з compose доступний на хості через `127.0.0.1:5433`
(`postgres://svitlo:svitlo@127.0.0.1:5433/svitlo`) — так smoke-скрипти з
`scripts/` працюють поруч із запущеним контейнером:

```bash
npx tsx scripts/smoke-stage2.ts   # живі джерела розкладу
npx tsx scripts/smoke-stage3.ts   # живі адресні sheets → індекс у БД
```

## Structure

According to TZ §1.1: `src/protocol`, `src/model`, `src/sources` (each source
in a separate file), `src/core`, `src/storage`, `src/bot`, `src/scheduler`,
`src/webapp`, `src/server.ts` (`/healthz`, `/api/*`), `src/index.ts`.

## Docker

2-stage `Dockerfile`: **build** (`npm ci` + `tsc`) → **runtime**
(`node:22-slim`, non-root `svitlo`, healthcheck `/healthz`).

> Disclaimer: the project is not affiliated with ЗОЕ. Data is used with
> attribution to the source.
