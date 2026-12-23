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


def norm_street(s: str) -> str:
    out = s.lower().replace("’", "").replace("'", "").replace("`", "")
    out = out.replace(".", " ").replace("№", " ").replace(",", " ")
    while True:
        nxt = _STREET_RE.sub(r"\1 ", out)
        if nxt == out:
            break
        out = nxt
    return re.sub(r"\s+", " ", out).strip()


def norm_house(s: str) -> str:
    out = s.lower().replace("’", "").replace("'", "").replace("`", "")
    # DTEK пише «13А», OSM — «13-А»; дефіси/пробіли/крапки не мають ваги.
    return re.sub(r"[\s\-–—.,]+", "", out)


def street_queries(street: str):
    """Варіанти query для /streets: OSM «105-та Садова» ↔ DTEK «Садова 105»."""
    out = []
    base = norm_street(street) or street.strip()
    if base:
        out.append(base)
    m = re.match(r"^(\d+)-(?:ша|та|тя|й|ий)\s+(.+)$", street.strip(), re.I)
    if m:
        rest = norm_street(m.group(2))
        if rest:
            cand = f"{rest} {m.group(1)}"
            if cand not in out:
                out.append(cand)
    return out


def house_queries(h: str):
    """Варіанти query для /houses: DTEK часто не приймає «13-А» чи «12 оф313»."""
    raw = h.strip()
    compact = re.sub(r"[\s\-–—.,]+", "", raw.lower())
    out = []
    for x in (raw, compact):
        x = x.strip()
        if x and x not in out:
            out.append(x)
    m = re.match(r"^(\d+[а-яіїєґa-z]?)", compact)
    if m and m.group(1) not in out:
        out.append(m.group(1))
    m2 = re.match(r"^(\d+)", compact)
    if m2 and m2.group(1) not in out:
        out.append(m2.group(1))
    return out


def pick_street(items, osm_street: str):
    target = norm_street(osm_street)
    if not target:
        return None
    best = None
    for it in items:
        n = norm_street(str(it.get("value", "")))
        score = 0
        if n == target:
            score = 100
        elif n.startswith(target) or target.startswith(n):
            score = 70
        elif target in n or n in target:
            score = 50
        if score and (best is None or score > best[2]):
            best = (it, n, score)
    return best[0] if best else None


def pick_house(items, osm_house: str):
    target = norm_house(osm_house)
    best = None
    for it in items:
        n = norm_house(str(it.get("value", "")))
        score = 0
        if n == target:
            score = 100
        else:
            stripped = re.sub(r"[ввод\s].*$", "", n)
            if stripped == target or stripped.replace("/", "") == target.replace("/", ""):
                score = 60
        if score == 0:
            if n.startswith(target) and not (
                len(n) > len(target) and n[len(target)].isdigit()
            ):
                score = 40
            elif target.startswith(n) and not (
                len(target) > len(n) and target[len(n)].isdigit()
            ):
                score = 40
        if score and (best is None or score > best[2]):
            best = (it, n, score)
    return best[0] if best else None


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

    try:
        for street, houses in by_street.items():
            if args.time_budget and time.monotonic() - started >= args.time_budget:
                print("час вичерпано — зупиняємось, прогрес збережено", flush=True)
                break
            if args.limit and processed >= args.limit:
                print(f"ліміт {args.limit} адрес за запуск — зупиняємось", flush=True)
                break
            try:
                dtek_street = None
                for q in street_queries(street):
                    # Порівнюємо з конкретним query: для перестановки
                    # «105-та Садова» → «Садова 105» назва DTEK збігається
                    # саме з «садова 105…», а не з оригінальним рядком OSM.
                    dtek_street = pick_street(api.streets(q), q)
                    if dtek_street:
                        break
            except BlockedError:
                blocked = True
                break
            if not dtek_street:
                for house in houses:
                    done[(street, house)] = None
                    append_checkpoint(args.checkpoint, street, house, None, args.retry_notfound)
                    processed += 1
                continue
            sid = int(dtek_street["id"])
            for house in houses:
                if args.time_budget and time.monotonic() - started >= args.time_budget:
                    break
                if args.limit and processed >= args.limit:
                    break
                try:
                    dtek_house = None
                    seen_ids = set()
                    for q in house_queries(house):
                        items = api.houses(sid, q)
                        fresh = [x for x in items if x.get("id") not in seen_ids]
                        seen_ids.update(x.get("id") for x in items)
                        dtek_house = pick_house(fresh, house)
                        if dtek_house:
                            break
                    group = None
                    if dtek_house:
                        group = api.group(sid, int(dtek_house["id"]))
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

    payload = write_output(args.out, addresses, done)
    status = "BLOCKED" if blocked else "OK"
    print(
        f"готово ({status}): оброблено за запуск {processed}, знайдено {found}; "
        f"у шарді resolved={payload['resolved']} notFound={payload['notFound']} pending={payload['pending']}",
        flush=True,
    )


if __name__ == "__main__":
    main()
