#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Резолв адрес Києва → черга Ясно/ДТЕК з чекпоінтом (resume-safe).

Читає список [street, house] з data/kyiv-addresses.json.gz (або .json),
пише результати рядок за рядком у checkpoint (JSONL):
    {"s": "вулиця Хрещатик", "h": "1", "g": "19.1"}   — знайдено
    {"s": "вулиця ...", "h": "1", "g": null}           — не знайдено (готово)
При повторному запуску вже оброблені адреси пропускаються; можна
обривати процес будь-коли — прогрес не губиться.

Запуск (Colab / VPS / GitHub Actions):
    python3 scripts/resolve-groups.py \
        --addresses data/kyiv-addresses.json.gz \
        --checkpoint state.jsonl --out groups.json \
        --shard 0/8 --rate 3 --time-budget 900
"""
from __future__ import annotations

import argparse
import collections
import gzip
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib
from datetime import datetime, timezone

API = "https://app.yasno.ua/api/blackout-service/public/shutdowns"
REGION_ID = 25
DSO_ID = 902
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
)

_STREET_WORDS = [
    "вулиця", "вулиц", "вул", "улица", "ул",
    "проспект", "просп", "пр-т",
    "бульвар", "бульв", "б-р",
    "провулок", "пров", "переулок", "пер",
    "площа", "пл",
    "набережна", "наб",
    "шосе", "шоссе",
    "узвіз", "узвоз", "спуск",
    "проїзд", "проезд",
]
_STREET_RE = re.compile(r"(^|\s)(?:" + "|".join(_STREET_WORDS) + r")(?=\s|$)", re.IGNORECASE)
_APOSTROPHES = re.compile(r"[’‘`'ʼʹ]")
_QUOTES = re.compile(r"[«»\"“”„]")
_STREET_TYPE_MAP = {
    "вулиця": "вул", "вулиц": "вул", "вул": "вул", "улица": "вул", "ул": "вул",
    "проспект": "просп", "просп": "просп", "пр-т": "просп",
    "бульвар": "бул", "бульв": "бул", "б-р": "бул",
    "провулок": "пров", "пров": "пров", "переулок": "пров", "пер": "пров",
    "площа": "пл", "пл": "пл",
    "набережна": "наб", "наб": "наб",
    "шосе": "шосе", "шоссе": "шосе",
    "узвіз": "узвіз", "узвоз": "узвіз", "спуск": "узвіз",
    "проїзд": "проїзд", "проезд": "проїзд",
}
_SERVICE_WORDS = {
    "академіка", "митрополита", "павла", "івана", "лесі", "володимира",
    "сергія", "валерія", "наталії", "данила", "олеся", "петра", "ярослава",
    "богдана", "генерала", "маршала", "князя", "святого", "сімї", "симона", "йова",
}


def street_type(s: str) -> str | None:
    low = s.lower().replace(".", " ")
    for tok in re.split(r"\s+", low):
        if tok in _STREET_TYPE_MAP:
            return _STREET_TYPE_MAP[tok]
    return None


def norm_street(s: str) -> str:
    out = _APOSTROPHES.sub("", s.lower())
    out = _QUOTES.sub(" ", out)
    out = out.replace(".", " ").replace("№", " ").replace(",", " ")
    while True:
        nxt = _STREET_RE.sub(r"\1 ", out)
        if nxt == out:
            break
        out = nxt
    # OSM «1-ша/2-га/3-тя» ↔ DTEK «1-а/2-а/3-а»
    out = re.sub(r"(\d+)-(?:ша|та|тя|га|ма)\b", r"\1-а", out)
    return re.sub(r"\s+", " ", out).strip()


def _street_with_apostrophe(s: str) -> str:
    """Варіант запиту з канонічним апострофом DTEK (кар’єрна, лук’яненка)."""
    out = _APOSTROPHES.sub("’", s.lower())
    out = _QUOTES.sub(" ", out)
    out = out.replace(".", " ").replace("№", " ").replace(",", " ")
    while True:
        nxt = _STREET_RE.sub(r"\1 ", out)
        if nxt == out:
            break
        out = nxt
    return re.sub(r"\s+", " ", out).strip()


def norm_house(s: str) -> str:
    out = _APOSTROPHES.sub("", s.lower())
    out = re.sub(r"\s+", "", out).replace(".", "").replace(",", "")
    out = re.sub(r"(корпус|корп|кор)", "к", out)
    # Дефіс перед літерою (13-А → 13а) прибираємо, а перед цифрою
    # (4 к1-10, де це номер приміщення/діапазон) лишаємо.
    out = re.sub(r"-(?=[а-яіїєґa-z])", "", out)
    # 4/к1 → 4к1; 12/А → 12а, але дріб 1/2 лишаємо 1/2
    out = re.sub(r"/(?=[а-яіїєґa-z])", "", out)
    return out


def house_aliases(h: str):
    """Канонічні варіанти будинку: 4 к1-10 → [4к1-10, 4к1]."""
    base = norm_house(h)
    out = [base]
    m = re.match(r"^(.*к\d+)-\d+$", base)
    if m and m.group(1) not in out:
        out.append(m.group(1))
    return out


def street_queries(street: str):
    """Варіанти query для /streets (порядок слів, апострофи, числові форми)."""
    out = []

    def add(q: str):
        q = re.sub(r"\s+", " ", q).strip()
        if q and q not in out:
            out.append(q)

    base = norm_street(street)
    add(base)
    raw = street.strip()
    if raw and raw != base:
        add(raw)
    if _APOSTROPHES.search(raw):
        apos = _street_with_apostrophe(raw)
        add(apos)
        add(" ".join(reversed(apos.split())))

    # Зворотний порядок слів: «Володимира Івасюка» → «Івасюка Володимира».
    tokens = base.split()
    if len(tokens) > 1:
        add(" ".join(reversed(tokens)))
    # Запит по найдовшому значущому токену (прізвище/частина дефісного імені) —
    # API шукає за ним (напр. «Квітки-Основ’яненка» → «квітки»).
    if tokens:
        expanded = []
        for t in tokens:
            expanded.append(t)
            if "-" in t:
                expanded.extend(p for p in t.split("-") if p)
        significant = sorted(
            (
                t for t in expanded
                if len(t) >= 4 and t not in _SERVICE_WORDS and any(ch.isalpha() for ch in t)
            ),
            key=lambda t: (-len(t), t),
        )
        for t in significant[:3]:
            add(t)
        # Прізвище + ім'я без службових слів («Академіка Заболотного» → «Заболотного»).
        if len(tokens) > 1 and any(t in _SERVICE_WORDS for t in tokens):
            core = [t for t in tokens if t not in _SERVICE_WORDS]
            if core:
                add(" ".join(core))
                add(" ".join(reversed(core)))

    # Прибираємо тип вулиці до розбору числових форм: в OSM він часто в кінці.
    # OSM «105-та Садова вулиця» ↔ DTEK «Садова 105».
    m = re.match(r"^(\d+)-(?:ша|та|тя|га|ма|й|ий|а)\s+(.+)$", base, re.I)
    if m:
        num, rest = m.group(1), norm_street(m.group(2))
        if rest:
            for cand in (f"{rest} {num}", f"{rest} {num}-а", f"{num}-а {rest}", f"{num}-й {rest}"):
                add(cand)
    # «Садова 2-га» → «Садова 2», «2-а Садова»
    m2 = re.match(r"^(.+?)\s+(\d+)-(?:ша|та|тя|га|ма|й|ий|а)$", base, re.I)
    if m2:
        rest, num = norm_street(m2.group(1)), m2.group(2)
        if rest:
            for cand in (f"{rest} {num}", f"{rest} {num}-а", f"{num}-а {rest}"):
                add(cand)
    return out


def house_queries(h: str):
    """Варіанти query для /houses: DTEK часто пише «13А», «4/к1», «12 оф313»."""
    raw = h.strip()
    compact = norm_house(raw)
    out = []

    def add(x: str):
        x = x.strip()
        if x and x not in out:
            out.append(x)

    add(raw)
    add(compact)
    add(re.sub(r"[\s\-–—.,]+", "", raw))
    aliases = house_aliases(h)
    for a in aliases:
        add(a)
        # 4к1 ↔ 4/к1; 12а ↔ 12-А
        m = re.match(r"^(\d+)(к.*)$", a)
        if m:
            add(f"{m.group(1)}/{m.group(2)}")
    if re.match(r"^\d+[а-яіїєґa-z]$", compact):
        add(compact[:-1] + "-" + compact[-1].upper())
    return out


def street_match_tokens(street: str):
    """Числові суфікси не змінюють номер: 105-та, 105-а і 105-й → 105."""
    tokens = norm_street(street).split()
    return [re.sub(r"^(\d+)-(?:а|ша|та|тя|га|ма|й|ий)$", r"\1", token) for token in tokens]


def pick_streets(items, osm_street: str):
    """Правдоподібні DTEK-кандидати для OSM-вулиці (до 3, найкращі перші).

    Порівнюємо token-set (порядок слів не важливий: «Івасюка Володимира» ↔
    «Володимира Івасюка»), враховуємо тип (вул./просп./пров./пл…), щоб не
    підмінити площу вулицею. Для дублів (Левадна / Левадна (Бортничі))
    повертаємо кілька кандидатів — будинки перевіряємо по всіх, поки не
    знайдемо групу.
    """
    target = norm_street(osm_street)
    if not target:
        return []
    t_type = street_type(osm_street)
    tt = collections.Counter(street_match_tokens(osm_street))
    target_numbers = {token for token in tt if token.isdigit()}
    target_len = sum(tt.values())
    scored = []
    for idx, it in enumerate(items):
        value = str(it.get("value", ""))
        cand = norm_street(value)
        if not cand:
            continue
        c_type = street_type(value)
        if t_type and c_type and t_type != c_type:
            continue
        ct = collections.Counter(street_match_tokens(value))
        candidate_numbers = {token for token in ct if token.isdigit()}
        if target_numbers != candidate_numbers:
            continue
        cand_len = sum(ct.values())
        if cand == target or ct == tt:
            base = 100
        elif target in cand or cand in target:
            base = 78
        elif all(tt[k] <= ct.get(k, 0) for k in tt) or all(
            ct[k] <= tt.get(k, 0) for k in ct
        ):
            base = 68
        else:
            continue
        diff = abs(target_len - cand_len)
        type_bonus = 3 if (t_type and c_type and t_type == c_type) else 0
        scored.append(((base + type_bonus, -diff, -idx), it))
    if not scored:
        return []
    scored.sort(key=lambda x: x[0], reverse=True)
    best = scored[0][0][0]
    out = []
    seen = set()
    for key, it in scored:
        if key[0] < best - 25:
            break
        sid = it.get("id")
        if sid in seen:
            continue
        seen.add(sid)
        out.append(it)
        if len(out) >= 3:
            break
    return out


def exact_street_matches(items, osm_street: str):
    """Лише повний збіг назви й типу; однакові назви з різними ID не зливаємо."""
    target_type = street_type(osm_street)
    if not target_type:
        return []
    target_tokens = collections.Counter(street_match_tokens(osm_street))
    return [item for item in items
            if item.get('id') is not None
            and street_type(str(item.get('value', ''))) == target_type
            and collections.Counter(street_match_tokens(str(item.get('value', '')))) == target_tokens]


def street_core(street: str):
    kind = street_type(street)
    tokens = street_match_tokens(street)
    core = tuple(sorted(token for token in tokens if token not in _SERVICE_WORDS))
    if not kind or not core:
        return None
    return kind, core


def unique_city_street_cores(addresses):
    names = collections.defaultdict(set)
    for street in {street for street, _house in addresses}:
        core = street_core(street)
        if core:
            names[core].add(tuple(sorted(street_match_tokens(street))))
    return {core for core, full_names in names.items() if len(full_names) == 1}


def shortened_street_matches(items, osm_street: str, unique_cores):
    """Скорочення імені допустиме лише для єдиного такого найменування в OSM."""
    core = street_core(osm_street)
    target_tokens = tuple(sorted(street_match_tokens(osm_street)))
    if not core or core not in unique_cores or target_tokens == core[1]:
        return []
    return [item for item in items
            if item.get('id') is not None
            and street_type(str(item.get('value', ''))) == core[0]
            and tuple(sorted(street_match_tokens(str(item.get('value', ''))))) == core[1]]


def resolve_house_group(api, streets, house):
    for street in streets:
        sid = int(street['id'])
        seen_ids = set()
        for query in house_queries(house):
            items = api.houses(sid, query)
            fresh = [item for item in items if item.get('id') not in seen_ids]
            seen_ids.update(item.get('id') for item in items)
            match = pick_house(fresh, house)
            if match:
                group = api.group(sid, int(match['id']))
                if group:
                    return group
                break
    return None


def pick_house(items, osm_house: str):
    """Точний збіг будинку за канонічним номером (без небезпечного prefix)."""
    targets = set(house_aliases(osm_house))
    if not targets:
        return None
    for it in items:
        if norm_house(str(it.get("value", ""))) in targets:
            return it
    return None


class BlockedError(Exception):
    pass


class Api:
    def __init__(self, rate: float):
        self.interval = 1.0 / rate if rate > 0 else 0.0
        self.last = 0.0
        self.requests = 0

    def _throttle(self):
        if self.interval:
            wait = self.last + self.interval - time.monotonic()
            if wait > 0:
                time.sleep(wait)
        self.last = time.monotonic()

    def get_json(self, path: str, params: dict):
        url = f"{API}/{path}?{urllib.parse.urlencode(params)}"
        for attempt in range(4):
            self._throttle()
            self.requests += 1
            req = urllib.request.Request(
                url,
                headers={
                    "User-Agent": UA,
                    "Accept": "application/json",
                    "Accept-Language": "uk-UA,uk;q=0.9,en;q=0.8",
                },
            )
            try:
                with urllib.request.urlopen(req, timeout=15) as r:
                    return json.loads(r.read().decode("utf-8"))
            except urllib.error.HTTPError as e:
                if e.code == 404:
                    return None
                if e.code in (403, 429):
                    # Incapsula/rate limit: довга пауза, потім ще раз; після
                    # кількох підряд — зупиняємось, чекпоінт уже збережено.
                    wait = 20 * (attempt + 1)
                    print(f"[waf] HTTP {e.code} — пауза {wait}с (спроба {attempt + 1}/4)", flush=True)
                    time.sleep(wait)
                    if attempt == 3:
                        raise BlockedError(f"HTTP {e.code}")
                    continue
                if e.code >= 500 and attempt < 3:
                    time.sleep(2 * (attempt + 1))
                    continue
                raise
            except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as e:
                if attempt < 3:
                    time.sleep(2 * (attempt + 1))
                    continue
                raise RuntimeError(f"network error: {e}") from e
        return None

    def streets(self, query: str):
        return self.get_json(
            "addresses/v2/streets",
            {"regionId": REGION_ID, "dsoId": DSO_ID, "query": query},
        ) or []

    def houses(self, street_id: int, query: str):
        return self.get_json(
            "addresses/v2/houses",
            {"regionId": REGION_ID, "dsoId": DSO_ID, "streetId": street_id, "query": query},
        ) or []

    def group(self, street_id: int, house_id: int):
        data = self.get_json(
            "addresses/v2/group",
            {"regionId": REGION_ID, "dsoId": DSO_ID, "streetId": street_id, "houseId": house_id},
        )
        if not isinstance(data, dict):
            return None
        g, sg = data.get("group"), data.get("subgroup")
        if not isinstance(g, int) or g < 1:
            return None
        if not isinstance(sg, int) or sg < 0:
            sg = 0
        return f"{g}.{sg}"


def load_addresses(path: str):
    opener = gzip.open if path.endswith(".gz") else open
    with opener(path, "rt", encoding="utf-8") as f:
        raw = json.load(f)
    out = []
    seen = set()
    for item in raw:
        if isinstance(item, (list, tuple)) and len(item) >= 2:
            street, house = str(item[0]), str(item[1])
        elif isinstance(item, dict):
            street, house = str(item.get("street", "")), str(item.get("house", ""))
        else:
            continue
        if not street or not house:
            continue
        key = (street, house)
        if key in seen:
            continue
        seen.add(key)
        out.append(key)
    return out


def load_checkpoint(path: str, retry_notfound: int = 0):
    done = {}
    if not os.path.exists(path):
        return done
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                rec = json.loads(line)
            except json.JSONDecodeError:
                continue  # обірваний останній рядок — просто ігноруємо
            s, h, g = rec.get("s"), rec.get("h"), rec.get("g")
            if not (isinstance(s, str) and isinstance(h, str)):
                continue
            if isinstance(g, str) and g:
                done[(s, h)] = g
            else:
                # null-запис «готовий», якщо його вже перевіряли на цьому або
                # вищому проході; retry_notfound=0 — взагалі не перепитуємо.
                tries = int(rec.get("retry", 0) or 0)
                if retry_notfound <= 0 or tries >= retry_notfound:
                    if (s, h) not in done:
                        done[(s, h)] = None
    return done


def load_existing(path: str):
    """Готовий словник {street: {house: group}} — вже знайдене не чіпаємо."""
    done = {}
    if not path or not os.path.exists(path):
        return done
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception:
        return done
    if not isinstance(data, dict):
        return done
    # Формат або {street: {house: group}}, або {addresses: {street: {house: group}}}.
    addrs = data.get("addresses") if isinstance(data.get("addresses"), dict) else data
    for st, houses in addrs.items():
        if not isinstance(houses, dict):
            continue
        for h, g in houses.items():
            if isinstance(g, str) and g:
                done[(str(st), str(h))] = g
    return done


def append_checkpoint(path: str, street: str, house: str, group, retry: int = 0):
    os.makedirs(os.path.dirname(os.path.abspath(path)) or ".", exist_ok=True)
    rec = {"s": street, "h": house, "g": group}
    if retry:
        rec["retry"] = retry
    with open(path, "a", encoding="utf-8") as f:
        f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        f.flush()


def write_output(path: str, addresses, done):
    grouped = {}
    resolved = 0
    not_found = 0
    pending = 0
    for street, house in addresses:
        key = (street, house)
        if key not in done:
            pending += 1
            continue
        g = done[key]
        if g:
            grouped.setdefault(street, {})[house] = g
            resolved += 1
        else:
            not_found += 1
    for street in grouped:
        grouped[street] = dict(sorted(grouped[street].items()))
    grouped = dict(sorted(grouped.items()))
    payload = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "total": len(addresses),
        "resolved": resolved,
        "notFound": not_found,
        "pending": pending,
        "addresses": grouped,
    }
    os.makedirs(os.path.dirname(os.path.abspath(path)) or ".", exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)
    return payload


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--addresses", default="data/kyiv-addresses.json.gz")
    ap.add_argument("--checkpoint", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--shard", default="0/1", help="i/n — обробляти лише частину вулиць (hash)")
    ap.add_argument("--rate", type=float, default=3.0, help="запитів на секунду")
    ap.add_argument("--time-budget", type=int, default=900, help="секунд на запуск (0 = без ліміту)")
    ap.add_argument("--limit", type=int, default=0, help="макс. адрес за запуск (0 = без ліміту)")
    ap.add_argument("--existing", default="", help="готовий словник {street:{house:group}} (не чіпаємо)")
    ap.add_argument(
        "--retry-notfound",
        nargs="?",
        const=1,
        type=int,
        default=0,
        help="номер повторного проходу: перевіряти null із retry < N",
    )
    args = ap.parse_args()

    try:
        si, sn = args.shard.split("/")
        shard_i, shard_n = int(si), int(sn)
        assert 0 <= shard_i < shard_n
    except Exception:
        print("--shard має бути виду i/n (напр. 0/8)", file=sys.stderr)
        sys.exit(2)

    all_addresses = load_addresses(args.addresses)
    unique_cores = unique_city_street_cores(all_addresses)
    if shard_n > 1:
        addresses = [
            (s, h) for (s, h) in all_addresses
            if zlib.crc32(s.encode("utf-8")) % shard_n == shard_i
        ]
    else:
        addresses = all_addresses
    done = load_existing(args.existing)
    ckpt = load_checkpoint(args.checkpoint, args.retry_notfound)
    for k, v in ckpt.items():
        if v:
            done[k] = v
        elif k not in done:
            done[k] = None
    todo = [(s, h) for (s, h) in addresses if (s, h) not in done]
    print(
        f"shard {shard_i}/{shard_n}: усього {len(addresses)}, готово {len(addresses) - len(todo)}, "
        f"до обробки {len(todo)}; у чекпоінті {len(done)}",
        flush=True,
    )
    if not todo:
        p = write_output(args.out, addresses, done)
        print(f"нічого робити; output: resolved={p['resolved']} notFound={p['notFound']}", flush=True)
        return

    # Групуємо по вулицях: один запит streets на вулицю, а не на кожен будинок.
    by_street = {}
    for s, h in todo:
        by_street.setdefault(s, []).append(h)

    api = Api(args.rate)
    started = time.monotonic()
    processed = 0
    found = 0
    blocked = False
    failed = False

    try:
        for street, houses in by_street.items():
            if args.time_budget and time.monotonic() - started >= args.time_budget:
                print("час вичерпано — зупиняємось, прогрес збережено", flush=True)
                break
            if args.limit and processed >= args.limit:
                print(f"ліміт {args.limit} адрес за запуск — зупиняємось", flush=True)
                break
            try:
                dtek_streets = []
                queries = street_queries(street)
                first_items = []
                matched_at = 0
                for matched_at, q in enumerate(queries):
                    # Порівнюємо з оригінальною OSM-вулицею (token-set + тип),
                    # а query лише підбирає кандидатів (порядок слів тощо).
                    first_items = api.streets(q)
                    dtek_streets = pick_streets(first_items, street)
                    if dtek_streets:
                        break
            except BlockedError:
                blocked = True
                break
            if not dtek_streets:
                for house in houses:
                    done[(street, house)] = None
                    append_checkpoint(args.checkpoint, street, house, None, args.retry_notfound)
                    processed += 1
                continue
            alternative_streets = None
            for house in houses:
                if args.time_budget and time.monotonic() - started >= args.time_budget:
                    break
                if args.limit and processed >= args.limit:
                    break
                try:
                    group = resolve_house_group(api, dtek_streets, house)
                    if not group:
                        if alternative_streets is None:
                            exact = {item['id']: item for item in exact_street_matches(first_items, street)}
                            shortened = {item['id']: item for item in shortened_street_matches(first_items, street, unique_cores)}
                            for query in queries[matched_at + 1:]:
                                items = api.streets(query)
                                for item in exact_street_matches(items, street):
                                    exact[item['id']] = item
                                for item in shortened_street_matches(items, street, unique_cores):
                                    shortened[item['id']] = item
                            initial_ids = {item.get('id') for item in dtek_streets}
                            candidates = exact if exact else shortened
                            alternative_streets = [item for sid, item in candidates.items()
                                                   if sid not in initial_ids] if len(candidates) == 1 else []
                        group = resolve_house_group(api, alternative_streets, house)
                except BlockedError:
                    blocked = True
                    break
                done[(street, house)] = group
                append_checkpoint(args.checkpoint, street, house, group, args.retry_notfound)
                processed += 1
                if group:
                    found += 1
                if processed % 100 == 0:
                    print(
                        f"[{shard_i}/{shard_n}] {processed} адрес, знайдено {found}, "
                        f"запитів {api.requests}, {time.monotonic() - started:.0f}с",
                        flush=True,
                    )
                    write_output(args.out, addresses, done)
            if blocked:
                break
    except Exception as e:  # не губимо прогрес через несподівану помилку
        print(f"помилка: {e}", flush=True)
        failed = True

    payload = write_output(args.out, addresses, done)
    status = "BLOCKED" if blocked else "ERROR" if failed else "OK"
    print(
        f"готово ({status}): оброблено за запуск {processed}, знайдено {found}; "
        f"у шарді resolved={payload['resolved']} notFound={payload['notFound']} pending={payload['pending']}",
        flush=True,
    )
    if blocked or failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
