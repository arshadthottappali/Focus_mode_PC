#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

VERSION="$(node -e "console.log(require('./manifest.json').version)")"
OUT_DIR="$ROOT_DIR/dist"
OUT_ZIP="$OUT_DIR/focus-mode-v${VERSION}.zip"

mkdir -p "$OUT_DIR"
rm -f "$OUT_ZIP"

# Run full functional + security test suite before packaging
node --test tests/engine.test.mjs tests/security.test.mjs

# Package only runtime extension files (exclude tests, docs, git, scripts)
python3 - "$OUT_ZIP" <<'PY'
import os, sys, zipfile

out_zip = sys.argv[1]
include_paths = ['manifest.json', 'src', 'assets']

with zipfile.ZipFile(out_zip, 'w', zipfile.ZIP_DEFLATED) as zf:
    for item in include_paths:
        if os.path.isfile(item):
            zf.write(item, item)
        elif os.path.isdir(item):
            for root, _, files in os.walk(item):
                for f in sorted(files):
                    full = os.path.join(root, f)
                    zf.write(full, full)
print(f"Created {out_zip}")
PY

ls -lh "$OUT_ZIP"
