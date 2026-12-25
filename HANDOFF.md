# Handoff — «Світло Запоріжжя ⚡» (стан на 17.12.2026)

Файл для наступної інстанції (AI або розробника), щоб продовжити без контексту чату.

---

## ✅ ЕТАП 7 завершено (17.12.2026) — «Групи, inline, статус, відхилення, RU»

### Промпт для наступної інстанції (скопіюй у новий чат)

```
Ти продовжуєш розробку Telegram-бота «Світло Запоріжжя ⚡» у /home/samedy/svitlo-zp-bot.
Етапи 1–7 завершено. Спершу прочитай HANDOFF.md (секція «ЕТАП 7 завершено»),
PLAN.md (пункт 8 — WebApp «Розклад», «Поточний статус») і TZ.md §11.1/§13.

Наступний: ЕТАП 8 — WebApp «Розклад» (Vite + React + @telegram-apps/sdk,
циферблат доби з жовтими дугами, чіпи черг, вкладки, таймлайн інтервалів,
themeParams + themeChanged без перезавантаження, API /api/me + /api/schedule,
HMAC-перевірка інідата 401). Візуальний орієнтир — перелік у PLAN.md,
пункт 8 (скриншоти оригиналу від 14.12.2026).

Правила проєкту (жорстко, див. AGENTS.md):
1. TZ.md — джерело правди; тексти побайтово з ТЗ.
2. Коментарі — українською; тексти користувача — у texts.ts (UK) і
   texts-ru.ts (RU) ОДНОЧАСНО (повний паритет ключів), вибір через getT(lang).
3. FSM — через users.state_json, НЕ @grammyjs FSM.
4. Не реалізовувати раніше часу: WebApp-«Карта» (9), постер (10), канал (11),
   сайт (12) — поки не дошли до відповідного етапу.
5. Перевірка перед комітом: ./node_modules/.bin/tsc --noEmit,
   ./node_modules/.bin/vitest run (зараз 109 тестів, мусять лишитись
   зеленими), npm run build.
6. Git: комітити й пушити після кожної змістовної зміни (гілка master,
   remote git@github.com:ByteMe6/svitlo-tg-bot.git, email
   tsapiy.yurka@gmail.com); .env НЕ комітити.
7. Деплой на live: docker compose build bot && docker compose up -d bot
   (БД Postgres у контейнері svitlo-zp-bot-db-1, хост 127.0.0.1:5433,
   svitlo/svitlo/svitlo; міграції застосовуються автоматично на старті).

Працюй автономно, без уточнень.
```

### Що зроблено в етапі 7

1. **RU-локалізація (§12):**
   - `src/bot/locale.ts` — `getT(lang)` з коалесценсом `?? 'uk'` (толерантний
     до null); `src/bot/texts-ru.ts` — повне дзеркало `texts.ts` з RU
     рядками (RU-ім'я бота `Свет Запорожье ⚡ График отключений`, /start з ТЗ).
   - Мова з `users.settings.lang`; /lang перемикає без перезапуску; паритет
     ключів перевірено тестом (test/settings-ui.test.ts).
2. **/status (§9.15, §10.10):** конструктор статусу з мітками «є світло/
   немає», закріплення повідомлення через `chat_state` (statusMsg/statusQueue/
   statusLabel/statusMsgBy), автооновлення edit-in-place; `pinnedStatus=false`
   — надсилає, але не пімне і не оновлює (інтерпретація зазначена тут).
3. **/deviations (§9.16):** список відхилень за 30 днів
   (`listDeviations` з JOIN адреси), кнопка «📄 Скласти звернення» → шаблон
   звернення до ЗОЕ/НКРЕКП з даними відхилень.
4. **/share (§9.11.4):** запрошення для сусідів + inline-рядки.
5. **/queues (§9.17):** лише групи, лише адміни (інакше QUEUES_NOT_ADMIN);
   черги чату в `chat_state`; відповідь «Готово. Черги цього чату: …».
6. **Inline-режим (§6.7):** `@bot 5.2` — картка черги з інтервалами;
   `@bot адреса` — до 10 карток будинків із deep-link «Підписатися»
   (`https://t.me/{BOT_USERNAME}?start=<адреса>`). Кеш 60 с, без персданих.
7. **/start-дилінки (§5.1):** payload `5.2`, `5.2-6.1`, `home`, `site`,
   `poster`, `channel`, адреса; невідомий payload = звичайний /start.
8. **changeButtons (§10.1):** кнопки `[📤 Попередити сусідів] [🏠 У чат
   будинку]` під сповіщеннями про зміни графіка (налаштування
   `changeButtons`, default false).
9. **Сусідські алерти (§10.9):** тригер — ≥5 різних юзерів черги натиснули
   «❌ Немає світла» за 30 хв (`recentNoPowerUsers`), рядок «Найчастіше:
   вул. …» (`topStreetForQueue`), тротл ≤1 раз/2 год на чергу через
   `app_state`, тихі години — без звуку. **Спрощення (свідоме):** перевірку
   аварії ЗОЕ (заплановане відключення vs фактичне) не робимо — лише
   скупчені позначки сусідів.
10. **Пошук адрес (поза ТЗ, з live-тестів 16.12):**
    - транслітерація latin→cyr з диграфами (shch/zh/kh/ts/ch/sh першими,
      потім h→г, i→і, y→и…), апостроф між приголосними → ь («s'k»→«ськ»);
    - сток-токени типів вулиць (st/street/str/ave/avenue/blvd/boulevard/
      rd/road/ln/lane/dr/drive/way/ct/court) знімаються як окремі слова;
    - латинські літери біля цифр через LATIN_LETTER_MAP-гомоглфи
      («10H»→«10н», «15V»→«15в»);
    - typo-толерантність: Damerau-Levenshtein (OSA, транспозиція=1), поріг
      ≤1 редагування для слів <8 символів, ≤2 для ≥8, слова <4 символів не
      fuzzy-яться (анти-сміття); парсер НЕ виправляє — корекція лише на
      lookup (`streetFuzzyMatches`);
    - евристика «вулиця, село» вимагає, щоб перша частина НЕ мала латинських
      літер («Dniprovs'ki Porohy St» не село);
    - тести: test/addresses-search.test.ts (9 кейсів проти реального API).
11. **Фікс /help (баг з live-тестів):** Telegram legacy Markdown ламався на
      самотньому `_` у URL `checkenergy_zp` («Can't find end of the
      entity») — escape `\\_` у шаблонних літералах texts.ts/texts-ru.ts
      (у runtime-рядку мусить бути `\_`; одинарний `\` у шаблоні з'їдається).
      Перевірено емпірично probe-ем на фейковий чат: UK+RU PARSE OK.
12. **FSM-перейменування:** код був правильний — баг юзера припав на старий
      деплой. Додано регресійний тест (test/rename-fsm.test.ts: SQL/
      параметри renameUserAddress + setState через фейковий пул, працює в CI
      без Postgres) і скидання застарілого FSM-стану при натисканні кнопки
      меню (інакше наступний вільний текст хибно спрацює як назва адреси).
13. **Фідбек:** копія тепер слатиметься у чат розробника через
      `FEEDBACK_CHAT_ID` у .env (порожньо — лише лог); помилки доставки не
      показуємо юзеру.
14. **Швидкість:** індекс адрес кешується (TTL 5 хв); заміри на живих
      19245 рядках: побудова 17.5 мс, lookup 0.6–2.0 мс; додано прогрів
      кешу на старті бота.
15. **Міграція v3:** `sent_notifications.offset` → `offset_min` (offset —
      зарезервоване слово Postgres); застосована автоматично на старті.
16. **CI + git:** `.github/workflows/ci.yml` (ubuntu-latest +
      windows-latest, ті ж три кроки перевірки); репо під git, remote
      `git@github.com:ByteMe6/svitlo-tg-bot.git`, гілка master; AGENTS.md з
      правилами проєкту.

### Технічні рішення, зафіксовані в етапі 7 (дотримуйся їх)

- **RU-тексти:** `texts.ts` — каталог іменованих експортів (без об'єкта `T`);
  `texts-ru.ts` — паралельний каталог; `getT(lang)` повертає відповідний
  модуль. Нові рядки — в обидва файли одразу, паритет ключів обов'язковий.
- **Inline deep-links:** `https://t.me/{BOT_USERNAME}?start=<payload>`
  (inline-результат не може напряму запустити /start).
- **Markdown:** `parse_mode: 'Markdown'` чутливий до самотніх `_`;
  підстановки користувача — через `escMd()`; URL з `_` — escape `\\_` у
  джерелі (шаблонний літерал з'їдає одинарний `\`).
- **FSM:** лише `users.state_json` + `setState/readState`; кнопка меню
  скидає стан перед обробкою.
- **§10.9:** поріг ≥5/30 хв, тротл ≤1/2 год через app_state; перевірку
  аварії ЗОЕ свідомо опущено (див. п.9).
- **pinnedStatus=false:** /status надсилає, але не пімне (інтерпретація).
- **Пошук:** fuzzy лише на lookup, не в парсері; анти-сміття: слова <4
  символів без fuzzy, потрібна однакова кількість слів.

### Команди перевірки й деплою

```bash
./node_modules/.bin/tsc --noEmit      # typecheck
./node_modules/.bin/vitest run        # 109 тестів, мусять бути green
npm run build                         # production-збірка
docker compose build bot && docker compose up -d bot   # деплой
docker logs svitlo-zp-bot-bot-1 --tail 50               # логи
curl -s http://127.0.0.1:3000/healthz                   # {"status":"ok","db":"up"}
```

### Відомі «хвости» (не баги, планові)

- «🗺 Карта» — заглушка до етапу 9; WebApp (8/9), постер (10), канал (11),
  сайт (12) — ще не реалізовані.
- Сусідські алерти без перевірки аварії ЗОЕ (свідоме спрощення §10.9).
- `FEEDBACK_CHAT_ID` заповнений у .env на live (995888863); у .env.example —
  порожній з коментарем.
- Fuzzy-пошук може давати рідкісні хибні спрацювання для дуже близьких
  назв вулиць (поріг 1–2 редагування) — acceptable trade-off проти
  пропущених через опечатки.

## Стан проєкту

### Завершено (етапи 1–7, позначені [x] у PLAN.md)

| Етап | Результат |
|---|---|
| 1. Каркас | TS strict ESM, grammY, Docker 2-stage, compose (bot+postgres:16), міграції, /healthz, zod, pino |
| 2. Джерела | `zoe-site.ts`, `zoe-channel.ts`, `core/chain.ts` (перше валідне перемагає, backoff); `Source.fetch()` → [сьогодні, завтра], newest wins per date |
| 3. Адреси | GViz CSV, нормалізація вулиць/будинків, індекс 17 358 записів, 4-етапний пошук, cron 06:00/18:00 |
| 4. Екрани UA | усі §9: /start+мова, меню, перевірка, графіки, адреси (пошук→картка→збереження→ліміт 10), «Чому немає світла?», FSM |
| 5. Сповіщення | watcher + diff + нагадування/повернення/ранок/тиждень/тихий день/ремонти (§10), idempotency, repair-блоки на екранах |
| 6. Налаштування | сітка 13 опцій в одному редагованому повідомленні (§6.2) + під-екрани §6.3–6.6, тексти §9.10–9.10.3 побайтово, patchSettings |
| 7. Групи/inline/RU | /status+закріплення (§9.15/§10.10), /deviations+звернення (§9.16), /share (§9.11.4), /queues адмін (§9.17), inline (§6.7), /start-дилінки (§5.1), changeButtons (§10.1), сусідські алерти (§10.9 спрощено), RU-локалізація (texts-ru.ts + getT), typo-толерантний пошук адрес |

### Етап 5 — ключові файли й рішення

- `src/sources/zoe-repairs.ts` — сервіс ЗОЕ `/event/api.php` (ланцюг
  регіон→вулиця→будинок→результат). **Зараз сервіс повертає «error» — це не
  баг:** деградація за дизайном (null → без repair-блоку).
- `src/notify/engine.ts` — Watcher: 60с / 20с у вікні 19:30–00:30, jitter ±3с;
  diff з 5 варіантами (§10.1), cleanup, extra-checks +60с/+180с (§10.12);
  нагадування offsets 30/10/20/60 + 0 «у момент» (TimeToStart ∈ [1, offset];
  offset 0 → [-1, 1)); повернення (0 < timeToEnd ≤ offset; offset 0 → <1.5);
  ранок 08:00–12:00 catch-up; неділя 20:00–24:00 (chat_state
  `last_weekly_date` = Monday ISO); ремонти ≤1 раз/10 хв; boot_done +
  fingerprint (§10.11).
- `src/storage/db.ts` — міграція v3: `app_state`, `chat_state`,
  `sent_notifications` (PK chat_id, type, date, queue, range, offset).
- `src/storage/notifications.ts` — get/setAppState/ChatState, hasSent/markSent.
- `src/bot/texts.ts` — усі §10-тексти (побайтово з ТЗ §10).
- `src/bot/handlers.ts` — repair-блоки: `screenWhy` (WHY_REPAIR +
  WHY_REPAIRS_UPDATED) і `showCard` (CARD_REPAIR / NO_REPAIRS), хелпери
  `REPAIR_KIND_LABEL`, `reasonsFresh`.
- Звук (§10.1/§10.7): soundMode off → завжди без звуку; quiet → без звуку,
  крім urgent (нове відключення активне або <3 год); important → зі звуком
  лише urgent.
- Тести: 81 (test/notify.test.ts — 29 нових: inQuietWindow, parseRepairKind,
  parseEndTime, scheduleChangeText, reminderText, returnText, morningText,
  weeklyBlockText, repair-тексти).

### Етап 6 — ключові файли й рішення

- `src/bot/texts.ts` — секція §9.10–9.10.3: `settingsText(s)`,
  `remindersText(s)`, `QUIET_TEXT` (константа), `viewText(view)` — тексти
  побайтово з ТЗ; хелпери значень `fmtReminderOffsets` (`за X хв`, join ', ',
  порожній → «вимкнено»), `fmtQuiet`, `fmtSoundMode`, `fmtReturnReminder`
  (цикл 10→20→30→60→вимкнено), `fmtScheduleView`, `fmtOnOff`.
- `src/bot/keyboards.ts` — `settingsKb` (10 рядів §6.2), `remindersKb`
  (§6.4: ⏰ мультивибір 10/20/30/60 + 💡 + offset 0 «у момент» + ⬅️ Назад),
  `quietKb` (§6.5: години-початок 20:00–01:00 + «Вимкнути» лише якщо
  увімкнено), `viewKb` (§6.6: 3 вигляди, без Назад); хелпер `toggleLabel`:
  `✅` після емодзі (`🔔✅ Тихий режим`), вимкнено → ` —` в кінці.
  ВАЖЛИВО: grammy `.row()` у кінці створює порожній рядок — не викликати
  після останньої кнопки (графіка viewKb).
- `src/bot/handlers.ts` — `screenSettings` (нове повідомлення §9.10) +
  `redrawSettings` (safeEdit того самого повідомлення); усі зміни опцій
  редагують сітку на місці. Callback-префікси: `set:<name>` (тогли, звук
  all→important→off, 💡-цикл, `set:queues` → ОДРЕМНЕ нове повідомлення
  §6.3 з T.QUEUE_PICK + queueGridKb, `set:back` лише на §6.4/§6.5),
  `remt:<off>` (мультивибір ⏰), `retr:<off>` (0 = «у момент», повторний тап
  вимикає), `quiet:<hour>`/`quiet:off` (quietFrom = година початку,
  quietTo = завжди '06:00', вимкнення → null), `view:1|2|3`. Існуючий
  `rem:` (§9.1) НЕ змінено. «🌐 Мова» → `more:lang` (переюзано з §9.11).
- Зберігання: `patchSettings(pool, userId, patch)` — jsonb-merge, безпечно
  для одиночних полів. Модель `Settings` у src/bot/settings.ts не змінювалась.
- Свідомо відкладено: pinnedStatus/changeButtons/neighborQuestions — лише
  значення (діти етапу 7); вигляд 3 («ланцюжок дня») у format.ts не
  реалізовано — приклади §9.10.3 це статичний текст ТЗ.
- Тести: 96 (+15 у `test/settings-ui.test.ts`: тексти побайтово §9.10–
  9.10.3, структури 4 сіток через `.inline_keyboard`, правила ✅/—,
  відсутність «⬅️ Назад» на головному екрані).

### Технічні рішення (зафіксовані)

| Рішення | Значення |
|---|---|
| Dockerfile | 2 етапи: build (npm ci + tsc) → runtime (node:22-slim, non-root) |
| FSM | users.state_json (без @grammyjs FSM) |
| Ідемпотентність | sent_notifications PK (chat_id, type, date, queue, range, offset) |
| Range-key змін | `removedRanges|addedRanges` (fmtRanges) |
| Час | dateKyiv/hhmmKyiv/addDays з `src/core/time.ts`; усе «завтра» = +1440 хв |
| zoe.com.ua/event/api.php | недоступний («error») — не чинити, деградація |

### Команди перевірки

```bash
./node_modules/.bin/tsc --noEmit      # має бути exit 0
./node_modules/.bin/vitest run        # 109/109 passed
npm run build                         # exit 0, dist/
```

### Чек-лист етапу 6 (Налаштування) — виконано 15.12.2026

- [x] Екран «🔔 Налаштування» (§9.10 + §6.2): inline-сітка в одному
      повідомленні, редагується на місці (redrawSettings/safeEdit)
- [x] 13 опцій: черги (окреме повідомлення §6.3), вигляд графіка (1/2/3, §6.6),
      нагадування перед відключенням (§6.4, ⏰ 10/20/30/60 + «у момент»),
      нагадування «світло повернеться» (💡 + offset 0), тихий режим (§6.5,
      quietFrom 20:00–01:00 + quietTo=06:00), звук (all/important/off, цикл),
      cleanupOldChanges, morningBrief, quietDays, weeklySummary, pinnedStatus,
      neighborQuestions, changeButtons
- [x] Опції pinnedStatus/neighborQuestions/changeButtons — стан показується,
      дія/ефект відкладені (етап 7), зберігаються через patchSettings
- [x] Зміна опцій → patchSettings + перемальовування сітки на місці
- [x] Тексти — звірено побайтово з ТЗ §9.10–9.10.3 (тести перевіряють)
- [x] Тести на нові хелпери/сітки (+15, всього 96); tsc/vitest/build чисті
- [x] PLAN.md [x] + «Поточний статус» + розділ у HANDOFF.md

### Відомі «хвости» (не баги)

- Repair-блоки нічого не показують, поки ЗОЕ event/api.php лежить.
- Menu-button «Розклад» і «🗺 Карта» — заглушки до етапів 8/9.
- Команда `npx …` у цьому оточенні іноді зависає на npm notice — використовувати
  `./node_modules/.bin/…` напряму.

---

## Етап 8 — WebApp «Розклад» (завершено 18.12.2026)

### Що зроблено

**HTTP API (ТЗ §13)** — `src/api/routes.ts` + `src/server.ts`:
- Auth: `Authorization: tma <initData>`, HMAC-SHA256 (secret =
  HMAC("WebAppData", BOT_TOKEN)), pure-модуль `src/api/initdata.ts`
  (timing-safe compare, max age 24 год + 1 год skew); 401 без/з невалідним.
- Rate limit 60 req/хв на користувача — `src/api/rate-limit.ts` (fixed
  window, in-memory, ін'єктований `now`); 429 + `Retry-After`.
- Ендпоінти: `GET /api/me`, `GET /api/schedule?date=today|tomorrow`,
  `GET /api/schedule/:queue`, `GET /api/address/search?q=`,
  `POST /api/address`, `PATCH /api/address/:id` (label ≤32),
  `DELETE /api/address/:id` (ліміт 10), `POST /api/subscription`.
  Помилок-енергія `{error:{code,message}}`; `Cache-Control: no-store`
  (персональні), `public, max-age=20` (графік).
- `/api/me` додатково віддає `botUsername`/`supportUrl` (з ServerDeps —
  НЕ loadConfig() у роутерах, щоб не ламати тести).

**Фронтенд `src/webapp/`** (Vite 6 + React 18 + TS strict):
- Збірка → `dist/`, у Docker — етап `webapp` → `/app/webapp-dist`;
  express роздає на `/webapp/` (SPA-fallback на index.html).
  `WEBAPP_DIST` (дефолт `webapp-dist`); порожньо — статика вимкнена.
- `tg.ts` — **офіційний скрипт `telegram-web-app.js` у `<head>`** (не npm
  @telegram-apps/sdk: доку не була доступна в оточенні збірки; типізований
  wrapper сам). ready()/expand()/themeChanged/HapticFeedback.
- `theme.ts` — тема строго з themeParams (§11.4): CSS-змінні
  --bg/--bg2/--text/--hint/--accent/--danger/--sep/--header/--outage;
  жива реакція на themeChanged без перезавантаження; AA-контраст тексту
  (перерахунок WCAG, фолбек чорний/білий); жодного prefers-color-scheme.
  Фіксована палітра: жовта дуга #F6C945 (світло), дуги відключень
  #1F1F1F (dark) / #FFFFFF (light) + тонке --sep кільце для видимості.
  Фолбек у звичайному браузері: темна #212121.
- Компоненти: `Dial` (SVG-дуги, позначки 00/06/12/18/24, біла крапка +
  хвіст поточного часу, анімація обертання 300 мс через CSS transition),
  `IntervalList` (минуло / зараз, ще … / через …; порожній стан — ✅),
  `QueueChips` («Лише мої»/«Усі черги» сегмент + чіпи 1.1…6.2),
  `DayTabs` («Завтра графіка ще немає» при date=null, §14.3),
  `SubscriptionRow` (POST /api/subscription, синхрон з ботом),
  `Addresses` (debounce 400 мс автокомпліт, інлайн-перейменування,
  2-крокове видалення, «🔦 Чому немає світла?» →
  `t.me/<botUsername>?start=why` через openTelegramLink),
  `AllQueues` (12 смужок 24 год + біла лінія часу, клік = вибір черги),
  `TomorrowEmpty` (текст ТЗ; гістограму відклали — /api/stats ще не
  підключено), `Footer` (підтримка/джерело/дисклеймер/UA·RU).
- `i18n.ts` — словники uk/ru з повним паритетом (типізація `const ru: Dict`);
  мова: localStorage → initData.user.language_code → /api/me.lang.
- Стан: today+tomorrow паралельно, refresh 60 с; nowMin кожні 30 с.
- `routeStart` в `src/bot/handlers.ts`: payload `why` → screenWhy
  (той самий екран, що з меню бота).
- Меню-кнопка «📊 Розклад» (`setChatMenuButton` web_app) — лише якщо
  задано `WEBAPP_BASE_URL` (інакше Telegram не покаже кнопку).

### Рішення та відхилення від ТЗ

| Рішення | Обґрунтування |
|---|---|
| telegram-web-app.js скриптом, не sdk-пакет | ТЗ §11.4 вимагає саме скрипт у `<head>`; sdk — зручніше, але доку недоступна в CI/оточенні |
| /api/stats не підключено до TMA | Гістограма на «Завтра» відкладена до етапу, де endpoint буде оточений; зараз — текстовий стан ТЗ |
| Індекс адрес для API — окремий кеш `createIndexCache(pool)` у routes.ts | Уникнення рефакторингу bot/handlers.ts (5-хв TTL) |
| Фронтенд — окремий package.json у src/webapp | Свій vite/react-лант; кореневий tsconfig виключає src/webapp |
| Rate limit in-memory (не Redis) | Один инстанс бота; достатньо для 60/хв на користувача |

### Тести та верифікація

- 158 тестів (15 файлів): +`test/initdata.test.ts`, +`test/rate-limit.test.ts`,
  +`test/stats.test.ts`, +`test/api.test.ts` (18 інтеграційних із фейковим pg).
- `./node_modules/.bin/tsc --noEmit` exit 0; `./node_modules/.bin/vitest run`
  158/158; `npm run build` exit 0; `src/webapp`: `tsc --noEmit` + `vite build` OK.
- Live smoke: `/healthz` ok; `/webapp/` 200 + assets 200; `/api/*` без
  авторизації → 401 `{error:{code:"unauthorized"}}`.
- Docker: 3-етапний (webapp → build → runtime); `.dockerignore` додано
  `**/node_modules` і `src/webapp/dist`.

### Коміти

- `8bc0ee0` — API: initdata/rate-limit/stats/routes/server wiring, menu-button.
- `800583b` — фронтенд Mini App + botUsername/supportUrl у /api/me + payload
  `why` + Dockerfile webapp-етап.

### Що далі (етап 9 — «Карта»)

- Leaflet + OpenFreeMap; потрібні дані для мапи (геометрія черг/будинки —
  джерело індексу адрес уже є: 19905 рядків, колонки queue/street/house).
- Таймлайн «Програти день», шари «💡 Світло»/«🎨 Черги», лічильники, легенда.
- Меню-кнопка «🗺 Карта» досі заглушка (етап 9).

## Етап 9 — WebApp «Карта» (завершено 19.12.2026)

### Що зроблено

- **Бекенд**: міграція 4 (`street_geo`, `osm_building`), `src/storage/street-geo.ts`
  (завантаження точок вулиць + детермінований FNV-1a-джітер будинку),
  `scripts/geocode-streets.ts` (`npm run geocode [--force] [--limit N]`,
  resume-safe, Nominatim 1.1 с/запит), ендпоінти:
  - `GET /api/map/data` — schedulePayload + `minute`, `mapStyleUrl`,
    лічильники, дедупліковані `streets`, компактні кортежі будинків
    `[streetIdx, houseNorm, lat, lng, queueIdx]`, `housesTotal`, `geocoded`;
    Cache-Control 20 с;
  - `GET /api/map/status?minute=0…1439` — лічильники на хвилину
    (400 `bad_request` на невалідну хвилину).
- **Меню-кнопка** «🗺 Карта» (`setChatMenuButton` web_app, `?screen=map`).
- **Фронтенд** (`src/webapp/src/components/MapView.tsx`): Leaflet 1.9 +
  MapLibre GL (шар OpenFreeMap, стиль dark/light через `setStyle` за темою);
  ~20 тис. будинків canvas-маркерами з диф-рендером; чипи «Усі черги,
  1.1…6.2» (підказка 2.1); пошук вулиці; таймлайн-слайдер 0…1410 крок 5
  «▶ Програти день» + «Зараз»; вкладки Сьогодні/Завтра; перемикання шару
  «💡 Світло»/«🎨 Черги»; картка будинку («Зберегти адресу», «🔦 Чому
  немає світла?»); лічильники 🔴/🟡 + легенда; геолокація. Lazy-чанк
  через `?screen=map`/`#map`.
- **Геокодування (live)**: 442 унікальні вулиці в `street_geo` з 448
  (88 не знайдено Nominatim — перелік у виводі скрипта); координати мають
  15 613 з 19 905 будинків (362 вулиці в payload).
- **Деплой HTTPS**: спочатку Caddy (авто-TLS LE) — відкинуто: Let's Encrypt
  отримував `tls: internal error`, бо 80/443 на роутері прокинуті на іншу
  машину (nixserver), а IP хоста динамічний (DHCP/Wi-Fi). Підсумкове
  рішення — **Cloudflare Tunnel**: зона `samedy.xyz` уже на NS Cloudflare,
  тунель `svitlo-webapp` не потребує вхідних портів і стійкий до зміни IP.
  Caddyfile/сервіс прибрані; у compose сервіс `tunnel` (cloudflared,
  `network_mode: host`, `user: 1000:1000` — образовий `nobody` не читає
  `~/.cloudflared` з правами 600/400). Конфіг ingress — `cloudflared/config.yml`
  (у репо); облікові дані (`cert.pem`, `<tunnel-id>.json`) — поза репо.
  `WEBAPP_BASE_URL=https://svitlo.samedy.xyz` у `.env`.

### Рішення та відхилення від ТЗ

| Рішення | Обґрунтування |
|---|---|
| Координата будинку = точка вулиці + детермінований джітер ±~45 м | Точних будиночків у джерелах немає; джітер стабільний (той самий вхід → та сама точка), масштаб ≈ житловий квартал; dokumentовано як наближення (§11.2 допускає) |
| Лічильники лише 🔴 відключено / 🟡 світло | Немає масового джерела для 🟠 (ремонт) — легенда показує лише візуалізовані стани |
| Чекбокс «Будинки поза списками ЗОЕ» + сірий OSM-шар відкладено | `osm_building` існує, але немає bbox-ендпоінту і наповнення; ТЗ §11.2 — позачерговий пункт |
| Перерахунок лічильників/станів на клієнті при кожному тіку слайдера | Без API-виклику на кожен крок (економія трафіку; дані повні в `data.queues`) |
| MapLibre-воркер через `?url`-імпорт + `setWorkerUrl` | Vite не бандлить воркер maplibre-gl автоматично; v6 не має default-експорту |
| `/api/map/data` ~700 КБ без стиснення на Express | Acceptable: Caddy→тунель; Cloudflare стискає (gzip/brotli) на Своєму еджі автоматично |
| Cloudflare Tunnel замість Caddy/прокидання портів | 80/443 зайняті іншою машиною, IP хоста динамічний; TLS на еджі Cloudflare; жодних вхідних правил на роутері |

### Тести та верифікація

- 164 тести (16 файлів): +ендпоінти мапи в `test/api.test.ts`
  (auth 401, bad minute 400, `minute` у payload).
- `./node_modules/.bin/tsc --noEmit`, `./node_modules/.bin/vitest run`
  164/164, `npm run build` — exit 0; `src/webapp`: `tsc --noEmit` +
  `vite build` OK.
- Live smoke через HTTPS: `/healthz` ok; `/webapp/?screen=map` 200;
  `/api/me`, `/api/map/data` з валідним initData → 200 (`geocoded: 15613`,
  `housesTotal: 19905`, `streets: 362`); без авторизації → 401.
- Тунель: 4 зарегистрировані Cloudflare-конекції (quic), `restart:
  unless-stopped`.


### Виправлення 19.12.2026 (після деплою)

- Реальний Telegram `initData` завжди отримував 401, і замість діаграми
  показувалась заглушка «Ця сторінка відкривається з Telegram…».
  Причина: `src/api/initdata.ts` використовував як ключ HMAC hex-рядок
  `HMAC_SHA256('WebAppData', token)`, а за офіційним алгоритмом Telegram
  ключем є СИРІ байти цього HMAC. Тести були зеленими, бо `buildInitData`
  рахував підпис тією ж помилковою схемою.
- Виправлено `webAppSecret()` → Buffer; у `test/initdata.test.ts` додано
  регресійний тест із незалежним обчисленням за офіційним алгоритмом.
  У `src/server.ts` auth-міделвеар логить причину відхилення
  (`reason`, без самого initData). 165 тестів.
- Live-перевірка через тунель із валідним initData: `/api/me`,
  `/api/map/data`, `/api/schedule?date=today` → 200.


### Полірування циферблата під оригінал (19.12.2026)

- `Dial.tsx`/CSS перероблено за еталонним скриншотом оригінального бота:
  товсте кільце (28 із 330 viewBox, зовн. радіус 136 / внутр. 108), жовтий
  `#FFC23D` (оновлено `--light-arc`, `COLOR_POWER` і CSS мапи; відхилення
  від `#F6C945` у ТЗ §11.4 — за візуальним еталоном), білий статус замість
  жовтого, 24 годинні насічки кожні 15°, довші білі риски й підписи
  00/06/12/18 (без «24»), біла крапка-«виріз» на середині кільця зі
  стрілкою всередину, прибрано зайві обводки; розміри тексту
  27/17/14 px.


### 1:1 до оригінального бота (19.12.2026)

- Оформлення наближено до еталонних скриншотів: шрифт Montserrat (Google
  Fonts у `index.html` + фолбек), колонка контенту 472px із шапкою на всю
  ширину («… ⚡ Графік відключень»), циферблат 330px (кільце 272px),
  чіпи (активний — світла пігулка, перемикач — акцентний текст), вкладки
  днів, заголовки секцій сірим НАД картками, картка інтервалів
  (19px час, активний білий, скасований перекреслений бірюзовий),
  підписка (текстова кнопка), адреси (іконки ✏️/🗑️, рядок
  «місто, вул. …, № · черга», сіре попередження, кнопки під карткою:
  «🔦 Чому немає світла?» і «➕ Додати адресу»), футер, смужки «Усі черги»
  з віссю 00/06/12/18/24.
- Додано скасовані інтервали (як в оригіналі): міграція 5
  (`schedules.cancelled_json`), `mergeCancelledRanges` у
  `src/storage/schedules.ts` (зник із графіка → скасований; повернувся →
  прибрати), поле `cancelled` в `/api/schedule` і `/api/map/data`,
  перекреслений рядок «скасовано» + пунктирна бірюзова дуга на
  циферблаті. 168 тестів (+`test/cancelled.test.ts`).
- У центрі циферблата під час відключення тепер «до HH:MM» (як в
  оригіналі), а не «з HH:MM до HH:MM».

### Що далі (етап 10 — «Оголошення» A4 + QR)

- Серверна/клієнтська генерація QR (deep-link), друкована версія A4,
  смужки черг, `POST /api/hit/poster` (§11.3), /share-картки.

## Команда /menu (19.12.2026)

За проханням замовника додано команду `/menu`, яка знову показує головну
reply-клавітуру (§4.3), якщо вона «зникла» з поля зору користувача.

- `src/bot/handlers.ts`: `bot.command('menu')` — лише в приватному чаті;
  відповідь `MENU_HINT` + `reply_markup: mainMenu(lang)`.
- `src/bot/texts.ts` / `texts-ru.ts`: ключ `MENU_HINT`
  («Головне меню — під екраном 👇» / «Главное меню — под экраном 👇»,
  повний паритет); у довідці /help додано рядок
  «⌨️ Головне меню зникло? /menu — показати клавіатуру знову».
- `src/index.ts`: `/menu` додано в `setMyCommands`.
- Документація: ТЗ §5 (рядок у таблиці команд) і §9.13 (рядок у тексті
  довідки), PLAN.md («Поточний статус»).

## Етап 10: «Оголошення для під'їзду» (21.12.2026)

Публічний постер A4 з QR-кодом — ТЗ §11.3. Задеплойжено і перевірено
live (https://svitlo.samedy.xyz/poster/).

- **`src/poster.ts`** — уся чиста логика: `normalizePosterParams`
  (`?a=` адреса ≤80 символів, `?q=` черги повторювані/через кому,
  валідація `QueueId`), `qrStartPayload` (черги через `-`, без черг —
  `poster`), `qrDeepLink` (`https://t.me/{bot}?start=…`),
  `posterPageUrl`, `getQrSvg` (пакет `qrcode`, EC M, margin 2, SVG,
  кеш за payload ≤500 записів), `renderPosterPage` (SSR HTML: A4,
  сітка чекбоксів 1.1…6.2, плашки черг, 48 смужок для відривання з
  @ботом, `noindex`, beacon-скрипт на `beforeprint`/кнопку).
- **Міграція v6** (`src/storage/db.ts`): `analytics_events`
  (event/a/q/u/via/created_at). **`src/storage/analytics.ts`**:
  `recordAnalytics` — помилки БД не кидаємо (beacon не ламає сторінку),
  clamp полів (80/64/32/16).
- **`src/server.ts`**: `GET /poster|/poster/` — публічні (без auth),
  Cache-Control 60с; `POST /api/hit/poster` — публічний, JSON ≤4kb,
  окремий RateLimiter 10/хв на IP, завжди 204.
- **`src/api/routes.ts`**: `GET /api/poster?queue=&address=` (auth) →
  JSON `{address, queues, qrPayload, deepLink, pageUrl}` для TMA.
- **Бот** (`src/bot/handlers.ts`): кнопка «Оголошення» в екрані обміну
  адресою — `web_app` на `/poster/?a=…&q=…`; без `WEBAPP_BASE_URL` —
  fallback текстова кнопка `stub:poster` (текст `POSTER_OPEN`).
  Нові тексти `POSTER_OPEN`/`MENU_HINT` з паритетом uk/ru.
- **Тести**: `test/poster.test.ts` (парсинг, QR, рендер, XSS-екранування,
  48 смужок, кеш SVG) + інтеграційні в `test/api.test.ts` (fake pool:
  `INSERT INTO analytics_events`, /poster 200, beacon 204+запис,
  /api/poster JSON/401). Всього 214 тестів green.
- **Live-перевірка**: /healthz 200, /poster/ 200 (15.7 KB, QR SVG),
  POST /api/hit/poster 204 → рядок `poster_print` у БД, публічний
  тунель 200.

## Етап 14 крок 1: парсер Києва (21.12.2026)

Рішення замовника №2 (PLAN.md): продукт переходить на Київ —
адресна модель, черги користувачеві НЕ пропонуються; група з 60
внутрішніх визначається автоматично за адресою. Парсери ЗОЕ не
чіпалися (залишаються в коді як пам'ять, невикористані).

- **`src/sources/kyiv-yasno.ts`**: чисті парсери + тонкі HTTP-
  обгортки до JSON-API Yasno/ДТЕК `https://app.yasno.ua/api/blackout-
  service/public/shutdowns` (регіон 25, ДСО 902, без auth):
  - пошук вулиць/будинків (`addresses/v2/streets|houses`),
  - група адреси (`addresses/v2/group` → `{group, subgroup}`; 404 → null),
  - планові відключення по 60 групах (`regions/25/dsos/902/planned-
    outages`: today/tomorrow, слоти — хвилини від півночі,
    `Definite`/`NotPlanned`, статуси `ScheduleApplies`/`WaitingForSchedule`),
  - тижневий прогноз по адресі (`probable-outages`).
- **Фікстура** `test/fixtures/kyiv-planned-outages.json` — жива
  відповідь API (21.12.2026), 21 тест (`test/kyiv-yasno.test.ts`).
- **`scripts/smoke-kyiv.ts`** — live-смоук: 60 груп із відключеннями,
  оновлено 20:30; ланцюг «Хрещатик → 20-22 → група 1.1» OK.
- далі (кроки 2+): інтеграція в бота — адреси Києва, FSM пошуку
  адреси, сповіщення без вибору черги.

## Тексти бота переписано під Київ (21.12.2026)

Продовження «Рішення замовника №2»: user-тексти обох каталогів
(`src/bot/texts.ts` uk + `src/bot/texts-ru.ts` ru) переписано з
Запоріжжя/ЗОЕ на Київ/Yasno. Парність ключів збережена (перевірялось
дифом експортів + `tsc` + 214 тестів green).

- Бренд: «Світло Києва ⚡» (SITE_SCREEN), джерело — Yasno /
  ДТЕК «Київські електромережі» (yasno.ua); приклади адрес:
  Хрещатик 22, Європейського союзу 53.
- Прибрано: ЗОЕ-канал t.me/checkenergy_zp (київського каналу ще
  немає), «12 черг» → «усі черги», згадки сіл Запорізького району і
  Укрзалізниці; час публікації графіка узагальнено («напередодні»)
  замість ЗОЕ-шних 19:30–22:00.
- Ремонти/аварії/скарги: оператор — ДТЕК (раніше ЗОЕ); НКРЕКП.
- Термінологію «черга» і ГПВ збережено (Yasno/Київ теж вживають).
- **Бек-ап ЗОЕ-текстів**: `backup/zoe-2026-12-21/` (texts.ts,
  texts-ru.ts, README) + тег git `zoe-texts-backup-2026-12-21`.
- `test/notify.test.ts`: очікування «планові роботи ЗОЕ» → «ДТЕК».
- Логіка не змінювалася: пошук адрес і сповіщення ще ЗОЕ-контур —
  інтеграція Yasno кроками 2+ (Етап 14). До неї київська адреса в
  боті дасть «Не знайшов таку адресу» — це очікувано.
- Залишяться ЗП-сліди (окремий крок): заголовок/підвали в
  `src/poster.ts`, i18n webapp, `BOT_USERNAME=CheckEnergyZPBot`,
  ім'я/канал бота в BotFather.
- Деплой: образ перебудовано, healthz 200, індекс адрес стартує.

## Централізація текстів і постер під Київ (21.12.2026)

Продовження «Тексти бота переписано під Київ»: решта ЗП-сліди в
user-коді прибрані, рядки сконцентовано в каталогах.

- `src/bot/texts.ts` / `texts-ru.ts`: додано секцію централізації —
  заголовки екранів (ADDRESSES_TITLE, WHY_TITLE, MORE_TITLE), кнопки
  меню (MENU_BTN_* + MENU_ACTIONS), підказки вибору нагадувань
  (REM_PICK_*), REPAIR_*/BTN_*/LBL_*/MORE_*/SET_*/REM_AT_MOMENT*,
  NO_POWER_BTN/POWER_ON_BTN, CHAT_FALLBACK тощо. RU-дзеркало
  повне (parity-тест нижче).
- `src/bot/handlers.ts`, `src/bot/keyboards.ts`, `src/notify/engine.ts`:
  усі inline `lang === 'ru' ? … : …` замінено на `getT(lang)`; меню
  дій тепер будується з `MENU_ACTIONS` обох каталогів (латентний баг:
  RU-користувачі не мали дії «🗺 Карта» — тепер мають).
- Новий `src/poster-texts.ts`: HTML-шаблон постера під Київ
  («за графіком Yasno», «ДТЕК», фолбек-посилання `yasno.ua` замість
  checkenergy.zp.ua — рішення замовника №2). `src/poster.ts` лишив
  чисту логіку (параметри, QR, кеш SVG) + re-export;
  `test/poster.test.ts` оновлено (футер → yasno.ua).
- Webapp `src/webapp/src/i18n.ts`: appName «Світло Києва/Света Киева»,
  mapTitle «… Києва/Киева», updatedZoe → «Оновлено Yasno»,
  dataSource → yasno.ua (ДТЕК «Київські електромережі»),
  disclaimer → «не пов'язаний із Yasno та ДТЕК», списки ЗОЕ → Yasno.
- Фолбек імені бота: `config.BOT_USERNAME_DEFAULT` ('CheckEnergyZPBot'
  — рішення №1, змінюється через BOT_USERNAME у .env) + дзеркало
  `BOT_USERNAME_FALLBACK` у `src/webapp/src/api.ts` (окремий бандл).
  `server.ts`, `api/routes.ts`, Addresses.tsx, MapView.tsx більше не
  хардкодять; MapView приймає `botUsername` з props (App.tsx).
- Новий `test/texts-parity.test.ts`: однаковий набір експортів UK/RU +
  значення string/function/object (раніше паритет контролювався лише
  вручну — locale.ts кастує RU до `typeof uk`).
- Залишиться на кроки 2+ (Етап 14): центр/дані мапи (ZOЕ-будинки),
  канал у CHANNEL_URL, ім'я бота в BotFather.
- Тестів 216 (214 + 2 parity); tsc --noEmit, vitest, npm run build і
  webapp (tsc + vite build) — чисті.

## Етап 14 крок 2: інтеграція Києва в бота (22.12.2026)

Адресна модель (рішення замовника №2): користувач працює лише з адресою
(вулиця + будинок), група Yasno визначається автоматично; вибір черги
користувачу більше не пропонується. КОМІТИ: `d37ba4c` (2.1), `bc2a0f4`
(2.2), `64af598` (2.3) — усі запушено в `master`.

### 2.1 — типи та джерело (`d37ba4c`)
- `src/model/types.ts`: `QueueId = string` (колись юніон 12 ЗОЕ-ключів);
  `QUEUE_IDS` лишено для ЗОЕ-ітерацій; `isQueueId()` — membership у
  QUEUE_IDS; нове `isKyivGroupKey()` = `/^\d{1,3}\.\d{1,2}$/` ('1.1'…'60.1').
  Конфлікт ключів '1.1'…'6.1' неможливий: режими взаємовиключні.
- `src/sources/kyiv-yasno.ts` → адаптер `kyivYasnoSource` в
  `SOURCE_BUILDERS`: один виклик planned-outages → `DaySchedule[]`;
  день входить, лише якщо status==='applies'; обидва дні waiting → `[]`;
  `ranges[key] = outages`. 4 тести адаптера.
- `ADDRESS_MODE` (`z.enum(['kyiv','zoe']).default('kyiv')`) у `config.ts`
  + `.env.example`. `format.ts`: фільтр undefined-рядків.

### 2.2 — FSM пошуку адреси (`bc2a0f4`)
- `handlers.ts`: вільний текст у приватному чаті → `fetchKyivStreets`:
  0 → `KYIV_NOT_FOUND`; 1 → питати будинок; багато → кнопки `kyivs:<i>`
  (ліміт 10). Стан `kyivHouse`: текст з цифрами → `fetchKyivHouses`
  (0 → `KYIV_HOUSE_NOT_FOUND`, стан зберігається; без цифр → новий пошук
  вулиці); кнопки `kyivh:<i>`; далі `fetchKyivGroup` (null → не знайдено)
  → `saveUserAddress` (queue=ключ Yasno, city='Київ', exact=true) +
  розклад дня. Помилки API → `KYIV_API_ERROR`.
- Стан-варіанти в users.state_json: `{mode:'kyivStreetPick'; streets}`,
  `{mode:'kyivHouse'; streetId; street}`, `{mode:'kyivHousePick';
  streetId; street; houses}` — у callback лише числові індекси.
- У kyiv-режимі вимкнено: сітка черг ('q:' → підказка `KYIV_QUEUES_HINT`,
  empty-queue гілки → підказка без сітки), «🗺 Карта» (меню → `NOT_READY`,
  прибрано з `mainMenu(lang, { kyiv: true })`), deep-link-черги
  фільтруються до ключів `N.1`; address deep-link → `kyivStreetSearch`;
  прогрев ЗОЕ-індексу лише при `!kyivMode`.
- Тексти `KYIV_*` в обох каталогах (parity). Термінологію «черга» kept
  для консистентності з рештою бота.

### 2.3 — watcher/API/постер (`64af598`)
- `engine.ts`: `WatcherDeps.repairs` тепер опціональний + `kyivMode`;
  repairs-блок під `if (this.deps.repairs)`; сусідські сповіщення
  ітерують `Object.keys(todayDay?.ranges)` (kyiv) або `[...QUEUE_IDS]`.
- `index.ts`: kyivMode → джерела лише `kyiv_yasno` (SOURCES ігнорується),
  без оновлення ЗОЕ-індексу (`stopRefresh` nullable), `repairsCache =
  undefined`; `kyivMode` передається в Watcher і startServer.
- `routes.ts` (+`kyivMode` в ApiDeps/ServerDeps/index.ts):
  - `/api/schedule/:queue`, `/api/poster`, `/api/subscription` —
    додатково приймають `isKyivGroupKey`;
  - `/api/address/search` (kyiv): query ділиться на вулицю/будинок
    (`/^(.*?)[\s,]+(\d[\w/.-]*)$/`), до 3 вулиць (з номером) або 1
    (без), будинки slice(10), групи через `Promise.all` + catch→null,
    результат ≤10 у форматі `SearchMatch` `{queue, exact:true, street,
    house, city:'Київ'}`; помилки апстриму → 502 `upstream`;
  - `POST /api/address` (kyiv): приймає `body.queue` якщо
    `isKyivGroupKey`, інакше резолв через довідник; не знайдено → 404.
  - `/api/map/*` не чіпано (порожній ЗОЕ-індекс → graceful empty).
- `poster.ts`/`poster-texts.ts`: `normalizePosterParams(sp, kyiv)` та
  `renderPosterPage({kyiv})` — у kyiv-режимі сторінка БЕЗ сітки
  чекбоксів ЗОЕ-черг (форма: лише адреса + друк), hint «Чергу бот
  визначить сам за адресою». QR deep-link приймає ключі Yasno.
- Новий `test/api-kyiv.test.ts` (5 тестів: ключі в двох режимах,
  сміттєві ключі → 404, normalizePosterParams). УВАГА: два сервери в
  beforeAll — обидва `once('listening')` підписувати ДО await (інакше
  hook timeout, події встигають відпрацювати в одному тіку).

### Деплой і smoke (22.12.2026)
- Прод перезапущено: `docker compose build bot && docker compose up -d bot`.
  Прод `.env` без `ADDRESS_MODE` → дефолт `kyiv` — прод ОФІЦІЙНО в
  київському режимі. Логи: `графік отримано` від `kyiv_yasno` щополлінгу;
  `/healthz` ok; `/poster/?a=…&q=20.1` — 0 чекбоксів, kyiv-hint присутній.
- Тестів 225/225; tsc --noEmit, vitest, npm run build — чисті.
- Тимчасові помилки після рестарту (не нові): «database system is
  starting up» (перший запуск раніше за db) і «chat not found» у
  розсилках старим підписникам — існуюча поведінка.

### Відомі обмеження (на пізніші кроки)
- Inline-режим і команда `/queues` лишились ЗОЕ-валідації (індекс у
  kyiv-режимі порожній → inline нічого не знаходить; /queues відкида
  київські ключі).
- Webapp-карта/пошук адрес у ТМА-мінізастосунку частково готові через
  нові API-гілки, але мапа показує порожній ЗОЕ-індекс — редизайн під
  Київ окремим етапом.
- Центр/дані мапи, канал `CHANNEL_URL`, ім'я бота в BotFather — пізніше.

## Рішення замовника №3 і план далі (22.12.2026)

Відповідь замовника на питання після завершення етапу 14 крок 2:

- **Новий бот: @CheckEnergyKyivBot.** Новий токен видано в чаті передачі
  (навмисне НЕ тут — у репозиторії токенів не буває). Оновити: прода
  `.env` (`BOT_TOKEN`, `BOT_USERNAME`), `BOT_USERNAME_DEFAULT` у
  `src/config.ts`, дзеркало `BOT_USERNAME_FALLBACK` у `src/webapp/src/api.ts`.
  Старе бот-ім'я `CheckEnergyZPBot`/`SHITOSUSUPERSHIT_bot` більше не
  використовується; існуючі користувачі мають перезайти через /start.
- **Канал: https://t.me/checkEnergy_Kyiv** — бот має всі права адміна.
  Публікації — аналог ЗОЕ-етапу 11 (PLAN.md), адаптований під Київ:
  денний пост (інтервали відключень по групах, не 60 рядків), блок
  «✏️ Що змінювалось», вечірній пост на завтра, тижневий підсумок,
  пінів, фінальний рядок із посиланням на бота. Джерело — kyiv_yasno.
- **Inline-режим лишається** (ZOЕ-індекс у kyiv-режимі порожній —
  перебудувати): результати по **адресах** (довідник ДТЕК:
  fetchKyivStreets/fetchKyivHouses → група) **і групах/«чергах»**
  (поточний стан: чи є відключення зараз, до котрої). Відповідь —
  стаття + кнопки з розкладом і дилінком «Відкрити бота». Кешування
  API обов'язкове (TTL, ≤2 запитів на query).
- **Веб-мапа — редизайн під Київ**: за адресами (пошукова модель, не
  20к маркерів). Геодані — таблиця `street_geo` + Nominatim
  (`npm run geocode`) для київських вулиць. Окрема вимога замовника:
  **оптимізація** (кеші геокодування/Yasno, lazy-чанки, без масового
  рендеру).
- Етапи 11–13 у ЗОЕ-вигляді **скасовано**.

### Порядок задач для наступної інстанції
1. Перехід на нового бота (токен → прода .env → імена в config/webapp →
   деплой → перевірка getMe/логів).
2. Канал t.me/checkEnergy_Kyiv (специфікація ЗОЕ-етапу 11 + ТЗ §10.15).
3. Inline-режим під Київ (адреси + групи, кеші).
4. Веб-мапа під Київ (за адресами, оптимізація).

Повний промпт для наступної інстанції (з токеном) надається в чаті
передачі — копіювати туди, не в репозиторій.

## Задача №3.1: перехід на нового бота @CheckEnergyKyivBot (22.12.2026)

Виконано першу задачу рішення замовника №3 (перелік вище).

- **Токен перевірено до змін:** `getMe` → `username: CheckEnergyKyivBot`,
  `supports_inline_queries: true` (знадобиться для задачі 3 — inline).
- **Код:** `BOT_USERNAME_DEFAULT` у `src/config.ts` → `CheckEnergyKyivBot`
  (коментар оновлено); дзеркало `BOT_USERNAME_FALLBACK` у
  `src/webapp/src/api.ts` → те саме; `.env.example`:
  `BOT_USERNAME=CheckEnergyKyivBot`.
- **Прод `.env` (поза git):** `BOT_TOKEN` замінено на новий, додано
  `BOT_USERNAME=CheckEnergyKyivBot`.
- **Деплой:** `docker compose build bot && docker compose up -d bot`;
  логи — старт без помилок авторизації, `/healthz` ok.
- Старе бот-ім'я `CheckEnergyZPBot` більше не працює — існуючі
  користувачі мають перезайти через /start (очікувано, нічого
  мігрувати; `users` лишаються, старі deep-link-посилання на старе
  ім'я мертво).
- Верифікація: tsc --noEmit, vitest 225/225, npm run build, webapp
  (tsc + vite build) — чисті.
- Далі за планом: задача 2 — канал https://t.me/checkEnergy_Kyiv.

## Задача №3.2: канал t.me/checkEnergy_Kyiv (22.12.2026)

Виконано другу задачу рішення замовника №3 — автопостинг у канал
https://t.me/checkEnergy_Kyiv (бот — адмін з усіма правами).
Специфікація: ЗОЕ-етап 11 (ТЗ §10.15.1–10.15.7), адаптована під 60
груп Yasno Києва. Термінологія — «групи» (не «черги»).

- **`src/notify/channel-post.ts`** (новий, чисті функції + тести):
  `sortKyivGroups` (числовий порядок «N.M»), `mergeTimeRanges`
  (злиття перекриттів/стиків, '24:00'), `diffKyivSchedules` (по ключах
  `start-end` після merge — хибних змін від злиття немає),
  `formatChangeLogText` (однакові зміни групує: «1.1, 2.2: додано …»),
  `pushChangeLog` (кап 8, нові зверху, порожній текст — пропускає),
  `groupIdenticalSchedules` (однаковий розклад → один рядок
  «1.1, 7.1: …»; без відключень → «🟢 Без відключень: …»),
  `formatKyivDayPost` (заголовки ⚡/☀️, «✏️» на змінених групах, блок
  «✏️ Що змінювалось», порожній день «✅ … відключень за графіком немає»,
  closed-футер, ліміт `MAX_POST_CHARS=3900` → скорочення + фолбек
  «повний графік у боті» з URL), `fmtHours`, `formatWeekRange`,
  `computeWeeklyStats` + `formatWeeklySummary` (§10.15.6: середні год/
  групу, max/min група, % до попереднього тижня, найважчий/найлегший
  день, зміни за тиждень).
- **`src/notify/channel.ts`** (новий, `KyivChannelPublisher`):
  setInterval 60с + прапорець ticking (без паралельних тіків); тік:
  `processDay` → `processTomorrow` → `processWeekly`.
  - Денний живий пост: створення/редагування при зміні fingerprint;
    пін (`channel:pinned`), 48h-правило — старий пост закривається
    closed-текстом, стан чиститься, новий створюється наступним тіком.
  - Вечірній пост на завтра — лише після 18:00 (`TOMORROW_POST_FROM`),
    лише якщо графік на завтра є; опівночі вечірній пост «промоутиться»
    у живий (edit + pin + запис `channel:day:{today}`, видалення
    `channel:tomorrow`) — дублі не створюється.
  - Тижневий підсумок — щонеділі після 20:00 (`WEEKLY_POST_FROM`),
    тиждень пн–нд; якщо за тиждень немає збережених даних —
    `{skipped:true}`, без поста «0 з 7».
  - Стан у `app_state`: `channel:day:{date}`, `channel:tomorrow:{date}`
    (DayPostState: msgId, fingerprint, ranges, updatedAtHhmm, changeLog,
    createdAt), `channel:week:{from}`, `channel:pinned`,
    `channel:chg:{date}` (лічильник змін для підсумку).
  - Помилки: «message is not modified» (400) — ігнор, стан оновлюється;
    «message to edit/chat not found» — чистити стан; права/доступ (403) —
    лог `channel_no_rights` раз на годину.
  - Кнопки під постами (plain text, без parse_mode): «🔔 Сповіщення для
    свого будинку» → `https://t.me/{BOT_USERNAME}?start=channel`;
    «🗺 Мапа відключень» → WEBAPP_BASE_URL+/webapp/ (якщо задано);
    «📤 Поділитися» → t.me/share/url.
- **Конфіг:** `CHANNEL_ID` (env + zod, default `''` = автопостинг
  вимкнено), default `CHANNEL_URL` → `https://t.me/checkEnergy_Kyiv`;
  `.env.example` оновлено. Wiring у `src/index.ts` — лише якщо
  `kyivMode && config.CHANNEL_ID`; `channel?.stop()` у shutdown.
- **shareScreen (kyiv-режим):** `stub:channel` замінено на URL-кнопку
  `t.me/checkEnergy_Kyiv` з новим текстом `KYIV_CHANNEL_BTN`
  («📢 Канал з графіком усіх груп» / RU) — додано в `texts.ts` і
  `texts-ru.ts` одразу (паритет перевіряє `test/texts-parity.test.ts`).
  У ЗОЕ-режимі заглушка лишилась.
- **Побічний продакшн-баг:** `formatDateHuman` (`src/bot/format.ts`)
  мав зсув деструктуризації `[, m, d]` за regex з 3 групами — місяць
  і день плутались («12 » замість «14 грудня» у заголовках бота).
  Виправлено на `[, , m, d]`; регресійний тест `test/format.test.ts`.
- **Прод `.env` (поза git):** додано `CHANNEL_ID=-1006020560829`,
  `CHANNEL_URL=https://t.me/checkEnergy_Kyiv`. id каналу перевірено
  через getChat (бот має доступ).
- Верифікація: tsc --noEmit, vitest 259/259, npm run build — чисті.
- **Залишилось вручну (справа замовника):** title/description каналу
  досі «Графік відключень світла Запоріжжя · ГПВ» — змінити в налашту
  каналу в Telegram (username уже checkEnergy_Kyiv).
- Далі за планом: задача 3 — inline-режим під Київ (ДТЕК-довідник:
  адреси «вул. X, будинок Y» + група; поточний стан; кеші TTL 1–5 хв,
  ≤2 запитів на query).

## Рішення замовника №4 (22.12.2026, вечір) — фідбек після запуску каналу

Надіслано замовником у чаті одразу після першого поста в каналі
(тоді пост ще містив помилкові рядки «1.2, 2.2 … 5.2» — див. п. 2).
Далі — оригінальний текст без змін, потім розбір на задачі.

### Оригінальний текст замовника

> Фидбек должен отправлять соо мне 995888863
> Упоминать тоже должно меня в Ще - Розработчик, и там мой юз (Samedy_y)
>
> ⚡ Графік на сьогодні, 22 грудня · оновлено 20:45
>
> 🔴 1.1, 13.1, 25.1, 37.1, 49.1: 03:30 – 06:30, 11:30 – 18:30
> 🔴 1.2, 2.2: 05:30 – 10:30, 14:30 – 19:30, 23:30 – 24:00
> 🔴 2.1, 14.1, 26.1, 38.1, 50.1: 04:30 – 07:00, 12:00 – 19:00
> 🔴 3.1, 15.1, 27.1, 39.1, 51.1: 05:00 – 08:30, 13:00 – 20:00
> 🔴 3.2, 4.2: 10:00 – 15:00, 19:00 – 24:00
> 🔴 4.1, 16.1, 28.1, 40.1, 52.1: 06:00 – 09:00, 13:30 – 20:30
> 🔴 5.1, 17.1, 29.1, 41.1, 53.1: 06:30 – 11:30, 15:00 – 21:00
> 🔴 5.2: 07:30 – 12:30, 16:30 – 21:30
> 🔴 6.1, 18.1, 30.1, 42.1, 54.1: 07:00 – 12:00, 15:30 – 21:30
> 🔴 6.2: 08:30 – 13:30, 17:30 – 22:30
> 🔴 7.1, 19.1, 31.1, 43.1, 55.1: 07:30 – 13:00, 16:30 – 22:00
> 🔴 8.1, 20.1, 32.1, 44.1, 56.1: 00:00 – 01:30, 08:00 – 13:30, 17:00 – 22:30
> 🔴 9.1, 21.1, 33.1, 45.1, 57.1: 00:00 – 02:00, 08:30 – 15:00, 18:30 – 24:00
> 🔴 10.1, 22.1, 34.1, 46.1, 58.1: 00:00 – 03:30, 09:00 – 15:30, 19:00 – 24:00
> 🔴 11.1, 23.1, 35.1, 47.1, 59.1: 01:30 – 04:30, 10:00 – 16:30, 21:00 – 24:00
> 🔴 12.1, 24.1, 36.1, 48.1, 60.1: 02:00 – 05:00, 10:30 – 17:00, 22:30 – 24:00
>
> Графік у цьому пості завжди актуальний: оновлюємо його, щойно Ясно щось змінює.
>
> тут непрвильный график и слишком нечитаемо, может рендеринг ЕЩЕ и картинки сделаем и текст как-то слегка перепишем
>
> в «поддержать» должна быть кнопка донатов звездами без банка
>
> Если много людей говорят, что свет есть или нет, и юзер на той же очереди или в том же доме — у него тоже должно спрашивать
> [скріншот з оригінального бота: «👀 Очередь 5.2: соседи сообщают, что света нет … А у вас?»
> з кнопками «❌ Нет света» / «✅ Свет есть» / «🔇 Больше не спрашивать меня»]
> и вся такая инфа должна сохраняться куда-то, чтобы потом статистику реальных выключений считать
> (добавлять или отнимать фактическое время), но если меньше 30 процентов пользователей, находящихся в этом доме,
> донесли про отключение — это не считается. Карту тоже делаешь.

### Розбір на задачі (статус — у цьому розділі й у PLAN.md)

| № | Вимога | Рішення/реалізація | Статус |
|---|---|---|---|
| 4.1 | Фідбек → замовнику, id `995888863` | Уже так і працює: `FEEDBACK_CHAT_ID=995888863` у прода `.env` (в .env не комітиться; копія йде повідомленням у ЛС). Перевірено — значення збережене. | [x] |
| 4.2 | У меню «Ще» — «Розробник» з юзером `@Samedy_y` | Кнопка `👨‍💻 Розробник — @Samedy_y` → `https://t.me/Samedy_y` (URL-кнопка, uk/ru) у `moreKb`. | [x] |
| 4.3 | «Підтримати» — донат зірками, без банка/картки | Прибрано текст про Monobank; кнопки `⭐ 25 / 50 / 100 / 250` → інвойс у `XTR` (`sendInvoice` без provider_token); обробник `pre_checkout_query` + подяка після `successful_payment`. | [x] |
| 4.4 | Пост каналу: «неправильний график» | **Причина знайдена:** у таблиці `schedules` за сьогодні лежали старі ЗОЕ-рядки `1.2…6.2` (`source=zoe_site`), і вони потрапляли в київський пост. ДТЕК має рівно 60 груп `1.1…60.1`. Виправлення: у kyiv-режимі з БД читаємо лише записи активного джерела (`setScheduleSources`); ЗОЕ-рядки залишаються в БД, читаються тільки в ЗОЕ-режимі. | [x] |
| 4.5 | Пост каналу: нечитабельно — рендерити ще й картинкою, текст трохи переписати | Картинка-графік (сітка 60 груп) додається до поста разом із текстом; текст — коротший і структурованіший. | [ ] у роботі |
| 4.6 | «А у вас?» — сусідські запити за чергою/будинком, збереження відповідей для статистики фактичних відключень, поріг 30 % | Новий розділ «Звіти про відключення» (див. деталі нижче). | [ ] у черзі |
| 4.7 | Веб-мапа під Київ | Доробляється разом із 4.6 (звіти мають показуватись на мапі). | [ ] у черзі |

### Деталі рішення 4.6 (для наступної інстанції)

- **Тригер:** щойно кілька користувачів однієї групи (черги) або одного будинку
  повідомляють «світу немає»/«світло є» — іншим користувачам тієї ж групи/будинку
  надсилається запит «👀 А у вас?» з кнопками «❌ Немає світла» / «✅ Світло є» /
  «🔇 Більше не питати мене» (як на скріні оригінального бота).
- **Збереження:** усі відповіді пишемо в окрему таблицю (хто/коли/група/адреса/
  відповідь), щоб потім рахувати статистику **фактичних** відключень —
  додавати або віднімати фактичний час відносно графіка Ясно.
- **Поріг достовірності:** якщо про відключення повідомили **менше 30 %**
  користувачів, які перебувають у цьому будинку, — сигнал не зараховується
  (ні розсилки, ні запису в фактичну статистику).
- **Мапа:** показує ці фактичні звіти (де реально немає світла) поверх графіка.

> Примітка: формалізація «користувачів у цьому будинку» — ті, хто зберіг цю
> адресу; для «черги» — ті, хто підписаний на групу. Якщо замовник уточнить
> інакше — оновити цей розділ.

## Рішення замовника №5 (22.12.2026, ~20:07)

Замовник подивився /help у боті і дав два зауваження (дослівно):
- «блин ну» + «в одно соо как-то грамозко» → довга довідка одним
  повідомленням нечитабельна;
- «сделай вкладки и то что я писал выше начни реализовывать, разбей все
  задачи которые я дал на субагентов и чтобы они работали параллельно».

### Розбір

| № | Вимога | Реалізація | Статус |
|---|---|---|---|
| 5.1 | /help зі «вкладками»: розділи, а не стіна тексту | `src/bot/help-sections.ts`: 9 розділів (кнопки по 2 в рядку, активна з ✓, «⬅️ Назад»), головний екран — короткий огляд + «Оберіть розділ 👇». Підключено: /help, «Ще → Довідка», callback `help:open:<id>`/`help:main`. | [x] |
| 5.2 | Реалізувати «те, що писав вище» = рішення №4: 4.5 (картинка+текст), 4.6 («А у вас?»), 4.7 (мапа) | 4.5 — коміт ea79066. 4.6 — таблиця reports (міграція v7), `src/notify/reports.ts` (поріг 30 %, вікно 30 хв, розсилка не частіше 1/год на чергу, mute-кнопка), тригер на «❌ Немає світла» (`dev:no`), відповіді `nb2:`. 4.7 — `/api/map/streets` + `/api/map/houses` (KyivDirectory, Cache-Control 60с), вебмапа: пошук адреси замість 20к маркерів, таймлайн + «▶ Програти день» збережено. | [x] |
| 5.3 | Фідбек: відповідь (reply) розробника на копію в чаті → користувачу | app_state `fb:{msgId}` → userId; у чаті FEEDBACK_CHAT_ID reply пересилається як «💬 Відповідь розробника / Ответ разработчика». | [x] |


Розбивка на субагентів (паралельно, файли не перетинаються):
1. help-tabs: src/bot/help-sections.ts + тексти HELP_* + тести.
2. reports (4.6): таблиця reports, тригер «А у вас?», поріг 30 %,
   статистика фактичних відключень; модулі нові, handlers.ts не чіпати.
3. map (4.7): src/webapp + /api/map kyiv-гілка.

Інтеграцію (handlers.ts, wiring, тексти звітів) робить головна інстанція.


## Задача №3.3 (22.12.2026, ніч) — inline-режим під Київ + фактична статистика

- **Inline під Київ** (`src/bot/handlers.ts`): у kyiv-режимі `inline_query`
  обробляється окремою гілкою — групи «N.M» (`kyivInlineGroupTitle` +
  розклад на сьогодні) або адреса («Хрещатик 22», лише вулиця):
  `parseKyivInlineQuery` → `kyivDirectory.streets` → `houses` →
  `pickBestHouse` → `group` (≤3 мережевих запити на холодний запит),
  стаття з кнопкою «Відкрити бота» (`?start=…`); `cache_time` 60 с.
  Виправлено regex номера будинку: кирилична літера («22а») раніше не
  розпізнавалась як номер.
- **Спільний `KyivDirectory`** на процес: створюється в `index.ts` і
  передається в `startServer` (`ServerDeps.kyivDirectory`) та `createBot`
  (`BotDeps.kyivDirectory`); `routes.ts` використовує його якщо передано.
- **`/queues` у kyiv-режимі** → підказка `KYIV_QUEUES_HINT` (черги не
  обираються вручну).
- **Фактична статистика**: екран «📊 Статистика» тепер додає рядки
  «Фактично сьогодні (за звітами сусідів)» на основі
  `loadReportsForStats` + `estimateActualOutageMinutes` (тільки якщо є
  звіти); `statsText` отримав необов'язковий параметр `actual`.
- Тести: новий `test/kyiv-inline.test.ts` (парсери, будинок, тексти,
  фактична статистика UK/RU); 299 green, tsc/build чисті.


## Публічний сайт «Світло Київ» (22.12.2026)

- **Окремий контейнер `site`** (`Dockerfile.site` → `dist/site/main.js`,
  `src/site/main.ts` + `src/site/pages.ts`), порт `127.0.0.1:3001`,
  піднімається разом із `docker compose up -d` (залежить від `db`).
  Без акаунтів і Telegram-авторизації; читає ту саму БД (`schedules`
  з фільтром `kyiv_yasno`) і кешований `KyivDirectory`.
- **Сторінки:** `/` — графік усіх 60 груп на сьогодні/завтра діаграмою
  (шкала 00–24, червоні сегменти, скасовані — сірі, статус «зараз»,
  лічильники 🔴/🟢, посилання на бота для групи); `/map` — пошук
  вулиці → будинки з групою, графіком і статусом «зараз»;
  `/api/streets`, `/api/houses`, `/healthz`.
- **Публікація:** Cloudflare Tunnel — новий hostname
  `site.samedy.xyz` → `http://127.0.0.1:3001` (`cloudflared/config.yml`,
  `cloudflared tunnel route dns svitlo-webapp site.samedy.xyz`);
  контейнер `tunnel` перезапущено, `https://site.samedy.xyz/healthz` ok.
- Тести: `test/site-pages.test.ts`; 305 green, tsc/build чисті.

## Карта Києва без навантаження на сервер (22.12.2026, ніч)

Замовник: «Карта должна показывать как можно больше адресов без нагрузки
на серв большой, придумай как» → реалізовано офлайн-снімок адрес.

- **Ідея:** адреси й групи — статичний снімок у БД (міграція v9
  `kyiv_address`), роздається компактними тайлами сітки 0.05° з довгим
  кешем (CDN/браузер); живий лише маленький `/api/map/schedule` (60 груп,
  ~3 КБ, 20 с). Статус 🔴/🟢 і «Програти день» рахуються на клієнті, тож
  при перегляді карти — 0 запитів до ДТЕК/Nominatim і 0 важких SQL.
- **Код:**
  - `src/storage/kyiv-map.ts` — мета/тайл/пошук/upsert снімка;
  - `src/api/map-public.ts` — публічні кешовані ендпоінти
    `/api/map/meta`, `/api/map/schedule`, `/api/map/tile/:tx/:ty`,
    `/api/map/search` (монтовані до auth у `server.ts` і в `site/main.ts`);
  - `src/webapp/src/components/MapView.tsx` — переписано: тайли
    видимої області (кеш `?v=<version>` immutable), Canvas-рендерер
    Leaflet, локальний пошук, локальний перерахунок статусу, ≤12k
    маркерів, під час програвання мапа перефарбовується кроком 15 хв;
  - `src/site/pages.ts` — `/map` спершу шукає в локальному снімку
    (`/api/map/search` + `/api/map/schedule`), ДТЕК — лише fallback;
  - `scripts/kyiv-map-build.ts` — офлайн-складання: `--osm-file
    <Kiew.osm.gz>` (парсер OSM XML без Overpass), `--osm` (Overpass,
    сітка 8×8), `--resolve` (ДТЕК streets→houses→group, центр першим,
    `KYIV_RESOLVE_CONC`), `--stats`.
- **Наповнення (прод БД):** OSM-екстракт BBBike `Kiew.osm.gz` →
  **78 971 адреса**, 2 914 вулиць, 96 тайлів; зарезолвлено груп поки
  715 (південний захід + частина центру). Важливо: агресивний резолв
  (`CONC=100`) викликав антибот-челендж ДТЕК (HTML замість JSON на
  houses/group) — резолвити помірно (≤10–20 конц.) і після паузи;
  адреси без групи лишаються в снімку й показуються сірими
  («група невідома»), тож карта не блокується.
- **Перевірка:** tsc --noEmit, vitest 317/317, build + docker compose build
  bot site, контейнери перезапущені; `/api/map/...` на :3000 і :3001
  віддають дані (перевірено curl).


## Карта/сайт/закріплений статус (22.12.2026, ніч)

- **Карта вебапу**: сірі точки (невідома група) більше не малюються — лише 🔴/🟢; пошук, легенда, зуму та нижній лист адаптовані (safe-area, flex-wrap, 100dvh, ResizeObserver/visualViewport) — нічого не обрізається на вузьких екранах.
- **Публічний сайт**: головна перероблена у діаграму як у каналі (2 колонки для 60 груп, 1 для ≤14, сітка 00–24 кожні 3 год, зебра, червоні сегменти з часом усередині, жовта лінія «зараз», легенда, пошук груп, таби, `/api/day` + автооновлення щохвилини); `/map` адаптивний.
- **Бот**:
  - `/status` надсилає й закріплює статус і в приваті, і в групах; при змінах редагується (`editMessageText` / `editMessageMedia` / `editMessageCaption`), старе закріплене повідомлення відпинається.
  - Нова настройка `pinnedImage` (картинка-графік у закріпленому статусі, типово увімкнено).
  - `/queues` у групах Києва приймає групи 1.1…60.1 (щоб `/status` у групі мав ціль).
  - Налаштування → **👥 Групи** → конкретна група → свої перемикачі `pinnedStatus`/`pinnedImage` (chat_state групи, ключ `settings`).
  - «👨‍💻 Розробник» у «Ще» — HTML-картка: @Samedy_y, GitHub ByteMe6/repo, https://samedy.xyz/.
  - Локалізація меню: укр. «🗺 Мапа», рос. «🗺 Карта».
- Тести: 337 green, tsc/build чисті, бот+сайт задеплоєні, health ok (`light.samedy.xyz`).


## Групи: перше оповіщення й окремі повідомлення про зміни (22.12.2026)

- У налаштуваннях групи (`Налаштування → 👥 Групи → група`) додано:
  `firstNotifyTime` (щоденне перше оповіщення, цикл 06:00…12:00 → вимкнено,
  типово 08:00, catch-up 4 год) і `notifyChanges` (окремі повідомлення про
  зміни графіка, типово увімкнено).
- Закріплений статус лише редагується (без нових повідомлень); перше
  оповіщення і зміни — окремі повідомлення в групу (`Watcher.handleGroupSchedules`
  / `handleGroupChange`, ідемпотентність через `sent_notifications` типи
  `group_morning` / `schedule_change`).
- Перемикачі в налаштуваннях групи одразу застосовуються; час — кнопка
  `gset:time:<chatId>`.

## Сповіщення, тихий режим, ранковий графік, швидкість (24.12.2026)

### Єдина сутність сповіщень
- `src/notify/schedule-notice.ts`: `ScheduleNotification` (HTML + опційна
  PNG-картинка + клавіатура + silent), `buildScheduleNotification`,
  `sendScheduleNotification` (єдиний шлях: sendMessage HTML / photo+caption
  ≤1024 / photo + HTML окремо). HTML-хелпери для всіх текстів сповіщень.
- `src/notify/image-cache.ts`: LRU на 32 PNG (для 1 ГБ сервера).
- `src/notify/engine.ts`: усі сповіщення про графік переведено на сутність і
  HTML; зміни в приваті/групах, ранковий і перше щоденне в групах мають
  картинку (картка черги / денна діаграма). Нові заголовки картинок —
  `IMG_TITLE_TODAY/TOMORROW` у texts.ts/texts-ru.ts (паритет).

### Тихий режим будь-які години
- `quietKb(s, lang)` — «З: HH:00»/«До: HH:00», пресети 22–06/23–07/00–06,
  вимкнення; `quietPickKb` — сітка 24 годин; callback-и `quiet:pick:from|to`,
  `quiet:from:<h>`, `quiet:to:<h>`, `quiet:preset:<from>-<to>`, сумісний
  старий `quiet:<h>`.
- `loadSettings`: валідація `HH:MM`; відсутні ключі → дефолт 00:00–06:00
  (ТЗ §10.7), явний null/часткові → вимкнено.

### Ранковий графік і тихий режим
- `src/notify/quiet-window.ts` — `inQuietWindow` (ре-експорт з engine),
  `isQuietForSettings`, `morningAction`.
- Ранковий графік приватного чату надсилається з 06:00, щойно з'явився
  графік на сьогодні (catch-up до 12:00); якщо тихий режим — не надсилає,
  ставить `chat_state.morning_pending` і відправляє одразу після завершення
  тихого режиму (навіть після 12:00). Тихий режим тепер коректно вимкнений
  при null.

### Діагностика сервера й виправлення
- Сервер не перевантажений (load 0.35, bot 0.07% CPU/121 МБ, 0 OOM/429);
  головне навантаження — `saveDaySchedules`: 60×SELECT+UPSERT щотіка
  (~120 SQL, 155 тис. UPDATE, 143 МБ WAL за 13 год). Тепер один SELECT на
  всі дати + batch-UPSERT на день; незмінені рядки не перезаписуються,
  `fetched_at` освіжається раз на 10 хв. SQL перевірено на temp-таблиці
  прод-БД.
- Баг каналу: `formatKyivDayCaption` різав сирий HTML `.slice(0,1024)` →
  400 `Unclosed end tag`, 281 повтор `editMessageMedia` 23.12. Тепер
  обрізаються цілі рядки з урахуванням маркера, HTML не ріжеться ніколи;
  регресійний тест `test/channel-post.test.ts`.
- `handlers.ts`: пошук адреси (вулиця/будинок/група) використовує спільний
  кешований `KyivDirectory` замість прямих HTTP-викликів (менше VPN і
  блокування послідовного grammY).
- `Watcher.scheduleNext`: extra-перевірки (+60с/+3хв) без jitter — прибрано
  рідкісні тіки через 0.17с.
- Діагностикою виявлено (не змінювали без рішення замовника): Yasno віддає
  `EmergencyShutdowns` (60/60 today/tomorrow, slots=[]) і backup-поле
  `attention` «графіки не діють»; `kyiv_backup` через це показує останній
  відомий графік (warn тепер раз на 5 хв, у решту тіків debug).
- **Діагностика навантаження сервера (24.12):** CPU/мережа/диск/БД у нормі
  (load 0.1–0.4; bot/site/db ~0% CPU; БД 36 МБ; OOM немає); RAM 951 МБ
  заповнена ~60% + swap ~155 МБ через Docker runtime (dockerd+containerd
  ~112 МБ), два Node-процеси і slab/page cache; головне — CPU steal
  гіпервізора Oracle 7–48%; помітний зайвий churn — healthcheck-и
  (db pg_isready кожні 5 с, bot/site `node -e` кожні 30 с). Зменшено:
  db 5с→30с, bot/site 30с→60с; `kyiv_yasno` warn не частіше 1/5хв.
- **Карта: прогони 8 шарів і збір адрес.** Workflow `resolve-kyiv.yml`
  (dispatch 51378525811, success 27 хв 11 с) обробив усі 62 248 унікальних
  OSM-адрес: 8 runner'ів обробили вхід і публікували артефакти `shard-0…7`;
  merge зібрав `kyiv-groups.json`: 23 424 resolved, 38 824 notFound,
  pending 0, 1 392 вулиці — у `data/kyiv-groups.json` (master `cd767dd`).
  Робочі гілки `map-state-*`/`map-groups` прибрано; workflow тепер
  безгілковий (стан шардів тимчасовий, результати — артефакти, merge
  оновлює `data/kyiv-groups.json` у master).
  Додано режим `scripts/kyiv-map-build.ts --import-groups <file>` (матчинг
  за нормалізованими street/house як у resolve-groups.py, оновлює лише
  `group_key=''`): імпортовано 310 раніше невідомих адрес, 0 конфліктів.
- **Другий прогін карти з покращеним матчером (24.12, run 51570931132,
  success ~1 год 8 хв):** 8 шардів дали `data/kyiv-groups.json` —
  33 518 resolved (1 962 вулиці), notFound 28 730; імпорт у БД додав
  +13 624 адреси → у `kyiv_address` **44 328 з 78 971** (56.1%) мають
  групу. Робочі гілки видалені, лишився тільки `master`.
- **Третій прогін (25.12, run 51825086221, rate=2):** усі 8 шардів
  успішні; merge-job не стартував через GitHub billing/spending limit,
  тому артефакти `shard-0…7` злиті вручну тим самим алгоритмом:
  `data/kyiv-groups.json` — **35 313 resolved** (2 022 вулиці),
  notFound 26 935; імпорт у БД додав +2 278 адрес → **46 606 з 78 971**
  (59.0%) мають групу. У резолвер додано апострофи/лапки/дефісні
  прізвища/будинки з діапазоном (`4 к1-10` → `4/к1`).
- **Фільтр полігоном Києва (25.12):** з OSM-входу відсіяно 19 681
  адресу передмість; `data/kyiv-addresses-city.json.gz` — 42 567
  унікальних адрес у Києві. `data/kyiv-groups.json` очищено від
  outside-записів: 32 746 city-resolved / 9 821 city-notFound. Репозиторій
  переведено в **public** (Actions безкоштовні), запущено фінальний прогін
  по всіх київських адресах.
- **Покращення резолвера карти (24.12):** `scripts/resolve-groups.py` —
  нормалізація всіх апострофів (`ʼ`/`’`/`'`), `-ша/-га/-ма` → `-а`,
  token-set матчинг вулиць (порядок слів: «Володимира Івасюка» ↔
  «Івасюка Володимира»), врахування типу (вул./просп./пров./пл…),
  запити по прізвищу/зворотному порядку/числових формах, кілька
  DTEK-кандидатів для дублів, точний матчинг будинків (`4 к1` ↔ `4/к1`,
  без небезпечного prefix `1`→`1/102`). Аналіз 38 824 notFound: ~17 917
  поза межами Києва (передмістя в bbox OSM), ~20 907 у Києві (основне —
  порядок слів, тип/дублі, апострофи, числові форми, формат будинків);
  очікується +12–16 тис. resolved. Наступний крок для «зібрати все»:
  фільтр полігоном Києва (relation 421866) та збереження notFound-стану
  з версією матчера, щоб не перепитувати все щотижня.
- Верифікація: tsc --noEmit, vitest 382/382, npm run build — зелені;
  деплой через push у master (CI).
