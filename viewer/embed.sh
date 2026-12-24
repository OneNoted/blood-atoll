#!/bin/sh
set -eu
cd "$(dirname "$0")"
{
  printf 'namespace atoll.cli\n'
  for asset in FRAME:frame.html STYLE:atlas.css SCRIPT:atlas.js; do
    printf '\npub const %s: str = r##"%s"##\n' "${asset%%:*}" "$(cat "${asset#*:}")"
  done
} > ../cli/assets.blood
