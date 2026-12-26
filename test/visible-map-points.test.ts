import { describe, expect, it } from 'vitest';
import { visibleMapPoints } from '../src/webapp/src/components/visible-map-points.js';

describe('visibleMapPoints', () => {
  it('застосовує ліміт до видимої області, а не до всіх завантажених адрес', () => {
    const points = [
      ...Array.from({ length: 12_000 }, (_, i) => ({
        id: `center-${i}`, lat: 50.45, lng: 30.52, group: '1.1',
      })),
      { id: 'vynohradar', lat: 50.51, lng: 30.44, group: '2.1' },
    ];
    const visible = visibleMapPoints(points, (lat) => lat > 50.5, undefined, 12_000);
    expect(visible.map((point) => point.id)).toEqual(['vynohradar']);
  });

  it('залишає обрану адресу без групи видимою, навіть коли ліміт вичерпано', () => {
    const points = [
      { id: 'known', lat: 50.5, lng: 30.4, group: '1.1' },
      { id: 'unknown', lat: 50.5, lng: 30.4, group: '' },
      { id: 'selected', lat: 50.5, lng: 30.4, group: '' },
    ];
    expect(visibleMapPoints(points, () => true, 'selected', 1).map((point) => point.id))
      .toEqual(['selected']);
    expect(visibleMapPoints(points, () => true, undefined, 2).map((point) => point.id))
      .toEqual(['known', 'unknown']);
  });
});
