# screen-spec

[![CI](https://github.com/itwillrain/screen-spec/actions/workflows/ci.yml/badge.svg)](https://github.com/itwillrain/screen-spec/actions/workflows/ci.yml)

画面詳細設計書を記述する OpenAPI ライクな言語仕様と、その関連ツール。

- YAML を主な記述形式とし、JSON Schema（draft 2020-12）で検証できる
- `$ref` によるコンポーネント再利用（純粋参照・OpenAPI 互換）
- 特定の UI フレームワークに依存しない

[最初の画面仕様を作って直す](docs/domain/quickstart.md) ／ [性能計測と互換性の検査](docs/domain/performance.md)

## 開発計画

[Yabane の週別アサイン](examples/yabane/README.md) と [ドメイン整理](docs/domain/yabane.md) で、入力値・実効値・反映済みの値の違いを検討しています。

[画面仕様の検証ロードマップ](./ROADMAP.md) に、M11〜M18 の計画と完了条件をまとめています。画面の振る舞いを設計・実装・テストで共有する正本（SSOT）とし、仕様から実行できるようにすることが目標です。

M7〜M10 は実装済みです。ユーザー編集画面を例に、条件評価・分岐診断・不変条件検証・Fixture の分岐網羅率を確認できます。

[言語設計の原則と責務](docs/domain/language-design.md)（M11）では、ユーザー編集と [Yabane の CSV 取り込み](examples/yabane/exchange.screen.yaml) を使い、評価可能な観測状態と将来の実行モデルの境界を整理しています。

## リポジトリ構成（npm workspaces モノレポ）

```
schema/                      JSON Schema（draft 2020-12）
packages/core/               パース・$ref 解決（async/loader 注入）・2 段検証
packages/cli/                screen-spec CLI
apps/docs/                   言語仕様ドキュメントサイト（Blume）
apps/viewer/                 画面詳細設計書ビューア（React SPA・Swagger UI 型）
examples/                    サンプル YAML
docs/spec/                   言語仕様メモ
```

`@screen-spec/core` はブラウザ安全な主エントリ（`parseYaml` / `resolveRefs` / `validateSpec`）と、
Node 専用エントリ `@screen-spec/core/node`（`validateDocument` など fs 依存）に分かれる。
`$ref` 解決はローダー注入式（Node=fs / ブラウザ=fetch）で環境非依存。

## npmパッケージとして使う

公開するランタイムは @screen-spec/core、開発用コマンドは @screen-spec/cli として分離しています。root workspace 自体は npm package として公開しません。

~~~sh
npm install @screen-spec/core
npm install --save-dev @screen-spec/cli
~~~

~~~ts
import { validateDocument, resolveDocument } from "@screen-spec/core/node"

const result = await validateDocument("./specs/pages/users/edit.screen.yaml")
const resolved = await resolveDocument("./specs/pages/users/edit.screen.yaml")
~~~

ブラウザやbundlerでは @screen-spec/core のメインエントリを使い、外部 $ref の取得方法を DocumentLoader として注入します。JSON Schema は @screen-spec/core/schema から取得できます。

公開物を確認するには次を実行します。

~~~sh
npm run pack:core
npm run pack:cli
~~~

公開時は、core と CLI を同じバージョンで個別に publish します。

## セットアップ

```bash
npm install
```

## 検証（CLI）

```bash
npm run validate examples/pages/users/edit.screen.yaml
npm run validate examples/pages/users/edit.screen.yaml examples/pages/users/list.screen.yaml examples/fixtures/users/edit.fixtures.yaml
npm run testgen -- examples/pages/users/edit.screen.yaml --test-data examples/fixtures/users/edit.fixtures.yaml --format markdown
npm run testgen -- examples/pages/users/edit.screen.yaml --test-data examples/fixtures/users/edit.fixtures.yaml --format csv --output user-edit-tests.csv
npm test
npm run typecheck
```

### 分岐診断（M8）

明示した有限の Input Domain を対象に、条件が真になる入力と実際に選択される入力を区別します。

```bash
npm run build:packages
node packages/cli/dist/index.js diagnose packages/cli/test/fixtures/overlap.screen.yaml edit packages/cli/test/fixtures/overlap.domain.json
```

JSON で診断・具体例を返します。定義域の指定方法、探索上限、判定不能の扱いは [評価規則](docs/domain/evaluation.md#m8-の有限定義域と分岐診断) を参照してください。既存の validate / testgen の結果は変わりません。

### 不変条件検証（M9）

指定状態で操作を開始できないことを有限の Input Domain 内で検証します。送信中の再送信禁止の例:

```bash
node packages/cli/dist/index.js verify examples/pages/users/edit.screen.yaml submit packages/cli/test/fixtures/submission.domain.json
```

確認済み（終了コード0）、反例（3）、判定不能（4）の JSON を返します。反例には入力、状態、Event、実際の評価を含めます。詳しくは [M9 の評価規則](docs/domain/evaluation.md#m9-の観測点と不変条件の検証) を参照してください。既存コマンドや v0.1 の文書形式は変わりません。

### 分岐網羅率（M10）

明示した定義域で選択可能と確認できた Branch に対して、Fixture の given から実際に選択できた分岐の割合を確認します。

```bash
node packages/cli/dist/index.js coverage examples/pages/users/edit.screen.yaml edit examples/pages/users/edit.edit.coverage.json examples/fixtures/users/edit.fixtures.yaml
```

ユーザー編集の既存 Fixture では 1/2、未確認の readOnly の入力例は `role: viewer`。Viewer のテスト項目タブでも同じ設定で計算できます。[評価規則](docs/domain/evaluation.md#m10-の分岐網羅率) を参照してください。実装テストの実行率ではありません。

## CI の実行範囲

| 実行契機 | チェック内容 |
| --- | --- |
| Markdown（.md）だけの PR | Git の差分チェック（競合マーカーなど）。依存関係のインストールは省略 |
| その他の PR | Lint、型検査、単体テスト、Viewer が検出するサンプル画面とテストデータの CLI 検証 |
| main への push | 通常の PR 検証に加えて Docs と Viewer をビルド |
| 手動実行 | main と同じ検証に加えて Playwright で Viewer の E2E を実行 |

Viewer の動作確認が必要なときは [Actions の CI](https://github.com/itwillrain/screen-spec/actions/workflows/ci.yml) で **Run workflow** から対象ブランチを選びます。ローカルでは Chromium を準備して `npm run test:e2e` を実行します。

## ドキュメントサイト

言語仕様のドキュメントは [Blume](https://useblume.dev/) で構築しています。

```bash
npm run dev   --workspace @screen-spec/docs   # ローカルプレビュー
npm run build --workspace @screen-spec/docs   # 静的ビルド（apps/docs/dist）
```

## ビューア（Swagger UI 型）

設計書を閲覧するクライアント SPA。ブラウザが spec(YAML) を fetch し、その場で `$ref` 解決・検証して表示する。
複数画面（`*.screen.yaml`）を一覧し、各画面の項目・状態遷移図・API 連携、および**画面間遷移図**を表示する。

```bash
npm run dev   --workspace @screen-spec/viewer   # ローカルプレビュー
npm run build --workspace @screen-spec/viewer   # 静的ビルド（apps/viewer/dist）
```

GitHub Pages では docs をルート、viewer を `/screen-spec/viewer/` に配置（deploy workflow が統合）。

## ステータス（v0.1）

- ✅ M1: スキーマ・core・CLI・`$ref`・2 段検証
- ✅ M2: Viewer（Swagger UI 型・クライアント解決）
- ✅ M3: `states` / `events` / `transitions`（状態機械解析・Mermaid 図）
- ✅ 分岐イベント（first-match Branch・fallback・No Match・テスト候補生成）
- ✅ M4: `apiBindings`（OpenAPI 参照＋項目マッピング）
- ✅ M5: 複数画面対応・画面間遷移可視化
- ✅ M6: Field Review Workspace（デザイン併置・Field詳細・関係追跡）
- ✅ バリデーション語彙の形式化（既知ルール＋型付き値、未知ルールは warning）
- ✅ event の期待結果（`expects`）と API エラー挙動の形式化・Viewer表示
- ✅ 権限マトリクス（role×field×operation）の形式化・Viewer表示
- ✅ フィールド既定値・`enabledWhen`、テストデータ文書
- ✅ 画面仕様・テストデータからのテスト項目候補生成・Viewer表示
- ✅ テスト項目のMarkdown/CSV出力（core・CLI・Viewer）
- ✅ 複数画面・testDataの横断検証


