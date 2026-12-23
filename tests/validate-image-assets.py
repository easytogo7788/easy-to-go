#!/usr/bin/env python3
"""Ensure every active city card has one compact, audited local WebP."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ALLOWED = {
    "CC0", "Public domain",
    "CC BY 2.0", "CC BY 2.5", "CC BY 3.0", "CC BY 4.0",
    "CC BY-SA 2.0", "CC BY-SA 2.5", "CC BY-SA 3.0", "CC BY-SA 3.0 de", "CC BY-SA 4.0",
}
LICENSE_URLS = {
    "CC0": "https://creativecommons.org/publicdomain/zero/1.0/",
    "Public domain": "https://creativecommons.org/publicdomain/mark/1.0/",
    "CC BY 2.0": "https://creativecommons.org/licenses/by/2.0/",
    "CC BY 2.5": "https://creativecommons.org/licenses/by/2.5/",
    "CC BY 3.0": "https://creativecommons.org/licenses/by/3.0/",
    "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/",
    "CC BY-SA 2.0": "https://creativecommons.org/licenses/by-sa/2.0/",
    "CC BY-SA 2.5": "https://creativecommons.org/licenses/by-sa/2.5/",
    "CC BY-SA 3.0": "https://creativecommons.org/licenses/by-sa/3.0/",
    "CC BY-SA 3.0 de": "https://creativecommons.org/licenses/by-sa/3.0/de/",
    "CC BY-SA 4.0": "https://creativecommons.org/licenses/by-sa/4.0/",
}

def webp_dimensions(raw):
    """Read dimensions from a simple RIFF WebP without optional image packages."""
    assert raw[:4] == b"RIFF" and raw[8:12] == b"WEBP", "invalid WebP signature"
    pos = 12
    while pos + 8 <= len(raw):
        kind, size = raw[pos:pos + 4], int.from_bytes(raw[pos + 4:pos + 8], "little")
        body = raw[pos + 8:pos + 8 + size]
        if kind == b"VP8X": return int.from_bytes(body[4:7], "little") + 1, int.from_bytes(body[7:10], "little") + 1
        if kind == b"VP8 " and body[3:6] == b"\x9d\x01\x2a": return int.from_bytes(body[6:8], "little") & 0x3fff, int.from_bytes(body[8:10], "little") & 0x3fff
        if kind == b"VP8L" and body[:1] == b"\x2f":
            bits = int.from_bytes(body[1:5], "little"); return (bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1
        pos += 8 + size + (size % 2)
    raise AssertionError("missing WebP image chunk")

def main():
    places, ledgers = [], {}
    cities = json.loads((ROOT / "dist" / "cities.json").read_text(encoding="utf-8"))["cities"]
    for city_data in cities:
        city = city_data["id"]
        catalog = json.loads((ROOT / "dist" / f"{city}-places.json").read_text(encoding="utf-8"))
        ledger = json.loads((ROOT / "data" / f"{city}-image-ledger.json").read_text(encoding="utf-8"))["entries"]
        assert len(catalog) == len(ledger), f"{city}: catalog and ledger counts differ"
        assert all(p.get("city_id") == city for p in catalog), f"{city}: mismatched city_id"
        places.extend(catalog); ledgers.update(ledger)
    seen, hashes = set(), set()
    for place in places:
        pid, image = place["id"], place["image"]
        assert image == ledgers[pid], f"{pid}: catalog and ledger image differ"
        assert image["kind"] in ("real", "mood") and image["license"] in ALLOWED, f"{pid}: unsafe/non-real image"
        assert image["license_url"] == LICENSE_URLS[image["license"]], f"{pid}: non-canonical license URL"
        assert image["url"].startswith("assets/locations/") and image["url"].endswith(".webp"), f"{pid}: not a local location WebP"
        assert image["url"] not in seen, f"{pid}: duplicate asset path"; seen.add(image["url"])
        asset = ROOT / "dist" / image["url"]; assert asset.is_file(), f"{pid}: missing local asset"
        raw = asset.read_bytes()
        digest = hashlib.sha256(raw).hexdigest()
        assert digest not in hashes, f"{pid}: duplicate file bytes"; hashes.add(digest)
        assert len(raw) == image["bytes"] <= 160_000, f"{pid}: incorrect or oversized asset"
        assert webp_dimensions(raw) == (640, 360), f"{pid}: file dimensions are not 640x360"
        assert image["width"] == 640 and image["height"] == 360, f"{pid}: ledger dimensions invalid"
        for field in ("source_url", "original_url", "credit", "subject", "risk"): assert image.get(field), f"{pid}: missing {field}"
    assert len(seen) == len(places) == len(hashes)
    print(f"Image assets validated: {len(seen)} unique local 640x360 WebP files for {len(places)} active places.")

if __name__ == "__main__": main()
