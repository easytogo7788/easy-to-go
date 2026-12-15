#!/usr/bin/env python3
"""Polite, metadata-only seasonal & official venue concert calendar sync (stdlib only).

Cadence policy (invoked weekly by GitHub Actions or manually):
- Concerts (Japan + Seoul): refreshes MONTHLY year-round (on YYYY-MM change or --force),
  fetching real upcoming concerts (Artist/Tour + Date + Venue + Official Link) directly
  from verified public venue & ticketing calendars:
    - Tokyo:    Tokyo Dome, K-Arena Yokohama
    - Osaka:    Kyocera Dome Osaka
    - Nagoya:   Vantelin Dome Nagoya
    - Hokkaido: Daiwa House PREMIST DOME (Sapporo)
    - Seoul:    NOL World (Interpark Global)
- Seasonal categories refresh WEEKLY ONLY during their active window:
    - sakura:    months 1..5
    - fireworks: months 5..9
    - autumn:    months 9..12
"""
from __future__ import annotations

import argparse
import datetime as dt
import html
import json
import re
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
UA = "EasyToGoBot/1.0 (+https://easytogo-jp.pages.dev/; polite public schedule indexer)"
TIMEOUT = 12

ACTIVE_MONTHS = {
    "sakura": {1, 2, 3, 4, 5},
    "fireworks": {5, 6, 7, 8, 9},
    "autumn": {9, 10, 11, 12},
}

NON_CONCERT_RE = re.compile(
    r"(企業利用|貸切|巨人|ジャイアンツ|プロ野球|高校野球|野球|サッカー|フットサル|マラソン|ヨガ|見学会|展示会|フリーマーケット|マルシェ|入学試験|振袖|駐車場|お身体の不自由|休館|メンテナンス|スポーツパーク|ふわふわ|ナイトラン)",
    re.I,
)
CONCERT_HINT_RE = re.compile(
    r"(コンサート|LIVE|TOUR|CONCERT|FES|FESTIVAL|FAN[- ]?CON|ライブ|公演|フェス|ツアー|単独|ワンマン|DOME|ARENA|SHOW|WORLD TOUR|ASIA TOUR|IN JAPAN|IN YOKOHAMA|IN SEOUL)",
    re.I,
)


def fetch_text(url: str) -> str:
    try:
        req = urllib.request.Request(
            url,
            headers={"User-Agent": UA, "Accept-Language": "ja,en;q=0.8,ko;q=0.7"},
        )
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            return resp.read().decode("utf-8", "replace")
    except Exception:
        return ""


def clean(text: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", text or ""))).strip()


def next_ym(year: int, month: int) -> tuple[int, int]:
    return (year + 1, 1) if month == 12 else (year, month + 1)


def parse_tokyo_dome(year: int, month: int) -> list[dict]:
    ym = f"{year}-{month:02d}"
    url = f"https://www.tokyo-dome.co.jp/dome/event/schedule.html?date={ym}"
    body = fetch_text(url)
    if not body:
        return []
    out = []
    # Split on each date block
    blocks = re.split(r'<div class="m-link-event__date">', body)[1:]
    for blk in blocks:
        dm = re.search(r'<span class="m-link-event__dateText">(\d{1,2})月(\d{1,2})日', blk)
        if not dm:
            continue
        m_num, d_num = int(dm.group(1)), int(dm.group(2))
        ev_year = year + 1 if (month == 12 and m_num == 1) else year
        iso = f"{ev_year}-{m_num:02d}-{d_num:02d}"
        # Extract each event item under this date
        items = re.split(r'<div class="m-link-event__contentItem">', blk)[1:]
        for it in items:
            badge_m = re.search(r'<span class="m-badge">(.*?)</span>', it, re.S)
            badge = clean(badge_m.group(1)) if badge_m else ""
            title_m = re.search(r'<span class="m-link-event__titleText">(.*?)</span>', it, re.S)
            if not title_m:
                continue
            title = clean(title_m.group(1))
            if not title or NON_CONCERT_RE.search(title):
                continue
            if badge != "コンサート" and not CONCERT_HINT_RE.search(title):
                continue
            href_m = re.search(r'<a class="m-link-event__title"[^>]+href="([^"]+)"', it)
            link = href_m.group(1) if href_m and href_m.group(1).startswith("http") else url
            out.append({
                "city_id": "tokyo",
                "venue": "東京巨蛋（Tokyo Dome）",
                "title": title[:110],
                "date": iso,
                "url": link,
                "source": "東京巨蛋官網",
            })
    return out


def parse_k_arena(year: int, month: int) -> list[dict]:
    ym_url = f"https://k-arena.com/schedule/{year}{month:02d}/"
    body = fetch_text(ym_url) or fetch_text("https://k-arena.com/schedule/")
    if not body:
        return []
    out = []
    for li in re.findall(r'<li class="schedule-list-item">.*?</li>', body, re.S):
        dm = re.search(r'schedule-list-item__date">\s*(\d{4})\.(\d{2})\.(\d{2})', li)
        hm = re.search(r'<h2[^>]*>(.*?)</h2>', li, re.S)
        if not dm or not hm:
            continue
        iso = f"{dm.group(1)}-{dm.group(2)}-{dm.group(3)}"
        title = clean(hm.group(1))
        if not title or NON_CONCERT_RE.search(title):
            continue
        am = re.search(r'<a[^>]+href="(https://k-arena\.com/schedule/[^"]+)"', li)
        link = am.group(1) if am else "https://k-arena.com/schedule/"
        out.append({
            "city_id": "tokyo",
            "venue": "K-Arena 橫濱",
            "title": title[:110],
            "date": iso,
            "url": link,
            "source": "K-Arena 官網",
        })
    return out


def parse_kyocera_dome(year: int, month: int) -> list[dict]:
    url = f"https://www.kyoceradome-osaka.jp/schedule/?ym={year}{month:02d}"
    body = fetch_text(url) or fetch_text("https://www.kyoceradome-osaka.jp/schedule/")
    if not body:
        return []
    out = []
    for sec in re.findall(r'<section class="event-box[^>]*id="event(\d{4}-\d{2}-\d{2})"[^>]*>(.*?)</section>', body, re.S):
        iso, inner = sec
        h1_m = re.search(r'<h1>(.*?)</h1>', inner, re.S)
        h2_m = re.search(r'<h2>(.*?)</h2>', inner, re.S)
        cat_m = re.search(r'<span>(.*?)</span>', inner, re.S)
        artist = clean(h1_m.group(1)) if h1_m else ""
        tour = clean(h2_m.group(1)) if h2_m else ""
        cat = clean(cat_m.group(1)) if cat_m else ""
        title = tour if (artist and artist.lower() in tour.lower()) else " ".join(x for x in (artist, tour) if x)
        if not title or NON_CONCERT_RE.search(title):
            continue
        if cat != "コンサート" and not CONCERT_HINT_RE.search(title):
            continue
        href_m = re.search(r'<h2>\s*<a[^>]+href="(https?://[^"]+)"', inner, re.S)
        link = href_m.group(1) if href_m else "https://www.kyoceradome-osaka.jp/schedule/"
        out.append({
            "city_id": "osaka",
            "venue": "京瓷巨蛋大阪（Kyocera Dome）",
            "title": title[:110],
            "date": iso,
            "url": link,
            "source": "京瓷巨蛋官網",
        })
    return out


def parse_nagoya_dome(today: dt.date) -> list[dict]:
    url = "https://www.nagoya-dome.co.jp/newstopics/event/"
    body = fetch_text(url)
    if not body:
        return []
    out = []
    seen = set()
    for m in re.finditer(r'<a[^>]+href="([^"]*newstopics/event/(\d{4})/(\d{2})/[^"]+)"[^>]*>(.*?)</a>', body, re.S):
        href, yr_s, mo_s, inner = m.groups()
        txt = clean(inner)
        if not txt or "コンサート" not in txt or NON_CONCERT_RE.search(txt):
            continue
        # Example: "12/19・20 Hey! Say! JUMP コンサート開催に伴うお願いとご案内"
        dm = re.match(r"(\d{1,2})/(\d{1,2})(?:[・\-〜~、](\d{1,2}))?\s*(.+)", txt)
        if not dm:
            continue
        m_num, d_start = int(dm.group(1)), int(dm.group(2))
        yr = int(yr_s)
        if int(mo_s) == 12 and m_num == 1:
            yr += 1
        try:
            ev_date = dt.date(yr, m_num, d_start)
        except ValueError:
            continue
        if ev_date < today - dt.timedelta(days=14):
            continue
        title = re.sub(r"開催に伴う.*$", "", dm.group(4)).strip()
        key = (ev_date.isoformat(), title)
        if key in seen:
            continue
        seen.add(key)
        full_url = href if href.startswith("http") else urllib.parse.urljoin("https://www.nagoya-dome.co.jp/", href)
        date_str = f"{ev_date.isoformat()}" if not dm.group(3) else f"{ev_date.isoformat()} ~ {m_num:02d}-{int(dm.group(3)):02d}"
        out.append({
            "city_id": "nagoya",
            "venue": "Vantelin 巨蛋名古屋",
            "title": title[:110],
            "date": ev_date.isoformat(),
            "date_display": date_str,
            "url": full_url,
            "source": "名古屋巨蛋官網",
        })
    return out


def parse_sapporo_dome(today: dt.date) -> list[dict]:
    url = "https://www.sapporo-dome.co.jp/eventlist/"
    body = fetch_text(url)
    if not body:
        return []
    out = []
    for m in re.finditer(r'<a[^>]+href="([^"]*schedule/detail\?date=(\d{8})[^"]*)"[^>]*>(.*?)</a>', body, re.S):
        href, d8, inner = m.groups()
        txt = clean(inner)
        txt = re.sub(r"^\d{4}/\d{2}/\d{2}\s*", "", txt).strip()
        if not txt or NON_CONCERT_RE.search(txt) or not CONCERT_HINT_RE.search(txt):
            continue
        iso = f"{d8[:4]}-{d8[4:6]}-{d8[6:8]}"
        if iso < (today - dt.timedelta(days=7)).isoformat():
            continue
        full_url = href if href.startswith("http") else urllib.parse.urljoin("https://www.sapporo-dome.co.jp/", href)
        out.append({
            "city_id": "hokkaido",
            "venue": "大和房屋 Premist 巨蛋（札幌）",
            "title": txt[:110],
            "date": iso,
            "url": full_url,
            "source": "札幌巨蛋官網",
        })
    return out


def parse_seoul_nol(today: dt.date) -> list[dict]:
    url = "https://www.globalinterpark.com/en/category-list/concert"
    body = fetch_text(url)
    if not body:
        return []
    out = []
    seen = set()
    non_seoul = re.compile(r"\b(Busan|Daegu|Daejeon|Gwangju|Jeju|Ulsan|BEXCO|EXCO)\b", re.I)
    for href, inner in re.findall(r'<a href="(/[a-z]{2}/ticket/products/\d+)"[^>]*>(.*?)</a>', body, re.S):
        tm = re.search(r'textStyle_body\.14\.bold[^>]*>(.*?)</p>', inner, re.S)
        if not tm:
            continue
        title = clean(tm.group(1))
        if not title or title in seen or NON_CONCERT_RE.search(title):
            continue
        times = re.findall(r'dateTime="(\d{4}-\d{2}-\d{2})"', inner)
        spans = re.findall(r'<span[^>]*>(.*?)</span>', inner, re.S)
        venue = clean(spans[-1]) if spans else "首爾演出場館"
        if non_seoul.search(title) or non_seoul.search(venue):
            continue
        start_iso = times[0] if times else ""
        if start_iso and start_iso < (today - dt.timedelta(days=7)).isoformat():
            continue
        seen.add(title)
        en_href = re.sub(r"^/[a-z]{2}/", "/en/", href)
        date_display = " ~ ".join(times[:2]) if times else "近期售票中"
        out.append({
            "city_id": "seoul",
            "venue": venue[:60] or "首爾場館",
            "title": title[:110],
            "date": start_iso or today.isoformat(),
            "date_display": date_display,
            "url": "https://www.globalinterpark.com" + en_href,
            "source": "NOL World (Interpark)",
        })
    return out


def group_multi_day(events: list[dict], today: dt.date) -> list[dict]:
    """Merge consecutive multi-day dates of the exact same (city_id, venue, title)."""
    cutoff = (today - dt.timedelta(days=2)).isoformat()
    buckets: dict[tuple[str, str, str], list[dict]] = defaultdict(list)
    for ev in events:
        if ev.get("date", "") < cutoff:
            continue
        key = (ev["city_id"], ev["venue"], ev["title"])
        buckets[key].append(ev)

    merged = []
    for (cid, venue, title), group in buckets.items():
        group.sort(key=lambda x: x["date"])
        dates = sorted({x["date"] for x in group})
        if group[0].get("date_display"):
            disp = group[0]["date_display"]
        elif len(dates) == 1:
            disp = dates[0]
        else:
            disp = f"{dates[0]} ~ {dates[-1][5:]}"
        merged.append({
            "city_id": cid,
            "venue": venue,
            "title": title,
            "start_date": dates[0],
            "date_display": disp,
            "url": group[0]["url"],
            "source": group[0]["source"],
        })
    merged.sort(key=lambda x: (x["start_date"], x["city_id"], x["venue"]))
    return merged


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--force", action="store_true", help="Force monthly concert sync even within same YYYY-MM")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    now = dt.datetime.now(dt.timezone.utc)
    today = now.date()
    today_iso = today.isoformat()
    ym = now.strftime("%Y-%m")
    month = now.month
    ny, nm = next_ym(today.year, today.month)

    out_path = ROOT / "data" / "seasonal-live.json"
    existing = {}
    if out_path.is_file():
        try:
            existing = json.loads(out_path.read_text(encoding="utf-8"))
        except Exception:
            existing = {}
    prev_cats = existing.get("categories") or {}
    categories = {}

    # 1. Concerts: monthly year-round from verified Japan & Seoul venue calendars
    prev_concerts = prev_cats.get("concerts") or {}
    need_concerts = args.force or prev_concerts.get("synced_month") != ym or not prev_concerts.get("items")
    if need_concerts:
        raw_events = []
        raw_events.extend(parse_tokyo_dome(today.year, today.month))
        raw_events.extend(parse_tokyo_dome(ny, nm))
        raw_events.extend(parse_k_arena(today.year, today.month))
        raw_events.extend(parse_k_arena(ny, nm))
        raw_events.extend(parse_kyocera_dome(today.year, today.month))
        raw_events.extend(parse_kyocera_dome(ny, nm))
        raw_events.extend(parse_nagoya_dome(today))
        raw_events.extend(parse_sapporo_dome(today))
        raw_events.extend(parse_seoul_nol(today))
        grouped = group_multi_day(raw_events, today)
        categories["concerts"] = {
            "cadence": "monthly",
            "cadence_label": "全年每月同步日韓場館日曆",
            "active": True,
            "synced_month": ym,
            "synced_at": today_iso,
            "items": grouped if grouped else (prev_concerts.get("items") or []),
        }
    else:
        categories["concerts"] = prev_concerts

    # 2. Seasonal categories: weekly status check ONLY during active window
    schedule_labels = {
        "sakura": "1–5 月花季每週自動更新",
        "fireworks": "5–9 月花火季每週自動更新",
        "autumn": "9–12 月紅葉季每週自動更新",
    }
    for cid, months in ACTIVE_MONTHS.items():
        is_active = month in months
        prev = prev_cats.get(cid) or {}
        categories[cid] = {
            "cadence": "weekly_in_season",
            "cadence_label": schedule_labels[cid],
            "active": is_active,
            "active_months": sorted(months),
            "synced_at": today_iso if is_active else (prev.get("synced_at") or today_iso),
            "items": [],
        }

    payload = {
        "version": 2,
        "synced_at": now.replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "month": month,
        "categories": categories,
    }
    if not args.dry_run:
        rendered = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
        for rel in ("data/seasonal-live.json", "dist/seasonal-live.json"):
            (ROOT / rel).write_text(rendered, encoding="utf-8")

    by_city = defaultdict(int)
    for item in categories["concerts"]["items"]:
        by_city[item["city_id"]] += 1
    print(json.dumps({
        "synced_at": today_iso,
        "month": month,
        "concerts_total": len(categories["concerts"]["items"]),
        "concerts_by_city": dict(by_city),
        "active_seasons": [k for k, v in categories.items() if v["active"]],
    }, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
