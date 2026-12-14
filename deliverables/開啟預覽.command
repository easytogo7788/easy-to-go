#!/bin/bash
set -e
cd "$(dirname "$0")/dist"
PORT=8766
open "http://127.0.0.1:${PORT}/"
python3 -m http.server "${PORT}" --bind 127.0.0.1
