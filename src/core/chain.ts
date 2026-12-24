// Ланцюг джерел (ТЗ §3.3): SOURCE_BUILDERS у порядку з SOURCES; перше валідне
// — переможець; логуємо source кожного успіху. Якщо всі впали — зберігаємо
// попередній графік (викликач не чіпає стан) і повторюємо з backoff
// 20 с → 60 с → 2 хв → 5 хв (далі стабільно 5 хв).

import type { DaySchedule } from '../model/types.js';
import { dateKyiv } from './time.js';
import { logger } from '../logger.js';
import { buildSources } from '../sources/index.js';
import type { Source, SourceFetchOpts } from '../sources/types.js';

export type ChainSuccess = {
  source: string;
  schedules: DaySchedule[];
};

/** Backoff після збоїв: [20 с, 60 с, 2 хв], далі максимум 5 хв (ТЗ §3.3). */
const BACKOFF_MS = [20_000, 60_000, 120_000];
export const BACKOFF_MAX_MS = 300_000;

/** Не спамимо однаковим warn про порожній графік кожен тік (раз на 5 хв). */
const EMPTY_WARN_EVERY_MS = 300_000;
const emptyWarnAt = new Map<string, number>();

export function nextBackoffMs(failureCount: number): number {
  if (failureCount <= 0) return 0;
  if (failureCount <= BACKOFF_MS.length) return BACKOFF_MS[failureCount - 1] as number;
  return BACKOFF_MAX_MS;
}

/**
 * Один прохід ланцюга: пробуємо джерела по черзі, перше валідне — перемога.
 * Повертає null, якщо всі впали (помилки — у логи, не вгору).
 */
export async function pollOnce(
  sources: Source[],
  opts: SourceFetchOpts,
): Promise<ChainSuccess | null> {
  for (const source of sources) {
    try {
      const schedules = await source.fetch(opts);
      if (schedules.length === 0) {
        const now = Date.now();
        const last = emptyWarnAt.get(source.name) ?? 0;
        if (now - last >= EMPTY_WARN_EVERY_MS) {
          emptyWarnAt.set(source.name, now);
          logger.warn({ source: source.name }, 'джерело повернуло порожній графік');
        } else {
          logger.debug({ source: source.name }, 'джерело повернуло порожній графік');
        }
        continue;
      }
      logger.info(
        { source: source.name, dates: schedules.map((s) => s.date) },
        'графік отримано',
      );
      return { source: source.name, schedules };
    } catch (err) {
      logger.warn({ source: source.name, err: String(err) }, 'джерело недоступне');
    }
  }
  return null;
}

export type ChainRunnerOpts = {
  sources?: Source[];
  /** таймаут HTTP-запитів, мс */
  timeoutMs: number;
  /** Викликається на кожному успіху з новими графіками. */
  onSuccess: (result: ChainSuccess) => void | Promise<void>;
  /** Інтервал між спробами, мс (базовий; у «гаряче вікно» менший — етап 5). */
  baseIntervalMs: number;
  sleep?: (ms: number) => Promise<void>;
  /** Поточна дата 'YYYY-MM-DD' (Europe/Kyiv); за замовчуванням dateKyiv(). */
  todayProvider?: () => string;
};

/**
 * Singleton-планувальник опитування (етап 5 розширить: гаряче вікно, jitter,
 * фіналізація дня). Тут — цикл «опитати → backoff при збоях» з подією onSuccess.
 */
export class ChainRunner {
  private failures = 0;
  private stopped = false;
  private timer: NodeJS.Timeout | null = null;
  private readonly opts: ChainRunnerOpts;
  private readonly sources: Source[];
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(opts: ChainRunnerOpts) {
    this.opts = opts;
    this.sources = opts.sources ?? buildSources(process.env.SOURCES ?? '');
    this.sleep =
      opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  }

  start(): void {
    this.stopped = false;
    void this.loop();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async loop(): Promise<void> {
    while (!this.stopped) {
      const result = await pollOnce(this.sources, {
        timeoutMs: this.opts.timeoutMs,
        today: this.opts.todayProvider?.() ?? dateKyiv(),
      });

      let waitMs: number;
      if (result) {
        this.failures = 0;
        try {
          await this.opts.onSuccess(result);
        } catch (err) {
          logger.error({ err: String(err) }, 'onSuccess помилка');
        }
        waitMs = this.opts.baseIntervalMs;
      } else {
        this.failures += 1;
        logger.error(
          { failures: this.failures },
          'усі джерела впали — лишаємо попередній графік, backoff',
        );
        waitMs = nextBackoffMs(this.failures);
      }

      await this.sleepIn(waitMs);
    }
  }

  private async sleepIn(ms: number): Promise<void> {
    if (this.stopped) return;
    await new Promise<void>((resolve) => {
      this.timer = setTimeout(resolve, ms);
      this.timer.unref?.();
    });
  }
}
