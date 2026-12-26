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

## 付録　旧画面YAMLの診断を再現する

既存の v0.1 向けの独立した例。上のDSLの手順だけで新規作成と検証は完了する。

### 1. 反映ボタンを書く

新しいファイル `first.screen.yaml` に次を保存する。Yabane の候補確認から計画反映までを抜粋した。最初は診断を試すため、遷移先に誤字を残している。

```yaml
specVersion: "0.1"
screen:
  id: first
  name: 候補確認
  fields:
    applyButton:
      label: 計画に反映
      type: button
      eventId: apply
  states:
    preview: { name: 候補確認中, initial: true }
    applied: { name: 反映済み }
  events:
    apply: { trigger: click, from: preview, target: applyButton, to: applid }
```

### 2. 診断を読む

```sh
node packages/cli/dist/index.js validate first.screen.yaml
```

終了コードは 1。`[analyze]` は構文を読めた後の意味解析を表す。apply の遷移先 applid が未定義なので、宣言済みの applied に到達できないという警告も出る。まずエラー側のイベント名と状態名を確認する。

### 3. 直して再検証する

最後の行の `to: applid` を `to: applied` に変更して保存する。

```sh
node packages/cli/dist/index.js validate first.screen.yaml
```

`✓ first.screen.yaml is valid` と表示され、警告なしで終了コード 0 になる。以降はパッケージの実装を変更するまで再ビルド不要。
