// Тексти мінізастосунка «Розклад» (ТЗ §11.1). Мова — з initData
// (language_code) + перемикач UA·RU у футері (зберігається в localStorage).
// Повний паритет словників гарантовано типом: `const ru: Dict = {…}`.

export type Lang = 'uk' | 'ru';

export type Dict = {
  appName: string; // «Світло Запоріжжя ⚡» — заголовок (§11.1)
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
  lightAllDay: string; // «світло весь день»
  updatedZoe: (t: string) => string; // «Оновлено ЗОЕ о 00:49»
  staleBanner: (t: string) => string; // §14.2
  // Список інтервалів
  queueToday: (q: string) => string; // «Черга 5.2, сьогодні»
  queueTomorrow: (q: string) => string;
  past: string; // «минуло»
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
  // Усі черги
  allQueuesTitle: string; // «Усі черги, сьогодні»
  // Завтра без графіка (§11.1, точний текст ТЗ)
  tomorrowNoneHead: string;
  tomorrowNoneOutage: string;
  tomorrowNoneLight: string;
  // Футер
  support: string; // «💛 Підтримати проєкт»
  dataSource: string; // «Дані з zoe.com.ua, перевіряємо кожні 20 секунд.»
  disclaimer: string; // §17.3 «не пов'язані із ЗОЕ»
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
  appName: 'Світло Запоріжжя ⚡',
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
  lightAllDay: 'світло весь день',
  updatedZoe: (t) => `Оновлено ЗОЕ о ${t}`,
  staleBanner: (t) => `⚠️ Дані можуть бути застарілими (останнє оновлення ${t})`,
  queueToday: (q) => `Черга ${q}, сьогодні`,
  queueTomorrow: (q) => `Черга ${q}, завтра`,
  past: 'минуло',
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
  inexactWarn: '⚠️ Цього будинку немає у списках ЗОЕ, черга може бути неточною.',
  rename: 'Назва',
  delete: '🗑 Видалити',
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
  allQueuesTitle: 'Усі черги, сьогодні',
  tomorrowNoneHead:
    'Офіційного графіка ще немає. ЗОЕ зазвичай публікує його напередодні між 19:30 і 22:00, і я одразу надішлю.',
  tomorrowNoneOutage: 'Сьогодні діють відключення, тож завтра вони теж ймовірні.',
  tomorrowNoneLight: 'Сьогодні відключень не було, тож завтра теж можуть не вимкнути.',
  support: '💛 Підтримати проєкт',
  dataSource: 'Дані з zoe.com.ua, перевіряємо кожні 20 секунд.',
  disclaimer: 'Сервіс незалежний і не пов\u2019язаний із ЗОЕ.',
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
  appName: 'Свет Запорожья ⚡',
  onlyMine: 'Только мои',
  allQueues: 'Все очереди',
  noMineHint: 'Мои очереди не выбраны — выберите ниже',
  today: 'Сегодня',
  tomorrow: 'Завтра',
  tomorrowNoSchedule: 'Завтра графика ещё нет',
  lightIs: 'Свет есть',
  noLight: 'Нет света',
  until: (t) => `до ${t}`,
  fromTo: (a, b) => `с ${a} до ${b}`,
  outageIn: (dur) => `отключение через ${dur}`,
  lightIn: (dur) => `свет через ${dur}`,
  lightAllDay: 'свет весь день',
  updatedZoe: (t) => `Обновлено ЗОЕ о ${t}`,
  staleBanner: (t) => `⚠️ Данные могут быть устаревшими (последнее обновление ${t})`,
  queueToday: (q) => `Очередь ${q}, сегодня`,
  queueTomorrow: (q) => `Очередь ${q}, завтра`,
  past: 'прошло',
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
  inexactWarn: '⚠️ Этого дома нет в списках ЗОЕ, очередь может быть неточной.',
  rename: 'Название',
  delete: '🗑 Удалить',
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
  allQueuesTitle: 'Все очереди, сегодня',
  tomorrowNoneHead:
    'Официального графика ещё нет. ЗОЕ обычно публикует его накануне между 19:30 и 22:00, и я сразу пришлю.',
  tomorrowNoneOutage: 'Сегодня действуют отключения, так что завтра они тоже вероятны.',
  tomorrowNoneLight: 'Сегодня отключений не было, так что завтра могут и не выключить.',
  support: '💛 Поддержать проект',
  dataSource: 'Данные с zoe.com.ua, проверяем каждые 20 секунд.',
  disclaimer: 'Сервис независим и не связан с ЗОЕ.',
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
