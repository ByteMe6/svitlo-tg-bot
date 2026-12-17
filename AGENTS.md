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

```bash
docker compose build bot && docker compose up -d bot
```

- БД: Postgres 16 у контейнері `db`, доступ на хості `127.0.0.1:5433`
  (база/юзер/пароль: `svitlo`/`svitlo`/`svitlo`).
- Міграції (`src/storage/db.ts`) застосовуються автоматично при старті бота.
- Логи: `docker logs svitlo-zp-bot-bot-1 --tail 50`.
- Health: `http://127.0.0.1:3000/healthz`.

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