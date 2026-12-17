# Handoff — «Світло Запоріжжя ⚡» (стан на 15.12.2026)

Файл для наступної інстанції (AI або розробника), щоб продовжити без контексту чату.

---

## ⚠️ Проміжний стан ЕТАПу 7 (16.12.2026) — ЕТАП НЕ ЗАВЕРШЕНО

Етап 7 «Групи, inline, статус, відхилення, RU» розпочато, але НЕ завершено.
У PLAN.md він досі `[ ]` — правильно, не позначай передчасно.

### Промпт для наступної інстанції (скопіюй у новий чат)

```
Ти продовжуєш ЕТАП 7 «Групи, inline, статус, відхилення, RU» Telegram-бота
«Світло Запоріжжя ⚡» у /home/samedy/svitlo-zp-bot. Етап 1–6 завершено,
етап 7 розпочато — НЕ з нуля. Спершу прочитай HANDOFF.md (секція
«Проміжний стан ЕТАПу 7»), PLAN.md (рядки 93–96 — пункт етапу 7) і потрібні
розділи TZ.md.

Робимо в цьому порядку (деталі — у проміжній секції HANDOFF.md):
1. texts.ts — нові UA-тексти побайтово з ТЗ (§9.15–9.17, §6.7–6.8, §9.11.1/
   9.11.4, §10.9, §10.14, §10.1 changeButtons, §5.1);
2. handlers.ts — реальні /status, /deviations, /share, /queues замість
   плейсхолдера (~300–305), more:stat/more:share, dev: з addressId,
   /start <payload> (§5.1), inline_query (§6.7), групинг (§6.8);
3. engine.ts — changeButtons (§10.1), сусідські алерти (§10.9), статус-
   рефреш (§10.10);
4. RU-локалізація §12;
5. Тести + ./node_modules/.bin/tsc --noEmit + ./node_modules/.bin/vitest run
   (наявні 96 мають лишитись зеленими) + npm run build; PLAN.md [x] +
   «Поточний статус»; ФІНАЛЬНИЙ розділ у HANDOFF.md замість проміжного;
   звіт українською.

Сховище (deviations.ts: listDeviations/recentNoPowerUsers/topStreetForQueue/
addressId) уже готове — не переписуй. Рішення з проміжної секції HANDOFF.md
(RU-підхід, deep-links через BOT_USERNAME, тротл §10.9, pinnedStatus) —
вже ухвалені, дотримуйся їх. «🗺 Карта» — заглушка до етапу 9; WebApp/
постер/канал — не реалізовувати. Repo НЕ під git — нічого не видаляти.
Працюй автономно, без уточнень.
```

### Що вже зроблено в етапі 7

1. **`src/storage/deviations.ts` — розширено (скомпільовано чисто):**
   - `insertDeviation(pool, userId, queue, kind, addressId?)` — тепер приймає
     опційний `addressId` (пишеться в колонку `address_id`);
   - тип `DeviationRow` (`id, queue, kind, at, street, house`);
   - `listDeviations(pool, userId, days = 30)` — записи користувача за N днів,
     новіші зверху, з приєднанням адреси (вулиця/будинок через JOIN);
   - `recentNoPowerUsers(pool, queue, minutes = 30)` — унікальні user_id, які
     позначили «❌ Немає світла» за останні N хвилин (для §10.9, поріг ≥5);
   - `topStreetForQueue(pool, queue, minutes = 30)` — найчастіша вулиця серед
     таких позначок (рядок «Найчастіше: вул. …»).
2. **`src/storage/notifications.ts` — перевірено, змін не потребує:**
   `getAppState/setAppState/getChatState/setChatState/hasSent/markSent`
   покривають черги чату, id повідомлення статусу, тротли §10.9.

### Рішення, ухвалені для етапу 7 (дотримуйся їх)

- **RU-локалізація:** `texts.ts` залишається каталогом іменованих експортів
  (без об'єкта `T`, без хелпера `t()`); RU-варіанти — паралельні експорти або
  параметр мови в функціях тексту (default `'uk'`); мова береться з
  `users.lang` у хендлерів; перемикання без перезапуску. RU-ім'я бота:
  `Свет Запорожье ⚡ График отключений`; RU-/start — з ТЗ (TZ.md ~2205+).
- **Inline-результати:** URL-дилінк `https://t.me/{BOT_USERNAME}?start=<payload>`
  (inline-результат не може напряму запустити /start). У config уже є
  `BOT_USERNAME` (default `CheckEnergyZPBot`).
- **Групи для «У чат будинку»:** Bot API не вміє перелічити всі групи —
  відстежувати відомі групи в `app_state`, коли бачить активність; якщо в
  користувача немає групи з ботом — дилінк на додавання (`?startgroup`).
- **§10.9:** тригер — ≥5 різних юзерів однієї черги натиснули «❌ Немає
  світла» за 30 хв, хоча за графіком світло має бути; тротл ≤1 раз/2 год на
  чергу — таймстемп у `app_state`/`chat_state` (у `sent_notifications` немає
  timestamp-колонки). Перевірку аварії ЗОЕ свідомо спростити (зауважити в
  фінальному розділі HANDOFF).
- **`pinnedStatus`:** коли вимкнено — /status усе одно надсилає, але не
  пінить і не оновлює автоматично (інтерпретація — зазначити в фіналі).
- **Статус-повідомлення:** id зберігати в `chat_state` (per-chat); §10.10 —
  ігнорувати 400 «message not modified»; якщо пін знято — не відновлювати.

### Що робити далі (порядок)

1. **texts.ts** — додати нові UA-тексти побайтово з ТЗ (перевірені
   розділи/строки TZ.md): §9.15 (статус-конструктор, 1242+), §9.16
   (список відхилень + шаблон звернення), §9.17 (`Готово. Черги цього чату: …`),
   §6.7 (inline-картки черги/будинку + «Підписатися»), §6.8 («У чат
   будинку»), §9.11.1 (статистика 7/30 днів, 1 знак), §9.11.4 (share +
   inline-рядки), §10.9 (сусідський алерт), §10.14 (подяка коротка/довга),
   §10.1 (changeButtons `[📤 Попередити сусідів] [🏠 У чат будинку]`), §5.1
   (site-payload). Існуючі плейсхолдери NOT_READY — у texts.ts рядки
   340–351.
2. **handlers.ts** — замінити плейсхолдер-цикл (рядки ~300–305,
   `for (const cmd of ['status','deviations','share','queues'])`) на
   реальні: /status (§9.15 + пін у групах + edit-in-place оновлення),
   /deviations (listDeviations + кнопка `[📄 Скласти звернення]` → шаблон
   звернення §9.16), /share (§9.11.4), /queues (лише групи, лише адміни, інакше
   QUEUES_NOT_ADMIN; зберегти черги чату в chat_state; §9.17-відповідь).
   Під'єднати `more:stat`/`more:share` (зараз падають у NOT_READY); оновити
   `dev:` callback (~рядок 958) — передавати addressId; обробити
   `/start <payload>` дилінки §5.1 (`5.2`, `5.2-6.1`, `home`, `site`,
   `poster`, `channel`, адреса; payload ≤64 символа `[A-Za-z0-9._-]`,
   невідомий = звичайний /start); групинг (команди/згадки/кнопки); «У чат
   будинку» (§6.8); `bot.on('inline_query')` (§6.7).
3. **engine.ts** — changeButtons під сповіщеннями про зміни (§10.1; існуючий
   невикористаний флаг `WatcherDeps.changeButtons` + налаштування
   `changeButtons`, default false); §10.9 сусідські алерти (поріг ≥5/30 хв,
   ≤1/2 год на чергу, тихі години — без звуку, гейт `neighborQuestions`,
   `recentNoPowerUsers`/`topStreetForQueue`); сповіщення в черги груп —
   silent за замовчуванням; цикл оновлення статусу (§10.10).
4. **RU §12** (TZ.md 2198+): RU-варіанти всіх екранів §9 + меню; перемикання
   мови без перезапуску.
5. **Фінал:** тести (наявні 96 мають лишитися зеленими + нові),
   `./node_modules/.bin/tsc --noEmit`, `./node_modules/.bin/vitest run`,
   `npm run build`; PLAN.md — [x] на рядку 93 + «Готово: …» + оновити
   «Поточний статус» (139–154); сюди — фінальний розділ замість цього
   проміжного; звіт українською.

### Контекст, який уже зібрано (щоб не перечитувати TZ заново)

- Callback-префікси в роботі: `q:`, `rem:`, `set:`, `remt:`/`retr:`, `quiet:`,
  `view:`, `pick:`, `save:`, `lbl:`, `adel:`, `arename:`, `notmine`,
  `dev:no`/`dev:yes`, `why`, `more:`, `lang:`.
- §9.18 (запис відхилень через `dev:` callback, дедуп 5 хв через
  `hasRecentDeviation`) уже під'єднано — бракує лише pass-through addressId.
- Усі бот-команди зараз гейтяться `if (!isPrivate(ctx)) return;` — для етапу 7
  потрібен групинг-шлюз, не знімати гейт з приватних екранів.
- «🗺 Карта» — залишається заглушкою (MENU.stub) до етапу 9. WebApp (8/9),
  постер (10), канал (11) — НЕ реалізовувати.
- `deviationKb` уже робить `dev:no:{queue}`/`dev:yes:{queue}` — кнопки §10.9
  можуть перевикористовувати той самий формат.
- У `keyboards.ts` є `moreKb(supportUrl)` — перевірити, які рядки з §9.11.4
  уже в ній, які додати.
- Engine: `target.id` = user id (listAllUsers); для груп-сповіщень потрібне
  окреме маршрутування через відстежені груп-чат у chat_state/app_state;
  id повідомлення змін — chat_state `last_change_message:{queue}`.

---

## Промпт для наступної інстанції (скопіюй у новий чат)

```
Ти продовжуєш розробку Telegram-бота «Світло Запоріжжя ⚡» у /home/samedy/svitlo-zp-bot.
Обов'язково прочитай спершу: HANDOFF.md, PLAN.md, TZ.md (§7, §8 — групи/
inline-режими, §10.2 — дії кнопок під графіком).

Правила проєкту (жорстко):
1. TZ.md — джерело правди. Тексти екранів/сповіщень — побайтово з ТЗ §9/§10/§12.
   Навіть якщо текст «помилковий» (напр. «до котрі» у WHY_NO_ADDRESS) — НЕ виправляти.
2. Коментарі в коді та спілкування — українською.
3. Без емодзі поза набором із ТЗ; один екран = ≤2 повідомлення; відповіді на
   екранах — без звуку (disable_notification).
4. FSM — через users.state_json, НЕ @grammyjs FSM.
5. Не реалізовувати раніше часу: WebApp (етапи 8/9), групи/inline (7),
   постер (10), канал (11) — поки не дошли до відповідного етапу.
6. Перевірка перед завершенням етапу: ./node_modules/.bin/tsc --noEmit,
   ./node_modules/.bin/vitest run (зараз 96 тестів), npm run build. Усі три — чисто.
7. Завершення етапу: позначити [x] у PLAN.md з нотаткою «Готово: …», оновити
   «Поточний статус», дописати розділ у HANDOFF.md, звітит українською.
8. Repo НЕ під git — усі зміни живуть у робочій директорії; нічого не видаляти
   «бо не в репо».

Поточний стан: етапи 1–6 [x] (каркас, джерела, адреси, екрани UA, сповіщення,
налаштування). Наступний: ЕТАП 7 «Групи, inline, статус, відхилення, RU»
(§7, §8, §12 ТЗ):
- «🔔 Налаштування» вже працює (етап 6): сітка в одному редагованому
  повідомленні, callbacks `set:`/`remt:`/`retr:`/`quiet:`/`view:` у
  src/bot/handlers.ts; опції pinnedStatus/changeButtons/neighborQuestions
  зберігають значення — дія відкладена, зроби згідно §6.2, якщо там вимагається;
- /queues (адмін), /status (закріплення), /deviations + генерація звернення —
  досі NOT_READY (handlers.ts, MENU.stub);
- inline-режим: `@bot 5.2` або назва вулиці → результат (§8);
- повна локалізація ru (§12): усі тексти екранів §9 мають ru-варіанти;
  перемикання мови без перезапуску;
- «🗺 Карта» залишається заглушкою до етапу 9.
Працюй автономно, перевір tsc/vitest/build, обнови PLAN.md і HANDOFF.md,
звітуй українською.
```

## Стан проєкту

### Завершено (етапи 1–6, позначені [x] у PLAN.md)

| Етап | Результат |
|---|---|
| 1. Каркас | TS strict ESM, grammY, Docker 2-stage, compose (bot+postgres:16), міграції, /healthz, zod, pino |
| 2. Джерела | `zoe-site.ts`, `zoe-channel.ts`, `core/chain.ts` (перше валідне перемагає, backoff); `Source.fetch()` → [сьогодні, завтра], newest wins per date |
| 3. Адреси | GViz CSV, нормалізація вулиць/будинків, індекс 17 358 записів, 4-етапний пошук, cron 06:00/18:00 |
| 4. Екрани UA | усі §9: /start+мова, меню, перевірка, графіки, адреси (пошук→картка→збереження→ліміт 10), «Чому немає світла?», FSM |
| 5. Сповіщення | watcher + diff + нагадування/повернення/ранок/тиждень/тихий день/ремонти (§10), idempotency, repair-блоки на екранах |
| 6. Налаштування | сітка 13 опцій в одному редагованому повідомленні (§6.2) + під-екрани §6.3–6.6, тексти §9.10–9.10.3 побайтово, patchSettings |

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
./node_modules/.bin/vitest run        # 96/96 passed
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
- /status, /deviations, /share, /queues — NOT_READY до етапу 7.
- Команда `npx …` у цьому оточенні іноді зависає на npm notice — використовувати
  `./node_modules/.bin/…` напряму.
