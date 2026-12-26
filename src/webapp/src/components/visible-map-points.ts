type MapPoint = {
  id: string;
  lat: number;
  lng: number;
  group: string;
};

export function visibleMapPoints<T extends MapPoint>(
  points: Iterable<T>,
  contains: (lat: number, lng: number) => boolean,
  selectedId: string | undefined,
  limit: number,
): T[] {
  const visible: T[] = [];
  let selected: T | undefined;
  for (const point of points) {
    if (
      !Number.isFinite(point.lat) || !Number.isFinite(point.lng) ||
      point.lat < -90 || point.lat > 90 || point.lng < -180 || point.lng > 180 ||
      !contains(point.lat, point.lng)
    ) continue;
    if (point.id === selectedId) {
      selected = point;
    } else if (point.group && visible.length < limit) {
      visible.push(point);
    }
  }
  if (selected && limit > 0) {
    if (visible.length >= limit) visible.pop();
    visible.push(selected);
  }
  return visible;
}
