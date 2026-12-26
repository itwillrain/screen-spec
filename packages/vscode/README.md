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

### CSV・週別の正本で試す

VS Code では Ctrl+Space と F12、LazyVim では補完と `gd`、vim-lsp では補完と `:LspDefinition` を使います。誤記は保存せず元に戻してください。

1. [週別](../../examples/yabane/screens/weekly.screen) の `bind cell.override` を `bind cell.wrong` に変更します。`not-draft` が出たら `cell.` の直後で補完し、候補が `override` だけになることを確認します。修正後は `draft override` へ移動できます。`display cell.shown` の参照先は計算式です。
2. [CSV](../../examples/yabane/screens/exchange.screen) の `importCsv.received.count` を `importCsv.received.wrong` に変更します。`unknown-received` が出たら `received.` の直後で `candidate`、`count`、`error` を確認します。`count` に戻すと `count = 0` へ、ボタンの `importCsv.apply` からは `input apply` へ移動できます。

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

### 外部操作から OpenAPI に移動する

エディタの起動前に、サービス名とワークスペースからの相対パスを設定します。

```sh
export SCREEN_SPEC_OPENAPI='{"Store":"contracts/store.yaml"}'
```

`call Store.quote(...)` の `Store` または `quote` で定義へ移動すると、指定ファイルの `operationId: quote` に移動します。LazyVim は `gd`、vim-lsp は `:LspDefinition`、VS Code は F12 です。操作の read / change 設定とは独立しています。

- OpenAPI 3 の YAML / JSON（4,194,304 UTF-16 コード単位まで）を移動時だけ読みます。エディタから同期された未保存の内容を優先します。
- `paths` 内の HTTP 操作で完全一致が一つのときに限ります。外部 URL、ワークスペース外、`$ref` の追跡、他の `.screen` の同名宣言の探索には対応しません。

## 編集対象

画面の診断・補完・定義移動は `.screen` だけを対象とします。旧画面YAMLは拡張を起動しません。OpenAPIのYAMLとJSONは外部操作の定義先として読みます。

## DSL の性能計測

`pnpm run build:vscode` 後にルートで実行します。

```sh
node --import tsx packages/vscode/test/measure.ts 180
node --import tsx packages/vscode/test/measure.ts 300
```

CSV・週別を半数ずつ、画面名を変えてメモリ上に用意します。初回は Rust プロセス起動、全画面の診断と定義検索を含みます。91画面目の週別で下書きの参照を壊して診断と補完を確認し、修正後に定義を再検索します。

| 画面数 | 初回 | 誤記と補完 | 修正と定義検索 |
| --- | ---: | ---: | ---: |
| 180 | 73.31 ms | 1.21 ms | 0.33 ms |
| 300 | 114.93 ms | 1.21 ms | 0.37 ms |

Linux、Node.js 24.24.0、rustc 1.88.0（-O）、計測コードを JS に変換し別プロセス5回の中央値。ファイル読み込み、エディタ起動、表示、入力待ちは含みません。従来の YAML 計測とは処理範囲が異なります。実際の拡張は全画面を事前走査しません。

## Neovim・LazyVim と Vim で試す（開発版）

リポジトリのルートで上記のインストールと `pnpm run build:vscode` を実行すると、同じ解析処理を使う単独の Node.js サーバーも生成されます。VS Code のインストールは不要です。環境変数 `SCREEN_SPEC_LSP` に信頼できるビルドの絶対パスを設定してからエディタを起動します。

```sh
export SCREEN_SPEC_LSP="$PWD/packages/vscode/dist/screen-spec-lsp.cjs"
nvim --headless -u NONE -l packages/vscode/test/screen.lua
nvim --headless -u NONE -l packages/vscode/test/neovim.lua
vim -Nu NONE -i NONE -n -es -S packages/vscode/test/weekly.vim
```

### Neovim 0.11 以降

LazyVim では `lua/config/autocmds.lua`、素の Neovim では `init.lua` に追加します。信頼できるプロジェクトのルートに空の `.screen-spec-root` ファイルを置いて有効にします。参照先の未保存編集も同期するため、対象ルート内のOpenAPI YAML・JSON にも接続します。DSL だけを使う場合は filetypes から yaml と json を外せます。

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

`:checkhealth vim.lsp` で接続を確認します。LazyVim では週別画面の `cell.override` にカーソルを合わせて `gd`、素の Neovim では `:lua vim.lsp.buf.definition()` を使います。

### Vim + vim-lsp

上の `weekly.vim` は Vim のジョブ通信で診断の行・列、補完、修正と定義移動を照合します。vim-lsp プラグイン自体の起動確認は含みません。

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

### 管理系8画面のDSL

リポジトリ直下から、管理系のCLIと同じ4つの `contracts.tsv` を読み、エディタ用の環境変数を設定できます。現在のシェルで既存の設定を置き換えるため、検証用シェルで実行してください。プロジェクトを信頼できる場合に限り、同じシェルからエディタを起動します。

```sh
export SCREEN_SPEC_EFFECTS="$(node experiments/admin-migration/editor.mjs effects)"
export SCREEN_SPEC_OPENAPI="$(node experiments/admin-migration/editor.mjs openapi)"
```

例として `examples/pages/users/edit.screen` の保存ボタンの `submit` から同じ画面の操作へ、`Users.updateUserById` から `examples/openapi/users.yaml` の該当操作へ移動できます。署名の型と引数順はCLIの `--contracts` で検証します。補完・定義移動・診断位置の検証は、実際のAPI通信や公開画面の切替を伴いません。
