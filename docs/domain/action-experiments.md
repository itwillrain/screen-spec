# M34.1 の設計案を壊して確かめる

[文法案](action-grammar.md)の3つのコード例を入力にした小さな実験。非同期の競合、応答の振り分け、GUIからのラベル編集を扱う。正式なパーサー、実通信、実機操作は使わない。

## どの誤りを検出できたか

当初の2例でテストを通した後、次の変更を一つずつ加えて失敗することを確認した。各回で元の入力へ戻した。

| 変更 | 検出する場面 |
| --- | --- |
| 見積の latest を reject にする | 2回目の見積を受理できない |
| クーポンの reject を latest にする | 処理中の重複要求を受理してしまう |
| 注文の unknown を ready にする | 成否不明の直後に操作できる状態に戻る |
| PRICE_CHANGED の遷移先を checking にする | 価格変更の専用分岐が想定した復帰先に戻らない |
| センサー読取の成功先を checking にする | 読取成功後も電源操作を再開できない |

要求はオブジェクトの同一性で照合する。別の画面インスタンスからの応答、同じ要求への2回目の応答、旧要求の失敗を破棄する。変更系の unknown は確定失敗の既定節に流さない。処理中の状態に遷移する注文では、開始状態の検査でも重複要求を防げるため、reject 自体は状態が変わらないクーポンで別に確認する。

## 商品ごとの競合

在庫照会をA、B、Aの順で開始して行を並べ替え、最初のAの失敗だけが古い応答になることを検査する。キーを省略した対照例ではBが最初のAを失効させる。reject に変えた対照例ではAの重複だけを拒否する。削除と再追加は別の一覧更新として通知する。1回の更新の間に同じキーが削除・再追加されたかは、キーの一覧だけでは区別できない。

外部契約は例ごとに手で固定する。未知のAPI、変更要求の unknown 欠落、変更での latest、読取での unknown、在庫数を使ったキーを拒否する。行の保持と失効をモデル化し、実際の画面への値の書き戻しや外部処理の照合は行わない。

## 項目編集の境界

同名ラベル・コメント中の疑似宣言・絵文字を含む文書をLFとCRLF、行末コメントありとなしの4通りで編集した。対象の文字列だけが変わることと、逆編集後の全文一致を確認した。重複ID、未完成の対象、対象の消失、提案後の原文変更は拒否する。

この例では変更前の全文を版の代わりに使い、UTF-16のオフセットで切り出す。行をまたぐ宣言、別スコープの同名ID、構文木の復旧、移動時のコメントの所属には対応していない。文字列を元に戻す実験はGUIの履歴管理とは区別する。[#127](https://github.com/itwillrain/screen-spec/issues/127) でCST版との比較を続ける。

## 再現

リポジトリ直下で実行する。文書の整形を前提にした抽出器で、対象は開始状態、競合規則、応答の種類と遷移先に限定する。require の評価、更新式、run の連鎖、外部契約や永続化は検証していない。期待値はサンプルから生成せず個別に指定する。

```sh
node --input-type=module <<'JS'
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
const [cart, room, stock] = readFileSync("docs/domain/action-grammar.md", "utf8")
  .replaceAll("\r\n", "\n").split("```screen\n").slice(1).map(s => s.split("\n```")[0])

const contracts = new Map([
  ["Store.quote","read"], ["Store.validateCoupon","read"], ["Store.stock","read"],
  ["Store.createOrder","write"], ["Lab.read","read"], ["Lab.setPower","write"]
])
// 文書中の3例の整形に限定して、要求の寿命と遷移だけを取り出す。
function session(source, state = "ready") {
  let ids = new Set()
  const actions = new Map()
  for (const block of source.split("\n  action ").slice(1)) {
    const [header, ...lines] = block.split("\n  }")[0].split("\n")
    const call = lines.find(l => l.startsWith("    call "))
    if (!call || !header.endsWith("{")) continue
    const name = header.match(/^\w+/)[0]
    const starts = header.slice(header.lastIndexOf(": ") + 2)
    const kind = contracts.get(call.trim().slice(5).split("(")[0])
    assert.ok(kind, "unclassified API")
    const policyLine = lines.filter(l => l.startsWith("      concurrency "))
    assert.equal(policyLine.length, 1)
    const match = /^      concurrency (reject|latest)(?: key (item\.id))?$/.exec(policyLine[0])
    assert.ok(match, "invalid policy or unstable key")
    const [, policy, key] = match
    const edges = new Map()
    for (const line of lines) {
      const m = /^      (success|pending|unknown|failure)(?: ([A-Z_]+))?(?: -> (\w+))?(?: \{|$)/.exec(line)
      if (m) edges.set(m[2] ?? m[1], m[3])
    }
    assert.equal(edges.has("unknown"), kind === "write")
    if (kind === "write") assert.equal(policy, "reject")
    actions.set(name, { policy, key, pending: new Map(), edges, from: starts.split(/ require | \{/)[0].split(", ") })
  }
  return {
    get state() { return state },
    sync(values) {
      const next = new Set(values)
      assert.equal(next.size, values.length)
      assert.ok(values.every(id => typeof id === "string" && id.length > 0))
      ids = next
      for (const op of actions.values()) {
        for (const [key, handle] of op.pending) {
          if (handle.id !== undefined && !ids.has(handle.id)) op.pending.delete(key)
        }
      }
    },
    start(name, id) {
      const op = actions.get(name)
      assert.ok(op, name)
      if (op.key || id !== undefined) assert.ok(ids.has(id))
      const key = op.key ? id : null
      if (!op.from.includes(state) || (op.pending.has(key) && op.policy === "reject")) return null
      const handle = Object.freeze({ name, id, key })
      op.pending.set(key, handle)
      state = op.edges.get("pending") ?? state
      return handle
    },
    finish(handle, result) {
      const pending = actions.get(handle?.name)?.pending
      if (!handle || pending?.get(handle.key) !== handle) return "stale"
      const edges = actions.get(handle.name).edges
      const branch = !edges.has(result) && /^[A-Z_]+$/.test(result) ? "failure" : result
      assert.ok(edges.has(branch), branch)
      pending.delete(handle.key)
      state = edges.get(branch) ?? state
      return branch
    }
  }
}

const rows = session(stock)
rows.sync(["A", "B"])
const refresh = id => rows.start("refreshStock", id)
const a1 = refresh("A")
const b1 = refresh("B")
const a2 = refresh("A")
rows.sync(["B", "A"])
assert.equal(rows.finish(a1, "failure"), "stale")
assert.equal(rows.finish(b1, "success"), "success")
assert.equal(rows.finish(a2, "success"), "success")
const removed = refresh("A")
const surviving = refresh("B")
rows.sync(["B"])
rows.sync(["A","B"])
const added = refresh("A")
assert.equal(rows.finish(surviving,"success"), "success")
assert.equal(rows.finish(removed, "success"), "stale")
assert.equal(rows.finish(added, "success"), "success")
assert.throws(() => rows.sync(["A","A"]))
assert.throws(() => rows.sync([""]))
assert.throws(() => refresh("missing"))
const locked = session(stock.replace("latest key", "reject key"))
locked.sync(["A","B"])
const one = locked.start("refreshStock","A")
assert.ok(one)
assert.equal(locked.start("refreshStock","A"), null)
assert.ok(locked.start("refreshStock","B"))
assert.equal(locked.finish(one, "success"), "success")
const global = session(stock.replace("latest key item.id", "latest"))
global.sync(["A","B"])
const old = global.start("refreshStock","A")
global.start("refreshStock","B")
assert.equal(global.finish(old,"success"),"stale")
assert.throws(() => session(cart.replace("unknown -> checking","")))
assert.throws(() => session(cart.replace("call Store.createOrder", "call Store.unknown")))
assert.throws(() => session(room.replace("concurrency reject", "concurrency latest")))
assert.throws(() => session(stock.replace("latest key item.id","latest key item.stock")))
assert.throws(() => session(stock.replace('failure { show', 'unknown -> ready\n      failure { show')))
const previous = refresh("B")
const recreated = session(stock)
recreated.sync(["B"])
const current = recreated.start("refreshStock","B")
assert.equal(recreated.finish(previous,"success"), "stale")
assert.equal(recreated.finish(current,"success"), "success")
console.log("keys and contracts OK")

const a = session(cart)
const b = session(cart)
const first = a.start("recalculate")
const second = a.start("recalculate")
assert.equal(b.finish(second, "success"), "stale")
assert.equal(a.finish(second, "success"), "success")
assert.equal(a.finish(first, "failure"), "stale")
assert.equal(a.finish(second, "success"), "stale")
const coupon = a.start("applyCoupon")
assert.equal(a.start("applyCoupon"), null)
assert.equal(a.finish(coupon, "failure"), "failure")
assert.ok(a.start("applyCoupon"))

for (const [response, state] of [["PRICE_CHANGED","ready"],["OTHER","ready"],
                                 ["unknown","checking"],["success","completed"]]) {
  const s = session(cart, "reviewing")
  const order = s.start("submitOrder")
  assert.equal(s.state, "ordering")
  assert.equal(s.start("submitOrder"), null)
  assert.equal(s.finish(order, response), response === "OTHER" ? "failure" : response)
  assert.equal(s.state, state)
  assert.equal(s.finish(order, "success"), "stale")
  assert.equal(s.state, state)
  if (response === "unknown") assert.equal(s.start("submitOrder"), null)
}
const h = session(room)
assert.equal(h.finish(h.start("powerOn"), "unknown"), "unknown")
assert.equal(h.start("powerOn"), null)
assert.equal(h.finish(h.start("refreshReading"), "failure"), "failure")
assert.equal(h.state, "checking")
assert.equal(h.finish(h.start("refreshReading"), "success"), "success")
assert.equal(h.state, "ready")
console.log("async OK")
// 例の1行1ボタンという書式に限定。宣言行のUTF-16範囲だけを更新する。
function prepare(source, id, label) {
  const rows = [...source.matchAll(/^[ \t]*button[ \t]+(\w+)[ \t]+([^\r\n]*)/gmd)]
    .filter(m => m[1] === id)
  assert.equal(rows.length, 1)
  const record = rows[0]
  const literal = /^"(?:[^"\\]|\\["\\nt])*"(?=[ \t]+->)/.exec(record[2])
  assert.ok(literal)
  assert.doesNotMatch(label, /[\u0000-\u0008\u000b-\u001f]/)
  const start = record.indices[2][0]
  return { source, start, end: start + literal[0].length, replacement: JSON.stringify(label) }
}
function apply(source, patch) {
  if (source !== patch.source) throw new Error("stale edit")
  return source.slice(0, patch.start) + patch.replacement + source.slice(patch.end)
}

const target = 'button next "購入手続きへ"'
const renamed = 'button next "注文内容を確認"'
const label = "注文内容を確認"
for (const newline of ["\n", "\r\n"]) {
  for (const comment of ["", " // 🪑 そのまま残す"]) {
    const text = cart.replace(target,
      '// 🪑 button next "コメント"\n    button other "購入手続きへ" -> checkout\n    ' + target)
      .replace("-> checkout\n\n", "-> checkout" + comment + "\n\n").replaceAll("\n", newline)
    const patch = prepare(text, "next", label)
    const after = apply(text, patch)
    assert.equal(after, text.replace(target, renamed))
    assert.equal(apply(after, prepare(after, "next", "購入手続きへ")), text)
    assert.throws(() => apply(" " + text, patch))
    assert.throws(() => prepare(text.replace("button other", "button next"), "next", label))
  }
}
assert.throws(() => prepare(cart.replace(target, 'button next "未完'), "next", label))
assert.throws(() => prepare(cart, "absent", label))
assert.throws(() => prepare(cart, "next", "\u0000"))
const quoted = apply(cart, prepare(cart, "next", '確認 "A"'))
assert.equal(quoted, cart.replace(target, 'button next "確認 \\"A\\""'))
console.log("label OK")
JS
```
