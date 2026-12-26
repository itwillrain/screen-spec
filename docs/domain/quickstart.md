# 最初の画面仕様を作って直す

Node.js 22.13 以降の 22 系と pnpm 11.25.0 を用意し、リポジトリのルートで次を実行する。以降のコマンドは同じ場所で実行する。

```sh
pnpm install --frozen-lockfile
pnpm run build:packages
```

## 1. 反映ボタンを書く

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

## 2. 診断を読む

```sh
node packages/cli/dist/index.js validate first.screen.yaml
```

終了コードは 1。`[analyze]` は構文を読めた後の意味解析を表す。apply の遷移先 applid が未定義なので、宣言済みの applied に到達できないという警告も出る。まずエラー側のイベント名と状態名を確認する。

## 3. 直して再検証する

最後の行の `to: applid` を `to: applied` に変更して保存する。

```sh
node packages/cli/dist/index.js validate first.screen.yaml
```

`✓ first.screen.yaml is valid` と表示され、警告なしで終了コード 0 になる。以降はパッケージの実装を変更するまで再ビルド不要。

## 4. Yabane で失敗後の反映を検査する

[CSV画面](../../examples/yabane/screens/exchange.screen)のDSLに切り替える。[Rustの準備](../../crates/screen-model/README.md)後に実行する。

```sh
cargo build --manifest-path crates/screen-model/Cargo.toml --bin screen-check --locked --offline
export SCREEN_SPEC_COMPILER="$PWD/crates/screen-model/target/debug/screen-check"
node packages/cli/dist/index.js verify examples/yabane/screens/exchange.screen apply examples/yabane/exchange.failed.domain.json
```

結果は `status: verified`、`exhaustive: true`、`denied: 4`。読込失敗後は候補数 0 / 1 と入替の真偽を組み合わせた4件すべてで反映できない。保証は[指定した入力範囲](../../examples/yabane/exchange.failed.domain.json)に限られる。

従来のv0.1形式は固定入力を使った[TypeScript 生成](typescript-runtime.md)と[React 連携](react-exchange.md)で確認できる。
