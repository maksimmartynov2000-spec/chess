#!/bin/sh
# Собирает библиотеки в lib/ и engine/ из npm. Версии закреплены. Запуск: sh tools/lib/build.sh
set -e
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
TMP=${NPM_DIR:-$(mktemp -d)}
cd "$TMP"
[ -d node_modules/three ] || npm install --no-save --prefix "$TMP" three@0.188.0 chess.js@1.4.0 stockfish@19.0.2 esbuild@0.28.2
cp "$ROOT/tools/lib/three-entry.js" ./three-entry.js
node_modules/.bin/esbuild three-entry.js --bundle --minify --format=esm --target=safari15 --legal-comments=none --banner:js="/* three.js 0.188.0, MIT, https://threejs.org */" --outfile="$ROOT/lib/three.js"
node_modules/.bin/esbuild node_modules/chess.js/dist/esm/chess.js --bundle --minify --format=esm --target=safari15 --legal-comments=none --banner:js="/* chess.js 1.4.0, BSD-2-Clause, https://github.com/jhlywa/chess.js */" --outfile="$ROOT/lib/chess.js"
cp node_modules/stockfish/bin/stockfish-19-lite-single.js node_modules/stockfish/bin/stockfish-19-lite-single.wasm "$ROOT/engine/"
chmod 644 "$ROOT"/engine/*
mkdir -p "$ROOT/licenses"
cp node_modules/stockfish/Copying.txt "$ROOT/licenses/stockfish-GPL-3.0.txt"
cp node_modules/three/LICENSE "$ROOT/licenses/three-MIT.txt"
cp node_modules/chess.js/LICENSE "$ROOT/licenses/chess.js-BSD-2.txt"
ls -la "$ROOT/lib" "$ROOT/engine" "$ROOT/licenses"
