#!/usr/bin/env bash
# Draws every .mmd file in this folder as a .png. Needs Bun and Google Chrome.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

export PUPPETEER_SKIP_DOWNLOAD=1
export PUPPETEER_EXECUTABLE_PATH="${CHROME:-$(command -v google-chrome || command -v chromium)}"

for source in *.mmd; do
  bunx @mermaid-js/mermaid-cli@12.2.0 --quiet \
    --configFile config.json --backgroundColor white --scale 2 \
    --input "$source" --output "${source%.mmd}.png"
done
