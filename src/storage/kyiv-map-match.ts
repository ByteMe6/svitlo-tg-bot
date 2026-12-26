const STREET_TYPES: Record<string, string> = {
  вулиця: 'вул', вулиц: 'вул', вул: 'вул', улица: 'вул', ул: 'вул',
  проспект: 'просп', просп: 'просп', 'пр-т': 'просп',
  бульвар: 'бул', бульв: 'бул', 'б-р': 'бул',
  провулок: 'пров', пров: 'пров', переулок: 'пров', пер: 'пров',
  площа: 'пл', пл: 'пл', набережна: 'наб', наб: 'наб',
  шосе: 'шосе', шоссе: 'шосе', узвіз: 'узвіз', узвоз: 'узвіз', спуск: 'узвіз',
  проїзд: 'проїзд', проезд: 'проїзд',
};

function addressKey(street: string, house: string): string {
  const words = street.toLowerCase().replace(/[’‘`'ʼʹ]/g, '').replace(/[.,№]/g, ' ')
    .trim().split(/\s+/);
  const types = [...new Set(words.map((word) => STREET_TYPES[word]).filter(Boolean))].sort();
  const name = words.filter((word) => !STREET_TYPES[word]).join(' ');
  const number = house.toLowerCase().replace(/[’‘`'ʼʹ\s.,]/g, '')
    .replace(/корпус|корп|кор/g, 'к')
    .replace(/-(?=[а-яіїєґa-z])/g, '')
    .replace(/\/(?=[а-яіїєґa-z])/g, '');
  return JSON.stringify([types, name, number]);
}

/** Не зіставляє різні типи вулиць та пропускає неоднозначні групи. */
export function createKyivGroupLookup(groups: Record<string, Record<string, string>>) {
  const entries = new Map<string, string | null>();
  for (const [street, houses] of Object.entries(groups)) {
    if (!houses || typeof houses !== 'object') continue;
    for (const [house, group] of Object.entries(houses)) {
      if (typeof group !== 'string' || !group) continue;
      const key = addressKey(street, house);
      const previous = entries.get(key);
      entries.set(key, previous === undefined || previous === group ? group : null);
    }
  }
  return (street: string, house: string): string | null => entries.get(addressKey(street, house)) ?? null;
}
