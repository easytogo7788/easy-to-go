#!/usr/bin/env python3
"""Fetch audited Wikimedia Commons location photos for one or more city IDs.

Usage: python3 scripts/fetch-city-images.py kyoto hokkaido aomori kumamoto nagoya sendai

Resolves each place via Japanese Wikipedia -> Wikidata (Commons Category P373 + English title)
so iconic landmarks match their exact Wikimedia Commons category and English CC BY 2.0/CC0 photos
instead of falling back to unrelated city photos.
Only CC0, public-domain, and non-SA CC-BY source files are accepted.
"""
from __future__ import annotations

import argparse
import concurrent.futures
import html
import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
COMMONS_API = "https://commons.wikimedia.org/w/api.php"
ENWIKI_API = "https://en.wikipedia.org/w/api.php"
KOWIKI_API = "https://ko.wikipedia.org/w/api.php"
JAWIKI_API = "https://ja.wikipedia.org/w/api.php"
WIKIDATA_API = "https://www.wikidata.org/w/api.php"
UA = "EasyToGoResearch/1.0 (https://easytogo-jp.pages.dev/; attributed location photos)"
FFMPEG = os.environ.get("FFMPEG") or shutil.which("ffmpeg") or "ffmpeg"

ALLOWED = {
    "CC0": "https://creativecommons.org/publicdomain/zero/1.0/",
    "Public domain": "https://creativecommons.org/publicdomain/mark/1.0/",
    "CC BY 2.0": "https://creativecommons.org/licenses/by/2.0/",
    "CC BY 2.5": "https://creativecommons.org/licenses/by/2.5/",
    "CC BY 3.0": "https://creativecommons.org/licenses/by/3.0/",
    "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/",
}

SAFE_QUERIES = {
    "fukuoka-01": "博多駅", "fukuoka-02": "博多駅", "fukuoka-03": "博多駅",
    "fukuoka-06": "住吉神社 福岡", "fukuoka-07": "竹下駅", "fukuoka-11": "キャナルシティ博多",
    "fukuoka-12": "那珂川 福岡", "fukuoka-13": "博多リバレイン", "fukuoka-14": "博多川 福岡",
    "fukuoka-16": "天神 福岡", "fukuoka-18": "天神 福岡", "fukuoka-19": "天神 福岡",
    "fukuoka-23": "福岡市美術館", "fukuoka-27": "福岡ドーム", "fukuoka-28": "福岡ドーム",
    "fukuoka-30": "太宰府天満宮", "fukuoka-31": "九州国立博物館", "fukuoka-36": "門司港",
    "fukuoka-37": "門司港駅", "fukuoka-38": "門司港", "fukuoka-39": "関門海峡",
    "fukuoka-44": "桜井二見ヶ浦", "fukuoka-45": "桜井二見ヶ浦", "fukuoka-46": "桜井二見ヶ浦",
    "fukuoka-47": "マリンワールド 海の中道", "fukuoka-48": "マリンワールド 海の中道",
    "fukuoka-49": "能古島", "fukuoka-50": "篠栗",
    "okinawa-02": "第一牧志公設市場", "okinawa-03": "国際通り", "okinawa-04": "壺屋 那覇",
    "okinawa-05": "那覇 浮島", "okinawa-09": "泊港 那覇", "okinawa-10": "沖縄県立博物館",
    "okinawa-11": "おもろまち", "okinawa-13": "瀬長島", "okinawa-14": "豊崎 沖縄",
    "okinawa-15": "豊崎 沖縄", "okinawa-16": "豊崎 沖縄", "okinawa-17": "糸満漁港",
    "okinawa-18": "おきなわワールド", "okinawa-19": "やんばる", "okinawa-20": "沖縄島",
    "okinawa-23": "浦添西海岸", "okinawa-24": "浦添市", "okinawa-25": "浦添公園",
    "okinawa-26": "北中城村", "okinawa-27": "美浜 沖縄", "okinawa-28": "北谷町",
    "okinawa-31": "読谷村", "okinawa-33": "東南植物楽園", "okinawa-35": "琉球村",
    "okinawa-36": "恩納駅", "okinawa-38": "ブセナ海中公園", "okinawa-39": "名護市",
    "okinawa-40": "名護市", "okinawa-41": "やんばる", "okinawa-42": "海洋博公園",
    "okinawa-46": "古宇利島", "okinawa-47": "古宇利島 ビーチ", "okinawa-49": "渡嘉敷 阿波連",
    "okinawa-50": "座間味島",
    # Curated safe/accurate English+Japanese overrides for v2.0 landmarks with ambiguous short names
    "kyoto-02": "Ninenzaka Kyoto",
    "kyoto-10": "Nishiki Market Kyoto",
    "kyoto-35": "Saiho-ji Kyoto",
    "kyoto-37": "Philosopher's Walk Kyoto",
    "hokkaido-04": "Susukino Sapporo",
    "hokkaido-28": "Motomachi Hakodate",
    "hokkaido-34": "Biei Hokkaido hills",
    "hokkaido-48": "Lake Akan Hokkaido",
    "aomori-02": "A-FACTORY 青森",
    "aomori-36": "Tsuta-numa Aomori",
    "kumamoto-01": "Kumamoto Castle Tenshukaku",
    "kumamoto-06": "Shimotori Kumamoto",
    "kumamoto-07": "Kumamoto Castle",
    "kumamoto-10": "Kumamoto Prefectural Office",
    "kumamoto-15": "Kumamoto tram",
    "kumamoto-16": "Kumamoto city view",
    "kumamoto-50": "Amanoyasukawara Takachiho",
    "nagoya-05": "Nagoya Station",
    "nagoya-08": "Toyota Commemorative Museum of Industry and Technology",
    "nagoya-20": "Sakae Nagoya",
    "nagoya-26": "Legoland Japan",
    "nagoya-31": "Ghibli Park",
    "sendai-04": "Jozenji-dori Sendai",
    "sendai-09": "Sendai cityscape",
    "sendai-13": "Sendai Station",
    "sendai-15": "Sendai Station",
    "sendai-38": "Kesennuma Bay",
    "sendai-42": "Funaoka Castle Park cherry",
    "sendai-44": "Zao Miyagi",
    "seoul-29": "Common Ground Seoul",
    "seoul-31": "Seoul Forest Park",
    "seoul-33": "Lotte World Tower Seoul",
    "seoul-36": "Bongeunsa Seoul",
}
RISKY = {k for k in SAFE_QUERIES if k.startswith(("fukuoka-", "okinawa-"))}

BAD_TITLE = re.compile(
    r"\.(svg|pdf|djvu|og[gv]|webm|tiff?)$|"
    r"\b(map|logo|icon|diagram|poster|ticket|lacma|ukiyo|woodblock|painting|print|"
    r"emblem|flag|coat_of_arms|seal|sketch|drawing|met_dp|brooklyn_museum|rijksmuseum|british_museum|"
    r"manhole|disaster|simulation|hospital|post office|police|overwatch|australia|"
    r"nasa|modis|satellite|corolla|tercel|bus stop|timetable|vending machine|toilet|restroom|"
    r"itasha|surfer|miami|paris|cornwall|aer_lingus|tec-force|hula|mouse|umbrella_locker|20230227_01|letter|scroll|manuscript|document|okite)\b|"
    r"地図|ロゴ|案内図|浮世絵|版画|マンホール|消防|病院|郵便局|警察|時刻表|看板|自販機",
    re.I,
)

CITY_SCENIC_FALLBACKS = {
    "kyoto": ["Kiyomizu-dera", "Fushimi Inari", "Arashiyama Kyoto", "Kinkaku-ji", "Gion Kyoto", "Kyoto temple"],
    "hokkaido": ["Sapporo Odori", "Otaru Canal", "Hakodate Hokkaido", "Biei Hokkaido", "Furano Hokkaido", "Noboribetsu"],
    "aomori": ["Hirosaki Castle", "Oirase Gorge", "Lake Towada", "Aomori Nebuta", "Hakkoda Aomori", "Hachinohe"],
    "kumamoto": ["Kumamoto Castle", "Mount Aso", "Kurokawa Onsen", "Suizenji Kumamoto", "Amakusa Kumamoto", "Takachiho Gorge"],
    "nagoya": ["Nagoya Castle", "Atsuta Shrine", "Osu Kannon", "Inuyama Castle", "Shirakawa-go", "Takayama Gifu"],
    "sendai": ["Matsushima Miyagi", "Sendai Castle", "Zuihoden", "Yamadera Yamagata", "Ginzan Onsen", "Zao Miyagi"],
    "seoul": ["Gyeongbokgung", "Bukchon Hanok", "N Seoul Tower", "Myeongdong Seoul", "Cheonggyecheon", "Suwon Hwaseong"],
    "busan": ["Haeundae Beach Busan", "Gwangan Bridge Busan", "Gamcheon Culture Village", "Haedong Yonggungsa", "Busan Tower", "Jagalchi Market Busan"],
    "jeju": ["Seongsan Ilchulbong", "Hallasan Jeju", "Jeongbang Waterfall", "Jusangjeollidae Jeju", "Udo Island Jeju", "Hamdeok Beach Jeju"],
    "bangkok": ["Wat Arun Bangkok", "Grand Palace Bangkok", "Wat Pho Bangkok", "Chao Phraya River Bangkok", "Siam Bangkok", "Yaowarat Chinatown Bangkok"],
}

CITY_ENGLISH = {
    "kyoto": "Kyoto",
    "hokkaido": "Hokkaido",
    "aomori": "Aomori",
    "kumamoto": "Kumamoto",
    "nagoya": "Nagoya",
    "sendai": "Sendai",
    "seoul": "Seoul",
    "busan": "Busan",
    "jeju": "Jeju",
    "bangkok": "Bangkok",
}

QUERY_CACHE = {}
WIKI_CACHE = {}
CACHE_LOCK = threading.Lock()


def get_json(api_url, params):
    url = api_url + "?" + urllib.parse.urlencode(params)
    for attempt in range(6):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=45) as response:
                return json.load(response)
        except Exception as exc:
            if attempt == 5:
                return {}
            time.sleep(1.8 * (attempt + 1))
    return {}


def plain(value):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]*>", "", html.unescape(value or ""))).strip()


def normalized_license(meta):
    short = plain(meta.get("LicenseShortName", {}).get("value", ""))
    short = short.replace("CC BY 4.0 International", "CC BY 4.0")
    if short in ALLOWED:
        return short, ALLOWED[short]
    url = html.unescape(meta.get("LicenseUrl", {}).get("value", "")).strip()
    if "publicdomain" in url and "zero" in url:
        return "CC0", ALLOWED["CC0"]
    if "publicdomain" in url:
        return "Public domain", ALLOWED["Public domain"]
    return None


def resolve_wiki_hints(query, cid=""):
    """Return (commons_category, en_title) from Wikipedia + Wikidata (supports ja/ko/en)."""
    cache_key = (cid, query)
    with CACHE_LOCK:
        if cache_key in WIKI_CACHE:
            return WIKI_CACHE[cache_key]
    cat, en_title = None, None
    has_hangul = bool(re.search(r"[\uAC00-\uD7A3]", query))
    en_part = re.sub(r"[\uAC00-\uD7A3]+", "", query).strip()
    ko_part = " ".join(re.findall(r"[\uAC00-\uD7A30-9]+", query)).strip()
    probes = []
    if has_hangul or cid in ("seoul", "busan", "jeju"):
        city_en = CITY_ENGLISH.get(cid, "Korea")
        if en_part and len(en_part) >= 3:
            probes.append((ENWIKI_API, f"{en_part} {city_en}".strip(), True))
            probes.append((ENWIKI_API, en_part, True))
        if ko_part:
            probes.append((KOWIKI_API, ko_part, False))
    elif cid in ("bangkok", "chiangmai"):
        en_only = re.sub(r"[\u0E00-\u0E7F]+", "", query).strip()
        if en_only:
            probes.append((ENWIKI_API, en_only, True))
            probes.append((ENWIKI_API, f"{en_only} Bangkok", True))
    else:
        probes.append((JAWIKI_API, query, False))
    try:
        for api_url, sr_q, is_en in probes:
            sr = get_json(api_url, {
                "action": "query", "format": "json", "list": "search",
                "srsearch": sr_q, "srlimit": 1,
            })
            hits = sr.get("query", {}).get("search") or []
            if not hits:
                continue
            title = hits[0]["title"]
            if is_en:
                en_title = title
                props = {"action": "query", "format": "json", "titles": title, "prop": "pageprops", "redirects": 1}
            else:
                props = {"action": "query", "format": "json", "titles": title, "prop": "pageprops|langlinks", "lllang": "en", "redirects": 1}
            info = get_json(api_url, props)
            for page in (info.get("query", {}).get("pages") or {}).values():
                if not is_en:
                    lls = page.get("langlinks") or []
                    if lls:
                        en_title = lls[0].get("*")
                qid = (page.get("pageprops") or {}).get("wikibase_item")
                if qid:
                    wd = get_json(WIKIDATA_API, {
                        "action": "wbgetentities", "format": "json",
                        "ids": qid, "props": "claims",
                    })
                    claims = ((wd.get("entities") or {}).get(qid) or {}).get("claims") or {}
                    p373 = claims.get("P373") or []
                    if p373:
                        cat = (((p373[0].get("mainsnak") or {}).get("datavalue") or {}).get("value"))
            if cat or en_title:
                break
    except Exception:
        pass
    with CACHE_LOCK:
        WIKI_CACHE[cache_key] = (cat, en_title)
    return cat, en_title


def commons_search(gsrsearch, offset=0):
    key = ("s", gsrsearch, offset)
    with CACHE_LOCK:
        if key in QUERY_CACHE:
            return list(QUERY_CACHE[key])
    params = {
        "action": "query", "format": "json", "generator": "search",
        "gsrsearch": gsrsearch, "gsrnamespace": 6, "gsrlimit": 50,
        "prop": "imageinfo", "iiprop": "url|size|extmetadata", "iiurlwidth": 1280,
    }
    if offset:
        params["gsroffset"] = offset
    data = get_json(COMMONS_API, params)
    rows = filter_pages(data)
    with CACHE_LOCK:
        QUERY_CACHE[key] = rows
    return list(rows)


def commons_category_members(category_name):
    key = ("cat", category_name)
    with CACHE_LOCK:
        if key in QUERY_CACHE:
            return list(QUERY_CACHE[key])
    data = get_json(COMMONS_API, {
        "action": "query", "format": "json", "generator": "categorymembers",
        "gcmtitle": f"Category:{category_name}", "gcmtype": "file", "gcmlimit": 50,
        "prop": "imageinfo", "iiprop": "url|size|extmetadata", "iiurlwidth": 1280,
    })
    rows = filter_pages(data)
    with CACHE_LOCK:
        QUERY_CACHE[key] = rows
    return list(rows)


def filter_pages(data):
    rows = []
    for page in (data.get("query", {}).get("pages") or {}).values():
        info = (page.get("imageinfo") or [{}])[0]
        license_data = normalized_license(info.get("extmetadata", {}))
        title, thumb, original = page.get("title", ""), info.get("thumburl", ""), info.get("url", "")
        w, h = int(info.get("width", 0)), int(info.get("height", 0))
        if (not license_data or not thumb or not original or BAD_TITLE.search(title)
                or w < 640 or h < 360 or w < h * 0.8):
            continue
        rows.append((page, info, license_data))
    return rows


def pick_unique(rows, tokens, used_originals, lock):
    if not rows:
        return None
    def score(r):
        t = r[0]["title"].lower()
        w, h = int(r[1].get("width", 0)), int(r[1].get("height", 0))
        landscape_bonus = 2 if w >= h else 0
        tok_score = sum(x in t for x in tokens)
        return (tok_score * 3 + landscape_bonus, w * h)
    rows.sort(key=score, reverse=True)
    with lock:
        for row in rows:
            if row[1]["url"] not in used_originals:
                used_originals.add(row[1]["url"])
                return row
    return None


def choose(place, query, used_originals, lock):
    cid = place.get("city_id", "")
    city_en = CITY_ENGLISH.get(cid, "")
    base_tokens = [x.lower() for x in re.split(r"[ ・\s（()）]+", query) if len(x) > 1]

    # 1. Resolve exact Commons Category + English title via Wikipedia -> Wikidata
    cat, en_title = resolve_wiki_hints(query, cid)
    if cat:
        cat_tokens = [x.lower() for x in re.split(r"[\s_\-]+", cat) if len(x) > 2]
        picked = pick_unique(commons_category_members(cat), cat_tokens + base_tokens, used_originals, lock)
        if picked:
            return picked, f"Category:{cat}"
        # Also search incategory in case category has >50 files
        picked = pick_unique(commons_search(f'filetype:bitmap incategory:"{cat}"'), cat_tokens, used_originals, lock)
        if picked:
            return picked, f"Category:{cat}"

    # 2. English title search on Commons (rich in Flickr CC BY 2.0 photos!)
    search_queue = []
    if en_title:
        clean_en = re.sub(r"\s*\(.*?\)", "", en_title).strip()
        if clean_en:
            search_queue.append(f'filetype:bitmap "{clean_en}"')
            search_queue.append(f"filetype:bitmap {clean_en} {city_en}".strip())
    search_queue.append(f'filetype:bitmap "{query}"')
    en_only = re.sub(r"[\uAC00-\uD7A3]+", "", query).strip()
    if en_only and len(en_only) >= 3 and en_only != query:
        search_queue.append(f"filetype:bitmap {en_only}")
        if city_en and city_en.lower() not in en_only.lower():
            search_queue.append(f"filetype:bitmap {en_only} {city_en}")
    search_queue.append(f"filetype:bitmap {query} {place.get('city', '')}".strip())
    first_part = re.split(r"[ ・\s（(]+", place.get("map_query", ""))[0].strip()
    if len(first_part) >= 2 and first_part != query:
        search_queue.append(f"filetype:bitmap {first_part} {place.get('city', '')}".strip())

    for q in search_queue:
        toks = [x.lower() for x in re.split(r'[\s"・]+', q) if len(x) > 2 and x != "filetype:bitmap"]
        for offset in (0, 50):
            picked = pick_unique(commons_search(q, offset), toks, used_originals, lock)
            if picked:
                return picked, q

    # 3. Scenic city fallback (never generic Chuo-ku / hospital / office!)
    for fallback in list(CITY_SCENIC_FALLBACKS.get(cid, [])) + ([city_en] if city_en else []):
        toks = [x.lower() for x in fallback.split() if len(x) > 2]
        for offset in (0, 50, 100, 150):
            picked = pick_unique(commons_search(f"filetype:bitmap {fallback}", offset), toks, used_originals, lock)
            if picked:
                return picked, f"fallback:{fallback}"

    raise RuntimeError(f"{place['id']}: no unique safe Commons candidate for {query!r}")


def fetch(url, target):
    for attempt in range(5):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=90) as response:
                target.write_bytes(response.read())
                return
        except Exception:
            if attempt == 4:
                raise
            time.sleep(1.5 * (attempt + 1))


def encode(source, target):
    with tempfile.TemporaryDirectory() as tmp:
        candidate = Path(tmp) / "candidate.webp"
        for quality in (80, 74, 68, 62, 56):
            subprocess.run(
                [FFMPEG, "-y", "-i", str(source),
                 "-vf", "scale=640:360:force_original_aspect_ratio=increase,crop=640:360",
                 "-frames:v", "1", "-c:v", "libwebp", "-compression_level", "6", "-q:v", str(quality),
                 str(candidate)],
                check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            size = candidate.stat().st_size
            if size <= 120000 or quality == 56:
                if size > 160000:
                    raise RuntimeError(f"encoded image exceeds 160KB: {size}")
                target.write_bytes(candidate.read_bytes())
                return size


def existing_sources(city_ids):
    used = set()
    for path in (ROOT / "data").glob("*-image-ledger.json"):
        city = path.name.removesuffix("-image-ledger.json")
        if city in city_ids:
            continue
        for entry in json.loads(path.read_text(encoding="utf-8")).get("entries", {}).values():
            if entry.get("original_url"):
                used.add(entry["original_url"])
    return used


def prepare(place, used, lock):
    query = SAFE_QUERIES.get(place["id"], place["map_query"])
    (page, info, (license_name, license_url)), matched_via = choose(place, query, used, lock)
    meta = info["extmetadata"]
    title = page["title"].removeprefix("File:")
    return {
        "place": place, "info": info, "title": title, "license": license_name,
        "license_url": license_url, "matched_via": matched_via,
        "credit": plain(meta.get("Artist", {}).get("value")) or plain(meta.get("Credit", {}).get("value")) or "Wikimedia Commons contributor",
        "source_url": "https://commons.wikimedia.org/wiki/" + urllib.parse.quote(page["title"].replace(" ", "_")),
        "substitution": query, "original_url": info["url"], "thumb_url": info["thumburl"],
    }


def image_entry(item, size):
    place, pid = item["place"], item["place"]["id"]
    is_fallback = item["matched_via"].startswith("fallback:")
    risk = (
        "採館舍外觀、入口廣場、相鄰公共街景或自然景觀；避免角色、展品、商標特寫與可辨識人像。"
        if (pid in RISKY or is_fallback)
        else "以地點建築、街景或景觀為主；路人不作畫面主體。"
    )
    subject = f"{place['name_zh_hant']}：{item['title']}"
    if is_fallback:
        subject = f"{place['name_zh_hant']}（區域景觀參考）：{item['title']}"
    return {
        "source_url": item["source_url"], "original_url": item["original_url"],
        "credit": item["credit"], "license": item["license"], "license_url": item["license_url"],
        "original_width": item["info"]["width"], "original_height": item["info"]["height"],
        "subject": subject, "risk": risk, "kind": "real",
        "url": f"assets/locations/{pid}.webp", "bytes": size, "width": 640, "height": 360,
        "downloaded_at": time.strftime("%Y-%m-%d"), "crop": "cover", "focus": [0.5, 0.5],
        "license_note": "照片已裁切／縮放為 640 × 360，並轉為 WebP。",
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("cities", nargs="+")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--ids", default="", help="Comma-separated subset of place IDs to re-fetch")
    args = parser.parse_args()
    only_ids = {x.strip() for x in args.ids.split(",") if x.strip()}
    known = {x["id"] for x in json.loads((ROOT / "dist" / "cities.json").read_text(encoding="utf-8"))["cities"]}
    unknown = set(args.cities) - known
    if unknown:
        parser.error(f"unknown city ID(s): {', '.join(sorted(unknown))}")
    used = existing_sources(set(args.cities) if not only_ids else set())
    if only_ids:
        # Exclude the IDs we are about to replace so they can pick fresh photos without colliding with untouched places
        for city in args.cities:
            lp = ROOT / "data" / f"{city}-image-ledger.json"
            if lp.is_file():
                for pid, e in json.loads(lp.read_text(encoding="utf-8")).get("entries", {}).items():
                    if pid in only_ids and e.get("original_url"):
                        used.discard(e["original_url"])
    lock = threading.Lock()
    assets = ROOT / "dist" / "assets" / "locations"
    assets.mkdir(parents=True, exist_ok=True)
    total_built = 0

    for city in args.cities:
        catalog = json.loads((ROOT / "dist" / f"{city}-places.json").read_text(encoding="utf-8"))
        if not catalog or any(p.get("city_id") != city or not p.get("map_query") for p in catalog):
            raise RuntimeError(f"{city}: places require matching city_id and map_query")
        targets = [p for p in catalog if not only_ids or p["id"] in only_ids]
        if not targets:
            continue
        print(f"[{city}] Resolving exact Wikidata/Commons categories for {len(targets)} places...", flush=True)
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            prepared = list(pool.map(lambda p: prepare(p, used, lock), targets))
        exact_n = sum(1 for x in prepared if not x["matched_via"].startswith("fallback:"))
        print(f"[{city}] Matched {len(prepared)}/{len(targets)} (exact landmark={exact_n}, scenic fallback={len(prepared)-exact_n})", flush=True)
        if args.dry_run:
            for item in prepared[:10]:
                print(" ", item["place"]["id"], item["matched_via"], "->", item["title"])
            continue
        def download_encode(item):
            pid = item["place"]["id"]
            with tempfile.TemporaryDirectory() as tmp:
                source = Path(tmp) / "source"
                fetch(item["thumb_url"], source)
                return item, encode(source, assets / f"{pid}.webp")
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            finished = list(pool.map(download_encode, prepared))
        ledger_path = ROOT / "data" / f"{city}-image-ledger.json"
        entries = json.loads(ledger_path.read_text(encoding="utf-8")).get("entries", {}) if (only_ids and ledger_path.is_file()) else {}
        for item, size in finished:
            entry = image_entry(item, size)
            place = item["place"]
            place["image"] = entry
            entries[place["id"]] = entry
        ledger_path.write_text(
            json.dumps({"entries": entries}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        (ROOT / "dist" / f"{city}-places.json").write_text(
            json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        total_built += len(finished)
        print(f"[{city}] DONE {len(finished)}/{len(targets)} audited WebPs saved.", flush=True)
    if not args.dry_run:
        print(f"Built {total_built} audited real-location WebP assets for {', '.join(args.cities)}.", flush=True)


if __name__ == "__main__":
    main()
