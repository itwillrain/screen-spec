# M34.1 の設計案を壊して確かめる

[文法案](action-grammar.md)の2つのコード例を入力にした小さな実験。非同期の競合、応答の振り分け、GUIからのラベル編集を扱う。正式なパーサー、実通信、実機操作は使わない。

## どの誤りを検出できたか

元の2例でテストを通した後、次の変更を一つずつ加えて失敗することを確認した。各回で元の入力へ戻した。

| 変更 | 検出する場面 |
| --- | --- |
| 見積の latest を reject にする | 2回目の見積を受理できない |
| クーポンの reject を latest にする | 処理中の重複要求を受理してしまう |
| 注文の unknown を ready にする | 成否不明の直後に操作できる状態に戻る |
| PRICE_CHANGED の遷移先を checking にする | 価格変更の専用分岐が想定した復帰先に戻らない |
| センサー読取の成功先を checking にする | 読取成功後も電源操作を再開できない |

要求はオブジェクトの同一性で照合する。別の画面インスタンスからの応答、同じ要求への2回目の応答、旧要求の失敗を破棄する。変更系の unknown は確定失敗の既定節に流さない。処理中の状態に遷移する注文では、開始状態の検査でも重複要求を防げるため、reject 自体は状態が変わらないクーポンで別に確認する。

## 項目編集の境界

同名ラベル・コメント中の疑似宣言・絵文字を含む文書をLFとCRLF、行末コメントありとなしの4通りで編集した。対象の文字列だけが変わることと、逆編集後の全文一致を確認した。重複ID、未完成の対象、対象の消失、提案後の原文変更は拒否する。

この例では変更前の全文を版の代わりに使い、UTF-16のオフセットで切り出す。行をまたぐ宣言、別スコープの同名ID、構文木の復旧、移動時のコメントの所属には対応していない。文字列を元に戻す実験はGUIの履歴管理とは区別する。[#127](https://github.com/itwillrain/screen-spec/issues/127) でCST版との比較を続ける。

## 再現

リポジトリ直下で実行する。文書の整形を前提にした抽出器で、対象は開始状態、競合規則、応答の種類と遷移先に限定する。require の評価、更新式、run の連鎖、外部契約や永続化は検証していない。期待値はサンプルから生成せず個別に指定する。

```sh
node --input-type=module <<'JS'
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
const [cart, room] = readFileSync("docs/domain/action-grammar.md", "utf8")
  .replaceAll("\r\n", "\n").split("```screen\n").slice(1).map(s => s.split("\n```")[0])

// 文書中の2例の整形に限定して、要求の寿命と遷移だけを取り出す。
function session(source, state = "ready") {
  const pending = new Map()
  const actions = new Map()
  for (const block of source.split("\n  action ").slice(1)) {
    const [header, ...lines] = block.split("\n  }")[0].split("\n")
    const policy = lines.find(l => l.startsWith("      concurrency "))?.trim().split(" ")[1]
    if (!policy || !header.endsWith("{")) continue
    const [name, starts] = header.split(": ")
    const edges = new Map()
    for (const line of lines) {
      const m = /^      (success|pending|unknown|failure)(?: ([A-Z_]+))?(?: -> (\w+))?(?: \{|$)/.exec(line)
      if (m) edges.set(m[2] ?? m[1], m[3])
    }
    actions.set(name, { policy, edges, from: starts.split(/ require | \{/)[0].split(", ") })
  }
  return {
    get state() { return state },
    start(name) {
      const op = actions.get(name)
      assert.ok(op, name)
      if (!op.from.includes(state) || (pending.has(name) && op.policy === "reject")) return null
      const handle = { name }
      pending.set(name, handle)
      state = op.edges.get("pending") ?? state
      return handle
    },
    finish(handle, result) {
      if (!handle || pending.get(handle.name) !== handle) return "stale"
      const edges = actions.get(handle.name).edges
      const branch = !edges.has(result) && /^[A-Z_]+$/.test(result) ? "failure" : result
      assert.ok(edges.has(branch), branch)
      pending.delete(handle.name)
      state = edges.get(branch) ?? state
      return branch
    }
  }
}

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
