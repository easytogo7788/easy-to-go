#!/usr/bin/env python3
"""Polite, metadata-only Taiwan travel-blog ranking sync (stdlib only).

Article HTML is used only long enough to find place aliases and is never written
to disk.  The JSON output contains links and small, attributable metadata only.
"""
from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import html
import json
import re
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib import robotparser

ROOT = Path(__file__).resolve().parents[1]
UA = "EasyToGoBot/1.0 (+https://easytogo.app/about-ranking; polite metadata indexer)"
DELAY, TIMEOUT = 1.5, 12
FIELDS = "id,link,date,modified,title,content"
GENERIC = {"東京", "东京", "大阪", "大阪市", "車站", "车站", "公園", "公园", "神社", "百貨", "百货", "市場", "市场"}

# These are additions to catalog names. Catalog names themselves and their
# parenthetical-free form cover every active place; no broad city-only alias is
# ever made. Keep this compact list for the forms Taiwan readers actually use.
OVERRIDES = {
    "tokyo-01": ["淺草寺", "浅草寺", "雷門", "雷门", "Sensoji"],
    "tokyo-06": ["晴空塔", "晴空树", "東京晴空塔", "东京晴空塔", "Tokyo Skytree"],
    "tokyo-12": ["阿美橫丁", "阿美横丁", "Ameyoko"], "tokyo-15": ["明治神宮", "明治神宫"],
    "tokyo-16": ["竹下通", "Takeshita"], "tokyo-17": ["表參道", "表参道", "Omotesando"],
    "tokyo-18": ["SHIBUYA SKY", "澀谷SKY", "涩谷SKY"], "tokyo-19": ["澀谷十字路口", "涩谷十字路口", "Shibuya Crossing"],
    "tokyo-22": ["新宿御苑", "新宿御苑"], "tokyo-25": ["哈利波特影城", "Harry Potter Studio Tour Tokyo"],
    "tokyo-29": ["銀座SIX", "银座SIX", "GINZA SIX"], "tokyo-31": ["築地市場", "筑地市场", "築地場外市場", "筑地场外市场"],
    "tokyo-32": ["秋葉原", "秋叶原", "Akihabara"], "tokyo-34": ["東京鐵塔", "东京铁塔", "Tokyo Tower"],
    "tokyo-37": ["teamLab Borderless", "teamLab無界", "teamLab 无界"], "tokyo-42": ["teamLab Planets"],
    "tokyo-43": ["豐洲市場", "丰洲市场", "豐洲千客萬來", "丰洲千客万来"], "tokyo-46": ["下北澤", "下北泽", "Shimokitazawa"],
    "tokyo-47": ["中目黑", "中目黑", "目黑川"], "tokyo-48": ["井之頭公園", "井之头公园"],
    "tokyo-49": ["吉卜力美術館", "吉卜力美术馆", "三鷹吉卜力", "三鹰吉卜力"], "tokyo-51": ["藏前", "藏前"],
    "tokyo-52": ["神保町", "Jimbocho"], "tokyo-53": ["神樂坂", "神乐坂"], "tokyo-55": ["中野百老匯", "中野百老汇"],
    "tokyo-56": ["代官山", "代官山", "代官山蔦屋", "代官山茑屋"], "tokyo-85": ["吉祥寺", "吉祥寺"],
    "osaka-01": ["梅田藍天大廈", "梅田蓝天大厦", "空中庭園", "空中庭园", "Umeda Sky Building"],
    "osaka-09": ["中崎町", "中崎町"], "osaka-11": ["道頓堀", "道顿堀", "戎橋", "戎桥", "Dotonbori"],
    "osaka-12": ["心齋橋", "心斋桥", "Shinsaibashi"], "osaka-13": ["黑門市場", "黑门市场", "Kuromon"],
    "osaka-14": ["法善寺橫丁", "法善寺横丁", "法善寺"], "osaka-15": ["難波八阪神社", "难波八阪神社"],
    "osaka-21": ["通天閣", "通天阁", "Tsutenkaku"], "osaka-22": ["阿倍野", "阿倍野", "HARUKAS 300", "Abeno Harukas"],
    "osaka-31": ["大阪城公園", "大阪城公园"], "osaka-32": ["大阪城", "大阪城", "大阪城天守閣", "大阪城天守阁"],
    "osaka-51": ["環球影城", "环球影城", "日本環球影城", "日本环球影城", "USJ", "Universal Studios Japan"],
    "osaka-53": ["海遊館", "海游馆", "Kaiyukan"], "osaka-72": ["teamLab植物園", "teamLab植物园"],
}

def normalize(value: str) -> str:
    """Return a punctuation/space-insensitive, Traditional/Simplified-safe key."""
    value = unicodedata.normalize("NFKC", html.unescape(str(value or ""))).lower()
    # Common travel-place simplified characters; aliases also retain both forms.
    value = value.translate(str.maketrans("淺澀頓齋鐵豐築場橫閣遊園體萬廣樂園廳國臺蔦", "浅涩顿斋铁丰筑场横阁游园体万广乐园厅国台茑"))
    return re.sub(r"[\s\-_/·・,.，。、()（）\[\]【】'\"：:]+", "", value)

def strip_parenthetical(name: str) -> str:
    return re.sub(r"\s*[（(][^）)]*[）)]", "", name).strip()

def build_alias_map(places: list[dict]) -> dict[str, list[str]]:
    """Build alias->place ids. All aliases are landmark/district-specific."""
    aliases: dict[str, list[str]] = defaultdict(list)
    for place in places:
        choices = [place["name_zh_hant"], strip_parenthetical(place["name_zh_hant"])] + OVERRIDES.get(place["id"], [])
        for alias in choices:
            key = normalize(alias)
            if len(key) >= 3 and key not in GENERIC and place["id"] not in aliases[key]:
                aliases[key].append(place["id"])
    return dict(aliases)

def parse_day(value: str | None) -> dt.date | None:
    if not value: return None
    try: return dt.datetime.fromisoformat(value.replace("Z", "+00:00")).date()
    except ValueError:
        try: return parsedate_to_datetime(value).date()
        except (TypeError, ValueError): return None

def iso_day(value: str | None) -> str:
    parsed = parse_day(value)
    return parsed.isoformat() if parsed else ""

def apply_batch_edit_guard(posts: list[dict]) -> list[dict]:
    """Use published date for a WP batch where >=10 modified days coincide."""
    counts = Counter(iso_day(p.get("modified")) for p in posts if iso_day(p.get("modified")))
    guarded = {day for day, count in counts.items() if count >= 10}
    result = []
    for post in posts:
        post = dict(post)
        post["updated_at"] = iso_day(post.get("date")) if iso_day(post.get("modified")) in guarded else (iso_day(post.get("modified")) or iso_day(post.get("date")))
        result.append(post)
    return result

NOISE_TITLE_RE = re.compile(
    r"(?:折價券|優惠券|折扣碼|coupon|必買清單|伴手禮總整理|必買伴手禮|藥妝必買|點燈總整理|交通票券總整理|交通券總整理|周遊券總整理|網卡推薦|esim推薦|退稅攻略)",
    re.IGNORECASE,
)
AFFILIATE_SIGNAL_RE = re.compile(r"(?:邀約|合作文|業配|聯盟行銷|聯盟連結|分潤)", re.IGNORECASE)
AFFILIATE_LINK_RE = re.compile(
    r"https?://(?:www\.)?(?:kkday\.com|klook\.com|agoda\.com|trip\.com)",
    re.IGNORECASE,
)
AFFILIATE_PENALTY = 0.5
AFFILIATE_LINK_THRESHOLD = 5
CONSENSUS_MIN_BLOGGERS = 3


def is_noise_article(title: str, place_in_title: bool) -> bool:
    """Skip generic coupon/roundup articles when the place is not in the title."""
    if place_in_title or not title:
        return False
    return bool(NOISE_TITLE_RE.search(title))


def detect_affiliate_weight(title: str, body_html: str) -> float:
    """Down-weight sponsored or heavy-affiliate posts by 0.5x."""
    if AFFILIATE_SIGNAL_RE.search(title or "") or AFFILIATE_SIGNAL_RE.search(body_html or ""):
        return AFFILIATE_PENALTY
    if len(AFFILIATE_LINK_RE.findall(body_html or "")) >= AFFILIATE_LINK_THRESHOLD:
        return AFFILIATE_PENALTY
    return 1.0


def match_place_ids(title: str, body: str, aliases: dict[str, list[str]], allowed_city: str | None = None, place_by_id: dict | None = None) -> tuple[set[str], set[str]]:
    title_key, body_key = normalize(title), normalize(body)
    all_ids, title_ids = set(), set()
    for alias, ids in aliases.items():
        if alias not in body_key: continue
        for place_id in ids:
            if allowed_city and place_by_id and place_by_id[place_id]["city"] != allowed_city: continue
            in_title = alias in title_key
            if is_noise_article(title, in_title): continue
            all_ids.add(place_id)
            if in_title: title_ids.add(place_id)
    return all_ids, title_ids

def score_posts(matches: list[dict], today: dt.date | None = None) -> dict[str, dict]:
    """Pure scoring: noise-filtered, one vote/blogger/place, title=1.5, 365d half-life, affiliate down-weight."""
    today = today or dt.date.today()
    best: dict[tuple[str, str], dict] = {}
    for match in matches:
        updated = parse_day(match.get("updated_at"))
        if not updated: continue
        title_match = bool(match.get("title_match"))
        if is_noise_article(str(match.get("title") or ""), title_match): continue
        aff_weight = float(match["affiliate_weight"]) if isinstance(match.get("affiliate_weight"), (int, float)) else 1.0
        score = (1.5 if title_match else 1.0) * (0.5 ** (max(0, (today - updated).days) / 365.0)) * aff_weight
        item = {**match, "_score": score, "updated_at": updated.isoformat()}
        key = (item["place_id"], item["blog_id"])
        if key not in best or (item["_score"], item["updated_at"]) > (best[key]["_score"], best[key]["updated_at"]): best[key] = item
    grouped: dict[str, list[dict]] = defaultdict(list)
    for item in best.values(): grouped[item["place_id"]].append(item)
    output = {}
    for place_id, votes in grouped.items():
        votes.sort(key=lambda x: (x["_score"], x["updated_at"]), reverse=True)
        total_bloggers = len(votes)
        output[place_id] = {
            "recent_bloggers": sum((today - parse_day(v["updated_at"])).days <= 365 for v in votes),
            "total_bloggers": total_bloggers,
            "consensus_tier": "consensus" if total_bloggers >= CONSENSUS_MIN_BLOGGERS else "editorial",
            "score": round(sum(v["_score"] for v in votes), 2),
            "top_posts": [{k: v[k] for k in ("blog_name", "title", "url", "updated_at")} for v in votes[:4]],
        }
    return output

class PoliteFetcher:
    def __init__(self): self.last, self.lock = {}, threading.Lock()
    def get(self, url: str) -> bytes:
        host = urllib.parse.urlsplit(url).netloc.lower()
        with self.lock:
            wait = DELAY - (time.monotonic() - self.last.get(host, 0))
            if wait > 0: time.sleep(wait)
            self.last[host] = time.monotonic()
        request = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json, application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.1"})
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response: return response.read()

FETCHER = PoliteFetcher()
def allowed_by_robots(base: str, target: str) -> bool:
    try:
        robot_url = urllib.parse.urljoin(base, "/robots.txt")
        rp = robotparser.RobotFileParser(robot_url)
        rp.parse(FETCHER.get(robot_url).decode("utf-8", "replace").splitlines())
        return rp.can_fetch(UA, target)
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, ValueError):
        return False

def wp_posts(source: dict, city_terms: list[tuple[str, str]]) -> list[dict]:
    base = source["url"].rstrip("/") + "/"
    endpoint = urllib.parse.urljoin(base, "wp-json/wp/v2/posts")
    # The searchable city vocabulary comes from dist/cities.json, never source
    # code.  Each term maps back to its canonical city name_zh_hant so place
    # matching stays aligned with place["city"] even when a city defines aliases.
    queries = [{"search": term, "city": target_city} for term, target_city in city_terms] + [{"city": None}]
    # All WP requests share this endpoint path; one robots decision covers them.
    if not allowed_by_robots(base, endpoint): return []
    posts, seen = [], set()
    for query in queries:
        params = {"per_page": 30, "_fields": FIELDS}
        if query.get("search"): params["search"] = query["search"]
        url = endpoint + "?" + urllib.parse.urlencode(params)
        try: rows = json.loads(FETCHER.get(url))
        except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, ValueError, json.JSONDecodeError): continue
        if not isinstance(rows, list): continue
        for row in rows:
            identifier = row.get("id") or row.get("link")
            if identifier in seen: continue
            seen.add(identifier)
            for key in ("title", "content"):
                if isinstance(row.get(key), dict): row[key] = row[key].get("rendered", "")
            row["_city_context"] = query["city"]; posts.append(row)
    return posts

def rss_posts(source: dict) -> list[dict]:
    base = source["url"].rstrip("/") + "/"
    url = urllib.parse.urljoin(base, "feed/")
    if not allowed_by_robots(base, url): return []
    try: root = ET.fromstring(FETCHER.get(url))
    except (ET.ParseError, urllib.error.URLError, urllib.error.HTTPError, TimeoutError, ValueError): return []
    out = []
    for item in root.findall(".//item")[:60]:
        def text(tag): return item.findtext(tag, default="")
        content = " ".join(node.text or "" for node in item.findall("{*}encoded"))
        out.append({"id": text("guid") or text("link"), "link": text("link"), "title": text("title"), "date": text("pubDate"), "modified": text("pubDate"), "content": text("description") + content, "_city_context": None})
    return out

def fetch_source(source: dict, city_terms: list[tuple[str, str]]) -> tuple[dict, list[dict]]:
    try: return source, (wp_posts(source, city_terms) if source["mode"] == "wp-json" else rss_posts(source))
    except Exception: return source, []  # One remote site never blocks a weekly sync.

def main() -> int:
    parser = argparse.ArgumentParser(); parser.add_argument("--dry-run", action="store_true"); args = parser.parse_args()
    sources = json.loads((ROOT / "data/taiwan-bloggers.json").read_text())["sources"]
    cities = json.loads((ROOT / "dist/cities.json").read_text())["cities"]
    city_terms = [(term, city["name_zh_hant"]) for city in cities for term in city.get("blogger_search_terms", []) if isinstance(term, str) and term]
    places = []
    for city in cities:
        places.extend(json.loads((ROOT / "dist" / city["places_file"].removeprefix("./")).read_text()))
    by_id, aliases = {p["id"]: p for p in places}, build_alias_map(places)
    raw, hits, scanned = [], 0, 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        for source, posts in pool.map(lambda source: fetch_source(source, city_terms), sources):
            if posts: hits += 1
            scanned += len(posts)
            for post in apply_batch_edit_guard(posts):
                title, body = post.get("title", ""), post.get("content", "")
                context = post.get("_city_context")
                # Recent/RSS posts must explicitly establish city relevance; search
                # endpoint results already establish it through their query.
                if context:
                    contexts = [context]
                else:
                    norm_doc = normalize(title + " " + body)
                    contexts = list(dict.fromkeys(target_city for term, target_city in city_terms if normalize(term) in norm_doc))
                clean_title = re.sub(r"<[^>]+>", "", html.unescape(title)).strip()
                aff_weight = detect_affiliate_weight(clean_title, body)
                for city in contexts:
                    ids, title_ids = match_place_ids(title, body, aliases, city, by_id)
                    for place_id in ids:
                        raw.append({"place_id": place_id, "blog_id": source["id"], "blog_name": source["name"], "title": clean_title, "url": post.get("link", ""), "updated_at": post["updated_at"], "title_match": place_id in title_ids, "affiliate_weight": aff_weight})
                # The HTML is only an in-memory matching aid. Drop it as soon as
                # the aliases are determined; `raw` above has metadata only.
                post.pop("content", None)
                del body
            posts.clear()
    rankings = score_posts(raw)
    payload = {"version": 1, "synced_at": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"), "source_count": len(sources), "active_sources_hit": hits, "posts_scanned": scanned, "rankings": rankings}
    if not args.dry_run:
        rendered = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
        for relative in ("data/blogger-rankings.json", "dist/blogger-rankings.json"):
            (ROOT / relative).write_text(rendered)
    print(json.dumps({"sources_hit": hits, "sources_total": len(sources), "posts_scanned": payload["posts_scanned"], "ranked_places": len(rankings)}, ensure_ascii=False))
    return 0

if __name__ == "__main__": raise SystemExit(main())
