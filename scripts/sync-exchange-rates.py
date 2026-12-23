#!/usr/bin/env python3
"""Fetch weekly JPY->TWD and KRW->TWD reference exchange rates into dist/exchange-rates.json.

Uses open.er-api.com (no API key required). Fails safely by preserving the existing
dist/exchange-rates.json if network access is unavailable or responses are malformed.
"""
from __future__ import annotations

import datetime as dt
import json
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = ROOT / "dist" / "exchange-rates.json"
TIMEOUT = 15


def fetch_twd_rate(base: str) -> float:
    url = f"https://open.er-api.com/v6/latest/{base}"
    req = urllib.request.Request(url, headers={"User-Agent": "EasyToGoRateSync/1.0"})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    rate = float((data.get("rates") or {}).get("TWD") or 0)
    if rate <= 0:
        raise ValueError(f"Invalid TWD rate for {base}: {rate}")
    return rate


def main() -> int:
    try:
        jpy_twd = round(fetch_twd_rate("JPY"), 4)
        krw_twd = round(fetch_twd_rate("KRW"), 5)
        if not (0.10 <= jpy_twd <= 0.45) or not (0.01 <= krw_twd <= 0.05):
            raise ValueError(f"Sanity check failed: JPY_TWD={jpy_twd}, KRW_TWD={krw_twd}")
        payload = {
            "updated_at": dt.date.today().isoformat(),
            "JPY_TWD": jpy_twd,
            "KRW_TWD": krw_twd,
            "source": "ExchangeRate-API 公開參考匯率（每週自動更新）",
        }
        OUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"Updated exchange rates: JPY_TWD={jpy_twd}, KRW_TWD={krw_twd} ({payload['updated_at']})")
        return 0
    except Exception as exc:
        print(f"Warning: exchange rate sync skipped ({exc}); keeping existing {OUT_PATH.name}.", file=sys.stderr)
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
