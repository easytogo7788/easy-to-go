#!/usr/bin/env python3
"""Ensure every active card image remains a compact local WebP asset."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PLACES = json.loads((ROOT / "dist" / "tokyo-places.json").read_text(encoding="utf-8"))
LEDGER = json.loads((ROOT / "data" / "tokyo-image-ledger.json").read_text(encoding="utf-8"))["entries"]


def main():
    assert len(PLACES) == 80
    seen = set()
    for place in PLACES:
        place_id = place["id"]
        image = place["image"]
        assert image == LEDGER[place_id], f"{place_id}: catalog and ledger image differ"
        assert image["url"].startswith("assets/locations/"), f"{place_id}: not a location asset"
        assert image["url"].endswith(".webp"), f"{place_id}: image must be WebP"
        asset = ROOT / "dist" / image["url"]
        assert asset.is_file(), f"{place_id}: missing local asset"
        raw = asset.read_bytes()
        assert raw[:4] == b"RIFF" and raw[8:12] == b"WEBP", f"{place_id}: invalid WebP signature"
        assert len(raw) == image["bytes"], f"{place_id}: incorrect stored byte count"
        assert len(raw) <= 160_000, f"{place_id}: image exceeds 160KB"
        seen.add(image["url"])
    assert len(seen) == 80, "every active place needs its own image file"
    print(f"Image assets validated: {len(seen)} local WebP files for {len(PLACES)} active places.")


if __name__ == "__main__":
    main()
