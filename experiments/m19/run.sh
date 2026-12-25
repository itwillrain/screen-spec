#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
node --version
go version
rustc --version
rustc -O check.rs -o "$dir/rust"
GOTOOLCHAIN=local GOPROXY=off go build -o "$dir/go" check.go
for screens in 1 180; do
  awk -v screens="$screens" 'BEGIN {
    for (i=0; i<screens; i++) {
      print "screen s" i " editing applied"
      for(j=0;j<300;j++) print "input e" j " editing -> applied when f" j " != 0"
    }
  }' > "$dir/input"
  sed '2s/applied/typo/;3s/e1 /e0 /' "$dir/input" > "$dir/invalid"
  echo "screens=$screens fields_per_screen=300"
  for lang in ts go rust; do
    program=("$dir/$lang")
    if [[ "$lang" == ts ]]; then program=(node --experimental-strip-types check.ts); fi
    for kind in invalid input; do
      expected=0
      if [[ "$kind" == invalid ]]; then expected=2; fi
      echo "$lang $kind"
      "${program[@]}" "$dir/$kind" "$expected"
    done
  done
done
