// Контракти шарів (ТЗ §1.1 `protocol/`): AddressIndex, Notifier.
// Джерела графіків реалізують `Source` із sources/types.ts (перейменовуємо
// тут у терміни ТЗ, щоб решта коду не знала про конкретні файли).

import type { QueueId } from '../model/types.js';
import type { Source } from '../sources/types.js';

/** ТЗ §1.1: ScheduleSource = наш Source. */
export type ScheduleSource = Source;

/** Розпарсений запит користувача (ТЗ §8.1). */
export type ParsedAddressQuery = {
  /** Назва села/міста району, якщо запит був «Вільнянськ, 12 Квітня 5». */
  village: string | null;
  /** Нормалізована назва вулиці без префікса (шукаємо за нею). */
  street: string;
  /** Оригінальний текст вулиці як введено. */
  streetRaw: string;
  /** Префікс із запиту ('вул'|'бул'|…), якщо користувач його ввів. */
  prefix: string | null;
  /** Нормалізований будинок: '10а', '15/2', '40а', '12к3'. */
  house: string;
  /** Оригінальний текст будинку. */
  houseRaw: string;
  /** Ціла частина номера — для «найближчий будинок» (ТЗ §3.5). */
  houseNum: number;
};

/** Результат пошуку адреси (ТЗ §3.5, §8.2). */
export type AddressMatch = {
  queue: QueueId;
  /** true = точний будинок знайдено у списках ЗОЕ. */
  exact: boolean;
  /** «вул. Шевченка» — для картки адреси. */
  street: string;
  /** «40а» — для картки адреси. */
  house: string;
  city: string;
};

/** Контракт індексу адрес (ТЗ §1.1, §3.5). */
export interface AddressIndex {
  /**
   * Пошук: порожній масив = не знайдено (§8.2.3),
   * один = картка (§8.2.1), кілька = «оберіть свою» (§8.2.2).
   */
  lookup(query: ParsedAddressQuery): AddressMatch[];
}

/** Перенос адреси між чергами під час оновлення індексу (ТЗ §8.5). */
export type QueueTransfer = {
  addressId: number;
  userId: number | null;
  chatId: number | null;
  label: string;
  city: string;
  street: string;
  house: string;
  oldQueue: string;
  newQueue: QueueId;
  /** Чи став точним/неточним після перерахунку. */
  newExact: boolean;
};

/** Контракт сповіщень (ТЗ §1.1). Реалізація через Telegram — етап 4. */
export interface Notifier {
  notifyQueueTransfers(transfers: QueueTransfer[]): Promise<void>;
}
