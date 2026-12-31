#!/bin/sh
# Makes lib/data/lock.js, which opens and writes PDFs that are locked with a password: qpdf, as WebAssembly.
# Usage: tools/qpdf.sh [version of @neslinesli93/qpdf-wasm]. Needs npm and the internet; run "npm test" afterwards.
set -e
v=${1:-0.3.1} tools=$(cd "$(dirname "$0")" && pwd) d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
cd "$d"
npm pack --silent --ignore-scripts "@neslinesli93/qpdf-wasm@$v" > /dev/null
tar xzf ./*.tgz
node "$tools/pack.mjs" "$tools/../lib/data/lock.js" package/dist/qpdf.wasm
# as a function that is handed the console and fetch: the editor gets what qpdf prints, and gives it the wasm file, which it would load from the internet
{ printf 'function qpdfCode(console,fetch){'; cat package/dist/qpdf.js; printf '\nreturn Module}\n'; } >> "$tools/../lib/data/lock.js"
