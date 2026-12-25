# AGENTS.md — інструкції для AI-агентів

Проєкт: Telegram-бот «Світло Запоріжжя ⚡» (графіки відключень ЗОЕ).
Деталі вимог — у `TZ.md`, план робіт — у `PLAN.md`, історія передач — у `HANDOFF.md`.

## Git (використовувати АКТИВНО)

- GitHub акаунт: **ByteMe6**, email для комітів: **tsapiy.yurka@gmail.com**.
- Remote: `git@github.com:ByteMe6/svitlo-tg-bot.git`, гілка: `master`.
- Комітити й пушити після кожної змістовної зміни (не накопичувати дні роботи).
- Перевірити налаштований акаунт: `git config user.email` → має бути `tsapiy.yurka@gmail.com`.
- Ніколи не комітити `.env` (там токен бота); `.env.example` — так.
- Повідомлення комітів — українською, змістовні (що і навіщо).
- Не робити `push --force` у master без прямої вимоги власника.

## Верифікація (завжди перед комітом/пушем)

```bash
./node_modules/.bin/tsc --noEmit      # typecheck
./node_modules/.bin/vitest run        # тести (мусять бути green)
npm run build                         # production-збірка
```

- Локально `npx` може довго висіти — використовувати `./node_modules/.bin/…` напряму
  або `npm run typecheck|test|build` (скрипти в package.json).
- CI: GitHub Actions (`.github/workflows/ci.yml`) — лише **ubuntu-latest та
  windows-latest** (без macOS), ті ж три кроки.

## Деплой (live-сервер)

- **Продакшн-сервер:** `ssh ubuntu@82.70.48.7`, репо в `~/svitlo-zp-bot`.
  Ubuntu 26.04, 2 vCPU / 1 ГБ RAM + 2 ГБ swap (Oracle Cloud), диск 58 ГБ.
- **НЕ запускати `docker compose build` на сервері!** 1 ГБ RAM не тягне
  збірку bot+site (vite/tsc/npm ci) — сервер уходить у swap і перестає
  відповідати. Образи завжди збираються на GitHub-раннері (7 ГБ RAM).
- **Авто-деплой:** `.github/workflows/ci.yml` → job `deploy` після
  `build-test` на кожен push у `master`:
  1) будує `svitlo-zp-bot-bot:latest` і `svitlo-zp-bot-site:latest` на runner;
  2) `ssh ubuntu@82.70.48.7 'cd ~/svitlo-zp-bot && git pull --ff-only'`;
  3) `docker save ... | gzip -1 | ssh ... 'docker load; docker compose up -d --no-build bot site'`.
  Секрети GitHub: `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`
  (публічний ключ у `~ubuntu/.ssh/authorized_keys` на сервері).
  Deploy-ключ репо (read-write) лежить у `~ubuntu/.ssh/id_ed25519`.
- **Ручний деплой:** просто змержити/запушити в `master` і чекати CI
  (`gh run list --workflow ci.yml`). На сервері лише:
  `git pull --ff-only && docker compose up -d --no-build bot site`
  (без `--build`; якщо образів ще немає — спочатку залити їх з CI/локально
  через `docker save | gzip | ssh ... docker load`).
- **Сервіси (`docker compose`):** `db` (Postgres 16, `127.0.0.1:5433`,
  `svitlo`/`svitlo`/`svitlo`), `bot` (`127.0.0.1:3000`), `site`
  (`127.0.0.1:3001`), `tunnel` (cloudflared, креденшели в `~/.cloudflared/`,
  конфіг `cloudflared/config.yml` у репо), `wireproxy` (userspace WireGuard,
  SOCKS5 на docker-шлюзі `172.18.0.1:25344`; бинарник і конфіг у
  `~/.config/svitlo/wireproxy/`, не в репо).
- **Мережа/API Yasno:** наш IP заблоковано Incapsula (403). Тому:
  - карта/адреси (`fetchKyivStreets/Houses/Group`, резолвер, пошук у боті) —
    **тільки через WireGuard** (`KYIV_PROXY_URL` у `.env`), без фолбеку;
  - решта (`fetchKyivSchedule`) — фолбек `direct → WireGuard → r.jina.ai`,
    а графік у watcher ще має `kyiv_backup` (GitHub JSON);
  - **масовий резолв адрес не запускати з сервера** (ні напряму, ні через
    VPN) — це робить GitHub Actions workflow `resolve-kyiv.yml` (8 шардів
    на окремих runner-IP; стан — тимчасовий у runner, результати шардів —
    артефакти `shard-0…7`; merge оновлює `data/kyiv-groups.json` у
    `master` і викладає повний `kyiv-groups.json` в артефакт
    `kyiv-groups`; робочих гілок немає).
    Скрипт: `scripts/resolve-groups.py`, вхід
    `data/kyiv-addresses-city.json.gz` (42 567 унікальних адрес у межах
    полігону Києва; передмістя відсіяно; повний OSM-список лишається в
    `data/kyiv-addresses.json.gz`); запускати вручну:
    `gh workflow run resolve-kyiv.yml`.
  - Імпорт результатів у БД мапи (без мережі):
    `./node_modules/.bin/tsx scripts/kyiv-map-build.ts --import-groups data/kyiv-groups.json`
    (оновлює `kyiv_address.group_key` лише там, де `group_key=''`).
- **Чистка сервера:** `oracle-cloud-agent`/`snapd` видалені (жерли CPU),
  зайві сервіси (`ModemManager`, `rpcbind`, `iscsid`, `udisks2`,
  `unattended-upgrades`) вимкнені. Не встановлювати snap-зайві речі.
- **Firewall на сервері:** `iptables` (netfilter-persistent) ріже INPUT, крім
  22/lo/icmp. Тому в контейнерів немає доступу до host-сервісів на шлюзі
  (`172.18.0.1`), зокрема до `wireproxy` SOCKS5. Дозволено окремим правилом:
  `-A INPUT -s 172.18.0.0/16 -d 172.18.0.1/32 -p tcp --dport 25344 -j ACCEPT`
  (збережено в `/etc/iptables/rules.v4` через `netfilter-persistent save`).
  Якщо після перестворення docker-мережі бот не може достукатись до
  `wireproxy` (`EHOSTUNREACH 172.18.0.1:25344`) — перевір це правило і
  підмережу `docker network inspect svitlo-zp-bot_default`.
- Міграції (`src/storage/db.ts`) застосовуються автоматично при старті бота.
- Логи: `ssh ubuntu@82.70.48.7 'docker logs svitlo-zp-bot-bot-1 --tail 50'`.
- Health: `http://127.0.0.1:3000/healthz` (бот), `127.0.0.1:3001/healthz`
  (сайт), назовні — `https://light.samedy.xyz/`.
- `.env` не в репо — переноситься на сервер окремо (у `~/svitlo-zp-bot/.env`,
  chmod 600); там же `TUNNEL_UID`/`TUNNEL_GID` (на новому сервері ubuntu
  має UID 1001).

## Код

- Коментарі в коді — **українською**.
- Тексти для користувача: `src/bot/texts.ts` (UK) і `src/bot/texts-ru.ts` (RU) —
  **повний паритет** ключів; вибір мови через `getT(lang)` з `src/bot/locale.ts`.
  Нові рядки додавати в обидва файли одразу.
- Telegram Markdown: `parse_mode: 'Markdown'` чутливий до неподібраних `*` —
  довгі тексти з розміткою перевіряти або використовувати HTML.
- Стиль: існуючий код (ESM, TypeScript strict, grammY, pg-пул).

## Документація

- Після завершення етапу оновлювати `PLAN.md` (чекбокси, «Поточний статус»)
  і дописувати розділ у `HANDOFF.md`.