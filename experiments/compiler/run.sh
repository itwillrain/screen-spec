#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
mkdir "$dir/go" "$dir/rust"
node -v
go version
rustc --version
export GOTOOLCHAIN=local GOPROXY=off GOCACHE="$dir/cache"
export TIMEFORMAT='seconds %3R'
gofmt -w compiler.go native.go browser.go
rustfmt --edition 2021 compiler.rs
wc -l compiler.go native.go browser.go compiler.rs go.js rust.js
rustup target add wasm32-unknown-unknown
for i in 1 2 3; do
 echo "build $i go native"
 time go build -trimpath -ldflags="-s -w" -o "$dir/go/cli" compiler.go native.go
 echo "build $i rust native"
 time rustc --edition 2021 -O -C strip=symbols -C panic=abort compiler.rs -o "$dir/rust/cli"
 echo "build $i go wasm"
 time GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o "$dir/go/module.wasm" compiler.go browser.go
 echo "build $i rust wasm"
 time rustc --edition 2021 --target wasm32-unknown-unknown --crate-type=cdylib -O -C strip=symbols -C panic=abort compiler.rs -o "$dir/rust/module.wasm"
done
cat "$(go env GOROOT)/lib/wasm/wasm_exec.js" go.js > "$dir/go/adapter.js"
cp rust.js "$dir/rust/adapter.js"
node bench.mjs "$dir"
