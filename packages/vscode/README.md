# Screen Spec for VS Code

画面仕様の YAML を編集中に、項目とイベントの名前を補完し、参照先へ移動できます。診断は CLI の単一ファイル検証と同じ `@screen-spec/core` の `validateSpec` を使います。

## 開発版を試す

VS Code 1.95 以降のデスクトップ版を使います。リポジトリのルートで次のコマンドを実行してください。最後の行は macOS / Linux の例です。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build:vscode
code --extensionDevelopmentPath="$PWD/packages/vscode" .
```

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
nvim --headless -u NONE -l packages/vscode/test/neovim.lua
```

### Neovim 0.11 以降

LazyVim では `lua/config/autocmds.lua`、素の Neovim では `init.lua` に追加します。信頼できるプロジェクトのルートに空の `.screen-spec-root` ファイルを置いて有効にします。参照先の未保存編集も同期するため、対象ルート内の共通 YAML・JSON にも接続します。画面固有の補完、診断、定義ジャンプは `*.screen.yaml` と `*.screen.yml` に限定します。

```lua
vim.lsp.config("screen_spec", {
  cmd = { "node", assert(vim.env.SCREEN_SPEC_LSP), "--stdio" },
  filetypes = { "yaml", "json" },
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
    autocmd User lsp_setup call lsp#register_server({
        \ 'name': 'screen_spec',
        \ 'cmd': {server_info -> ['node', $SCREEN_SPEC_LSP, '--stdio']},
        \ 'root_uri': {server_info -> lsp#utils#path_to_uri(g:screen_spec_root)},
        \ 'allowlist': ['yaml', 'json'],
        \ })
  augroup END
endif
```

`:LspStatus` で接続、`:LspDefinition` で定義ジャンプを確認します。サーバーは単一ルートで動きます。外部ツールによる更新がクライアントから通知されない場合は参照元を開き直してください。
