#!/usr/bin/env python3
"""Convert the preliminary JPEG location cards to compact local WebP files."""
import json
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PLACES_PATH = ROOT / "dist" / "tokyo-places.json"
LEDGER_PATH = ROOT / "data" / "tokyo-image-ledger.json"
MAX_BYTES = 160_000
QUALITY_STEPS = (82, 74, 66)


def encode(source: Path, destination: Path) -> None:
    for quality in QUALITY_STEPS:
        subprocess.run([
            "ffmpeg", "-loglevel", "error", "-y", "-i", str(source),
            "-vf", "scale=640:360",
            "-frames:v", "1", "-c:v", "libwebp", "-q:v", str(quality),
            "-compression_level", "6", str(destination),
        ], check=True)
        if destination.stat().st_size <= MAX_BYTES:
            return
    raise RuntimeError(f"{source.name}: WebP exceeds {MAX_BYTES} bytes")


def main() -> None:
    if not shutil.which("ffmpeg"):
        raise RuntimeError("ffmpeg is required to create the local WebP assets")
    places = json.loads(PLACES_PATH.read_text(encoding="utf-8"))
    ledger_doc = json.loads(LEDGER_PATH.read_text(encoding="utf-8"))
    ledger = ledger_doc["entries"]
    converted = []

    for place in places:
        image = place["image"]
        if not image["url"].endswith(".jpg"):
            continue
        old_url = image["url"]
        source = ROOT / "dist" / old_url
        new_url = old_url[:-4] + ".webp"
        destination = ROOT / "dist" / new_url
        encode(source, destination)
        updated = dict(image)
        updated["url"] = new_url
        updated["bytes"] = destination.stat().st_size
        updated["license_note"] = "照片已裁切／縮放為 640 × 360，並轉為 WebP。"
        place["image"] = updated
        ledger[place["id"]] = dict(updated)
        source.unlink()
        converted.append(place["id"])

    PLACES_PATH.write_text(json.dumps(places, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    LEDGER_PATH.write_text(json.dumps(ledger_doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Converted {len(converted)} JPEG location images to WebP: {', '.join(converted)}")


if __name__ == "__main__":
    main()
