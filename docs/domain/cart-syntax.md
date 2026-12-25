# カートの仕様からどの語を削れるか

[M34.1 #118](https://github.com/itwillrain/screen-spec/issues/118) の構文比較。対象は [FORMS のカート](cart-dsl-review.md) のコード部分。数量変更、再計算、クーポン、確認、注文の判定例を維持する。現行の処理系では実行できない設計案。

**提案は from・set・clear の3語を省き、操作の書き出しを1種類にすること。** 初期状態、商品キー、重複要求の扱いは引き続き明示する。

| 案 | 空行を除く行数 | 改行・空白込みの文字数 | 空白類を除く文字数 |
| --- | ---: | ---: | ---: |
| 前案 | 82 | 1,919 | 1,360 |
| 推奨案 | 61 | 1,814 | 1,348 |
| さらに7語を省く比較案 | 61 | 1,719 | 1,265 |

行数は約26%減るが、空白類を除くと約0.9%減。主な効果は操作を読むときの視線移動を減らせる可能性にある。読解時間や解析速度は未計測。最短案は省略の代償を調べる試算で、動作の一致は仮定しない。

## 推奨案の全体

```text
screen Cart "ショッピングカート" {
  data {
    items CartItem[]
    coupon Coupon?
    quote Quote?
  }
  draft {
    code string = ""
    agreed bool = false
  }
  state { initial ready, reviewing, ordering, checking, completed }

  rules {
    stocked "全商品が購入可能" = items.all(i => i.quantity in 1..i.limit)
    priced "最新の金額が確定" = quote != null && !recalculate.pending
    canBuy "購入条件を満たす" =
      !items.empty && stocked && !applyCoupon.pending && priced && agreed
  }

  group CartBody when ready {
    repeat item in items key item.id {
      number quantity "数量" bind item.quantity {
        range 1..item.limit
        change -> recalculate
      }
    }
    text couponCode "クーポンコード" bind code { enter -> applyCoupon }
    button apply "適用" -> applyCoupon
    money total "合計" = quote.total when priced
    checkbox consent "表示金額に同意する" bind agreed when priced
    button next "購入手続きへ" -> checkout

    button retry "再計算" -> recalculate when recalculate.failed
  }

  action checkout: ready -> reviewing require canBuy
  action cancel: reviewing -> ready

  action recalculate: ready {
    quote = null
    agreed = false
    call latest Store.quote(items, coupon)
    success { quote = result }
    failure { show "金額を再計算してください" }
  }

  action applyCoupon: ready require code != "" {
    call reject Store.validateCoupon(code)
    success {
      coupon = result
      run recalculate
    }
    failure { show "クーポンを確認してください" }
  }

  modal Review "注文内容の確認" when reviewing {
    money amount "合計" = quote.total
    button back "戻る" -> cancel
    button submit "注文を確定" -> submitOrder
  }
  action submitOrder: reviewing require canBuy {
    call reject Store.createOrder(quote.id)
    pending -> ordering
    success -> completed
    failure PRICE_CHANGED -> ready { run recalculate }
    failure -> checking
  }
}
```

## 操作の読み方

```ebnf
action     = "action" name ":" stateRef [ "->" stateRef ] [ "require" expr ] [ body ] ;
body       = "{" { assignment | run | show } [ call { response } ] "}" ;
assignment = writableRef "=" expr ;
call       = "call" ( "latest" | "reject" ) apiRef "(" [ arguments ] ")" ;
response   = ( "pending" | "success" | "failure" [ errorCode ] )
             ( "->" stateRef [ effects ] | effects ) ;
effects    = "{" { assignment | run | show } "}" ;
run        = "run" actionRef ;
show       = "show" string ;
```

この抜粋では式、型、名前、改行の字句規則は別途扱う。操作は遷移か本体の少なくとも一方を持つ。直接遷移と非同期呼び出しの併記は禁止し、非同期の遷移先は応答側に書く。1操作で追跡する呼び出しは1件。pending は要求を受理した時点の状態を宣言する。行の順でAPI送信後に実行する命令ではない。

| 位置 | 左辺 | 矢印の先 |
| --- | --- | --- |
| ボタン・入力イベント | 項目またはイベント | 操作 |
| action の見出し | 開始状態 | 遷移先の状態 |
| pending・success・failure | 要求の段階または結果 | 遷移先の状態 |

- `action checkout: ready -> reviewing require canBuy` は ready で canBuy を検査してから遷移する。条件が偽なら拒否、未観測で決められなければ判定不能。いずれも状態と要求を変更しない。
- `from` はコロンの直後の開始状態で表す。対象外の状態では条件より先に拒否する。複数の開始状態は今後の比較対象であり、CSVの既存ケースを単一状態に限定しない。
- `set` は更新可能な data・draft への代入で表す。rules 内の等号は導出定義。条件内の単独の等号は誤りとして `==` を提案する。導出値への代入も拒否する。
- `clear quote` は `quote = null` に統一する。未観測、空文字、明示0は別に扱う。null を許容しない項目なら右辺を診断する。
- 結果の代入と通知は波括弧に置く。たとえば `success -> recalculate` は状態参照として解決し、操作しか存在しなければ `success { run recalculate }` を提案する。
- エラーコード付きの応答を既定の failure より優先する。PRICE_CHANGED なら ready への遷移後の状態で再計算し、結果不明なら checking で止める。古い見積の成功・失敗はいずれも反映しない。

## どこまで予約するか

**語を認識する位置を限定する。** 全域で識別子に使えない語の候補は値リテラルの `true`、`false`、`null` の3語。その他は構文上の位置で解釈する。これは言語全体の確定数ではない。

| 位置 | 例 | 区別するもの |
| --- | --- | --- |
| 宣言の先頭 | screen、state、action、button | 宣言種別。直後は名前として読む |
| 呼び出し直後 | latest、reject | 要求の競合規則。省略は診断する |
| 呼び出しの結果 | pending、success、failure | 応答節。ドットの後の pending はメンバー名 |
| 式の中 | result、in | result は応答内の束縛。in は中置演算子 |

文脈依存にするときの受け入れ例は `button next "次へ" -> checkout`、`action next: ready -> reviewing`、`item.state`、`item.pending`。別々の例として解決する。利用者が `state` や `pending` を外部モデルに持っていても改名を要求しない。応答内で同名の result と衝突する場合は暗黙の上書きを禁止し、両方の位置を示す。新規の語を追加するたびに名前の衝突と入力途中の補完をテストする。

## さらに7語を省くと何が失われるか

| 省略候補 | 最短案で必要になる約束 | 推奨案で残す理由 |
| --- | --- | --- |
| action | コロンの形から宣言を推測 | 操作の開始を探しやすくし、入力途中でも補完できる |
| initial | 先頭が初期状態 | GUIの並べ替えで開始状態が変わらない |
| key | 全コレクションで id を仮定 | 週別の複合キーにも拡張できる |
| bind | 表示も編集も等号にする | 金額の表示と数量の書き戻しを区別できる |
| require | when に統一 | 非表示と操作不可を条件表で区別できる |
| reject | 未指定なら重複拒否 | 注文の再送方針をコードレビューで確認できる |
| run | 名前だけで操作を呼び出す | 再計算の呼び出しと状態遷移を見分けられる |

## GUIで確かめる変更

1. 購入手続きへ → 注文内容を確認。CartBody の next の文字列1件だけを編集する。操作名と同名の別項目は保つ。
2. 注文確定時だけ追加の同意を求める。新しい条件を定義した上で submitOrder の require だけを変更する。共有する canBuy を変更する場合は checkout にも影響することを先に示す。
3. 状態一覧を並べ替える。初期状態は ready のまま。商品を並べ替えた後に数量を変更し、同じ商品キーに反映されることを確認する。

前案と推奨案の提示順を入れ替え、「購入できる条件」「注文結果が不明なときの遷移先」「古い応答の扱い」を尋ねる。正答、所要時間、定義を往復した回数を別々に記録する。短縮しても誤読が増えれば見直す。

<details>
<summary>再計測と記述の照合（リポジトリ直下で Node.js を使用）</summary>

LFに統一し、末尾改行を除いてUnicodeコードポイントを数える。前案の空白だけの行は文字数に含める。次の展開はこのカートだけに限定する。表記の差を戻した字句列の照合で、実行結果の検証は含まない。

```sh
node --input-type=module <<'JS'
import { readFileSync } from "node:fs"
import assert from "node:assert/strict"

function sample(name) {
  const md = readFileSync("docs/domain/" + name + ".md", "utf8")
  return md.replaceAll("\r\n", "\n").split("```text\n")[1].split("\n```")[0]
}

const previous = sample("cart-dsl-review")
const proposal = sample("cart-syntax")
const minimum = proposal.replaceAll("call reject ", "call ")
  .replaceAll("bind ", "= ").replaceAll("require ", "when ")
  .replace(/\b(?:run|initial|action|key item\.id) /g, "")

for (const s of [previous, proposal, minimum]) {
  console.log(s.split("\n").filter(line => line.trim()).length,
              [...s].length, [...s.replace(/\s/g, "")].length)
}

// この例に限り、新旧の表記差を吸収してトークン列を照合する。
const tokens = s => s.match(/"[^"]*"|\w+|->|!=|&&|\.\.|[^\s]/gu)
const expanded = proposal
  .replace("initial ready, reviewing, ordering, checking,", "ready initial reviewing ordering checking")
  .replace(/bind (item\.quantity|code) \{/g, "{ bind $1")
  .replace("checkout: ready -> reviewing require canBuy", "checkout { ready -> reviewing require canBuy }")
  .replace(/(recalculate|applyCoupon|submitOrder): (ready|reviewing)(.*?) \{/g, "$1 { from $2$3")
  .replace("quote = null", "latest clear quote")
  .replace("agreed = false", "set agreed = false")
  .replace("call latest", "call")
  .replace("success { quote = result }", "success -> quote = result")
  .replace(/failure \{ show (".*?") \}/g, "failure -> show $1")
  .replace("coupon = result", "set coupon = result")
  .replace(/call reject (Store\.createOrder\(quote\.id\))\s+(pending -> ordering)/, "reject $2 call $1")
  .replaceAll("call reject", "reject call")
assert.deepEqual(tokens(expanded), tokens(previous))
JS
```

</details>
