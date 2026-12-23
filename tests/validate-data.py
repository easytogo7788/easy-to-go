#!/usr/bin/env python3
"""Validate both city catalogs and their full real-image/ledger contract."""
import json
import os
import glob

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ALLOWED = {
    "CC0", "Public domain",
    "CC BY 2.0", "CC BY 2.5", "CC BY 3.0", "CC BY 4.0",
    "CC BY-SA 2.0", "CC BY-SA 2.5", "CC BY-SA 3.0", "CC BY-SA 3.0 de", "CC BY-SA 4.0",
}

def main():
    all_ids, all_urls, total = set(), set(), 0
    with open(os.path.join(ROOT, "dist", "cities.json"), encoding="utf-8") as f: cities = json.load(f)["cities"]
    for city_data in cities:
        city = city_data["id"]
        with open(os.path.join(ROOT, "dist", f"{city}-places.json"), encoding="utf-8") as f: places = json.load(f)
        with open(os.path.join(ROOT, "data", f"{city}-image-ledger.json"), encoding="utf-8") as f: ledger = json.load(f).get("entries", {})
        assert len(places) == len(ledger), f"{city}: catalog and ledger counts differ"
        for p in places:
            pid = p["id"]; assert pid not in all_ids, f"Duplicate ID: {pid}"; all_ids.add(pid)
            assert p.get("city_id") == city, f"{pid}: mismatched city_id"
            for field in ("name_zh_hant", "area", "planning_area", "tags", "stay_minutes", "reason", "map_query", "image"):
                assert p.get(field), f"{pid} missing required field {field}"
            img = p["image"]
            assert img == ledger.get(pid), f"{pid}: catalog image must exactly match ledger"
            assert img["kind"] in ("real", "mood") and img["license"] in ALLOWED, f"{pid}: unsafe/non-real image"
            assert img["url"].endswith(".webp") and img["url"].startswith("assets/locations/"), f"{pid}: non-local WebP"
            assert img["url"] not in all_urls, f"{pid}: reused image"; all_urls.add(img["url"])
            assert os.path.isfile(os.path.join(ROOT, "dist", img["url"])), f"{pid} missing image file"
            assert (img["width"], img["height"]) == (640, 360), f"{pid}: invalid dimensions"
            assert img.get("source_url") and img.get("original_url") and img.get("license_url") and img.get("credit"), f"{pid}: incomplete attribution"
            assert not img.get("pending_reason"), f"{pid}: no pending images allowed"
            total += 1
    with open(os.path.join(ROOT, "dist", "tokyo-archived-places.json"), encoding="utf-8") as f: archived = json.load(f)
    assert not any(p["id"] in all_ids for p in archived), "Archived ID overlaps active catalog"
    assert len(all_ids) == total == len(all_urls), "active image/ID count mismatch"
    with open(os.path.join(ROOT, "dist", "halfday-routes.json"), encoding="utf-8") as f: routes = json.load(f)
    routes = routes if isinstance(routes, list) else routes.get("routes", [])
    for route in routes:
        for field in ("fit_for", "best_time", "tip"):
            assert str(route.get(field) or "").strip(), f"{route.get('id')}: missing route {field}"
    for path in glob.glob(os.path.join(ROOT, "dist", "*", "index.html")):
        with open(path, encoding="utf-8") as f: html = f.read()
        assert "<strong>適合誰：</strong></p>" not in html, f"{path}: empty route fit_for rendered"
    print(f"Data validation passed: {total} active real-image places across {len(cities)} cities, {len(archived)} archived.")

if __name__ == "__main__": main()
