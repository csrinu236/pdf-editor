#!/bin/sh
# Makes lib/pdf.min.js and lib/pdf.worker.min.js. Newer pdf.js versions come only as modules, which a page opened from a folder can't load,
# so they are turned into plain scripts. Usage: tools/pdfjs.sh [version]. Needs npm and the internet; run "npm test" afterwards.
# Version 6 changed the parts of pdf.js that the editor uses to find lines, photos and fonts, so it needs changes in app.js first.
set -e
v=${1:-4.10.38} tools=$(cd "$(dirname "$0")" && pwd) d=$(mktemp -d)
lib=$tools/../lib
trap 'rm -rf "$d"' EXIT
cd "$d"
npm install --silent --no-save "pdfjs-dist@$v" esbuild@0.25.0
b=./node_modules/pdfjs-dist/legacy/build
node "$tools/pdfjs-patch.mjs" "$b/pdf.worker.mjs"
echo "export * from '$b/pdf.mjs'" > main.mjs
echo "export {WorkerMessageHandler} from '$b/pdf.worker.mjs'" > worker.mjs
make() { npx esbuild "$1" --bundle --format=iife --global-name="$2" --minify --platform=browser --define:import.meta.url='"x"' --external:canvas --outfile="$3" --log-level=error; }
make main.mjs pdfjsLib "$lib/pdf.min.js"
make worker.mjs pdfjsWorker "$d/worker.js"
# as a function: the editor starts a background thread with its text, as a page opened from a folder can't start one from a file
{ printf 'function pdfWorkerCode(){'; cat "$d/worker.js"; printf 'return pdfjsWorker}\n'; } > "$lib/pdf.worker.min.js"
