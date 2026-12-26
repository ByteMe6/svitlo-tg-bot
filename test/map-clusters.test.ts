import { describe, expect, it } from 'vitest';
import { clusterCounts, clusterMapPoints, groupStatus } from '../src/webapp/src/components/map-clusters.js';

describe('стан групи', () => {
  it('відрізняє відсутність графіка від дня без відключень', () => {
    expect(groupStatus('1.1', null, 600)).toBe('unknown');
    expect(groupStatus('1.1', {}, 600)).toBe('unknown');
    expect(groupStatus('', { '1.1': [] }, 600)).toBe('unknown');
    expect(groupStatus('1.1', { '1.1': [] }, 600)).toBe('power');
    expect(groupStatus('1.1', { '1.1': [{ start: '10:00', end: '11:00' }] }, 600)).toBe('out');
    expect(groupStatus('1.1', { '1.1': [{ start: '10:00', end: '11:00' }] }, 660)).toBe('power');
  });
});

describe('групування карти', () => {
  it('включає всі видимі будинки, зокрема без групи, і підраховує стани', () => {
    const points = [
      { id: 'a', lat: 50, lng: 30, group: '1.1' },
      { id: 'b', lat: 50.01, lng: 30.01, group: '2.1' },
      { id: 'c', lat: 50.02, lng: 30.02, group: '' },
      { id: 'outside', lat: 51, lng: 31, group: '1.1' },
    ];
    const clusters = clusterMapPoints(points, (lat) => lat < 51, (lat, lng) => ({ x: lng, y: lat }), 56);
    expect(clusters).toHaveLength(1);
    expect(clusters[0]!.points).toHaveLength(3);
    expect(clusterCounts(clusters[0]!.points, { '1.1': [], '2.1': [{ start: '10:00', end: '11:00' }] }, 600))
      .toEqual({ power: 1, out: 1, unknown: 1 });
  });
});
