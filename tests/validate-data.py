#!/usr/bin/env python3
"""Validate catalog schema, image file existence, dimensions, and license ledger consistency."""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLACES_PATH = os.path.join(ROOT, "dist", "tokyo-places.json")
ARCHIVED_PATH = os.path.join(ROOT, "dist", "tokyo-archived-places.json")
LEDGER_PATH = os.path.join(ROOT, "data", "tokyo-image-ledger.json")

ALLOWED_REAL_LICENSES = {"CC0", "Public domain", "CC BY 2.0", "CC BY 2.5", "CC BY 3.0", "CC BY 4.0"}

def main():
    with open(PLACES_PATH, encoding="utf-8") as f:
        places = json.load(f)
    with open(ARCHIVED_PATH, encoding="utf-8") as f:
        archived = json.load(f)
    with open(LEDGER_PATH, encoding="utf-8") as f:
        ledger = json.load(f).get("entries", {})

    assert len(places) == 80, f"Expected 80 places, got {len(places)}"
    seen_ids = set()
    real_count = 0
    illus_count = 0

    for p in places:
        pid = p["id"]
        assert pid not in seen_ids, f"Duplicate ID: {pid}"
        seen_ids.add(pid)
        for field in ("name_zh_hant", "area", "planning_area", "tags", "stay_minutes", "reason", "map_query", "image"):
            assert p.get(field), f"{pid} missing required field {field}"

        img = p["image"]
        img_path = os.path.join(ROOT, "dist", img["url"])
        assert os.path.isfile(img_path), f"{pid} missing image file {img_path}"
        assert img.get("width") == 640 and img.get("height") == 360, f"{pid} invalid dims {img.get('width')}x{img.get('height')}"
        assert img.get("source_url") and img.get("license_url") and img.get("credit"), f"{pid} missing attribution fields"

        if img["kind"] == "real":
            real_count += 1
            assert img["license"] in ALLOWED_REAL_LICENSES, f"{pid} disallowed license {img['license']}"
            assert not img.get("pending_reason"), f"{pid} real image should not have pending_reason"
        else:
            illus_count += 1
            assert img.get("pending_reason"), f"{pid} illustrative image missing pending_reason"

        assert pid in ledger, f"{pid} missing from image ledger"
        assert ledger[pid]["url"] == img["url"] and ledger[pid]["kind"] == img["kind"], f"{pid} ledger mismatch"

    for p in archived:
        assert p["id"] not in seen_ids, f"Archived ID overlaps active catalog: {p['id']}"

    print(f"Data validation passed: {len(places)} active ({real_count} real, {illus_count} illustrative), {len(archived)} archived.")

if __name__ == "__main__":
    main()
