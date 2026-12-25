# FORMS のカートを、表とコードの両方から編集する

[M34.1 #118](https://github.com/itwillrain/screen-spec/issues/118) の第2案。架空の家具ECを使う。[前回のB案](dsl-review.md)を引き継ぎ、画面の操作を `action`、状態遷移を `->` で表す。以下は設計レビュー用の抜粋。現行コンパイラ向けの入力や移行用の正本には含めない。

## 最初に、設計者が判断したいこと

利用者が椅子を2脚から3脚に変更した。2脚分の送料計算が遅れて返ってきたとき、いくらで注文できるか。

**3脚分の金額が返るまで購入に進めない。** 2脚分の結果は破棄する。前の金額への同意は引き継がない。この判断を項目表、条件の編集画面、実行側で共有する。

| 項目名 | 種別 | 表示する値 | 操作 |
| --- | --- | --- | --- |
| 数量 | 数値 | 商品ごとの数量 | 変更時に金額を再計算 |
| クーポンコード | テキスト | 入力中のコード | Enterでクーポンを適用 |
| 適用 | ボタン | — | クーポンを適用 |
| 合計 | 金額 | 最新の見積金額 | — |
| 表示金額に同意する | チェック | 同意の有無 | — |
| 購入手続きへ | ボタン | — | 注文内容を確認 |

「購入手続きへ」を選ぶと、次の条件を日本語で表示する。すべてを満たした場合だけ進める。どの条件に合わなかったかを示し、値が不明なら「確認できません」と表示する。

| 条件 | 2脚から3脚に変更した直後 | 新しい見積を確認し同意した後 |
| --- | --- | --- |
| 商品が1件以上ある | はい | はい |
| 全商品が購入可能 | はい | はい |
| クーポンの確認が終了 | はい | はい |
| 現在の数量に対する金額が確定 | いいえ | はい |
| 表示金額に同意済み | いいえ | はい |
| **購入手続きへ** | **進めない** | **進める** |

## 同じ定義をコードで読む

カート取得後から始める。CartItem は id、quantity、limit を持つ。limit は在庫と購入上限の小さい方。Quote は id と total を持つ。Store は外部契約を指す。商品明細の更新は数量だけを扱う。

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
  state {
    ready initial
    reviewing
    ordering
    checking
    completed
  }

  rules {
    stocked "全商品が購入可能" = items.all(i => i.quantity in 1..i.limit)
    priced "最新の金額が確定" = quote != null && !recalculate.pending
    canBuy "購入条件を満たす" =
      !items.empty && stocked && !applyCoupon.pending && priced && agreed
  }

  group CartBody when ready {
    repeat item in items key item.id {
      number quantity "数量" {
        bind item.quantity
        range 1..item.limit
        change -> recalculate
      }
    }
    text couponCode "クーポンコード" {
      bind code
      enter -> applyCoupon
    }
    button apply "適用" -> applyCoupon
    money total "合計" = quote.total when priced
    checkbox consent "表示金額に同意する" bind agreed when priced
    button next "購入手続きへ" -> checkout
  
    button retry "再計算" -> recalculate when recalculate.failed
  }

  action checkout {
    ready -> reviewing
    require canBuy
  }
  action cancel: reviewing -> ready

  action recalculate {
    from ready
    latest
    clear quote
    set agreed = false
    call Store.quote(items, coupon)
    success -> quote = result
    failure -> show "金額を再計算してください"
  }

  action applyCoupon {
    from ready
    require code != ""
    reject
    call Store.validateCoupon(code)
    success {
      set coupon = result
      run recalculate
    }
    failure -> show "クーポンを確認してください"
  }

  modal Review "注文内容の確認" when reviewing {
    money amount "合計" = quote.total
    button back "戻る" -> cancel
    button submit "注文を確定" -> submitOrder
  }
  action submitOrder {
    from reviewing
    require canBuy
    reject
    pending -> ordering
    call Store.createOrder(quote.id)
    success -> completed
    failure PRICE_CHANGED -> ready { run recalculate }
    failure -> checking
  }
}
```

### 省略してよいもの、明示するもの

- ボタンはクリックを既定にする。表示名は変更できる。参照には next や apply などの安定したIDを使う。同じ表示名があっても識別できる。繰り返し内の表示先は項目IDと商品キーの組で決まる。
- 項目の `when` は表示、操作の `require` は開始条件。ボタンは操作の開始条件を引き継ぐ。表示されていても操作できない場合がある。確認中はカート本体を編集不可とし、モーダルの操作だけを受け付ける。
- `ready -> reviewing` の両端は状態、ボタンや Enter の矢印の先は操作。応答の矢印の先は状態、代入、表示要求のいずれか。操作の呼び出しには `run` を使う。裸の名前を複数の種類から推測しない。例えば `success -> recalculate` には「状態が未定義。操作なら run recalculate」を返す。
- `range` は入力確定前に検査する。範囲外なら値を更新せず、再計算もしない。正常時は値の更新、見積の消去、同意の解除、要求発行を一度に確定する。`clear` は任意値を null に戻す。未観測とは区別する。
- `latest` は新しい要求を受け付けた時点で前の応答を失効させる。古い成功も失敗も無視する。`reject` は実行中の再要求を拒否する。クーポン照会中はコードを固定する。適用成功時は同じ更新内で再計算を開始し、古い価格で進める瞬間を作らない。
- 金額が変わる操作を追加したら見積を失効させる。現在の例では数量変更とクーポン適用に限定する。数量が元に戻っても以前の同意を復元しない。
- 注文結果が不明な checking から再送しない。注文照会と復帰は外部契約が必要で、この抜粋では未定義。画面だけではサーバー側の重複注文を防ぎきれない。完了への経路が確定するまで復帰の検証を成功扱いしない。

## 仕様を編集する契約

[双方向編集 #126](https://github.com/itwillrain/screen-spec/issues/126)・[差分検証 #127](https://github.com/itwillrain/screen-spec/issues/127)・[Viewer試作 #128](https://github.com/itwillrain/screen-spec/issues/128) で同じケースを使う。

1. 項目表で「購入手続きへ」を「注文内容を確認」に変更する。対象は Cart の next のラベル。checkout、ボタンのID、同名の別項目は変えない。再読込後の差分は文字列1件。Undoで元のバイト列に戻す。
2. 条件表から canBuy の条件を編集するときは、checkout と submitOrder の両方に影響することを先に示す。確認ボタンだけに条件を追加するなら checkout の require を変更する。編集後、購入条件の判定表と影響する操作を再生成する。
3. AIも同じ編集操作を提案する。編集開始時の版と現在の版が異なる場合は書き込まず、最新の定義で差分を再提示する。取消時は元の仕様を保つ。
4. 位置は現在の版の構文から取得する。ラベルで全文検索しない。GUIが表せない式は原文を保持して読み取り専用とする。構文エラーで対象を特定できなければ該当箇所の更新を止める。コード編集中の内容は破棄しない。

## 判定例

| 初期条件と操作 | 期待値 |
| --- | --- |
| 2脚の要求Aの後に3脚の要求B。B成功後にA成功または失敗 | Bの金額を維持。Aのエラーも出さない |
| 同意済みの2脚から3脚に変更し、3脚の金額が確定 | 再同意するまで checkout を拒否 |
| 数量上限3で4を入力 | 入力エラー。確定数量と見積は維持し、要求なし |
| 入力欄でEnterを押し、続けて適用ボタンを押す | クーポン照会は1件。応答前は checkout を拒否 |
| クーポン適用成功直後に購入操作 | 再計算と同意が終わるまで拒否。照会失敗なら元の条件で判定 |
| カートが空で全件判定が真 | 商品数の条件で拒否 |
| 見積が未観測で他の条件は成立 | 判定不能。要求は出さない。既知の null なら操作不可 |
| 確定を連打し、注文要求がタイムアウト | 要求1件。checking に留まり自動再送しない |

### 採否を決める実験

初見の人には項目表と条件表だけを見せる。「2脚の金額で3脚注文できるか」「同意し直すのはいつか」を尋ね、根拠の特定とラベル変更を試してもらう。正答数、所要時間、コードを開いた回数を記録する。コード利用者には同じ変更と共有条件の参照先の特定を依頼する。未実施のため、短縮効果と理解しやすさは未確定。
