# @screen-spec/core

DSL から生成した画面データ（`.view.json`）と Fixture・共通部品を、OpenAPI と同じようにアプリケーションや検証ツールから扱うためのコアライブラリです。YAML のパース、相対 $ref の解決、JSON Schema・意味解析・OpenAPI mapping の検証を提供します。

## Install

```sh
npm install @screen-spec/core
```

## Browser / bundler

ブラウザ安全な API はメインエントリから利用できます。外部参照の取得方法はローダーとして注入します。

```ts
import { validateSpec } from "@screen-spec/core"

const raw = await fetch("/specs/pages/users/edit.view.json").then((response) => response.text())
const result = await validateSpec(raw, new URL("/specs/pages/users/edit.view.json", location.href).href, async (uri) =>
  fetch(uri).then((response) => response.text()),
)

if (!result.valid) console.error(result.issues)
const document = JSON.parse(raw)
```

## Node.js

Node 専用 API は `/node` サブパスから利用します。

```ts
import { validateDocument, resolveDocument } from "@screen-spec/core/node"

const result = await validateDocument("./specs/pages/users/edit.view.json")
const resolved = await resolveDocument("./specs/pages/users/edit.view.json")

if (!result.valid) process.exitCode = 1
```

## JSON Schema

OpenAPI の schema 配布と同じように、検証環境へ JSON Schema 自体を渡せます。

```ts
import schema from "@screen-spec/core/schema" with { type: "json" }

console.log(schema.$schema)
```

このパッケージは画面を描画・実行しません。Screen Specification の契約を読み込み、検証し、解決済み文書を利用者へ渡す境界です。
