#!/usr/bin/env python3
"""Audit Easy to Go's 710-place catalog, 52 routes, assets, and static SEO links.

Outputs:
- data/catalog-health-report.json
- data/micro-todo-top120.json (top priority places missing 5-field `micro` metadata)
- docs/CATALOG_HEALTH.md
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
DATA = ROOT / "data"
DOCS = ROOT / "docs"

BAD_TERMS = ["台灣博主", "博主熱度", "行前準備 Check", "實戰防雷快速篩選", "偏好加分", "排爆", "必搶票", "狂賺", "吃爆"]
JP_SUBWAY_TERMS = ["地鐵"]


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def main() -> int:
    cities = load_json(DIST / "cities.json")["cities"]
    routes_raw = load_json(DIST / "halfday-routes.json")
    routes = routes_raw if isinstance(routes_raw, list) else routes_raw.get("routes", [])
    rankings_doc = load_json(DIST / "blogger-rankings.json")
    rankings = rankings_doc.get("rankings") or rankings_doc.get("places") or {}

    all_places: list[dict[str, Any]] = []
    by_id: dict[str, dict[str, Any]] = {}
    referenced_images: set[str] = set()
    copy_flags: list[dict[str, str]] = []
    missing_micro: list[dict[str, Any]] = []

    for c in cities:
        cid = c["id"]
        places = load_json(DIST / c["places_file"].lstrip("./"))
        for p in places:
            all_places.append(p)
            by_id[p["id"]] = p
            img_url = (p.get("image") or {}).get("url")
            if img_url:
                referenced_images.add(img_url.lstrip("./"))
            if not p.get("micro"):
                r = rankings.get(p["id"]) or {}
                missing_micro.append({
                    "id": p["id"],
                    "city_id": cid,
                    "city": c["name_zh_hant"],
                    "name_zh_hant": p["name_zh_hant"],
                    "area": p.get("area", ""),
                    "score": float(r.get("score") or 0),
                    "total_bloggers": int(r.get("total_bloggers") or r.get("unique_bloggers") or 0),
                })
            for field in ("reason", "reservation_note", "planning_note"):
                val = str(p.get(field) or "")
                for term in BAD_TERMS:
                    if term in val:
                        copy_flags.append({"place_id": p["id"], "field": field, "term": term})

    missing_micro.sort(key=lambda x: (-x["total_bloggers"], -x["score"], x["id"]))
    top120 = missing_micro[:120]

    # Route integrity
    route_issues: list[dict[str, Any]] = []
    for rt in routes:
        stop_ids = rt.get("stop_ids") or []
        missing_stops = [sid for sid in stop_ids if sid not in by_id]
        stay_sum = sum(int(by_id[sid].get("stay_minutes") or 0) for sid in stop_ids if sid in by_id)
        declared = int(rt.get("total_stay_minutes") or 0)
        areas = [by_id[sid].get("planning_area") for sid in stop_ids if sid in by_id and by_id[sid].get("planning_area")]
        backtrack = any(i > 1 and areas[i] == areas[i - 2] and areas[i] != areas[i - 1] for i in range(len(areas)))
        empty_fields = [k for k in ("fit_for", "subtitle", "tip") if not str(rt.get(k) or "").strip()]
        if missing_stops or abs(stay_sum - declared) > 15 or empty_fields or backtrack:
            route_issues.append({
                "route_id": rt.get("id"),
                "city": rt.get("city"),
                "missing_stops": missing_stops,
                "stay_drift_minutes": stay_sum - declared,
                "empty_fields": empty_fields,
                "area_backtrack": backtrack,
            })

    # Asset weight & orphan check
    loc_dir = DIST / "assets" / "locations"
    heavy_images = []
    orphan_images = []
    for f in sorted(loc_dir.glob("*.webp")):
        rel = f"assets/locations/{f.name}"
        kb = round(f.stat().st_size / 1024, 1)
        if kb > 100:
            heavy_images.append({"file": rel, "kb": kb})
        if rel not in referenced_images:
            orphan_images.append(rel)

    # Static SEO broken relative link check
    broken_links = []
    for html_file in sorted(DIST.glob("*/index.html")):
        txt = html_file.read_text(encoding="utf-8")
        for m in re.finditer(r'(?:href|src)="([^"]+)"', txt):
            target = m.group(1)
            if target.startswith(("http://", "https://", "#", "mailto:", "data:")):
                continue
            clean = target.split("#", 1)[0].split("?", 1)[0]
            if not clean:
                continue
            resolved = (html_file.parent / clean).resolve()
            if not (resolved.exists() or (resolved / "index.html").exists()):
                broken_links.append({"page": str(html_file.relative_to(ROOT)), "target": target})

    report = {
        "total_cities": len(cities),
        "total_places": len(all_places),
        "micro_filled": len(all_places) - len(missing_micro),
        "micro_missing": len(missing_micro),
        "total_routes": len(routes),
        "route_issues_count": len(route_issues),
        "copy_flags_count": len(copy_flags),
        "heavy_images_over_100kb": len(heavy_images),
        "orphan_location_images": len(orphan_images),
        "broken_static_links": len(broken_links),
        "route_issues": route_issues,
        "copy_flags": copy_flags,
        "heavy_images_top15": sorted(heavy_images, key=lambda x: -x["kb"])[:15],
        "orphan_images_sample": orphan_images[:20],
        "broken_links": broken_links,
    }

    DATA.mkdir(parents=True, exist_ok=True)
    DOCS.mkdir(parents=True, exist_ok=True)
    (DATA / "catalog-health-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (DATA / "micro-todo-top120.json").write_text(json.dumps({"count": len(top120), "items": top120}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    md_lines = [
        "# Easy to Go 全站資料與圖資健康體檢報告",
        "",
        f"- 涵蓋規模：**{report['total_cities']} 城 / {report['total_places']} 地點 / {report['total_routes']} 條路線**",
        f"- 5 個微決策欄位（`micro`）：已補齊 **{report['micro_filled']}** 個、待補 **{report['micro_missing']}** 個（前 120 熱門點已匯出至 `data/micro-todo-top120.json`）",
        f"- 路線異常：{report['route_issues_count']} 筆",
        f"- 文案用語旗標：{report['copy_flags_count']} 筆",
        f"- 圖片超過 100KB：{report['heavy_images_over_100kb']} 張｜孤兒圖片：{report['orphan_location_images']} 張",
        f"- 靜態 SEO 頁斷鏈：{report['broken_static_links']} 筆",
        "",
    ]
    (DOCS / "CATALOG_HEALTH.md").write_text("\n".join(md_lines), encoding="utf-8")
    print(f"Catalog audit complete: {report['total_places']} places, {report['micro_filled']} micro filled, {report['broken_static_links']} broken static links, {report['copy_flags_count']} copy flags.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
