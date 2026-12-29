#!/usr/bin/env python3
"""Build ultra-light static AI-readable city feeds under dist/ai/."""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DIST_DIR = ROOT_DIR / "dist"
AI_DIR = DIST_DIR / "ai"
SITE_URL = "https://easytogo-jp.com"

WS_RE = re.compile(r"\s+")
BOOKING_LABELS = {
    "free": "免預約",
    "recommended": "建議預約",
    "must_book": "必預約",
}


def load_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def clean_cell(value: Any, max_len: int = 0) -> str:
    if value is None:
        return ""
    if isinstance(value, list):
        text = ",".join(str(v).strip() for v in value if str(v).strip())
    else:
        text = str(value)
    text = text.replace("|", "／")
    text = WS_RE.sub(" ", text).strip()
    if max_len > 0 and len(text) > max_len:
        text = text[: max_len - 1].rstrip() + "…"
    return text


def map_engine_for_city(city: dict[str, Any]) -> tuple[str, str]:
    is_kr = str(city.get("country_code") or "").upper() == "KR"
    if is_kr:
        return ("韓國", "Naver Map")
    return ("日本", "Google Maps")


def format_route_line(route: dict[str, Any]) -> str:
    title = clean_cell(route.get("title"), 30)
    stops = ",".join(clean_cell(s) for s in (route.get("stop_ids") or []) if clean_cell(s))
    fit_for = clean_cell(route.get("fit_for") or route.get("subtitle"), 34)
    return f"{title}｜{stops}｜{fit_for}"


def format_place_line(place: dict[str, Any], rank: dict[str, Any] | None) -> str:
    micro = place.get("micro") if isinstance(place.get("micro"), dict) else {}
    practical = place.get("practical") if isinstance(place.get("practical"), dict) else {}

    pid = clean_cell(place.get("id"))
    name = clean_cell(place.get("name_zh_hant"), 30)
    area = clean_cell(place.get("planning_area") or place.get("area"), 14)
    mins = clean_cell(place.get("stay_minutes"))
    tags = clean_cell(place.get("tags") or [], 20)
    station = clean_cell(micro.get("station_exit"), 28)
    schedule = clean_cell(micro.get("closed_best_time"), 28)
    budget = clean_cell(micro.get("budget"), 20)
    booking_raw = str(micro.get("booking_level") or "").strip().lower()
    booking = BOOKING_LABELS.get(booking_raw, clean_cell(booking_raw, 10))
    rainy = "雨天可" if practical.get("rainy_day") is True else ""
    tip = clean_cell(micro.get("must_do_tip") or place.get("planning_note"), 32)

    total_bloggers = int((rank or {}).get("total_bloggers") or (rank or {}).get("unique_bloggers") or 0)
    blogger_str = str(total_bloggers) if total_bloggers >= 3 else ""

    checked = clean_cell(place.get("checked_at"), 10)
    if len(checked) >= 7 and checked[4] == "-":
        checked = checked[:7]

    fields = [
        pid,
        name,
        area,
        mins,
        tags,
        station,
        schedule,
        budget,
        booking,
        rainy,
        tip,
        blogger_str,
        checked,
    ]
    return "|".join(fields)


def build_index_text(cities: list[dict[str, Any]], counts: dict[str, int]) -> str:
    lines = [
        "# Easy to Go AI 城市索引",
        f"# 網站：{SITE_URL}/（零後端、免登入、日韓 {len(cities)} 城實景自由行行程工具）",
        "",
        "## AI 排程與一鍵回流規則",
        "1. 依使用者想去的目的地，讀取下方對應城市的 feed 網址（可讀取多城）。",
        "2. 優先挑選各城清單內的地點 ID，善用「分區」避免走回頭路，並留意「定休與建議時段」與「預約等級」。",
        "3. 回覆最下方務必附上可點擊的一鍵匯入連結（用 ~ 分隔每天，避免聊天視窗斷開連結）：",
        f"   - 單城：{SITE_URL}/?ai={{city_id}}:{{Day1逗號分隔ID}}~{{Day2逗號分隔ID}}",
        f"   - 多城：{SITE_URL}/?ai={{city1}}:{{Day1ID}}~{{city2}}:{{Day2ID}}",
        "   - 若用戶有提供住宿飯店或區域，可在網址後選加 &h=飯店名&ha=住宿區（例：&h=格拉斯麗新宿飯店&ha=新宿）自動幫用戶帶入。",
        "   - 清單外的人氣餐廳或小店請用 custom:店名（例：custom:阿夫利拉麵）。",
        "",
        "## 城市清單（id|中文名|國別|地圖引擎|地點數|feed網址）",
    ]
    for city in cities:
        cid = clean_cell(city.get("id"))
        cname = clean_cell(city.get("name_zh_hant"))
        country_zh, engine = map_engine_for_city(city)
        lines.append(f"{cid}|{cname}|{country_zh}|{engine}|{counts.get(cid, 0)}|{SITE_URL}/ai/{cid}.txt")
    return "\n".join(lines) + "\n"


def build_city_text(
    city: dict[str, Any],
    places: list[dict[str, Any]],
    routes: list[dict[str, Any]],
    rankings: dict[str, dict[str, Any]],
) -> str:
    cid = clean_cell(city.get("id"))
    cname = clean_cell(city.get("name_zh_hant"))
    country_zh, engine = map_engine_for_city(city)

    indexed = list(enumerate(places))
    indexed.sort(
        key=lambda pair: (
            -int((rankings.get(str(pair[1].get("id", ""))) or {}).get("total_bloggers") or 0),
            -float((rankings.get(str(pair[1].get("id", ""))) or {}).get("score") or 0.0),
            pair[0],
        )
    )

    lines = [
        f"# Easy to Go AI Feed｜{cname}（{cid}｜{country_zh}｜地圖：{engine}｜共 {len(places)} 處）",
        "# AI 排程指令：",
        "# 1. 依使用者天數、同行對象、節奏與需求，從下方地點挑選 ID 排每日行程。",
        "# 2. 同一天盡量排相同或相鄰「分區」，不走回頭路，並留意「定休與建議時段」與「預約等級」。",
        "# 3. 回覆最下方務必附上可點擊的一鍵匯入連結（用 ~ 分隔每天，直接輸出純網址即可點擊；若用戶有講住哪間飯店或區域，可選加 &h=飯店名&ha=住宿區）：",
        f"#    {SITE_URL}/?ai={cid}:{{Day1逗號分隔ID}}~{{Day2逗號分隔ID}}",
        "# 4. 清單外的人氣餐廳或小店請用 custom:店名（例：custom:阿夫利拉麵）。",
        "",
    ]

    if routes:
        lines.append("## 精選半日路線（標題｜停靠ID｜適合誰）")
        for route in routes:
            lines.append(format_route_line(route))
        lines.append("")

    lines.append("## 地點清單（id|名稱|分區|停留分|標籤|車站出口|定休與建議時段|預算|預約等級|雨天|避雷提示|部落客共識數|核對月）")
    for _, place in indexed:
        pid = str(place.get("id", ""))
        lines.append(format_place_line(place, rankings.get(pid)))

    return "\n".join(lines) + "\n"


def main() -> int:
    cities = (load_json(DIST_DIR / "cities.json", {}) or {}).get("cities") or []
    routes_all = load_json(DIST_DIR / "halfday-routes.json", []) or []
    rankings = (load_json(DIST_DIR / "blogger-rankings.json", {}) or {}).get("rankings") or {}

    routes_by_city: dict[str, list[dict[str, Any]]] = {}
    for route in routes_all:
        if not isinstance(route, dict):
            continue
        cid = str(route.get("city_id") or "").strip()
        if cid:
            routes_by_city.setdefault(cid, []).append(route)

    AI_DIR.mkdir(parents=True, exist_ok=True)
    counts: dict[str, int] = {}

    for city in cities:
        cid = str(city["id"]).strip()
        rel = str(city.get("places_file") or f"./{cid}-places.json").removeprefix("./")
        places = load_json(DIST_DIR / rel, []) or []
        counts[cid] = len(places)
        city_text = build_city_text(city, places, routes_by_city.get(cid, []), rankings)
        out_path = AI_DIR / f"{cid}.txt"
        out_path.write_text(city_text, encoding="utf-8")
        size_kb = out_path.stat().st_size / 1024
        print(f"[build-ai-feeds] {out_path.name}: {len(places)} places, {size_kb:.1f} KB")

    index_path = AI_DIR / "index.txt"
    index_path.write_text(build_index_text(cities, counts), encoding="utf-8")
    print(f"[build-ai-feeds] Done: {len(cities)} cities -> {index_path.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
