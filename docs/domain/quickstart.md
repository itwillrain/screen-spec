# 最初の画面仕様を作って直す

Node.js 22.13 以降の 22 系と pnpm 11.25.0 と [Rust](../../crates/screen-model/README.md) を用意し、リポジトリのルートで次を実行する。以降のコマンドは同じ場所で実行する。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build:packages
cargo build --manifest-path crates/screen-model/Cargo.toml --bin screen-check --locked --offline
export SCREEN_SPEC_COMPILER="$PWD/crates/screen-model/target/debug/screen-check"
```

## 1. 同意が必要な反映ボタンを書く

次を `first.screen` に保存する。診断を試すため、6行目の遷移先に誤字を残している。

```screen
screen First "候補確認" {
  draft { agreed: bool = false }
  state { initial preview, applied }
  checkbox consent "同意" bind agreed
  button applyButton "計画に反映" -> apply
  action apply: preview -> applid require agreed
}
```

## 2. 診断を読み、直して再検証する

```sh
node packages/cli/dist/index.js validate first.screen
```

`first.screen:6: state` で始まる診断が出て終了コードは1になる。6行目の `applid` を3行目で宣言した `applied` に直し、同じコマンドを再実行する。終了コード0で検証成功。

## 3. 同意前の反映を禁止できているか調べる

次を `domain.json` に保存する。入力にはチェックボックスのIDではなく、そこに結び付いた値の名前を使う。

```json
{"state":"preview","fields":{"agreed":[false]}}
```

```sh
node packages/cli/dist/index.js verify first.screen apply domain.json
```

`denied` が1なら、指定した同意前の状態では反映できない。試しに `[false,true]` に広げると、同意後に操作できる反例が出る（終了コード3）。

続いて次を `plan.json` に保存し、実際にボタンを押す順序で確認する。

```json
{"steps":[{"send":"applyButton"},{"send":"consent","value":true},{"send":"applyButton"}]}
```

```sh
node packages/cli/dist/index.js trace first.screen plan.json
```

各操作の `accepted` は順に false、true、true。最初の反映は拒否され、同意すると反映できて最後の `after.state` が `applied` になる。

## 4. Yabane で失敗後の反映を検査する

[CSV画面](../../examples/yabane/screens/exchange.screen)のDSLに切り替える。

```sh
node packages/cli/dist/index.js verify examples/yabane/screens/exchange.screen apply examples/yabane/exchange.failed.domain.json
```

結果は `status: verified`、`exhaustive: true`、`denied: 4`。読込失敗後は候補数 0 / 1 と入替の真偽を組み合わせた4件すべてで反映できない。保証は[指定した入力範囲](../../examples/yabane/exchange.failed.domain.json)に限られる。

従来のv0.1形式は固定入力を使った[TypeScript 生成](typescript-runtime.md)と[React 連携](react-exchange.md)で確認できる。

## 既存の画面を移行する

1. 画面ごとにID、項目、権限、遷移、失敗・取消時の期待値を固定し、上の例と同じく `.screen` に記述する。共通部品・Fixture・OpenAPI はそれぞれの文書で管理する。
2. CLI の `validate` に遷移先と Fixture も渡す。上記の `verify` と Viewer で境界値と操作結果を確認する。表現できない条件は Issue に残し、解決前に切り替えない。
3. 公開索引・参照先・テストを同時に切り替え、旧画面を削除する。旧画面YAMLの読込・自動変換は提供しない。管理系の `.view.json` は生成物で、修正は DSL 側で行う。例として `pnpm run generate:users` でユーザー管理の検証用データを再生成できる。
