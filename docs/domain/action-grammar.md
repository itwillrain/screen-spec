# 操作と応答をひとまとまりで読む

[M34.1 #118](https://github.com/itwillrain/screen-spec/issues/118) の第4案。[前案](cart-syntax.md)で残った `call reject` の読みづらさを解消し、ECと室内機器の例に共通する文法を定義する。ここでの文法は比較用。現行のRust・CLI・Viewerには未採用。

## 採用した非同期処理の規則

- [#129](https://github.com/itwillrain/screen-spec/issues/129)　call の先頭に concurrency latest または concurrency reject を1つ書く。
- [#130](https://github.com/itwillrain/screen-spec/issues/130)　変更系の成否不明は unknown に分ける。再送前に外部の状態を照合する。
- [#131](https://github.com/itwillrain/screen-spec/issues/131)　同時実行の範囲は画面インスタンスと操作IDで決まる。対象別に分ける場合だけ key を加える。以下の具体的な引数表記は試案。

[設計検証の再現手順](action-experiments.md)では構文の受理と実行時の判定を分けて確認できる。

| 書き方 | 読み取れること | 判断 |
| --- | --- | --- |
| `call reject Store.createOrder(quote.id)` | 冒頭に制御語が2つ並ぶ | 注文を拒否する命令に見える |
| `call Store.createOrder(quote.id) once` | 一度だけ、という印象を与える | 処理中の再要求だけを拒否する意味とずれる |
| `call Store.createOrder(quote.id) { … }` | 呼び出し先が先に分かり、競合規則と応答が同じ範囲に入る | 採用。1段深くなる代わりに応答の所属が明確になる |

`concurrency` と `unknown` を文脈依存の語に加える。前者は同じ操作が重なったときの扱い、後者は外部で処理が成立したか確定できない結果を表す。全域で名前に使えない語は true、false、null の3つを維持する。

| 例 | 重複時 | 成功 | 不成立が確定 | 成否不明 |
| --- | --- | --- | --- | --- |
| 金額の再計算 | latest | 最新の見積を採用 | 見積を空に保つ | 読取失敗として再計算可能 |
| クーポンの照会 | reject | 適用して再計算 | 入力を保持 | 読取失敗として再照会可能 |
| 注文の作成 | reject | 完了 | 価格変更なら再計算、他は同意を解除 | checking で再注文を止める |
| 電源を入れる | reject | 現在値を再取得 | 操作可能に戻る | 現在値を確認するまで再操作を止める |

## FORMS のカート

カート取得後から始める。items は取得済み。任意値の初期値は null とし、未取得の見積は再計算ボタンから取得できる。Store はホスト提供の外部契約。照会は副作用なし、注文は外部に変更を加える。金額・購入可否を最終的に判定するのは注文先とする。

```screen
screen Cart "ショッピングカート" {
  model CartItem {
    id string
    quantity int
    limit int
  }
  model Coupon { code string }
  model Quote { id string total money }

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

    button retry "再計算" -> recalculate when quote == null && !recalculate.pending
  }

  action checkout: ready -> reviewing require canBuy
  action cancel: reviewing -> ready

  action recalculate: ready {
    quote = null
    agreed = false
    call Store.quote(items, coupon) {
      concurrency latest
      success { quote = result }
      failure { show "金額を再計算してください" }
    }
  }

  action applyCoupon: ready require code != "" {
    call Store.validateCoupon(code) {
      concurrency reject
      success {
        coupon = result
        run recalculate
      }
      failure { show "クーポンを確認してください" }
    }
  }

  modal Review "注文内容の確認" when reviewing {
    money amount "合計" = quote.total
    button back "戻る" -> cancel
    button submit "注文を確定" -> submitOrder
  }
  label done "注文が完了しました" when completed
  group Status when checking {
    label message "注文結果が不明です。再注文せず履歴をご確認ください"
  }

  action submitOrder: reviewing require canBuy {
    call Store.createOrder(quote.id) {
      concurrency reject
      pending -> ordering
      success -> completed
      failure PRICE_CHANGED -> ready { run recalculate }
      failure -> ready {
        agreed = false
        show "注文できませんでした"
      }
      unknown -> checking
    }
  }
}
```

前案の一律の失敗遷移を変更した。既定の failure に入れるのは外部で不成立が確認できた場合だけ。checking の間はカートを編集できない。履歴照会はこの画面の外にあり、復帰経路は未検証。注文の一意性にはサーバー側の契約も必要になる。

## ホームラボで同じ規則を試す

架空の室内センサーと電源。Lab.read は機器の現在値を取り直す。Lab.setPower は目標値を指示する。応答が途切れた場合、電源を再操作する前に現在値を読み直す。機器や実サービスへの接続は行わない。

```screen
screen Room "室内の状態" {
  model Reading { temperature int powered bool }
  data {
    reading Reading?
  }
  state { initial ready, sending, checking }

  label temperature "室温" = reading.temperature when reading != null
  label current "電源" = reading.powered when reading != null
  button refresh "最新値を取得" -> refreshReading
  button power "電源を入れる" -> powerOn
  label notice "結果が不明です。機器の状態を確認してください" when checking

  action refreshReading: ready, checking {
    call Lab.read() {
      concurrency latest
      success -> ready { reading = result }
      failure { show "状態を取得できませんでした" }
    }
  }

  action powerOn: ready require !refreshReading.pending {
    call Lab.setPower(true) {
      concurrency reject
      pending -> sending
      success -> ready { run refreshReading }
      failure -> ready { show "電源操作に失敗しました" }
      unknown -> checking
    }
  }
}
```

checking で再取得に失敗した場合、failure に遷移先がないので checking に留まる。読取成功時に表示するのは観測した状態であり、先の指示が成功したという履歴の証明には使わない。

## 商品別の在庫照会

同じ一覧にある数量変更と在庫照会で競合の範囲が異なる。数量を変えると送料を含むカート全体の見積が古くなる。一方、椅子の在庫を調べても机の在庫照会は有効なままにする。

| 目的 | call の指定 | 椅子A → 机B → 椅子A と連続操作した場合 |
| --- | --- | --- |
| カートの再計算 | concurrency latest | 最後の要求だけが有効 |
| 各商品の在庫照会 | concurrency latest key item.id | 最初のAだけ失効。Bと最後のAが有効 |
| 商品ごとの重複防止 | concurrency reject key item.id | 最初のAが処理中なら最後のAを拒否。Bは受理 |

いずれも途中で応答が返らない場合。GUIでは「画面内でこの操作を共有」「商品ごとに分ける」の選択と、後者のキーを表示する。repeat の key は描画時の行識別に使い、通信の競合規則に暗黙には引き継がない。

```screen
screen Stock "在庫照会" {
  model Product { id string stock int? }
  data { items Product[] }
  state { initial ready }

  repeat item in items key item.id {
    label count "在庫" = item.stock
    button refresh "在庫を更新" -> refreshStock(item)
  }

  action refreshStock(item: Product): ready {
    call Store.stock(item.id) {
      concurrency latest key item.id
      success { item.stock = result }
      failure { show "在庫を取得できませんでした" }
    }
  }
}
```

### キーの寿命と書き戻し

- 操作の引数は呼び出し時に束縛する。キーはその時点で取得する。今回の例では一意で空でない文字列の item.id を使う。未観測、重複、変更可能な在庫数、表示位置をキーに使わない。無効な要求は既存の要求を失効させない。
- 行への更新は、開始時の配列位置を使わず、同じキーで生存している行を参照する。並べ替えでは保つ。削除時にその行に属する要求を失効させる。削除を観測した後で同じIDを再追加しても、以前の要求は復活しない。
- 画面破棄時は全要求を失効させ、再生成された画面に古い応答を反映しない。変更系では画面の失効と外部処理の取消を区別する。複数のキーから同時に画面全体の状態を遷移させる規則は今回の例に含めない。

## 一つの記号に期待すること

| 記号 | 位置と意味 |
| --- | --- |
| `:` | 引数名と型を区切る。操作名または引数リストの後に開始状態を列挙する。カンマは複数の開始状態のいずれかを表す |
| `->` | 項目のイベントから操作へ、操作・応答から状態へ。操作には引数を渡せる。状態は名前1つ |
| `=` | 宣言では初期値・導出値・表示値、効果ブロックでは値の更新。比較は `==` |
| `{}` | 宣言の範囲と、同時に確定する効果の範囲。call の中では同じ要求に属する応答節 |
| `?` / `[]` | 任意値と配列。T[]? は配列自体が null を取り得る |
| `..` / `=>` | 両端を含む整数範囲と、有限配列に対する all・any の要素束縛 |

識別子は英字または下線で始め、以降は英数字と下線。表示名は日本語を含む二重引用符の文字列。エスケープは引用符、バックスラッシュ、n、t。整数は0または先頭0なしの非負十進。空白・改行と行末までの `//` コメントは文字列の外で区切りとして扱う。記号は最長一致。宣言順で参照の可否を変えない。

表示名とIDは分ける。表示は when、入力の書き戻しは bind、操作の開始可否は require で定義する。状態を条件に書くときは「現在その状態か」を意味する。状態、項目、値、操作を同じ位置から一意に解決できなければ候補の宣言位置を示す。result は成功節の中だけで有効。組み込み名と同名のフィールドはドットの後で使用できる。

## 構文規則

この3画面で使う範囲を記述したEBNFの簡略表記。1行1規則、引用符内は終端記号。後置の ? は省略可、* は0回以上、+ は1回以上。ID、STR、NUM は識別子、文字列、整数。外部APIの定義、画面間遷移、検証用の言語は別の契約として扱う。

```ebnf
screen = "screen" ID STR "{" member* "}"
member = model | data | state | rules | view | action
model = "model" ID "{" field+ "}"
data = "data" "{" field+ "}" | "draft" "{" field+ "}"
field = ID type init?
type = ID array? nullable?
array = "[" "]"
nullable = "?"
init = "=" literal
state = "state" "{" entry moreState* "}"
entry = first? ID
first = "initial"
moreState = "," entry
rules = "rules" "{" rule+ "}"
rule = ID title? "=" expr
title = STR
view = container | repeat | input | button | display | label
container = "group" ID visible? children | "modal" ID STR visible? children
children = "{" view+ "}"
repeat = "repeat" ID "in" path "key" path children
visible = "when" expr
input = widget ID STR "bind" path visible? options?
widget = "number" | "text" | "checkbox"
options = "{" option+ "}"
option = "range" interval | "change" "->" invoke | "enter" "->" invoke
button = "button" ID STR "->" invoke visible?
invoke = ID actual?
actual = "(" args ")"
display = "money" ID STR "=" expr visible?
label = "label" ID STR value? visible?
value = "=" expr
action = header transition guard? | header guard? body
header = "action" ID parameters? ":" sources
parameters = "(" param moreParam* ")"
param = ID ":" type
moreParam = "," param
sources = ID moreSource*
moreSource = "," ID
transition = "->" ID
guard = "require" expr
body = effects | "{" effect* call "}"
effects = "{" effect+ "}"
effect = path "=" expr | "run" invoke | "show" STR
call = "call" path "(" args? ")" "{" policy pending? success special* fallback unknown? "}"
policy = "concurrency" mode scope?
mode = "latest" | "reject"
scope = "key" path
pending = "pending" transition
success = "success" outcome
special = "failure" ID outcome
fallback = "failure" outcome
unknown = "unknown" outcome
outcome = transition effects? | effects
args = expr moreArg*
moreArg = "," expr
expr = term orTail*
orTail = "||" term
term = comparison andTail*
andTail = "&&" comparison
comparison = unary compare?
compare = op unary | "in" interval
op = "==" | "!=" | "<" | "<=" | ">" | ">="
interval = unary ".." unary
unary = "!" unary | atom
atom = literal | path | "(" expr ")" | path "." quantifier "(" ID "=>" expr ")"
quantifier = "all" | "any"
path = ID access*
access = "." ID
literal = NUM | STR | "true" | "false" | "null"
```

式は強い順に参照・括弧、否定、比較または範囲への所属、論理積、論理和。比較の連鎖は受け付けない。左から短絡評価し、未観測の値を実際に必要としたら判定不能として操作を開始しない。null は既知の値。空配列の all は真になるため、カートの空判定は独立して残す。

## 構文の後で検査する規則

- 画面に状態の宣言と初期状態を各1件置く。状態・操作・項目・型の参照、同じ範囲の重複、導出値の循環を検査する。繰り返しのキーは空や重複を許さない。実データが必要な判定は読込時にも行う。
- bind と代入の対象は書き込み可能な値だけ。型を照合し、nullable な値の参照には存在の根拠を求める。priced の定義や canBuy の条件から確認する。入力の range 違反時は値を変えず変更イベントも発行しない。
- GUIは単純な条件だけを編集可能にしてよい。未対応の式は保持する。編集時はIDと版を照合し、無関係な空白やコメントは変更しない。整形を明示した場合だけ半角空白2個で字下げする。応答の並びは文法順。名前や宣言の並べ替えは行わない。
- call は操作につき最大1件。外部契約で読取か変更かを指定する。未分類の呼び出しは診断して止める。HTTPメソッドや操作名から推測しない。変更には reject と unknown を必須にする。読取で結果を取得できない場合は failure とし、unknown 節は使用しない。同じエラーコードの重複を拒否する。run の即時呼び出しが循環する場合は経路を示す。

### 結果の照合

ホストは変更要求の送信前に、後から結果を照会できる識別子を確保する。画面内の要求IDとは用途が異なる。成否不明で元の要求を閉じた後の遅延成功は画面に直接適用せず、結果照会で確定する。再読込時も未確定の注文があればホストが先に照合する。識別子や照会手段がなければ再送を許可せず、履歴やサポートへの確認を案内する。注文の外部照合、保存先、画面の復元はホスト側の責務で、この試作では未実装。

## 実行時に守る順序

1. 開始状態、実行中の競合、require、引数を確認する。reject は同じ競合範囲で処理中の操作を拒否する。失敗した操作は代入も要求の失効も残さない。
2. latest は同じ画面インスタンス・操作ID・指定したキーで受理した最新の要求だけを有効とする。キーを省略した場合は同じ画面インスタンス・操作IDで1件。処理の中断は前提にしない。
3. 呼出し前の代入、処理中フラグ、pending の遷移をまとめて確定し、ホストへ要求を渡す。操作名.pending は処理中の真偽値、操作名.failed は直近の確定失敗を示し、次の受理時に解除する。
4. 画面インスタンスと要求IDが一致する未完了の応答だけを受理する。成功、確定失敗、成否不明を外部契約で区別する。コード別の failure を先に選び、該当しない確定失敗だけ既定の failure に渡す。変更要求のタイムアウトを確定失敗と推定しない。
5. 応答の遷移先で効果を記述順に適用し、run の開始処理を含めて一度に公開する。クーポン適用後、古い金額で確認に進める瞬間を作らない。遷移を省略した場合は応答直前の状態を保つ。

## 次に実行系で確認する判定例

| 操作列 | 期待値 |
| --- | --- |
| 2脚の要求A、3脚の要求B、B成功、A失敗 | Bの金額を保ち、Aのエラーは表示しない |
| A処理中に上限を超える数量を入力、A成功 | 入力を拒否し、Aの結果は有効 |
| クーポンのEnter直後に適用を押す | 照会1件。結果を受け取るまで購入不可 |
| 注文の価格変更エラー | ready で新しい見積を要求し、同意を解除 |
| 注文送信後に応答を失う | checking で再送なし。通常の失敗メッセージを出さない |
| 電源操作の成否不明、再読取失敗、再読取成功 | checking を維持した後、最新の観測値で ready に復帰 |

<details>
<summary>3画面と誤記の構文チェックを再現する（Node.js、追加依存なし）</summary>

リポジトリのルートから実行する。この文書に固定された文法と小さな例だけを対象に、終端まで読み取れるかを確認する。構文木の一意性、型、参照、非同期の動作や性能は検査しない。本番のパーサーには使用しない。

```sh
node --input-type=module <<'JS'
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
const md = readFileSync("docs/domain/action-grammar.md", "utf8").replaceAll("\r\n", "\n")
const blocks = lang => md.split("```" + lang + "\n").slice(1).map(s => s.split("\n```")[0])
const grammar = new Map(blocks("ebnf")[0].trim().split("\n").map(line => {
  const [name, rhs] = line.split(" = ")
  return [name, rhs.split(" | ").map(seq => seq.split(" "))]
}))
const word = /^[A-Za-z_][A-Za-z_0-9]*$/
const integer = /^(0|[1-9]\d*)$/
function accept(source) {
  const lex = /\s+|\/\/[^\r\n]*|"(?:[^"\\\r\n]|\\["\\nt])*"|[A-Za-z_][A-Za-z_0-9]*|[0-9]+|->|=>|==|!=|<=|>=|\.\.|\|\||&&|[{}(),.:?!<>=\[\]]/gy
  const input = []
  while (lex.lastIndex < source.length) {
    const hit = lex.exec(source)
    if (!hit) return false
    if (!/^\s|^\/\//.test(hit[0])) input.push(hit[0])
  }
  const cache = new Map()
  function ends(symbol, pos) {
    const key = symbol + ":" + pos
    if (cache.has(key)) return cache.get(key)
    const result = new Set()
    const token = input[pos]
    if (grammar.has(symbol)) {
      for (const seq of grammar.get(symbol)) {
        let positions = new Set([pos])
        for (const part of seq) {
          const mode = /[?*+]$/.test(part) ? part.at(-1) : ""
          const name = mode ? part.slice(0, -1) : part
          const next = new Set(mode === "*" || mode === "?" ? positions : [])
          const visit = p => { for (const end of ends(name, p)) next.add(end) }
          positions.forEach(visit)
          if (mode === "*" || mode === "+") next.forEach(visit)
          positions = next
          if (!positions.size) break
        }
        positions.forEach(p => result.add(p))
      }
    } else if (token !== undefined) {
      const match = symbol === "ID" ? word.test(token) && !["true","false","null"].includes(token)
        : symbol === "NUM" ? integer.test(token)
        : symbol === "STR" ? token.startsWith('"')
        : token === JSON.parse(symbol)
      if (match) result.add(pos + 1)
    }
    cache.set(key, result)
    return result
  }
  return ends("screen", 0).has(input.length)
}

const [cart, room, stock] = blocks("screen")
const cases = [
  [true, stock],
  [true, stock.replace("latest key", "reject key")],
  [true, stock.replace("latest key item.id", "latest")],
  [false, stock.replace("latest key item.id", "latest key")],
  [false, stock.replace("latest key item.id", "key item.id latest")],
  [false, stock.replace("latest key item.id", "latest key item.id key item.id")],
  [false, stock.replace("refreshStock(item)", "refreshStock(item,)")],
  [false, stock.replace("item: Product", "item:")],
  [true, cart], [true, room],
  [true, cart.replace('button apply "適用"', 'button apply "適用🪑"').replaceAll("\n", "\r\n")],
  [true, room.replace("reading.temperature", "reading.pending")],
  [false, room.replace("model Reading", "model null")],
  [false, room.replace("Lab.setPower(true)", "Lab.setPower(true,)")],
  [false, cart.replace("concurrency latest", "concurrency latest concurrency reject")],
  [false, cart.replace('failure { show "金額を再計算してください" }', "")],
  [true, cart.replaceAll("item.quantity", "item.state")],
  [true, cart.replace("require canBuy", "require (canBuy || false) && true")],
  [true, cart.replace("items CartItem[]", "items CartItem[] // 商品一覧")],
  [false, cart.replace("concurrency latest", "")],
  [false, cart.replace("concurrency latest", "concurrency once")],
  [false, cart.replace("call Store.quote", "call latest Store.quote")],
  [false, cart.replace("pending -> ordering", "pending = ordering")],
  [false, cart.replace("success -> completed", 'success -> show "完了"')],
  [false, cart.replace("unknown -> checking", "unknown -> checking unknown -> ready")],
  [false, cart.replace("failure PRICE_CHANGED", "failure -> ready failure PRICE_CHANGED")],
  [false, cart.replace('require code != ""', 'require code = ""')],
  [false, cart.replace("ready -> reviewing", "ready ->")],
  [false, room.replace("ready, checking {", "ready, {")],
  [false, room.slice(0, -1)]
]
for (const [i, [expected, source]] of cases.entries()) {
  assert.equal(accept(source), expected, "case " + (i + 1))
}
console.log(cases.length + " syntax checks passed")
JS
```

</details>
