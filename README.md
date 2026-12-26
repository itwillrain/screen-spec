# screen-spec

[![CI](https://github.com/itwillrain/screen-spec/actions/workflows/ci.yml/badge.svg)](https://github.com/itwillrain/screen-spec/actions/workflows/ci.yml)

画面の振る舞いを一度記述し、設計レビュー、実装、テストで共有するための言語とツールです。

新しい画面は [専用DSL（`.screen`）](docs/domain/quickstart.md) で書き始められます。YabaneのCSV・週別・2名×2週はDSLを正本とし、CLIで検査・再生し、Viewerで確認できます。[移行中の画面](https://github.com/itwillrain/screen-spec/issues/116)では従来の `.screen.yaml` を引き続き編集してください。同じ画面を二重管理する必要はありません。

## 現行版の機能

- RustでDSLをコンパイルし、共通IRで操作再生・検証・テスト項目生成
- JSON Schema（draft 2020-12）によるYAMLの検証
- `$ref` によるコンポーネント再利用（純粋参照・OpenAPI 互換）
- 特定の UI フレームワークに依存しない

[最初の画面仕様を作って直す](docs/domain/quickstart.md) ／ [VS Codeで補完・診断・定義ジャンプを試す](packages/vscode/README.md) ／ [性能計測と互換性の検査](docs/domain/performance.md)

[AIが画面仕様の操作条件を反例から直す実験](experiments/m33-5/README.md)

## 開発計画

[Screen Spec Roadmap](https://github.com/users/itwillrain/projects/1) で進捗を管理しています。[DSLへの移行課題 #116](https://github.com/itwillrain/screen-spec/issues/116) と [Yabaneの比較例](examples/yabane/README.md) で、切り替えに必要な検証を確認できます。

[言語設計の原則と責務](docs/domain/language-design.md) ／ [初期の検証計画（M11〜M18）](ROADMAP.md)

## リポジトリ構成（pnpm workspace モノレポ）

```
schema/                      JSON Schema（draft 2020-12）
packages/core/               パース・$ref 解決（async/loader 注入）・2 段検証
packages/cli/                screen-spec CLI
apps/docs/                   言語仕様ドキュメントサイト（Blume）
apps/viewer/                 画面詳細設計書ビューア（React SPA・Swagger UI 型）
examples/                    画面DSL・移行中の画面YAML・Fixture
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
pnpm run pack:core
pnpm run pack:cli
~~~

公開時は、core と CLI を同じバージョンで個別に publish します。

## セットアップ

```bash
pnpm install --frozen-lockfile
```

## 検証（CLI）

[Rustの準備](crates/screen-model/README.md)後、リポジトリのルートで実行します。

```bash
pnpm run build:packages
cargo build --manifest-path crates/screen-model/Cargo.toml --bin screen-check --locked --offline
export SCREEN_SPEC_COMPILER="$PWD/crates/screen-model/target/debug/screen-check"
node packages/cli/dist/index.js validate examples/yabane/screens/*.screen
node packages/cli/dist/index.js verify examples/yabane/screens/exchange.screen apply examples/yabane/exchange.failed.domain.json
```

### ユーザー画面の検証と生成

公開11画面の正本はすべて .screen です。権限・分岐・共通項目を含む詳細設計はDSLから再生成し、検証・テスト生成に使います。.view.json は編集せず、DSL変更後に再生成してください。

```bash
pnpm run generate:users
pnpm run validate examples/pages/users/edit.view.json
pnpm run validate examples/pages/users/edit.view.json examples/pages/users/list.view.json examples/fixtures/users/edit.fixtures.yaml
pnpm run testgen examples/pages/users/edit.view.json --test-data examples/fixtures/users/edit.fixtures.yaml --format markdown
pnpm run testgen examples/pages/users/edit.view.json --test-data examples/fixtures/users/edit.fixtures.yaml --format csv --output user-edit-tests.csv
pnpm test
pnpm run typecheck
```

### 開発環境と品質チェック

CI と同じ Node.js 22 系（22.13 以上）と pnpm 11.25.0 で `pnpm install --frozen-lockfile` を実行します。

- `pnpm run format` で JS・TS・TSX を Oxfmt で整形し、`pnpm run format:check` で差分を検査します。YAML の仕様例や生成物は対象外です。
- `pnpm test` は Core と CLI をビルドして Vitest 5 と Node.js のテストを実行します。ビルド済みの場合は `pnpm run test:unit` でテストだけ実行できます。
- `pnpm run typecheck` は Go 版 TypeScript 7.1.2 の `tsc` で Core と CLI の型宣言・JS を生成してから、ルートと Viewer の両方の tsconfig.json を検査します。旧版 TypeScript は Docs の依存ツリーにのみ残ります。
- `pnpm run lint` は Oxlint で全体を、`pnpm run lint:files <ファイル...>` は指定ファイルを検査します。警告でも失敗します。
- [.oxlintrc.json](.oxlintrc.json) で React Hooks と組み込みの Unicorn ルールを有効にしています。たとえば Node 組み込みモジュールには `node:` を付け、単一引数の `new Array(n)` は避けます。
- [性能計測](docs/domain/performance.md) の JS 変換には Vite の Oxc を使います。

### 分岐診断（M8）

明示した有限の Input Domain を対象に、条件が真になる入力と実際に選択される入力を区別します。

```bash
pnpm run build:packages
node packages/cli/dist/index.js diagnose packages/cli/test/fixtures/overlap.screen.yaml edit packages/cli/test/fixtures/overlap.domain.json
```

JSON で診断・具体例を返します。定義域の指定方法、探索上限、判定不能の扱いは [評価規則](docs/domain/evaluation.md#m8-の有限定義域と分岐診断) を参照してください。既存の validate / testgen の結果は変わりません。

### 不変条件検証（M9）

指定状態で操作を開始できないことを有限の Input Domain 内で検証します。送信中の再送信禁止の例:

```bash
node packages/cli/dist/index.js verify examples/pages/users/edit.view.json submit packages/cli/test/fixtures/submission.domain.json
```

確認済み（終了コード0）、反例（3）、判定不能（4）の JSON を返します。反例には入力、状態、Event、実際の評価を含めます。詳しくは [M9 の評価規則](docs/domain/evaluation.md#m9-の観測点と不変条件の検証) を参照してください。既存コマンドや v0.1 の文書形式は変わりません。

### 分岐網羅率（M10）

明示した定義域で選択可能と確認できた Branch に対して、Fixture の given から実際に選択できた分岐の割合を確認します。

```bash
node packages/cli/dist/index.js coverage examples/pages/users/edit.view.json edit examples/pages/users/edit.edit.coverage.json examples/fixtures/users/edit.fixtures.yaml
```

ユーザー編集の既存 Fixture では 1/2、未確認の readOnly の入力例は `role: viewer`。Viewer のテスト項目タブでも同じ設定で計算できます。[評価規則](docs/domain/evaluation.md#m10-の分岐網羅率) を参照してください。実装テストの実行率ではありません。

### 依存関係の検査と Git フック

初回は依存関係をインストールした後、リポジトリのルートで `pnpm run hooks:install` を実行します。Git フックはクローンごとに登録します。依存パッケージのインストール時には自動登録しません。

| コマンド | 検査内容 |
| --- | --- |
| `pnpm run check:quick` | 全体の整形と lint |
| `pnpm run check` | 上記に加え、ビルド、型検査、依存方向、未使用コード、テスト |
| `pnpm run check:ci` | 通常の検査と `pnpm audit --audit-level high` |
| `pnpm run check:deps` | Core・CLI・Viewer の依存方向と循環。単独実行前は `pnpm run build:core` で公開エントリを生成 |
| `pnpm run check:unused` | Knip で未使用のファイル、依存、エクスポートを検出 |

Lefthook はコミット前にステージした JS・TS ファイルの整形と lint を並列で確認し、push 前に `pnpm run check` を実行します。ファイルの自動修正や再ステージは行いません。

Core から CLI やアプリへの参照は禁止です。Viewer と CLI は Core の公開 API を使います。ブラウザ用コードでは Node.js 組み込みモジュールと `@screen-spec/core/node` を使えません。テストでは Node.js を使えます。

### 依存パッケージを更新するとき

- 新規追加には `pnpm add` を使います。バージョンは既定で固定し、公開から24時間未満のリリースは採用しません。マニフェストと `pnpm-lock.yaml` の差分を一緒にレビューしてください。
- 依存パッケージのビルドスクリプトは現在すべて無効です。新しいスクリプトを pnpm が検出してインストールが止まった場合、対象バージョンのコードと実行の必要性を確認してから `pnpm-workspace.yaml` の `allowBuilds` を更新します。
- `overrides` は間接依存の修正版と Blume の MDX 互換性を維持するために使っています。親パッケージを更新したときは、不要になった指定を外して `pnpm peers check`、`pnpm audit`、Docs・Viewer のビルドを確認します。
- GitHub Actions の参照は完全なコミット SHA に固定します。Dependabot の更新 PR では、配布元と変更内容も確認します。Pages の公開権限は main のデプロイジョブに限定しています。

## CI の実行範囲

| 実行契機 | チェック内容 |
| --- | --- |
| Markdown（.md）だけの PR | Git の差分チェック（競合マーカーなど）。依存関係のインストールは省略 |
| その他の PR | `pnpm run check:ci`、Viewer が検出するサンプル画面とテストデータの CLI 検証 |
| main への push | 通常の PR 検証に加えて Docs と Viewer をビルド |
| 手動実行 | main と同じ検証に加えて Playwright で Viewer の E2E を実行 |

Viewer の動作確認が必要なときは [Actions の CI](https://github.com/itwillrain/screen-spec/actions/workflows/ci.yml) で **Run workflow** から対象ブランチを選びます。ローカルでは Chromium を準備して `pnpm run test:e2e` を実行します。

## ドキュメントサイト

言語仕様のドキュメントは [Blume](https://useblume.dev/) で構築しています。

```bash
pnpm --filter @screen-spec/docs run dev   # ローカルプレビュー
pnpm --filter @screen-spec/docs run build   # 静的ビルド（apps/docs/dist）
```

## ビューア（Swagger UI 型）

設計書を閲覧するクライアント SPA。CSV・週別・2名×2週はDSLから生成した共通IRとFixtureを使う。旧画面YAMLはブラウザで `$ref` を解決・検証する。
複数画面（`*.screen.yaml`）を一覧し、各画面の項目・状態遷移図・API 連携、および**画面間遷移図**を表示する。

```bash
pnpm --filter @screen-spec/viewer run dev   # ローカルプレビュー
pnpm --filter @screen-spec/viewer run build   # 静的ビルド（apps/viewer/dist）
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
