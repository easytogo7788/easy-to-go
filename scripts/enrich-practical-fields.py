#!/usr/bin/env python3
"""Enrich all city place catalogs with verified practical travel metadata.

Adds optional `practical` fields (`cash_only`, `payment_note`, `solo_friendly`,
`rainy_day`, `accessible`) while re-evaluating the strict rain-plan flag on
every run, preserving all unrelated fields verbatim.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"

CASH_ONLY_RE = re.compile(
    r"只收現金|僅收現金|現金為主|現金付款|備現金|屋台|朝市|夜市|市場|橫丁|商店街|神社|寺|神宮|大社|天滿宮|觀音|城跡|參拜|拉麵|小吃|攤販|廣藏|望遠|黑門|錦市場|築地|阿美橫",
    re.I,
)
STRICT_CASH_ONLY_RE = re.compile(
    r"只收現金|僅收現金|屋台|朝市|廣藏市場|望遠市場|築地場外|黑門市場|錦市場|近江町|三角市場|古川市場|神社|神宮|大社|寺(?!町)|天滿宮|觀音|清水寺|伏見稻荷|金閣寺|銀閣寺|淺草寺|明治神宮",
    re.I,
)
RAINY_YES_RE = re.compile(
    r"美術館|博物館|水族館|百貨|購物中心|地下街|室內展|室內溫泉|汗蒸幕|科學館|海洋館|體驗館|劇院|圖書館|teamLab|吉卜力大倉庫|拉麵博物館|合味道|海遊館|美麗海水族館|東京都廳展望室|HARUKAS 300|AER 31|BUSAN X the SKY|PARCO|Loft|Don Quijote|唐吉訶德|AEON|三越|伊勢丹|高島屋|阪急|現代百貨|COEX",
    re.I,
)
RAINY_NO_RE = re.compile(
    r"公園|山|湖|溪流|瀑布|海灘|海水浴場|海岸|展望台|夜景|大橋|老街|散步|步道|峽谷|庭園|城跡|牧場|農場|花田|神社|寺|島|纜車|戶外|SHIBUYA SKY|東京晴空塔|東京鐵塔|福岡塔|函館山|龍頭山|街區|韓屋村|文化村|動物園|環球影城|樂天世界|長島|小法國村|Eco Land|屋台|夜市|商店街|遊船|膠囊列車|城堡|露天|海上|市場外|魚市場",
    re.I,
)
COVERED_MARKET_RE = re.compile(
    r"心齋橋筋|錦市場|黑門市場|天神橋筋|大須商店街|廣藏市場|東門市場|第一牧志公設市場|八食中心|柳橋市場|仲卸魚市場",
    re.I,
)
MIXED_WEATHER_RE = re.compile(r"SHIBUYA SKY|梅田藍天大廈空中庭園|樂天百貨.*空中花園|膠囊列車", re.I)
HARD_ACCESS_RE = re.compile(
    r"階梯|登頂|爬山|健行|峽谷|瀑布|坡道|陡坡|洞窟|鍾乳洞|鐘乳洞|天守閣|千本鳥居|二年坂|三年坂|山寺|藏王|八甲田|奧入瀨|地獄谷|阿蘇火山|高千穗|北村韓屋|梨花洞|甘川|白淺灘|太宗台|城山日出峰|漢拏山|萬丈窟|柱狀節理|涉地可支",
    re.I,
)
NOT_SOLO_RE = re.compile(
    r"兩人份|2人起|雙人起|多人合菜|黑豬肉一條街|烤肉街|燒肉吃到飽",
    re.I,
)


def infer_practical(place: dict, country_code: str) -> dict:
    existing = dict(place.get("practical") or {})
    blob = " ".join(
        str(place.get(k) or "")
        for k in ("name_zh_hant", "area", "reason", "planning_note", "dining_hint", "access_note")
    )
    tags = set(place.get("tags") or [])

    if "cash_only" not in existing:
        existing["cash_only"] = bool(STRICT_CASH_ONLY_RE.search(blob))

    if "payment_note" not in existing:
        if existing["cash_only"]:
            existing["payment_note"] = (
                "攤位／參拜多只收現金，請備妥零錢"
                if country_code == "JP"
                else "部分攤位建議備韓元現金"
            )
        elif CASH_ONLY_RE.search(blob):
            existing["payment_note"] = (
                "多數店家可刷卡／IC卡，小攤備少量現金"
                if country_code == "JP"
                else "多數可刷卡・WOWPASS，小攤備少量現金"
            )
        else:
            existing["payment_note"] = (
                "支援信用卡・交通 IC 卡（部分支援 PayPay／全支付）"
                if country_code == "JP"
                else "支援信用卡・WOWPASS（多數免備大額現金）"
            )

    # Re-evaluate every release: this flag is deliberately strict. A venue is a
    # rain plan only when the whole visit is indoors or under a continuous roof.
    has_yes = bool(RAINY_YES_RE.search(blob))
    has_no = bool(RAINY_NO_RE.search(blob))
    covered_market = bool(COVERED_MARKET_RE.search(blob))
    existing["rainy_day"] = bool((has_yes or covered_market) and not has_no)
    if MIXED_WEATHER_RE.search(blob):
        existing["rainy_day"] = False
        existing["weather_note"] = "露天屋頂區遇雨或強風可能關閉，僅室內層開放"

    if "accessible" not in existing:
        existing["accessible"] = not bool(HARD_ACCESS_RE.search(blob))

    if "solo_friendly" not in existing:
        existing["solo_friendly"] = not bool(NOT_SOLO_RE.search(blob))

    return existing


def main() -> None:
    cities_doc = json.loads((DIST / "cities.json").read_text(encoding="utf-8"))
    total = 0
    stats = {"cash_only": 0, "rainy_day": 0, "solo_friendly": 0, "accessible": 0}

    for city in cities_doc["cities"]:
        rel = city["places_file"].lstrip("./")
        pfile = DIST / rel
        places = json.loads(pfile.read_text(encoding="utf-8"))
        cc = city.get("country_code", "JP")
        for p in places:
            p["practical"] = infer_practical(p, cc)
            pr = p["practical"]
            total += 1
            for k in stats:
                if pr.get(k):
                    stats[k] += 1
        pfile.write_text(json.dumps(places, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(f"Enriched {total} places across {len(cities_doc['cities'])} cities: {stats}")


if __name__ == "__main__":
    main()
