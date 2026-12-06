#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
builder=${ESBUILD:-esbuild}
"$builder" frontend/sql-runtime.js --bundle --format=iife --global-name=SioniSQLiteRuntime --minify --legal-comments=none --target=es2022 --external:fs --external:path --external:crypto --outfile=frontend/sql-runtime.bundle.js
"$builder" frontend/categories.jsx --bundle --format=iife --global-name=SioniGenreFeature --jsx-factory=React.createElement --jsx-fragment=React.Fragment --minify --legal-comments=none --target=es2022 --charset=utf8 '--external:./StudioHelp-mIP-TTBF.js*' --outfile=frontend/categories.bundle.js
"$builder" frontend/lyric-worker.js --bundle --format=esm --minify --legal-comments=none --target=es2022 --outfile=frontend/lyric-worker.bundle.js
"$builder" frontend/finish-worker.js --bundle --format=iife --minify --legal-comments=none --target=es2022 --outfile=frontend/finish-worker.bundle.js
