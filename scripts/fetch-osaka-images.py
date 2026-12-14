#!/usr/bin/env python3
"""Fetch audited Osaka location images from Wikimedia Commons and build the ledger.

The script deliberately uses the Commons API rather than scraping pages.  It only
accepts CC0, public-domain, and non-SA CC-BY metadata and writes both the catalog
image object and the companion ledger.  Run with --dry-run to inspect selections
without downloading; rerunning is safe and replaces only osaka-*.webp assets.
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
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PLACES_PATH = ROOT / "dist" / "osaka-places.json"
LEDGER_PATH = ROOT / "data" / "osaka-image-ledger.json"
ASSET_DIR = ROOT / "dist" / "assets" / "locations"
import shutil
FFMPEG = os.environ.get("FFMPEG") or shutil.which("ffmpeg") or "ffmpeg"
API = "https://commons.wikimedia.org/w/api.php"
UA = "EasyToGoResearch/1.0 (https://github.com/easy-to-go; attributed location photos)"
ALLOWED = {
    "CC0": "https://creativecommons.org/publicdomain/zero/1.0/",
    "Public domain": "https://creativecommons.org/publicdomain/mark/1.0/",
    "CC BY 2.0": "https://creativecommons.org/licenses/by/2.0/",
    "CC BY 2.5": "https://creativecommons.org/licenses/by/2.5/",
    "CC BY 3.0": "https://creativecommons.org/licenses/by/3.0/",
    "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/",
}
# A query can be either a precise venue, or (only for a risky venue) its safe
# exterior/district substitute.  These strings are also human-auditable policy.
QUERIES = {
 "osaka-01":"梅田スカイビル", "osaka-02":"HEP FIVE 観覧車", "osaka-03":"大阪駅 時空の広場",
 "osaka-04":"グランフロント大阪", "osaka-05":"グラングリーン大阪", "osaka-06":"阪急うめだ本店 外観",
 "osaka-07":"大阪駅 ルクア", "osaka-08":"Osaka Station City", "osaka-09":"中崎町 大阪",
 "osaka-10":"露天神社 大阪", "osaka-11":"道頓堀 戎橋", "osaka-12":"心斎橋筋商店街",
 "osaka-13":"Kuromon Market Osaka", "osaka-14":"法善寺横丁", "osaka-15":"難波八阪神社",
 "osaka-16":"なんばパークス", "osaka-17":"日本橋 でんでんタウン 大阪", "osaka-18":"America Mura Osaka",
 "osaka-19":"大丸心斎橋店 外観", "osaka-20":"なんばグランド花月 外観", "osaka-21":"通天閣",
 "osaka-22":"あべのハルカス", "osaka-23":"Tennoji Zoo Osaka", "osaka-24":"Tennoji Zoo Osaka",
 "osaka-25":"慶沢園", "osaka-26":"大阪市立美術館 外観", "osaka-27":"四天王寺 大阪",
 "osaka-28":"Isshinji Osaka", "osaka-29":"ジャンジャン横丁", "osaka-30":"スパワールド 大阪 外観",
 "osaka-31":"大阪城", "osaka-32":"大阪城公園", "osaka-33":"大阪歴史博物館 外観",
 "osaka-34":"Osaka Tenmangu Shrine", "osaka-35":"天神橋筋商店街", "osaka-36":"大阪くらしの今昔館 外観",
 "osaka-37":"造幣局 大阪 外観", "osaka-38":"大阪水上バス", "osaka-39":"中之島公園 大阪",
 "osaka-40":"Osaka City Hall", "osaka-41":"中之島公園 バラ園", "osaka-42":"大阪市中央公会堂",
 "osaka-43":"大阪府立中之島図書館", "osaka-44":"Museum of Oriental Ceramics Osaka", "osaka-45":"Osaka Nakanoshima Museum",
 "osaka-46":"National Museum of Art Osaka", "osaka-47":"大阪市立科学館 外観", "osaka-48":"Fukushima Osaka shopping street",
 "osaka-49":"Hotarumachi Osaka", "osaka-50":"Utsubo Park Osaka", "osaka-51":"ユニバーサルシティ駅 外観",
 "osaka-52":"Universal Citywalk Osaka", "osaka-53":"海遊館 外観", "osaka-54":"天保山大観覧車",
 "osaka-55":"Osaka Port", "osaka-56":"大阪赤レンガ倉庫 外観", "osaka-57":"さきしまコスモタワー",
 "osaka-58":"大阪南港 ATC 外観", "osaka-59":"大阪南港野鳥園", "osaka-60":"大阪港 天保山",
 "osaka-61":"箕面滝", "osaka-62":"瀧安寺 箕面", "osaka-63":"勝尾寺", "osaka-64":"万博記念公園",
 "osaka-65":"Expo70 Park Suita", "osaka-66":"National Museum of Ethnology Osaka", "osaka-67":"Nifrel Expocity Osaka",
 "osaka-68":"EXPOCITY Osaka", "osaka-69":"カップヌードルミュージアム 大阪池田 外観", "osaka-70":"Ikeda Osaka park",
 "osaka-71":"住吉大社", "osaka-72":"長居植物園 入口", "osaka-73":"Nagai Park Osaka",
 "osaka-74":"大仙公園 堺", "osaka-75":"百舌鳥古墳群 ビジターセンター", "osaka-76":"Sakai Japan",
 "osaka-77":"岸和田城", "osaka-78":"りんくうプレミアムアウトレット 外観", "osaka-79":"Hirakata Station Osaka",
 "osaka-80":"Higashiosaka",
}
RISKY = {"osaka-04", "osaka-06", "osaka-07", "osaka-08", "osaka-13", "osaka-19", "osaka-20", "osaka-23", "osaka-26", "osaka-30", "osaka-44", "osaka-45", "osaka-46", "osaka-47", "osaka-51", "osaka-52", "osaka-53", "osaka-55", "osaka-56", "osaka-58", "osaka-60", "osaka-65", "osaka-66", "osaka-67", "osaka-68", "osaka-69", "osaka-72", "osaka-73", "osaka-75", "osaka-76", "osaka-78", "osaka-79", "osaka-80"}
PREFERRED_TITLES = {
    "osaka-23": "Tennoji zoo entrance.jpg", "osaka-24": "Zoo (Osaka Tennoji-ku) Area hdsr S5 03.jpg",
    "osaka-28": "Isshinji (Osaka Tennoji-ku) hdsr Temple S5 002.jpg",
    "osaka-44": "The Museum of Oriental Ceramics, Osaka Japan01-r.jpg",
    "osaka-45": "Nakanoshima Museum of Art, Osaka.jpg", "osaka-46": "NMAO01s3200.jpg",
    "osaka-50": "Utsbo Park Osaka - panoramio.jpg", "osaka-52": "Universal CityWalk Osaka.JPG",
    "osaka-66": "National Museum of Ethnology 20201109 01.jpg", "osaka-76": "Sakai City Hall 2024.jpg",
    "osaka-79": "Hirakata-koen-STA West-Gate.jpg", "osaka-80": "Westward view over Higashiosaka and Osaka from the Kintetsu-Nara Line, 2016.jpg",
}

def get_json(params):
    url = API + "?" + urllib.parse.urlencode(params)
    for attempt in range(5):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=45) as response:
                return json.load(response)
        except Exception as exc:
            if attempt == 4: raise RuntimeError(f"Commons API failed: {url}") from exc
            time.sleep(1.5 * (attempt + 1))

def normalized_license(meta):
    short = html.unescape(meta.get("LicenseShortName", {}).get("value", "")).strip()
    short = re.sub(r"\s+", " ", short).replace("CC BY 4.0 International", "CC BY 4.0")
    if short in ALLOWED:
        return short, ALLOWED[short]
    # Commons occasionally calls PDM simply Public domain in LicenseShortName.
    url = html.unescape(meta.get("LicenseUrl", {}).get("value", "")).strip()
    if "publicdomain" in url and "zero" in url: return "CC0", ALLOWED["CC0"]
    if "publicdomain" in url: return "Public domain", ALLOWED["Public domain"]
    return None

def candidates(place, query=None):
    query = query or QUERIES[place["id"]]
    data = get_json({"action":"query", "format":"json", "generator":"search", "gsrsearch":query,
        "gsrnamespace":6, "gsrlimit":50, "prop":"imageinfo", "iiprop":"url|size|extmetadata", "iiurlwidth":1280})
    records=[]
    for page in data.get("query", {}).get("pages", {}).values():
        info=(page.get("imageinfo") or [{}])[0]
        meta=info.get("extmetadata", {})
        license_data=normalized_license(meta)
        title=page.get("title", "")
        original=info.get("url", "")
        thumb=info.get("thumburl", "")
        bad = re.search(r"\.(svg|pdf|djvu|og[gv]|webm)$", title, re.I) or not thumb or not original
        if not license_data or bad or int(info.get("width", 0)) < 640 or int(info.get("height", 0)) < 360: continue
        # Generic Commons file categories regularly surface logos/maps with matching words.
        if re.search(r"\b(map|logo|icon|diagram|poster|ticket)\b|地図|ロゴ|案内図", title, re.I): continue
        records.append((page, info, meta, license_data))
    # Commons full-text search can treat an added safety qualifier as mandatory;
    # retry the actual venue name while retaining the same filtering policy.
    if not records and re.search(r" (外観|入口)$", query):
        return candidates(place, re.sub(r" (外観|入口)$", "", query))
    return records

def choose(place):
    rows=candidates(place)
    if not rows: raise RuntimeError(f"{place['id']}: no safe Commons candidate for {QUERIES[place['id']]}")
    # API relevance is generally strongest; modest bonuses prefer venue/district tokens.
    tokens=[t for t in re.split(r"[ ・\s]+", QUERIES[place["id"]]) if len(t)>1]
    def score(row):
        title=row[0].get("title", "").lower()
        return sum(t.lower() in title for t in tokens) * 10 + ("exterior" in title or "外観" in title) * 2
    preferred=PREFERRED_TITLES.get(place["id"])
    if preferred:
        for row in rows:
            if row[0]["title"] == "File:" + preferred: return row
    return max(rows, key=score)

def plain(value):
    value=html.unescape(value or "")
    return re.sub(r"\s+", " ", re.sub(r"<[^>]*>", "", value)).strip()

def fetch(url, target):
    for attempt in range(5):
        try:
            req=urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=90) as response: target.write_bytes(response.read()); return
        except Exception:
            if attempt == 4: raise
            time.sleep(1.5 * (attempt + 1))

def encode(source, target):
    with tempfile.TemporaryDirectory() as tmp:
        candidate=Path(tmp) / "candidate.webp"
        for q in (80, 74, 68, 62, 56):
            subprocess.run([FFMPEG, "-y", "-i", str(source), "-vf", "scale=640:360:force_original_aspect_ratio=increase,crop=640:360", "-frames:v", "1", "-c:v", "libwebp", "-compression_level", "6", "-q:v", str(q), str(candidate)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            size=candidate.stat().st_size
            if size <= 120000 or q == 56:
                if size > 160000: raise RuntimeError(f"encoded image exceeds cap: {size}")
                target.write_bytes(candidate.read_bytes()); return size

def prepare(place):
    page, info, meta, (license_name, license_url) = choose(place)
    title=page["title"].replace("File:", "")
    credit=plain(meta.get("Artist", {}).get("value")) or plain(meta.get("Credit", {}).get("value")) or "Wikimedia Commons contributor"
    subject=f"{place['name_zh_hant']}：{title}"
    if place["id"] in RISKY:
        risk="採館舍外觀、入口廣場或相鄰公共街景；避免角色、展品、商標特寫與可辨識人像。"
    else:
        risk="以地點建築、街景或景觀為主；路人不作畫面主體。"
    return {"place":place, "info":info, "title":title, "license":license_name, "license_url":license_url,
            "credit":credit, "subject":subject, "risk":risk,
            "source_url":"https://commons.wikimedia.org/wiki/" + urllib.parse.quote(page["title"].replace(" ", "_")),
            "original_url":info["url"], "thumb_url":info["thumburl"]}

def main():
    parser=argparse.ArgumentParser(); parser.add_argument("--dry-run", action="store_true"); args=parser.parse_args()
    places=json.loads(PLACES_PATH.read_text(encoding="utf-8"))
    assert len(places)==80 and {p["id"] for p in places} == set(QUERIES), "query map must cover exactly the 80 Osaka cards"
    # Three workers plus one API lookup each keeps the request rate polite.
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        prepared=list(pool.map(prepare, places))
    originals=[p["original_url"] for p in prepared]
    if len(set(originals)) != 80:
        duplicates={url for url in originals if originals.count(url)>1}
        for url in duplicates:
            print("DUPLICATE", ", ".join(p["place"]["id"] for p in prepared if p["original_url"] == url))
        raise RuntimeError("Commons source was selected twice; adjust query map")
    for item in prepared: print(item["place"]["id"], item["title"], item["license"])
    if args.dry_run: return
    ASSET_DIR.mkdir(parents=True, exist_ok=True); entries={}
    for item in prepared:
        place=item["place"]; pid=place["id"]; target=ASSET_DIR / f"{pid}.webp"
        with tempfile.TemporaryDirectory() as tmp:
            source=Path(tmp) / "source"; fetch(item["thumb_url"], source); size=encode(source, target)
        entry={"source_url":item["source_url"], "original_url":item["original_url"], "credit":item["credit"], "license":item["license"], "license_url":item["license_url"], "original_width":item["info"]["width"], "original_height":item["info"]["height"], "subject":item["subject"], "risk":item["risk"], "kind":"real", "url":f"assets/locations/{pid}.webp", "bytes":size, "width":640, "height":360, "downloaded_at":"2026-12-14", "crop":"cover", "focus":[0.5,0.5], "license_note":"照片已裁切／縮放為 640 × 360，並轉為 WebP。"}
        place["image"]=entry; entries[pid]=entry
        time.sleep(.25)
    LEDGER_PATH.write_text(json.dumps({"entries":entries}, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    PLACES_PATH.write_text(json.dumps(places, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    print(f"Built {len(entries)} Osaka real-image assets.")

if __name__ == "__main__": main()
