#!/usr/bin/env bash
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
npm ci --ignore-scripts --no-fund --no-audit
npm run build
npm test
npm pack --ignore-scripts --json > "$tmp/pack.json"
file=$(node -p "require('$tmp/pack.json')[0].filename")
tar tzf "$file" | LC_ALL=C sort > "$tmp/files"
diff -u - "$tmp/files" <<'LIST'
package/README.md
package/THIRD_PARTY_NOTICES.txt
package/bin/files.mjs
package/bin/web.mjs
package/package.json
package/web/Screen-Spec-Figma.zip
package/web/index.html
LIST
printf '{"name":"isolated-consumer","private":true}\n' > "$tmp/package.json"
npm install --prefix "$tmp" --offline --ignore-scripts --no-audit --no-fund "$PWD/$file"
bin="$tmp/node_modules/.bin/screen-spec-web"
test "$("$bin" --version)" = "$(node -p 'require("./package.json").version')"
TEST_BIN="$bin" npm test
npm publish "./$file" --dry-run --ignore-scripts --access public --tag next
shasum -a 512 "$file"
