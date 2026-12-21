// Live-смоук київського джерела (етап 14): реальний API Yasno/ДТЕК.
// Запуск: npx tsx scripts/smoke-kyiv.ts  (або ./node_modules/.bin/tsx …)

import {
  fetchKyivGroup,
  fetchKyivHouses,
  fetchKyivSchedule,
  fetchKyivStreets,
} from '../src/sources/kyiv-yasno.js';

const opts = { timeoutMs: 15_000 };

// 1. Графік по всіх групах
const schedule = await fetchKyivSchedule(opts);
const groupKeys = Object.keys(schedule.groups);
const withOutages = groupKeys.filter((k) => (schedule.groups[k]?.today.outages.length ?? 0) > 0);
console.log(
  `planned-outages: груп=${groupKeys.length}, з відключеннями сьогодні=${withOutages.length}, ` +
    `оновлено=${schedule.updatedAt ?? '—'}`,
);
const sample = schedule.groups['1.1'];
console.log(
  `  1.1 today: ${sample?.today.outages.map((r) => `${r.start}-${r.end}`).join(', ') || '—'} ` +
    `(status=${sample?.today.status})`,
);

// 2. Ланцюг адреса → група: Хрещатик, будинок 22
const streets = await fetchKyivStreets('Хрещатик', opts);
console.log(`streets «Хрещатик»: ${streets.map((s) => `${s.value}#${s.id}`).join(', ') || '—'}`);
const street = streets[0];
if (street) {
  const houses = await fetchKyivHouses(street.id, '22', opts);
  console.log(`houses: ${houses.map((h) => `${h.value}#${h.id}`).join(', ') || '—'}`);
  const house = houses[0];
  if (house) {
    const group = await fetchKyivGroup(street.id, house.id, opts);
    console.log(`група для ${street.value}, ${house.value}: ${group ? `${group.group}.${group.subgroup}` : 'не знайдено'}`);
  }
}

console.log('СМОУК КИЇВА: OK');
