# @screen-spec/cli

@screen-spec/core を使って Screen Specification を検証し、テスト項目候補を出力する CLI です。

## Install

```sh
npm install --save-dev @screen-spec/cli
```

## Usage

```sh
npx screen-spec validate specs/pages/users/edit.screen.yaml
npx screen-spec testgen specs/pages/users/edit.screen.yaml --format markdown
```

複数の screen / testData を validate に渡すと、画面間遷移や fixture の横断診断も実行します。

## .screen のテスト項目候補（試験版）

[ビルドと外部契約の手順](../../crates/screen-model/README.md)に従って SCREEN_SPEC_COMPILER を設定し、リポジトリ直下から実行する。

```sh
node packages/cli/dist/index.js testgen examples/yabane/exchange.screen
node packages/cli/dist/index.js testgen examples/yabane/weekly.screen --format csv --output weekly.csv
node packages/cli/dist/index.js testgen Cart.screen --contracts crates/screen-model/examples/contracts.tsv
```

Cart.screen には[架空ECの画面例](../../docs/domain/action-grammar.md)を保存する。生成元はコンパイル済みのIR。既存の Markdown と CSV の列を使い、操作名と分岐名から項目IDを決める。

- 画面では操作の開始条件、直接の効果、競合規則、成功・個別失敗・その他の失敗・成否不明を分ける。
- CSVでは遷移元、要求、更新項目、正数条件と0件の拒否を確認する。
- 週別では値の選択、未指定と明示0の扱い、編集可否を確認する。

生成した行は定義された分岐のレビュー用。表示項目の網羅、各分岐への到達、後続操作の最終状態は保証しない。独立した期待値や実行テストは別に維持する。旧YAML用の --test-data は .screen では使用できない。
