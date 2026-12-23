#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
web=build/web
rm -rf "$web"
mkdir -p "$web"
blood build atoll.wasm --target wasm32-unknown-unknown --emit cdylib --opt z -o "$web/atoll.wasm"
build/atoll build examples/buoy/buoy.atoll "$web/buoy.img" > /dev/null
cp viewer/atlas.css viewer/atlas.js viewer/atoll.js viewer/open.js "$web"
sed \
  -e "s|script-src 'unsafe-inline'; style-src 'unsafe-inline'|script-src 'self' 'wasm-unsafe-eval'; style-src 'self'|" \
  -e "s|connect-src 'none'|connect-src 'self'|" \
  -e 's|<style>@@STYLE@@</style>|<link rel="stylesheet" href="atlas.css">|' \
  -e 's|@@VOLUME@@|null|' \
  -e 's|<script>@@SCRIPT@@</script>|<script src="atlas.js"></script><script type="module" src="open.js"></script>|' \
  viewer/frame.html > "$web/index.html"
chmod 644 "$web"/*
