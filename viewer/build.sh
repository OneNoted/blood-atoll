#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
out=build/site
rm -rf "$out"
mkdir -p "$out/explore"
blood build atoll.wasm --target wasm32-unknown-unknown --emit cdylib --opt z -o "$out/atoll.wasm"
blood build reef.main -o build/reef
build/reef build/reef.img
build/atoll check build/reef.img
gzip -9 -n -c build/reef.img > "$out/reef.img.gz"
build/atoll build examples/buoy/buoy.atoll "$out/explore/buoy.img" > /dev/null
cp -r site/* viewer/atoll.js "$out"
cp viewer/atlas.css viewer/atlas.js viewer/open.js "$out/explore"
sed \
  -e "s|script-src 'unsafe-inline'; style-src 'unsafe-inline'|script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self'|" \
  -e "s|connect-src 'none'|connect-src 'self'|" \
  -e 's|<style>@@STYLE@@</style>|<link rel="stylesheet" href="atlas.css">|' \
  -e 's|@@VOLUME@@|null|' \
  -e 's|<span class="subtitle">Volume explorer</span>|<a class="subtitle" href="../">Open and edit disks</a>|' \
  -e 's|<div class="brand">|<a class="brand" href="../">|' -e '/^    Atoll$/{n;s|</div>|</a>|}' \
  -e '/<title>/{r viewer/head.html' -e 'd}' \
  -e 's|<script>@@SCRIPT@@</script>|<script src="atlas.js"></script><script type="module" src="open.js"></script>|' \
  viewer/frame.html > "$out/explore/index.html"
find "$out" -type f -exec chmod 644 {} +
