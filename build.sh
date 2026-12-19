#!/bin/sh
# Zips the extension for the stores: Chrome/Edge zip, and a Firefox zip (event page + sidebar; see tools/firefox_manifest.mjs).
set -e; cd "$(dirname "$0")"
V=$(node -p "require('./extension/manifest.json').version")
mkdir -p dist; rm -rf dist/*.zip dist/firefox
(cd extension && zip -qr "../dist/chat-almanac-$V.zip" . -x '*.DS_Store')
cp -r extension dist/firefox
node tools/firefox_manifest.mjs extension/manifest.json dist/firefox/manifest.json
(cd dist/firefox && zip -qr "../chat-almanac-firefox-$V.zip" . -x '*.DS_Store')
echo "built dist/chat-almanac-$V.zip dist/chat-almanac-firefox-$V.zip"
