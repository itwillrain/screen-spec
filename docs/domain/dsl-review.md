# 反映ボタンから考える Screen Spec の書き方

[言語設計 #118](https://github.com/itwillrain/screen-spec/issues/118) の比較案。記法は未採用で、以下の候補は現行パーサーに渡せない。[ADR 0016](../decisions/0016-dsl-compiler.md) の処理系選定は維持する。[移行 #116](https://github.com/itwillrain/screen-spec/issues/116) で扱う正本は増やさない。

## 「反映できるのはいつか」を一か所で読めるか

[はじめての画面](quickstart.md)の誤記を直した後の操作で比較する。現在のYAMLはボタンから eventId でイベントを引き、イベントから target で同じボタンに戻る。Rust試作の input は操作と遷移を書けるが、表示ラベルとの対応は持たない。

### A　ボタン内に操作を置く

```text
screen Preview {
  initial state preview "候補確認中"
  state applied "反映済み"

  button applyButton "計画に反映" {
    on click apply from preview -> applied
  }
}
```

ボタンだけなら短い。別の操作手段からも同じ apply を呼ぶとき、ボタン内の宣言を外から参照するか、規則を移す必要がある。

### B　画面の操作に名前を付け、ボタンから結び付ける（推奨案）

```text
screen Preview {
  initial state preview "候補確認中"
  state applied "反映済み"

  button applyButton "計画に反映" on click -> apply
  input apply from preview -> applied
}
```

BならボタンのIDと操作のIDを保ったまま、表示名の変更は1行、操作手段を追加しても遷移の定義は1か所で済む。Aより操作の定義を探す手間がある。エディタの定義ジャンプと、紙面だけでの読みやすさを別々に試す。初期状態は明示した1件に限り、宣言順を入れ替えても変えない。

## CSV取り込みでBを試す

[現行の操作列](exchange-flow.md)では先頭の状態が初期状態で、最後の applied は要求発行時点を指す。以下は状態名も見直した設計案。既存IDに依存する利用元は移行時に照合する。

```text
screen Exchange {
  initial state idle
  state reading
  state preview
  state failed
  state applyRequested

  data candidate: text? = null
  data count: count = 0
  data error: text? = null
  derive hasTasks = count > 0

  checkbox replace "既存のグループとタスクをすべて入れ替える" visible when hasTasks
  button applyButton "計画に反映" on click -> apply(replace)

  input read(csv: text) from idle, preview, failed, reading -> reading {
    set candidate = null
    set count = 0
    set error = null
    start parseCsv(csv) reject
  }
  input refresh(csv: text) from reading -> reading {
    start parseCsv(csv) latest
  }
  cancel cancelRead for parseCsv from reading -> idle
  outcome parseCsv.success(candidate: text, count: count) from reading -> preview {
    set candidate = success.candidate
    set count = success.count
  }
  outcome parseCsv.failure(error: text) from reading -> failed {
    set error = failure.error
  }
  input apply(replace: bool) from preview -> applyRequested when hasTasks {
    request updatePlan(candidate, apply.replace)
  }
}
```

- ボタンの操作可否は結び付いた操作から得る。表示条件と操作条件は別々に変えられる。「反映は2件以上、入替表示は1件以上」なら apply の when だけを変更する。両方の閾値を変えるなら hasTasks だけを直す。
- count は非負整数。初期化した内部値の0と、外部から件数を観測できなかった場合を分ける。後者をこの初期値で補わない。必須の成功応答から件数が欠けた場合は応答自体を拒否する。
- 開始条件、要求の競合、引数を検査した後に一括で確定する。失敗時は途中の代入を残さない。入力名とデータ名が衝突したら入力を修飾する。操作の開始可否と、要求発行時の引数検証は区別する。
- start は応答を追跡する。reject は処理中の再要求を拒否し、latest は新しい要求が有効なときだけ前の要求を失効させる。cancel は論理的な取消。要求IDの照合は実行側で行う。request は追跡しない。保存成功を表示する要件なら成功応答を別途モデル化する。

## 週別の編集で短縮しすぎない

[現行の週別定義](../../examples/yabane/weekly.screen)は標準値、下書き、表示、実効値を分離できている。この区別を維持し、キーと編集条件の有効範囲を明示する案。

```text
array assignments key (member, week) {
  data standard: percent
  data inPeriod: boolean
  draft override: percent? editable when inPeriod
  derive chosen = override ?? standard
  derive effective = if inPeriod then chosen else 0
  derive display = if inPeriod then override else 0
}
```

表示を effective に統一すると、未指定の空欄が標準値で埋まる。期間外に override を0で上書きすると、期間内に戻したときに元の値が消える。どちらも短縮の対象から外す。

## 実装前に固定する判定例

[CSVの独立テスト](../../crates/screen-model/tests/exchange.rs)と[週別の判定例](../../crates/screen-model/README.md)を基にしたレビュー用の期待値。未観測は画面の観測値を欠くケースとして別に試す。

| 入力・操作 | 観測する結果 |
| --- | --- |
| preview で件数が未観測 | 表示条件と操作条件は判定不能。反映要求は出さない |
| preview で0件 | 入替は非表示、反映不可 |
| preview で2件、候補あり、入替を選択 | 入替を表示。反映するとその候補と true を1回だけ要求する |
| 旧候補2件から再読込し失敗 | 読込開始直後に候補なし・0件、失敗後も旧候補の反映不可 |
| Aを取消、Bを開始、Aの成功が到着 | Bの読込を継続し、Aの候補を復元しない |
| 標準80、週指定50を消去 | 表示は空欄、実効値80。明示0なら表示も実効値も0 |
| 週指定50のまま期間外へ移動して戻る | 期間外では表示・実効値0、下書き50を保持し復帰後は50 |
| 2名×2週を並べ替えて編集 | 表示位置に依存せず、指定したメンバーと週の組だけが変わる |

## 診断と採否の決め方

| 誤り | 指し示す場所 | 修正の手掛かり |
| --- | --- | --- |
| 遷移先 applid | 矢印の右の識別子 | 宣言済みの applied を候補にする |
| 初期状態が2件 | 2件目の initial と最初の宣言 | 初期状態を1件に絞る |
| success 内で set count = count | 右辺の count | 同名の入力を使うなら success.count と示す |
| ボタンが未定義の操作を呼ぶ | 呼び出し先の名前 | 同名の状態があっても操作として解決しない |

初見の読者にAとBを交互の順序で渡し、初期状態、操作可能な状態、遷移先を答えてもらう。次に同じ操作を別のボタンから呼び出し、CSVの反映閾値だけを変更する。正答、所要時間、修正した規則数、重複を記録する。現時点で読解時間と解析性能は未計測。判定例の欠落や規則の二重管理が生じる案は見直す。採用前に、Bで参照をたどる負担が許容できるかを相談する。
