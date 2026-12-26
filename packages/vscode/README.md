# Screen Spec for VS Code / Neovim / Vim

## 専用 DSL で操作を確認する（M34.2 開発版）

Node.js 22.13 以降の対応版、pnpm、Rust と Cargo（検証版 1.90.0）が必要です。テストとビルドはローカルの `screen-model` をオフラインでコンパイルします。リポジトリのルートで実行してください。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build:vscode
code --extensionDevelopmentPath="$PWD/packages/vscode" .
```

信頼できるフォルダーで `Shop.screen` を開き、以下を貼り付けます。

```screen
screen Shop "店" {
  draft { agreed bool = false }
  state { initial ready, done }
  rules { canBuy = agreed && ready }
  button next "🛒購入" -> checout
  action checkout: ready -> done require canBuy
}
```

1. `checout` に未定義の操作という診断が出ます。名前を消して矢印の後ろで補完を呼ぶと `checkout` が候補に出ます。
2. `checkout` に修正すると保存前に診断が消えます。ボタン側の `checkout` で F12、LazyVim の `gd`、Vim の `:LspDefinition` を使うと同じ画面の操作宣言に移動します。

3. 操作側の `-> done` で補完すると、遷移先の `ready` と `done` が候補に出ます。`done` から `state` の宣言に移動できます。
4. `require canBuy` から `rules` へ、さらに式の `agreed` から `draft` へ移動して、購入条件を追えます。

### 解析の範囲

- [M34.2 の3画面](../../docs/domain/action-grammar.md)に対応する Rust 解析器が最初に返したエラーを表示します。[週別](../../examples/yabane/screens/weekly.screen)と[CSV](../../examples/yabane/screens/exchange.screen)は CLI の compile と同じ解析器で診断します。エラー行に該当する名前があればその位置、なければ行の最初の語を示します。週別の bind・display や CSV の受信項目で補完と定義ジャンプを確認できます。構文を受理しても実行できる保証はありません。
- 状態は操作の遷移元・遷移先と応答後の遷移先、操作はボタン・change・enter・run が対象です。式の補完では画面内のデータ、下書き、規則、状態、操作と、その位置で使える引数や行変数を候補にします。`item.` では対応するモデルの項目を表示します。
- 診断は Rust が担当します。状態・式の位置はエディタが必要なときに文書内の宣言から索引を作ります。未完成の入力でも補完できますが、同一文書内の定義への移動には解析の成功と一意な参照先が必要です。補助索引は 262,144 UTF-16 コード単位までの文書が対象です。
- `number` / `text` / `checkbox` の bind は int / string / bool、金額は money、条件は bool に絞ります。比較、範囲、代入、画面内の操作引数も宣言や前後の記号から期待型が分かる場合に絞ります。モデル項目は `item.` まで入力してください。外部操作の引数型や条件による null の除外は推論しません。
- `call` の外部契約は、起動前に環境変数で渡します。未分類の操作には `api` 診断を出します。次は例の3画面用です。VS Code は環境を引き継ぐよう全ウィンドウを終了して起動してください。

```sh
export SCREEN_SPEC_EFFECTS='{"Store.createOrder":"change","Lab.setPower":"change","Store.quote":"read","Store.validateCoupon":"read","Store.stock":"read","Lab.read":"read"}'
```

- VS Code 拡張と stdio LSP はそれぞれ最初の DSL 解析時に同梱の Rust プロセスを起動し、同じ文書の同じ版を再利用します。1文書の上限は UTF-8 で 4 MiB。バイナリは実行環境ごとにビルドし、`dist/native/release/screen-editor`（Windows は .exe）を JS と一緒に配置します。
- 旧画面 YAML は移行中の既存例のために残しています。DSL との自動変換や二重保存は行いません。

### 外部操作から OpenAPI に移動する

エディタの起動前に、サービス名とワークスペースからの相対パスを設定します。

```sh
export SCREEN_SPEC_OPENAPI='{"Store":"contracts/store.yaml"}'
```

`call Store.quote(...)` の `Store` または `quote` で定義へ移動すると、指定ファイルの `operationId: quote` に移動します。LazyVim は `gd`、vim-lsp は `:LspDefinition`、VS Code は F12 です。操作の read / change 設定とは独立しています。

- OpenAPI 3 の YAML / JSON（4,194,304 UTF-16 コード単位まで）を移動時だけ読みます。エディタから同期された未保存の内容を優先します。
- `paths` 内の HTTP 操作で完全一致が一つのときに限ります。外部 URL、ワークスペース外、`$ref` の追跡、他の `.screen` の同名宣言の探索には対応しません。

## 旧画面 YAML の確認


開発用ウィンドウで、信頼できるフォルダー内の `*.screen.yaml` または `*.screen.yml` を開きます。Marketplace への公開や常駐サーバーの起動は不要です。

1. [週別アサイン](../../examples/yabane/weekly.screen.yaml) の `eventId: applyPlan` を `eventId: ` にして Ctrl+Space を押すと、`applyPlan` が候補に出ます。`target`、レイアウトの `fields`、条件式の `fields.` では項目名が候補です。
2. `eventId` を `badEvent` にすると未定義イベントの警告が出ます。`applyPlan` に戻すと消えます。状態遷移の `to: applied` を `to: badState` にするとエラーになります。保存後は `pnpm run validate examples/yabane/weekly.screen.yaml` でも確認できます。
3. [ユーザー編集](../../examples/pages/users/edit.screen.yaml) の `email` の `$ref` 値で F12 を押すと、[共通項目](../../examples/components/fields.yaml) の `EmailField` に移動します。共通項目のキーを変えると、保存前でも開いている参照元を再検証します。

## 範囲と制約

- 開いた画面とその依存先が対象です。画面間の一括検証には引き続き CLI の複数ファイル指定を使います。Rust の実験用 `.screen` は対象外です。
- 参照は同じワークスペースフォルダー内のローカルファイルに限定します。シンボリックリンクの実体も確認します。定義移動は同一画面の項目・イベントと、直接の `$ref` のキーに対応します。
- YAML の構文木は位置の特定に使います。診断位置を値に絞れない場合は所有する定義や親キー、文書先頭に表示します。変更を150 msまとめ、古い版の診断結果は破棄します。
- 自動テストでは拡張の登録と未保存の変更を VS Code API のテストダブルで確認し、診断内容と終了コードは実際の CLI と照合しています。デスクトップ上の操作は上記手順で確認できます。

## M33 の性能計測

ビルド後、ルートで `node --import tsx packages/vscode/test/measure.ts` を実行します。Yabane の週別アサインを画面 ID だけ変えて180ファイル作り、全件の読み込み・索引作成・診断を行い、91件目だけに誤記を加えて再診断します。Node.js 24.24.0、Linux、別プロセス5回、他の品質検査終了後の結果です。

| 計測対象 | 中央値 | 最小〜最大 |
| --- | ---: | ---: |
| 180画面の初回処理 | 311 ms | 284〜724 ms |
| 1画面の編集と再診断 | 1.16 ms | 0.89〜1.22 ms |

VS Code の起動、表示、150 ms の入力待ち、外部参照の読み込みは含みません。実際の拡張はプロジェクト全件の事前走査を行いません。通常の CI に追加した拡張バンドルの生成はローカルで72 ms、生成物は約779 KiBでした。Viewer のバンドルに拡張は含めません。

## Neovim・LazyVim と Vim で試す（開発版）

リポジトリのルートで上記のインストールと `pnpm run build:vscode` を実行すると、同じ解析処理を使う単独の Node.js サーバーも生成されます。VS Code のインストールは不要です。環境変数 `SCREEN_SPEC_LSP` に信頼できるビルドの絶対パスを設定してからエディタを起動します。

```sh
export SCREEN_SPEC_LSP="$PWD/packages/vscode/dist/screen-spec-lsp.cjs"
nvim --headless -u NONE -l packages/vscode/test/screen.lua
nvim --headless -u NONE -l packages/vscode/test/neovim.lua
```

### Neovim 0.11 以降

LazyVim では `lua/config/autocmds.lua`、素の Neovim では `init.lua` に追加します。信頼できるプロジェクトのルートに空の `.screen-spec-root` ファイルを置いて有効にします。参照先の未保存編集も同期するため、対象ルート内の共通 YAML・JSON にも接続します。DSL だけを使う場合は filetypes から yaml と json を外せます。

```lua
vim.filetype.add({ extension = { screen = "screen_spec" } })
vim.lsp.config("screen_spec", {
  cmd = { "node", assert(vim.env.SCREEN_SPEC_LSP), "--stdio" },
  filetypes = { "screen_spec", "yaml", "json" },
  root_dir = function(buf, start)
    local root = vim.fs.root(buf, ".screen-spec-root")
    if root then start(root) end
  end,
})
vim.lsp.enable("screen_spec")
```

`:checkhealth vim.lsp` で接続を確認します。LazyVim では上のユーザー編集の例で `EmailField` にカーソルを合わせて `gd`、素の Neovim では `:lua vim.lsp.buf.definition()` を使います。

### Vim + vim-lsp

[vim-lsp](https://github.com/prabirshrestha/vim-lsp) を導入し、信頼できるプロジェクトのルートから Vim を起動する場合の設定例です。

```vim
if executable('node') && filereadable($SCREEN_SPEC_LSP) && filereadable('.screen-spec-root')
  let g:screen_spec_root = getcwd()
  augroup screen_spec
    autocmd!
    autocmd BufRead,BufNewFile *.screen setlocal filetype=screen_spec
    autocmd User lsp_setup call lsp#register_server({
        \ 'name': 'screen_spec',
        \ 'cmd': {server_info -> ['node', $SCREEN_SPEC_LSP, '--stdio']},
        \ 'root_uri': {server_info -> lsp#utils#path_to_uri(g:screen_spec_root)},
        \ 'allowlist': ['screen_spec', 'yaml', 'json'],
        \ })
  augroup END
endif
```

`:LspStatus` で接続、`:LspDefinition` で定義ジャンプを確認します。サーバーは単一ルートで動きます。外部ツールによる更新がクライアントから通知されない場合は参照元を開き直してください。

文字位置のエンコーディングを通知しない vim-lsp では、絵文字の後ろでも位置が合うように全文同期と Unicode コードポイント単位の列を使います。
