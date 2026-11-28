#!/bin/sh
set -eu
cd -- "$(dirname -- "$0")/web"
if ! command -v node >/dev/null 2>&1; then
  echo 'Node.js 24 LTS를 설치한 뒤 다시 실행해 주세요. https://nodejs.org/'
  exit 1
fi
if [ ! -x node_modules/.bin/vite ]; then npm ci; fi
exec npm run dev:demo -- --open
