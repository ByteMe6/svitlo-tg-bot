// Тексти мінізастосунка «Розклад» (ТЗ §11.1). Мова — з initData
// (language_code) + перемикач UA·RU у футері (зберігається в localStorage).
// Повний паритет словників гарантовано типом: `const ru: Dict = {…}`.

export type Lang = 'uk' | 'ru';

export type Dict = {
  appName: string; // «Світло Києва ⚡ Графік відключень» — заголовок (§11.1)
  // Чіпи черг
  onlyMine: string;
  allQueues: string;
  noMineHint: string; // «Оберіть черги в налаштуваннях бота»
  // Вкладки днів
  today: string;
  tomorrow: string;
  tomorrowNoSchedule: string; // «Завтра графіка ще немає»
  // Циферблат
  lightIs: string; // «Світло є»
  noLight: string; // «Немає світла»
  until: (t: string) => string; // «до 15:00»
  fromTo: (a: string, b: string) => string; // «з 15:00 до 20:00»
  outageIn: (dur: string) => string; // «відключення через 2 год 27 хв»
  lightIn: (dur: string) => string; // «світло через …»
  stillLeft: (dur: string) => string; // «ще …» (залишилось під час відключення)
  lightAllDay: string; // «світло весь день»
  updatedZoe: (t: string) => string; // «Оновлено Yasno о 00:49»
  staleBanner: (t: string) => string; // §14.2
  // Список інтервалів
  queueToday: (q: string) => string; // «Черга 5.2, сьогодні»
  queueTomorrow: (q: string) => string;
  past: string; // «минуло»
  cancelled: string; // «скасовано» (перекреслений інтервал)
  nowStill: (dur: string) => string; // «зараз, ще …»
  inPrefix: (dur: string) => string; // «через …»
  noOutages: (day: string) => string; // «Відключень за графіком … немає»
  dayToday: string;
  dayTomorrow: string;
  allLight: string; // «світло весь день» (у рядках усіх черг)
  // Підписка
  subOn: (q: string) => string; // «Ви отримуєте сповіщення для черги 5.2»
  subOff: string; // «Сповіщення вимкнено»
  disable: string; // «Вимкнути»
  enable: string; // «Увімкнути»
  // Адреси
  myAddresses: string;
  noAddresses: string;
  addAddress: string; // «➕ Додати адресу»
  queueSuffix: (q: string) => string; // «· черга 5.2»
  inexactWarn: string; // «⚠️ … черга може бути неточною»
  rename: string; // «Назва»
  delete: string; // «🗑 Видалити»
  deleteConfirm: string; // «Видалити цю адресу?»
  whyNoLight: string; // «🔦 Чому немає світла?»
  streetPlaceholder: string; // «Вулиця, напр. Щаслива 5»
  searchPlaceholder: string;
  save: string;
  cancel: string;
  nothingFound: string;
  saveError: string;
  limit10: string; // «Максимум 10 адрес»
  exactMark: string; // «✓»
  // Етап 9: «Карта» (§11.2)
  mapTitle: string; // «Карта відключень Києва»
  mapToday: (time: string, updated: string) => string; // «Сьогодні, 12:38 · за графіком Yasno (оновлено 00:49)»
  mapNoSchedule: string; // «Графіка на сьогодні ще немає»
  cntOut: (n: string) => string; // «🔴 2 204 без світла»
  cntPower: (n: string) => string; // «🟡 1 829 зі світлом»
  outQueues: (list: string) => string; // «Вимкнені черги: 1.2, 3.2…»
  playDay: string; // «▶ Програти день»
  stopDay: string; // «⏸ Пауза»
  nowBtn: string; // «⏮ Зараз»
  legendOut: string; // «Немає світла»
  legendPower: string; // «Є світло»
  legendOsm: string; // «Немає в списках Yasno»
  layerLights: string; // «💡 Світло»
  layerQueues: string; // «🎨 Черги»
  mapSearchPlaceholder: string; // «Вулиця і будинок, напр. Соборний 150»
  mapFullscreen: string; // «Карта на весь екран»
  mapGeolocate: string; // «Моє розташування»
  mapNoResults: string; // «Нічого не знайдено»
  mapSaveAddr: string; // «Зберегти адресу»
  mapSaved: string; // «✅ Збережено»
  mapOsmNote: string; // «Ці будинки немає в списках Yasno — черга невідома»
  mapLoadError: string; // «Не вдалося завантажити дані мапи»
  mapUpdated: (time: string) => string; // «оновлено 00:49»
  mapGeocoded: (a: number, b: number) => string; // «19 905 з 19 905 будинків з координатами»
  mapQueueUnknown: string; // «невідома»
  queue21Hint: string; // «У місті немає житлових адрес цієї черги»
  mapFooter: string; // © OpenStreetMap + застереження (§11.2)
  mapBack: string; // «← Розклад»
  // Задача 4.7: мапа «за адресами» (Київ)
  mapAddrSearch: string; // плейсхолер пошуку «Вулиця і будинок, напр. Хрещатик 22»
  mapAddrHint: string; // «Почніть вводити назву вулиці»
  mapNoStreets: string; // «Вулицю не знайдено»
  mapNoHouses: string; // «Будинків на цій вулиці не знайдено»
  mapDirError: string; // «Довідник ДТЕК тимчасово недоступний»
  mapGroup: (q: string) => string; // «група 20.1»
  mapOutUntil: (t: string) => string; // «немає світла до 15:00»
  mapNextOutage: (a: string, b: string) => string; // «далі: з 15:00 до 20:00»
  mapIntervals: string; // «графік: інтервали»
  mapTimeline: string; // «Таймлайн доби»
  mapHousesCount: (n: string) => string; // «22 будинки»
  mapLegendOn: string; // «🟢 зі світлом»
  mapLegendOff: string; // «🔴 без світла»
  mapLegendUnknown: string;
  mapStatusUnknown: string;
  mapGeoError: string; // «Не вдалося визначити координати вулиці»
  // Усі черги
  allQueuesTitle: string; // «Усі черги, сьогодні»
  // Завтра без графіка (§11.1, точний текст ТЗ)
  tomorrowNoneHead: string;
  tomorrowNoneOutage: string;
  tomorrowNoneLight: string;
  // Футер
  support: string; // «💛 Підтримати проєкт»
  dataSource: string; // «Дані з yasno.ua, перевіряємо кожні 20 секунд.»
  disclaimer: string; // §17.3 «не пов'язані із Yasno/ДТЕК»
  // Стани
  loading: string;
  loadError: string;
  retry: string;
  openInTelegram: string; // 401 у звичайному браузері
  // Тривалості (як у бота, ТЗ §7.2)
  durHm: (h: number, m: number) => string;
  durH: (h: number) => string;
  durM: (m: number) => string;
  // Місяці (кличний/родовий для «14 грудня»)
  months: readonly string[];
};

export const uk: Dict = {
  appName: 'Світло Києва ⚡ Графік відключень',
  onlyMine: 'Лише мої',
  allQueues: 'Усі черги',
  noMineHint: 'Мої черги не обрані — оберіть нижче',
  today: 'Сьогодні',
  tomorrow: 'Завтра',
  tomorrowNoSchedule: 'Завтра графіка ще немає',
  lightIs: 'Світло є',
  noLight: 'Немає світла',
  until: (t) => `до ${t}`,
  fromTo: (a, b) => `з ${a} до ${b}`,
  outageIn: (dur) => `відключення через ${dur}`,
  lightIn: (dur) => `світло через ${dur}`,
  stillLeft: (dur) => `ще ${dur}`,
  lightAllDay: 'світло весь день',
  updatedZoe: (t) => `Оновлено Yasno о ${t}`,
  staleBanner: (t) => `⚠️ Дані можуть бути застарілими (останнє оновлення ${t})`,
  queueToday: (q) => `Черга ${q}, сьогодні`,
  queueTomorrow: (q) => `Черга ${q}, завтра`,
  past: 'минуло',
  cancelled: 'скасовано',
  nowStill: (dur) => `зараз, ще ${dur}`,
  inPrefix: (dur) => `через ${dur}`,
  noOutages: (day) => `Відключень за графіком ${day} немає`,
  dayToday: 'сьогодні',
  dayTomorrow: 'завтра',
  allLight: 'світло весь день',
  subOn: (q) => `Ви отримуєте сповіщення для черги ${q}`,
  subOff: 'Сповіщення вимкнено',
  disable: 'Вимкнути',
  enable: 'Увімкнути',
  myAddresses: 'Мої адреси',
  noAddresses: 'Ще немає збережених адрес',
  addAddress: '➕ Додати адресу',
  queueSuffix: (q) => `· черга ${q}`,
  inexactWarn: '⚠️ Цього будинку немає у списках Yasno, черга може бути неточною.',
  rename: 'Назва',
  delete: '🗑️ Видалити',
  deleteConfirm: 'Видалити цю адресу?',
  whyNoLight: '🔦 Чому немає світла?',
  streetPlaceholder: 'Вулиця, напр. Щаслива 5',
  searchPlaceholder: 'Пошук адреси…',
  save: 'Зберегти',
  cancel: 'Скасувати',
  nothingFound: 'Нічого не знайдено',
  saveError: 'Не вдалося зберегти адресу',
  limit10: 'Максимум 10 адрес — спершу видаліть зайву',
  exactMark: '✓',
  mapTitle: 'Карта відключень Києва',
  mapToday: (time, updated) =>
    updated ? `Сьогодні, ${time} · за графіком Yasno (оновлено ${updated})` : `Сьогодні, ${time} · за графіком Yasno`,
  mapNoSchedule: 'Графіка на сьогодні ще немає',
  cntOut: (n) => `🔴 ${n} без світла`,
  cntPower: (n) => `🟡 ${n} зі світлом`,
  outQueues: (list) => `Вимкнені черги: ${list}`,
  playDay: '▶ Програти день',
  stopDay: '⏸ Пауза',
  nowBtn: '⏮ Зараз',
  legendOut: 'Немає світла',
  legendPower: 'Є світло',
  legendOsm: 'Немає в списках Yasno',
  layerLights: '💡 Світло',
  layerQueues: '🎨 Черги',
  mapSearchPlaceholder: 'Вулиця і будинок, напр. Соборний 150',
  mapFullscreen: 'Карта на весь екран',
  mapGeolocate: 'Моє розташування',
  mapNoResults: 'Нічого не знайдено',
  mapSaveAddr: 'Зберегти адресу',
  mapSaved: '✅ Збережено',
  mapOsmNote: 'Ці будинки немає в списках Yasno — черга невідома',
  mapLoadError: 'Не вдалося завантажити дані мапи',
  mapUpdated: (time) => `оновлено ${time}`,
  mapGeocoded: (a, b) => `${a.toLocaleString('uk-UA')} з ${b.toLocaleString('uk-UA')} будинків з координатами`,
  mapQueueUnknown: 'невідома',
  queue21Hint: 'У місті немає житлових адрес цієї черги',
  mapFooter:
    'Будинки й вулиці © OpenStreetMap, черги за даними Yasno. Карта показує графік, а не фактичний стан мережі.',
  mapBack: '← Розклад',
  mapAddrSearch: 'Вулиця і будинок, напр. Хрещатик 22',
  mapAddrHint: 'Почніть вводити назву вулиці',
  mapNoStreets: 'Вулицю не знайдено',
  mapNoHouses: 'Будинків на цій вулиці не знайдено',
  mapDirError: 'Довідник ДТЕК тимчасово недоступний, спробуйте пізніше',
  mapGroup: (q) => `група ${q}`,
  mapOutUntil: (t) => `немає світла до ${t}`,
  mapNextOutage: (a, b) => `далі: з ${a} до ${b}`,
  mapIntervals: 'графік: інтервали',
  mapTimeline: 'Таймлайн доби',
  mapHousesCount: (n) => `${n} будинки`,
  mapLegendOn: '🟢 зі світлом',
  mapLegendOff: '🔴 без світла',
  mapLegendUnknown: '⚪ немає даних',
  mapStatusUnknown: 'немає даних',
  mapGeoError: 'Не вдалося визначити координати вулиці на карті',
  allQueuesTitle: 'Усі черги, сьогодні',
  tomorrowNoneHead:
    'Офіційного графіка ще немає. Yasno зазвичай публікує його напередодні між 19:30 і 22:00, і я одразу надішлю.',
  tomorrowNoneOutage: 'Сьогодні діють відключення, тож завтра вони теж ймовірні.',
  tomorrowNoneLight: 'Сьогодні відключень не було, тож завтра теж можуть не вимкнути.',
  support: '💛 Підтримати проєкт',
  dataSource: 'Дані з yasno.ua (ДТЕК «Київські електромережі»), перевіряємо кожні 20 секунд.',
  disclaimer: 'Сервіс незалежний і не пов\u2019язаний із Yasno та ДТЕК.',
  loading: 'Завантаження…',
  loadError: 'Не вдалося завантажити',
  retry: 'Повторити',
  openInTelegram: 'Ця сторінка відкривається з Telegram — натисніть «📊 Розклад» у меню бота.',
  durHm: (h, m) => `${h} год ${m} хв`,
  durH: (h) => `${h} год`,
  durM: (m) => `${m} хв`,
  months: [
    'січня', 'лютого', 'березня', 'квітня', 'травня', 'червня',
    'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня',
  ],
};

export const ru: Dict = {
  appName: 'Свет Киева ⚡ График отключений',
  onlyMine: 'Только мои',
  allQueues: 'Все очереди',
  noMineHint: 'Мои очереди не выбраны — выберите ниже',
  today: 'Сегодня',
  tomorrow: 'Завтра',
  tomorrowNoSchedule: 'Завтра графика ещё нет',
  lightIs: 'Свет есть',
  noLight: 'Света нет',
  until: (t) => `до ${t}`,
  fromTo: (a, b) => `с ${a} до ${b}`,
  outageIn: (dur) => `отключение через ${dur}`,
  lightIn: (dur) => `свет через ${dur}`,
  stillLeft: (dur) => `ещё ${dur}`,
  lightAllDay: 'свет весь день',
  updatedZoe: (t) => `Обновлено Yasno о ${t}`,
  staleBanner: (t) => `⚠️ Данные могут быть устаревшими (последнее обновление ${t})`,
  queueToday: (q) => `Очередь ${q}, сегодня`,
  queueTomorrow: (q) => `Очередь ${q}, завтра`,
  past: 'прошло',
  cancelled: 'отменено',
  nowStill: (dur) => `сейчас, ещё ${dur}`,
  inPrefix: (dur) => `через ${dur}`,
  noOutages: (day) => `Отключений по графику ${day} нет`,
  dayToday: 'сегодня',
  dayTomorrow: 'завтра',
  allLight: 'свет весь день',
  subOn: (q) => `Вы получаете уведомления для очереди ${q}`,
  subOff: 'Уведомления выключены',
  disable: 'Выключить',
  enable: 'Включить',
  myAddresses: 'Мои адреса',
  noAddresses: 'Пока нет сохранённых адресов',
  addAddress: '➕ Добавить адрес',
  queueSuffix: (q) => `· очередь ${q}`,
  inexactWarn: '⚠️ Этого дома нет в списках Yasno, очередь может быть неточной.',
  rename: 'Название',
  delete: '🗑️ Удалить',
  deleteConfirm: 'Удалить этот адрес?',
  whyNoLight: '🔦 Почему нет света?',
  streetPlaceholder: 'Улица, напр. Щаслива 5',
  searchPlaceholder: 'Поиск адреса…',
  save: 'Сохранить',
  cancel: 'Отмена',
  nothingFound: 'Ничего не найдено',
  saveError: 'Не удалось сохранить адрес',
  limit10: 'Максимум 10 адресов — сперва удалите лишний',
  exactMark: '✓',
  mapTitle: 'Карта отключений Киева',
  mapToday: (time, updated) =>
    updated ? `Сегодня, ${time} · по графику Yasno (обновлено ${updated})` : `Сегодня, ${time} · по графику Yasno`,
  mapNoSchedule: 'Графика на сегодня ещё нет',
  cntOut: (n) => `🔴 ${n} без света`,
  cntPower: (n) => `🟡 ${n} со светом`,
  outQueues: (list) => `Выключенные очереди: ${list}`,
  playDay: '▶ Проиграть день',
  stopDay: '⏸ Пауза',
  nowBtn: '⏮ Сейчас',
  legendOut: 'Нет света',
  legendPower: 'Есть свет',
  legendOsm: 'Нет в списках Yasno',
  layerLights: '💡 Свет',
  layerQueues: '🎨 Очереди',
  mapSearchPlaceholder: 'Улица и дом, напр. Соборный 150',
  mapFullscreen: 'Карта на весь экран',
  mapGeolocate: 'Моё расположение',
  mapNoResults: 'Ничего не найдено',
  mapSaveAddr: 'Сохранить адрес',
  mapSaved: '✅ Сохранено',
  mapOsmNote: 'Этих домов нет в списках Yasno — очередь неизвестна',
  mapLoadError: 'Не удалось загрузить данные карты',
  mapUpdated: (time) => `обновлено ${time}`,
  mapGeocoded: (a, b) => `${a.toLocaleString('ru-RU')} из ${b.toLocaleString('ru-RU')} домов с координатами`,
  mapQueueUnknown: 'неизвестна',
  queue21Hint: 'В городе нет жилых адрес этой очереди',
  mapFooter:
    'Дома и улицы © OpenStreetMap, очереди по данным Yasno. Карта показывает график, а не фактическое состояние сети.',
  mapBack: '← Расписание',
  mapAddrSearch: 'Улица и дом, напр. Крещатик 22',
  mapAddrHint: 'Начните вводить название улицы',
  mapNoStreets: 'Улица не найдена',
  mapNoHouses: 'Дома на этой улице не найдены',
  mapDirError: 'Справочник ДТЭК временно недоступен, попробуйте позже',
  mapGroup: (q) => `группа ${q}`,
  mapOutUntil: (t) => `нет света до ${t}`,
  mapNextOutage: (a, b) => `далее: с ${a} до ${b}`,
  mapIntervals: 'график: интервалы',
  mapTimeline: 'Таймлайн суток',
  mapHousesCount: (n) => `${n} дома`,
  mapLegendOn: '🟢 со светом',
  mapLegendOff: '🔴 без света',
  mapLegendUnknown: '⚪ нет данных',
  mapStatusUnknown: 'нет данных',
  mapGeoError: 'Не удалось определить координаты улицы на карте',
  allQueuesTitle: 'Все очереди, сегодня',
  tomorrowNoneHead:
    'Официального графика ещё нет. Yasno обычно публикует его накануне между 19:30 и 22:00, и я сразу пришлю.',
  tomorrowNoneOutage: 'Сегодня действуют отключения, так что завтра они тоже вероятны.',
  tomorrowNoneLight: 'Сегодня отключений не было, так что завтра могут и не выключить.',
  support: '💛 Поддержать проект',
  dataSource: 'Данные с yasno.ua (ДТЕК «Київські електромережі»), проверяем каждые 20 секунд.',
  disclaimer: 'Сервис независим и не связан с Yasno и ДТЕК.',
  loading: 'Загрузка…',
  loadError: 'Не удалось загрузить',
  retry: 'Повторить',
  openInTelegram:
    'Эта страница открывается из Telegram — нажмите «📊 Расписание» в меню бота.',
  durHm: (h, m) => `${h} ч ${m} мин`,
  durH: (h) => `${h} ч`,
  durM: (m) => `${m} мин`,
  months: [
    'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
  ],
};

export function getDict(lang: Lang): Dict {
  return lang === 'ru' ? ru : uk;
}
