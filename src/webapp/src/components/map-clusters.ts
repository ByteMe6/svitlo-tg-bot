export type PowerStatus = 'power' | 'out' | 'unknown';
export type ScheduleRanges = Record<string, { start: string; end: string }[] | undefined>;

export function groupStatus(group: string, ranges: ScheduleRanges | null, minute: number): PowerStatus {
  const intervals = group && ranges ? ranges[group] : undefined;
  if (!Array.isArray(intervals)) return 'unknown';
  for (const { start, end } of intervals) {
    const [sh, sm] = start.split(':').map(Number);
    const [eh, em] = end.split(':').map(Number);
    if (minute >= (sh ?? 0) * 60 + (sm ?? 0) && minute < (eh ?? 0) * 60 + (em ?? 0)) return 'out';
  }
  return 'power';
}

export type ClusterPoint = { id: string; lat: number; lng: number; group: string };
export type MapCluster<T> = { id: string; points: T[]; lat: number; lng: number };

export function clusterMapPoints<T extends ClusterPoint>(
  points: Iterable<T>,
  contains: (lat: number, lng: number) => boolean,
  project: (lat: number, lng: number) => { x: number; y: number },
  cellSize: number,
): MapCluster<T>[] {
  const cells = new Map<string, MapCluster<T>>();
  for (const point of points) {
    if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng) ||
        point.lat < -90 || point.lat > 90 || point.lng < -180 || point.lng > 180 ||
        !contains(point.lat, point.lng)) continue;
    const pixel = project(point.lat, point.lng);
    const id = `${Math.floor(pixel.x / cellSize)}:${Math.floor(pixel.y / cellSize)}`;
    let cluster = cells.get(id);
    if (!cluster) {
      cluster = { id, points: [], lat: 0, lng: 0 };
      cells.set(id, cluster);
    }
    cluster.points.push(point);
    cluster.lat += point.lat;
    cluster.lng += point.lng;
  }
  for (const cluster of cells.values()) {
    cluster.lat /= cluster.points.length;
    cluster.lng /= cluster.points.length;
  }
  return [...cells.values()];
}

export function clusterCounts(points: ClusterPoint[], ranges: ScheduleRanges | null, minute: number) {
  const counts = { power: 0, out: 0, unknown: 0 };
  for (const point of points) counts[groupStatus(point.group, ranges, minute)]++;
  return counts;
}
