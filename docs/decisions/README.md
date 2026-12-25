# 設計判断記録（ADR）

screen-spec の確定した設計判断を記録する正式なディレクトリ。

## 二層運用（[CLAUDE.md](../../CLAUDE.md) 参照）

- **`.knowledge/`（Obsidian・commit 禁止）**: 検討途中のメモ・スクラッチ。
- **`docs/decisions/`（このディレクトリ・リポジトリの正式記録）**: 確定した設計判断。
- `.knowledge` から昇格する際は内容を確認のうえ、ここへ転記する。

## 記録

- [0001 — v0.1 言語設計判断（#1〜#12）](./0001-v0.1-language-decisions.md)
  — ステータス: **Accepted**（`v0.1.0` で実装済み）
- [0002 — 仕様カバレッジの振り返り（テスト生成・実装の観点）](./0002-spec-coverage-retrospective.md)
  — ステータス: **Accepted**（ロードマップ／優先度1 完了）
- [0003 — event の期待結果と API エラー挙動](./0003-event-expects-and-api-errors.md)
  — ステータス: **Accepted**（優先度2 実装済み）
- [0004 — 権限マトリクス（role×resource×operation）](./0004-access-control-matrix.md)
  — ステータス: **Accepted**（優先度3 実装済み・ビューア表示含む）
- [0005 — テストデータ（前提データ／フィクスチャ）](./0005-test-data-document.md)
  — ステータス: **Accepted**（優先度5・別ドキュメント種別 `testData` を実装）
- [0006 — UI要素とイベントの連携](./0006-ui-elements-and-events.md)
  — ステータス: **Accepted**（`button` / `label` / `text` / `eventId`）
- [0007 — first-match方式の分岐イベント](./0007-branched-events.md)
  — ステータス: **Accepted**（`branches` / Branch ID / No Match）
- [0008 — 読み取り専用Field Review Workspace](./0008-field-review-workspace.md)
  — ステータス: **Accepted**（M6・デザイン併置／Field関係追跡）
- [0009 — ComponentとScreen Dataの境界](./0009-component-and-screen-data-boundaries.md)
  — ステータス: **Accepted**（実装済み・`compose`廃止／動的Options Binding）
- [0010 — Component Usage GraphとViewer追跡](./0010-component-usage-graph.md)
  — ステータス: **Accepted**（実装待ち・プロジェクト横断Component追跡）
- [0014 — npmパッケージの公開境界](./0014-npm-package-boundary.md)
  — ステータス: **Accepted**（core / node / schema / CLI の公開境界）
- [0015 — Storybook連携の検討方針](./0015-storybook-integration.md)
  — ステータス: **Proposed**（規模拡大後に再検討）

- [0016 — 次世代DSLのコンパイラをRustで段階的に導入する](./0016-dsl-compiler.md)
  — ステータス: **Accepted**（技術選定、移行は未完了）

## v0.1 決定の一覧

| # | 論点 | 決定 |
|---|---|---|
| 1 | 記述形式 | YAML 主体 + JSON Schema (draft 2020-12) 検証 |
| 2 | コンポーネント再利用 | `components` + `$ref`（v0.1 から必須） |
| 3 | `$ref` セマンティクス | 純粋参照（兄弟キー禁止・マージなし、OpenAPI 3.0 互換） |
| 4 | バリエーション | 上書きではなく別コンポーネントとして定義 |
| 5 | コレクション構造 | 全面マップ化（キー＝識別子、`id` プロパティ廃止） |
| 6 | 表示順 | YAML 記述順を正とする |
| 7 | 参照解決 | `core` にリゾルバ、2 段検証（raw → resolve → resolved） |
| 8 | 外部参照 | ローカル相対パスのみ |
| 9 | キー命名規則 | 用途別 3 規則（定義=Pascal / 実体=camel / 画面ID=kebab） |
| 10 | 状態遷移の厳密さ | 案C（中間）。`from`/`to` 必須、網羅性は警告 |
| 11 | OpenAPI 連携の深さ | 案B（参照＋項目マッピングのみ） |
| 12 | `compose`（allOf 相当） | ADR 0009で廃止済み |
