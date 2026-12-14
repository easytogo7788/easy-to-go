#!/usr/bin/env python3
"""Export and audit the pre-publication 80-place Tokyo review list."""

from __future__ import annotations

import csv
import json
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / "dist" / "tokyo-places.json"
EXPANSION = ROOT / "research" / "tokyo-32-expansion-candidates.md"
OUT_CSV = ROOT / "docs" / "東京80個目的地審閱清單.csv"
OUT_AUDIT = ROOT / "docs" / "東京80個目的地審核結果.json"
EXCLUDED_IDS = {"tokyo-04", "tokyo-44"}
ALLOWED_TAGS = {
    "美食必吃", "逛街購物", "文青散步", "經典景點",
    "夜景・展望台", "動漫・遊戲", "親子景點", "美術館・展覽",
}


def parse_expansion(markdown: str) -> list[dict[str, str | list[str]]]:
    rows = []
    for line in markdown.splitlines():
        if not re.match(r"^\|\s*\d+\s*\|", line):
            continue
        fields = [cell.strip() for cell in line.strip().strip("|").split("|")]
        if len(fields) != 10:
            raise ValueError(f"新增候選表欄位數不正確：{line}")
        number, name, area, tags, stay, reason, reservation, official, source, planning_area = fields
        rows.append({
            "number": number,
            "name": name,
            "area": area,
            "tags": [tag.strip() for tag in tags.split("、") if tag.strip()],
            "stay_minutes": stay,
            "reason": reason,
            "reservation": reservation,
            "official_url": official,
            "source_url": source,
            "planning_area": planning_area,
        })
    return rows


def main() -> None:
    catalog = json.loads(CATALOG.read_text(encoding="utf-8"))
    existing = [p for p in catalog if p["id"] not in EXCLUDED_IDS]
    expansion = parse_expansion(EXPANSION.read_text(encoding="utf-8"))

    issues: list[str] = []
    names = [p["name_zh_hant"] for p in existing] + [str(p["name"]) for p in expansion]
    duplicate_names = sorted({name for name in names if names.count(name) > 1})
    if duplicate_names:
        issues.append("名稱重複：" + "、".join(duplicate_names))

    all_tags = []
    for place in existing:
        all_tags.extend(place["tags"])
        if not place.get("source_urls"):
            issues.append(f"既有地點缺攻略來源：{place['name_zh_hant']}")
    for place in expansion:
        tags = place["tags"]
        all_tags.extend(tags)
        invalid = sorted(set(tags) - ALLOWED_TAGS)
        if invalid:
            issues.append(f"新增地點標籤不在固定8類：{place['name']}（{'、'.join(invalid)}）")
        if not str(place["source_url"]).startswith("http"):
            issues.append(f"新增地點缺攻略來源：{place['name']}")
        if place["reservation"] == "是" and not str(place["official_url"]).startswith("http"):
            issues.append(f"需預約但缺官方連結：{place['name']}")

    if len(existing) != 48:
        issues.append(f"既有公開地點應為48，實際為{len(existing)}")
    if len(expansion) != 32:
        issues.append(f"新增候選應為32，實際為{len(expansion)}")

    tag_counts = Counter(all_tags)
    review_notes = []
    for tag in ("美食必吃", "動漫・遊戲"):
        if tag_counts[tag] < 10:
            review_notes.append(
                f"「{tag}」目前只有{tag_counts[tag]}個地點；若產品承諾每個標籤都能固定顯示 Top 10，應補足或調整標籤。"
            )
    if tag_counts["文青散步"] > 30:
        review_notes.append(
            f"「文青散步」有{tag_counts['文青散步']}個地點，需在最終上架前再逐項確認是否符合「書店、選物、職人小店、巷弄」的原始定義。"
        )

    records = []
    for idx, place in enumerate(existing, start=1):
        records.append({
            "序號": idx,
            "地點": place["name_zh_hant"],
            "固定標籤": "、".join(place["tags"]),
            "區域": place["area"],
            "狀態": "既有公開地點",
            "需預約": "待補",
            "官方連結": "待補",
            "攻略來源": "；".join(place["source_urls"]),
        })
    for place in expansion:
        records.append({
            "序號": len(records) + 1,
            "地點": place["name"],
            "固定標籤": "、".join(place["tags"]),
            "區域": place["area"],
            "狀態": "新增候選（未上架）",
            "需預約": place["reservation"],
            "官方連結": place["official_url"],
            "攻略來源": place["source_url"],
        })

    OUT_CSV.parent.mkdir(parents=True, exist_ok=True)
    with OUT_CSV.open("w", encoding="utf-8-sig", newline="") as output:
        writer = csv.DictWriter(output, fieldnames=list(records[0]))
        writer.writeheader()
        writer.writerows(records)

    audit = {
        "existing_public_places": len(existing),
        "new_candidates": len(expansion),
        "combined_places": len(records),
        "duplicate_names": duplicate_names,
        "invalid_data_issues": issues,
        "tag_counts": dict(sorted(tag_counts.items())),
        "product_review_notes": review_notes,
        "release_status": "待產品負責人審閱；不得合併到網站",
    }
    OUT_AUDIT.write_text(json.dumps(audit, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"csv": str(OUT_CSV), "audit": str(OUT_AUDIT), **audit}, ensure_ascii=False))


if __name__ == "__main__":
    main()
