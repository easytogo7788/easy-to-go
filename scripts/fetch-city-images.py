#!/usr/bin/env python3
"""Fetch audited Wikimedia Commons location photos for one or more city IDs.

Usage: python3 scripts/fetch-city-images.py fukuoka okinawa

The city IDs are resolved through dist/cities.json, so a future city only needs
a places file (with map_query) and, when necessary, an entry in SAFE_QUERIES.
Only CC0, public-domain, and non-SA CC-BY source files are accepted.
"""
from __future__ import annotations

import argparse
import concurrent.futures
import html
import json
import os
import re
import subprocess
import tempfile
import threading
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
API = "https://commons.wikimedia.org/w/api.php"
UA = "EasyToGoResearch/1.0 (https://easytogo-jp.pages.dev/; attributed location photos)"
import shutil
FFMPEG = os.environ.get("FFMPEG") or shutil.which("ffmpeg") or "ffmpeg"
ALLOWED = {
    "CC0": "https://creativecommons.org/publicdomain/zero/1.0/",
    "Public domain": "https://creativecommons.org/publicdomain/mark/1.0/",
    "CC BY 2.0": "https://creativecommons.org/licenses/by/2.0/",
    "CC BY 2.5": "https://creativecommons.org/licenses/by/2.5/",
    "CC BY 3.0": "https://creativecommons.org/licenses/by/3.0/",
    "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/",
}

# These deliberately use a safe public exterior, entrance, or adjacent district
# instead of character art, branded attractions, or exhibition interiors.
SAFE_QUERIES = {
    "fukuoka-01": "博多駅", "fukuoka-02": "博多駅", "fukuoka-03": "博多駅",
    "fukuoka-06": "住吉神社 福岡", "fukuoka-07": "竹下駅", "fukuoka-11": "キャナルシティ博多",
    "fukuoka-12": "那珂川 福岡", "fukuoka-13": "博多リバレイン", "fukuoka-14": "博多川 福岡",
    "fukuoka-16": "天神 福岡", "fukuoka-18": "天神 福岡", "fukuoka-19": "天神 福岡",
    "fukuoka-23": "福岡市美術館", "fukuoka-27": "福岡ドーム", "fukuoka-28": "福岡ドーム",
    "fukuoka-30": "太宰府天満宮", "fukuoka-31": "九州国立博物館", "fukuoka-36": "門司港",
    "fukuoka-37": "門司港駅", "fukuoka-38": "門司港", "fukuoka-39": "関門海峡",
    "fukuoka-44": "桜井二見ヶ浦", "fukuoka-45": "桜井二見ヶ浦", "fukuoka-46": "桜井二見ヶ浦", "fukuoka-47": "マリンワールド 海の中道",
    "fukuoka-48": "マリンワールド 海の中道", "fukuoka-49": "能古島", "fukuoka-50": "篠栗",
    "okinawa-02": "第一牧志公設市場", "okinawa-03": "国際通り", "okinawa-04": "壺屋 那覇", "okinawa-05": "那覇 浮島", "okinawa-09": "泊港 那覇",
    "okinawa-10": "沖縄県立博物館", "okinawa-11": "おもろまち", "okinawa-13": "瀬長島",
    "okinawa-14": "豊崎 沖縄", "okinawa-15": "豊崎 沖縄", "okinawa-16": "豊崎 沖縄",
    "okinawa-17": "糸満漁港", "okinawa-18": "おきなわワールド", "okinawa-19": "やんばる", "okinawa-20": "沖縄島",
    "okinawa-23": "浦添西海岸", "okinawa-24": "浦添市", "okinawa-25": "浦添公園",
    "okinawa-26": "北中城村", "okinawa-27": "美浜 沖縄", "okinawa-28": "北谷町",
    "okinawa-31": "読谷村", "okinawa-33": "東南植物楽園", "okinawa-35": "琉球村",
    "okinawa-36": "恩納駅", "okinawa-38": "ブセナ海中公園", "okinawa-39": "名護市",
    "okinawa-40": "名護市", "okinawa-41": "やんばる", "okinawa-42": "海洋博公園",
    "okinawa-46": "古宇利島", "okinawa-47": "古宇利島 ビーチ", "okinawa-49": "渡嘉敷 阿波連", "okinawa-50": "座間味島",
}
RISKY = set(SAFE_QUERIES)
BAD_TITLE = re.compile(r"\.(svg|pdf|djvu|og[gv]|webm)$|\b(map|logo|icon|diagram|poster|ticket)\b|地図|ロゴ|案内図", re.I)
PREFERRED_TITLES = {
    "fukuoka-13": "20260422 161624 Hakata Riverain Post Office in Shimo-gofukumachi Hakata-ku Fukuoka.png",
    "fukuoka-24": "1st Moat of Fukuoka Castle The Nelumbo nucifera Jōnai Chūō-ku Fukuoka 20250717.jpg",
    "fukuoka-34": "Early winter of Yanagawa Ohana waterside Scenes.JPG",
    "fukuoka-47": "Saitozaki, Higashi Ward, Fukuoka, Fukuoka Prefecture 811-0321, Japan - panoramio (2).jpg",
    "fukuoka-48": "Saitozaki, Higashi Ward, Fukuoka, Fukuoka Prefecture 811-0321, Japan - panoramio (1).jpg",
    "fukuoka-49": "Nokonoshima Island.JPG", "fukuoka-50": "Sasaguri Town Office.JPG",
    "okinawa-04": "Naha Tsuboya01n3200.jpg", "okinawa-05": "Naminoue-gū keidaisha.jpeg",
    "okinawa-09": "Naha Tomari Port01s5s4272.jpg", "okinawa-19": "Coast near Yamabare (山原) 10.jpg",
    "okinawa-23": "SAN-A URASOE WEST COAST PARCO CITY.jpg",
    "okinawa-26": "NakamuraHouse.jpg", "okinawa-27": "Mihama Town Resort American Village 1.JPG",
    "okinawa-31": "Yomitan from bus 120.jpg", "okinawa-36": "恩納の駅.jpg",
    "okinawa-39": "名護市役所 20160122 - panoramio.jpg", "okinawa-40": "Nago Banyan tree.jpg",
    "okinawa-47": "Kouri-Beach.jpg", "okinawa-49": "Aharen port.JPG",
}

def get_json(params):
    url = API + "?" + urllib.parse.urlencode(params)
    for attempt in range(5):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=45) as response:
                return json.load(response)
        except Exception as exc:
            if attempt == 4:
                raise RuntimeError(f"Commons API failed for {params.get('gsrsearch')!r}") from exc
            time.sleep(1.5 * (attempt + 1))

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

def candidates(query):
    data = get_json({"action": "query", "format": "json", "generator": "search", "gsrsearch": query,
        "gsrnamespace": 6, "gsrlimit": 50, "prop": "imageinfo", "iiprop": "url|size|extmetadata", "iiurlwidth": 1280})
    rows = []
    for page in data.get("query", {}).get("pages", {}).values():
        info = (page.get("imageinfo") or [{}])[0]
        license_data = normalized_license(info.get("extmetadata", {}))
        title, thumb, original = page.get("title", ""), info.get("thumburl", ""), info.get("url", "")
        if (not license_data or not thumb or not original or BAD_TITLE.search(title)
                or int(info.get("width", 0)) < 640 or int(info.get("height", 0)) < 360):
            continue
        rows.append((page, info, license_data))
    return rows

def choose(place, query, used_originals, lock):
    rows = candidates(query)
    if not rows and query != place["map_query"]:
        rows = candidates(place["map_query"])
    if not rows:
        raise RuntimeError(f"{place['id']}: no safe Commons candidate for {query!r}")
    preferred = PREFERRED_TITLES.get(place["id"])
    if preferred:
        for row in rows:
            if row[0]["title"] == "File:" + preferred:
                with lock:
                    if row[1]["url"] not in used_originals:
                        used_originals.add(row[1]["url"])
                        return row
                raise RuntimeError(f"{place['id']}: preferred Commons source duplicates an existing source")
    tokens = [x.lower() for x in re.split(r"[ ・\s]+", query) if len(x) > 2]
    rows.sort(key=lambda r: sum(x in r[0]["title"].lower() for x in tokens), reverse=True)
    with lock:
        for row in rows:
            if row[1]["url"] not in used_originals:
                used_originals.add(row[1]["url"])
                return row
    raise RuntimeError(f"{place['id']}: all Commons candidates duplicate an existing source")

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
            subprocess.run([FFMPEG, "-y", "-i", str(source), "-vf", "scale=640:360:force_original_aspect_ratio=increase,crop=640:360", "-frames:v", "1", "-c:v", "libwebp", "-compression_level", "6", "-q:v", str(quality), str(candidate)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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
    page, info, (license_name, license_url) = choose(place, query, used, lock)
    meta = info["extmetadata"]
    title = page["title"].removeprefix("File:")
    return {"place": place, "info": info, "title": title, "license": license_name, "license_url": license_url,
        "credit": plain(meta.get("Artist", {}).get("value")) or plain(meta.get("Credit", {}).get("value")) or "Wikimedia Commons contributor",
        "source_url": "https://commons.wikimedia.org/wiki/" + urllib.parse.quote(page["title"].replace(" ", "_")), "substitution": query,
        "original_url": info["url"], "thumb_url": info["thumburl"]}

def image_entry(item, size):
    place, pid = item["place"], item["place"]["id"]
    risk = ("採館舍外觀、入口廣場、相鄰公共街景或自然景觀；避免角色、展品、商標特寫與可辨識人像。"
            if pid in RISKY else "以地點建築、街景或景觀為主；路人不作畫面主體。")
    subject = f"{place['name_zh_hant']}：{item['title']}"
    if pid in RISKY:
        subject = f"{place['name_zh_hant']}（安全替代：{item['substitution']}周邊的公共外觀／街景／景觀）：{item['title']}"
    return {"source_url": item["source_url"], "original_url": item["original_url"], "credit": item["credit"],
        "license": item["license"], "license_url": item["license_url"], "original_width": item["info"]["width"],
        "original_height": item["info"]["height"], "subject": subject, "risk": risk,
        "kind": "real", "url": f"assets/locations/{pid}.webp", "bytes": size, "width": 640, "height": 360,
        "downloaded_at": "2026-12-14", "crop": "cover", "focus": [0.5, 0.5],
        "license_note": "照片已裁切／縮放為 640 × 360，並轉為 WebP。"}

def main():
    parser = argparse.ArgumentParser(); parser.add_argument("cities", nargs="+"); parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    known = {x["id"] for x in json.loads((ROOT / "dist" / "cities.json").read_text(encoding="utf-8"))["cities"]}
    unknown = set(args.cities) - known
    if unknown: parser.error(f"unknown city ID(s): {', '.join(sorted(unknown))}")
    places = []
    for city in args.cities:
        catalog = json.loads((ROOT / "dist" / f"{city}-places.json").read_text(encoding="utf-8"))
        if not catalog or any(p.get("city_id") != city or not p.get("map_query") for p in catalog):
            raise RuntimeError(f"{city}: places require matching city_id and map_query")
        places.extend(catalog)
    used, lock = existing_sources(set(args.cities)), threading.Lock()
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        prepared = list(pool.map(lambda p: prepare(p, used, lock), places))
    if args.dry_run:
        for item in prepared: print(item["place"]["id"], item["title"], item["license"])
        return
    assets = ROOT / "dist" / "assets" / "locations"; assets.mkdir(parents=True, exist_ok=True)
    def download_encode(item):
        pid = item["place"]["id"]
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "source"; fetch(item["thumb_url"], source)
            return item, encode(source, assets / f"{pid}.webp")
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        finished = list(pool.map(download_encode, prepared))
    by_city = {city: {} for city in args.cities}
    for item, size in finished:
        entry = image_entry(item, size); place = item["place"]; place["image"] = entry
        by_city[place["city_id"]][place["id"]] = entry
    for city in args.cities:
        catalog = [p for p in places if p["city_id"] == city]
        (ROOT / "data" / f"{city}-image-ledger.json").write_text(json.dumps({"entries": by_city[city]}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        (ROOT / "dist" / f"{city}-places.json").write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Built {len(finished)} audited real-location WebP assets for {', '.join(args.cities)}.")

if __name__ == "__main__": main()
