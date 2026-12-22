// Кешування публічної карти: перевірка умовного запиту (If-None-Match → 304).

import { describe, expect, it } from 'vitest';
import { isNotModified } from '../src/api/map-public.js';

describe('isNotModified (map meta/ETag)', () => {
  it('збіг точного ETag', () => {
    expect(isNotModified('"v1-100"', '"v1-100"')).toBe(true);
    expect(isNotModified('"v1-100"', '"v1-101"')).toBe(false);
  });

  it('підтримує weak-ETag, списки і *', () => {
    expect(isNotModified('W/"v1-100"', '"v1-100"')).toBe(true);
    expect(isNotModified('"a", "v1-100"', '"v1-100"')).toBe(true);
    expect(isNotModified('*', '"v1-100"')).toBe(true);
  });

  it('без заголовка — false', () => {
    expect(isNotModified(undefined, '"v1-100"')).toBe(false);
    expect(isNotModified('', '"v1-100"')).toBe(false);
  });
});
