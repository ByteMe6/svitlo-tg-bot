"""Перевірка причин, через які невелика вибірка адрес не знайшла групу."""

from __future__ import annotations

import argparse
import importlib.util
import json
import random
from collections import Counter
from pathlib import Path


spec = importlib.util.spec_from_file_location('resolve_groups', Path(__file__).with_name('resolve-groups.py'))
resolver = importlib.util.module_from_spec(spec)
spec.loader.exec_module(resolver)


def sample_missing(addresses, known, shard, shards, limit):
    missing = sorted(set(addresses) - known.keys())
    random.Random(20261226).shuffle(missing)
    return missing[shard::shards][:limit]


def diagnose(api, street, house):
    nearby_streets = []
    matches = []
    for query in resolver.street_queries(street):
        items = api.streets(query)
        for item in items[:4]:
            value = str(item.get('value', ''))
            if value and value not in nearby_streets:
                nearby_streets.append(value)
        matches = resolver.pick_streets(items, street)
        if matches:
            break
    if not matches:
        return 'street', {'street': street, 'house': house, 'candidates': nearby_streets[:5]}

    nearby_houses = []
    has_house = False
    for match in matches:
        sid = int(match['id'])
        seen = set()
        for query in resolver.house_queries(house):
            items = api.houses(sid, query)
            for item in items[:4]:
                value = str(item.get('value', ''))
                if value and value not in nearby_houses:
                    nearby_houses.append(value)
            fresh = [item for item in items if item.get('id') not in seen]
            seen.update(item.get('id') for item in items)
            match_house = resolver.pick_house(fresh, house)
            if match_house:
                has_house = True
                if api.group(sid, int(match_house['id'])):
                    return 'resolved', {'street': street, 'house': house}
                break
    if not has_house:
        return 'house', {'street': street, 'house': house, 'candidates': nearby_houses[:5]}
    return 'group', {'street': street, 'house': house}


def notice(value):
    text = json.dumps(value, ensure_ascii=False, separators=(',', ':'))
    print('::notice::' + text.replace('%', '%25').replace('\r', '%0D').replace('\n', '%0A'), flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--shard', type=int, required=True)
    parser.add_argument('--shards', type=int, default=4)
    parser.add_argument('--limit', type=int, default=20)
    parser.add_argument('--rate', type=float, default=3)
    args = parser.parse_args()
    if not 0 <= args.shard < args.shards or args.limit < 1:
        parser.error('invalid shard or limit')
    addresses = resolver.load_addresses('data/kyiv-addresses-city.json.gz')
    known = resolver.load_existing('data/kyiv-groups.json')
    sample = sample_missing(addresses, known, args.shard, args.shards, args.limit)
    api = resolver.Api(args.rate)
    counts = Counter()
    examples = Counter()
    for street, house in sample:
        category, example = diagnose(api, street, house)
        counts[category] += 1
        if category != 'resolved' and examples[category] < 4:
            notice({'shard': args.shard, 'category': category, **example})
            examples[category] += 1
    notice({'shard': args.shard, 'sampled': len(sample), 'counts': dict(counts), 'requests': api.requests})


if __name__ == '__main__':
    main()
