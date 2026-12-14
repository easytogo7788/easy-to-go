#!/usr/bin/env python3
"""Validate both city catalogs and their full real-image/ledger contract."""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ALLOWED = {"CC0", "Public domain", "CC BY 2.0", "CC BY 2.5", "CC BY 3.0", "CC BY 4.0"}

def main():
    all_ids, all_urls, total = set(), set(), 0
    for city in ("tokyo", "osaka"):
        with open(os.path.join(ROOT, "dist", f"{city}-places.json"), encoding="utf-8") as f: places = json.load(f)
        with open(os.path.join(ROOT, "data", f"{city}-image-ledger.json"), encoding="utf-8") as f: ledger = json.load(f).get("entries", {})
        assert len(places) == len(ledger) == 80, f"{city}: expected 80 places and ledger entries"
        for p in places:
            pid = p["id"]; assert pid not in all_ids, f"Duplicate ID: {pid}"; all_ids.add(pid)
            for field in ("name_zh_hant", "area", "planning_area", "tags", "stay_minutes", "reason", "map_query", "image"):
                assert p.get(field), f"{pid} missing required field {field}"
            img = p["image"]
            assert img == ledger.get(pid), f"{pid}: catalog image must exactly match ledger"
            assert img["kind"] == "real" and img["license"] in ALLOWED, f"{pid}: unsafe/non-real image"
            assert img["url"].endswith(".webp") and img["url"].startswith("assets/locations/"), f"{pid}: non-local WebP"
            assert img["url"] not in all_urls, f"{pid}: reused image"; all_urls.add(img["url"])
            assert os.path.isfile(os.path.join(ROOT, "dist", img["url"])), f"{pid} missing image file"
            assert (img["width"], img["height"]) == (640, 360), f"{pid}: invalid dimensions"
            assert img.get("source_url") and img.get("original_url") and img.get("license_url") and img.get("credit"), f"{pid}: incomplete attribution"
            assert not img.get("pending_reason"), f"{pid}: no pending images allowed"
            total += 1
    with open(os.path.join(ROOT, "dist", "tokyo-archived-places.json"), encoding="utf-8") as f: archived = json.load(f)
    assert not any(p["id"] in all_ids for p in archived), "Archived ID overlaps active catalog"
    for city, expected in (("fukuoka", 50), ("okinawa", 50)):
        with open(os.path.join(ROOT, "dist", f"{city}-places.json"), encoding="utf-8") as f: extra = json.load(f)
        assert len(extra) == expected, f"{city}: expected {expected} places"
        assert all(p.get("city_id") == city and p.get("checked_at") == "2026-12-14" and isinstance(p.get("source_urls"), list) for p in extra)
        assert not any(p["id"] in all_ids for p in extra), f"{city}: duplicate ID"
        all_ids.update(p["id"] for p in extra)
    print(f"Data validation passed: {len(all_ids)} active (160 real + 100 pending local images), {len(archived)} archived.")

if __name__ == "__main__": main()
