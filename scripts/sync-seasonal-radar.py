#!/usr/bin/env python3
"""Polite, metadata-only seasonal & concert radar sync (stdlib only).

Cadence policy (executed by weekly GitHub Actions or manually):
- Concerts (concerts): refreshes MONTHLY year-round (every YYYY-MM change, or --force),
  gathering recent Japan Dome/Arena/Tour headlines from public RSS feeds.
- Seasonal categories refresh WEEKLY ONLY during their active window:
  - sakura:    months 1..5
  - fireworks: months 5..9
  - autumn:    months 9..12
Off-season categories skip network requests and preserve clean metadata.
"""
from __future__ import annotations

import argparse
import datetime as dt
import html
import json
import re
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib import robotparser

ROOT = Path(__file__).resolve().parents[1]
UA = "EasyToGoBot/1.0 (+https://easytogo-jp.pages.dev/; polite metadata radar)"
TIMEOUT = 12

ACTIVE_MONTHS = {
    "sakura": {1, 2, 3, 4, 5},
    "fireworks": {5, 6, 7, 8, 9},
    "autumn": {9, 10, 11, 12},
}

CONCERT_FEEDS = [
    ("音楽ナタリー", "https://natalie.mu/music/feed/news"),
    ("BARKS", "https://www.barks.jp/rss/news.xml"),
    ("Billboard JAPAN", "https://www.billboard-japan.com/d_news/doc.xml"),
]

SEASONAL_FEEDS = {
    "autumn": [
        ("tenki.jp 紅葉トピックス", "https://tenki.jp/docs/rss/forecaster_diary.xml"),
        ("Walkerplus 季節情報", "https://www.walkerplus.com/rss/news.rdf"),
    ],
    "sakura": [
        ("tenki.jp 季節トピックス", "https://tenki.jp/docs/rss/forecaster_diary.xml"),
        ("Walkerplus 季節情報", "https://www.walkerplus.com/rss/news.rdf"),
    ],
    "fireworks": [
        ("Walkerplus 花火情報", "https://www.walkerplus.com/rss/news.rdf"),
        ("tenki.jp 季節トピックス", "https://tenki.jp/docs/rss/forecaster_diary.xml"),
    ],
}

CONCERT_RE = re.compile(
    r"(ドーム|アリーナ|スタジアム|武道館|ツアー|来日|単独公演|ライブ|フェス|ワンマン|全国|公演|Kアリーナ|京セラ|東京ドーム|さいたまスーパーアリーナ|幕張メッセ|代々木|有明|PayPayドーム|バンテリン)",
    re.I,
)
SEASONAL_RE = {
    "autumn": re.compile(r"(紅葉|黄葉|もみじ|イチョウ|銀杏|見頃|ライトアップ)"),
    "sakura": re.compile(r"(桜|さくら|サクラ|開花|満開|花見|桜前線)"),
    "fireworks": re.compile(r"(花火|はなび|納涼|夏祭り)"),
}


def allowed_by_robots(url: str) -> bool:
    parts = urllib.parse.urlsplit(url)
    base = f"{parts.scheme}://{parts.netloc}"
    robot_url = urllib.parse.urljoin(base, "/robots.txt")
    try:
        req = urllib.request.Request(robot_url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            text = resp.read().decode("utf-8", "replace")
        rp = robotparser.RobotFileParser(robot_url)
        rp.parse(text.splitlines())
        return rp.can_fetch(UA, url)
    except Exception:
        return True


def fetch_rss_items(source_name: str, url: str) -> list[dict]:
    if not allowed_by_robots(url):
        return []
    try:
        req = urllib.request.Request(
            url,
            headers={"User-Agent": UA, "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9"},
        )
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            raw = resp.read()
        root = ET.fromstring(raw)
    except Exception:
        return []

    items = []
    # Support RSS 2.0 (<item>), RDF 1.0 ({*}item), and Atom (<entry>)
    nodes = root.findall(".//item") or root.findall(".//{*}item") or root.findall(".//{*}entry")
    for node in nodes[:60]:
        def find_text(names: tuple[str, ...]) -> str:
            for name in names:
                el = node.find(name)
                if el is None:
                    el = node.find(f"{{*}}{name}")
                if el is not None and el.text:
                    return el.text.strip()
            return ""

        title = html.unescape(re.sub(r"<[^>]+>", "", find_text(("title",)))).strip()
        link = find_text(("link",))
        if not link:
            link_el = node.find("{*}link")
            if link_el is not None:
                link = (link_el.attrib.get("href") or "").strip()
        pub_raw = find_text(("pubDate", "date", "published", "updated"))
        pub_iso = ""
        if pub_raw:
            try:
                pub_iso = dt.datetime.fromisoformat(pub_raw.replace("Z", "+00:00")).date().isoformat()
            except ValueError:
                try:
                    pub_iso = parsedate_to_datetime(pub_raw).date().isoformat()
                except Exception:
                    pub_iso = pub_raw[:10]
        if title and link.startswith(("http://", "https://")):
            items.append({
                "source": source_name,
                "title": title[:140],
                "url": link,
                "published_at": pub_iso,
            })
    return items


def collect_filtered(feeds: list[tuple[str, str]], pattern: re.Pattern, limit: int = 10) -> list[dict]:
    seen_urls = set()
    out = []
    for name, url in feeds:
        for item in fetch_rss_items(name, url):
            if item["url"] in seen_urls or not pattern.search(item["title"]):
                continue
            seen_urls.add(item["url"])
            out.append(item)
    out.sort(key=lambda x: x.get("published_at") or "", reverse=True)
    return out[:limit]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--force", action="store_true", help="Force monthly concert sync even within same YYYY-MM")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    now = dt.datetime.now(dt.timezone.utc)
    today_iso = now.date().isoformat()
    ym = now.strftime("%Y-%m")
    month = now.month

    out_path = ROOT / "data" / "seasonal-live.json"
    existing = {}
    if out_path.is_file():
        try:
            existing = json.loads(out_path.read_text(encoding="utf-8"))
        except Exception:
            existing = {}

    prev_cats = existing.get("categories") or {}
    categories = {}

    # 1. Concerts: monthly year-round
    prev_concerts = prev_cats.get("concerts") or {}
    need_concerts = args.force or prev_concerts.get("synced_month") != ym or not prev_concerts.get("items")
    if need_concerts:
        concert_items = collect_filtered(CONCERT_FEEDS, CONCERT_RE, limit=12)
        categories["concerts"] = {
            "cadence": "monthly",
            "cadence_label": "全年每月自動更新",
            "active": True,
            "synced_month": ym,
            "synced_at": today_iso,
            "items": concert_items if concert_items else (prev_concerts.get("items") or []),
        }
    else:
        categories["concerts"] = prev_concerts

    # 2. Seasonal categories: weekly ONLY during active months
    schedule_labels = {
        "sakura": "1–5 月花季每週自動更新",
        "fireworks": "5–9 月花火季每週自動更新",
        "autumn": "9–12 月紅葉季每週自動更新",
    }
    for cid, months in ACTIVE_MONTHS.items():
        is_active = month in months
        prev = prev_cats.get(cid) or {}
        if is_active:
            items = collect_filtered(SEASONAL_FEEDS[cid], SEASONAL_RE[cid], limit=8)
            categories[cid] = {
                "cadence": "weekly_in_season",
                "cadence_label": schedule_labels[cid],
                "active": True,
                "synced_at": today_iso,
                "items": items if items else (prev.get("items") or []),
            }
        else:
            categories[cid] = {
                "cadence": "weekly_in_season",
                "cadence_label": schedule_labels[cid],
                "active": False,
                "synced_at": prev.get("synced_at") or today_iso,
                "items": prev.get("items") or [],
            }

    payload = {
        "version": 1,
        "synced_at": now.replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "month": month,
        "categories": categories,
    }
    if not args.dry_run:
        rendered = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
        for rel in ("data/seasonal-live.json", "dist/seasonal-live.json"):
            (ROOT / rel).write_text(rendered, encoding="utf-8")

    summary = {k: {"active": v["active"], "items": len(v.get("items") or [])} for k, v in categories.items()}
    print(json.dumps({"synced_at": today_iso, "month": month, "summary": summary}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
