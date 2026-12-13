#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

VERSION="$(node -e "console.log(require('./manifest.json').version)")"
OUT_DIR="$ROOT_DIR/dist"
CHROME_ZIP="$OUT_DIR/focus-mode-v${VERSION}.zip"
FIREFOX_ZIP="$OUT_DIR/focus-mode-firefox-v${VERSION}.zip"

mkdir -p "$OUT_DIR"
rm -f "$CHROME_ZIP" "$FIREFOX_ZIP"

# Run full functional + Sky v2 + security test suite before packaging
node --test tests/engine.test.mjs tests/security.test.mjs tests/sky.test.mjs

# Package runtime extension files for both Chrome Web Store & Firefox Add-ons (AMO)
python3 - "$CHROME_ZIP" "$FIREFOX_ZIP" <<'PY'
import os, sys, zipfile

chrome_zip, firefox_zip = sys.argv[1], sys.argv[2]

def build_bundle(out_path, manifest_src):
    with zipfile.ZipFile(out_path, 'w', zipfile.ZIP_DEFLATED) as zf:
        zf.write(manifest_src, 'manifest.json')
        for folder in ['src', 'assets']:
            for root, _, files in os.walk(folder):
                for f in sorted(files):
                    full = os.path.join(root, f)
                    arcname = full.replace(os.sep, '/')
                    zf.write(full, arcname)
    print(f"Created {out_path}")

build_bundle(chrome_zip, 'manifest.json')
build_bundle(firefox_zip, 'manifest.firefox.json')
PY

ls -lh "$CHROME_ZIP" "$FIREFOX_ZIP"
