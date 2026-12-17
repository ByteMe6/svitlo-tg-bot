// Контракт джерела даних (ТЗ §3.3): SOURCE_BUILDERS пробуються по черзі,
// перше валідне — переможець.

import type { DaySchedule } from '../model/types.js';

export type SourceFetchOpts = {
  /** таймаут HTTP-запитів, мс (HTTP_TIMEOUT з .env) */
  timeoutMs: number;
  /** сьогоднішня дата 'YYYY-MM-DD' (Europe/Kyiv) */
  today: string;
};

export interface Source {
  /** 'zoe_site' | 'zoe_channel' */
  readonly name: string;
  /**
   * Повертає валідні графіки за [сьогодні, завтра] (макс. 2 записи,
   * novosортовані). Порожній масив або кидок помилки = джерело невдале,
   * ланцюг переходить до наступного (ТЗ §3.1: <1 черги/інтервалу → null).
   */
  fetch(opts: SourceFetchOpts): Promise<DaySchedule[]>;
}
