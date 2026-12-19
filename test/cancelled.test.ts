// Скасовані інтервали (як в оригінальному боті): інтервал, що зник із
// графіка, потрапляє в cancelled; якщо повернувся — прибирається.
import { describe, it, expect } from 'vitest';
import { mergeCancelledRanges } from '../src/storage/schedules.js';

const r = (start: string, end: string) => ({ start, end });

describe('mergeCancelledRanges', () => {
  it('додає інтервал, що зник із графіка', () => {
    const old = [r('13:00', '16:00'), r('16:00', '18:00'), r('22:00', '24:00')];
    const next = [r('13:00', '16:00'), r('22:00', '24:00')];
    expect(mergeCancelledRanges(old, next, [])).toEqual([r('16:00', '18:00')]);
  });

  it('зберігає вже скасований інтервал і прибирає той, що повернувся', () => {
    const old = [r('13:00', '16:00'), r('22:00', '24:00')];
    const next = [r('13:00', '16:00'), r('16:00', '18:00'), r('22:00', '24:00')];
    expect(mergeCancelledRanges(old, next, [r('16:00', '18:00')])).toEqual([]);
  });

  it('сортує скасовані за початком', () => {
    const old = [r('10:00', '11:00'), r('08:00', '09:00')];
    const next: ReturnType<typeof r>[] = [];
    expect(mergeCancelledRanges(old, next, []).map((x) => x.start)).toEqual(['08:00', '10:00']);
  });
});
