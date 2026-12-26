# Viewer と CLI の画面実行契約 v1

通常画面・統合画面の受け渡しには `viewer-v1`、操作再生の出力には `screen-trace-v1` を使う。対象は同じ版のコンパイラから生成した信頼済みデータ。v1 内では項目の追加のみを許し、既存の意味や必須項目を変える場合は形式名を更新する。公開ファイルの永続保存や外部入力の検証用スキーマは対象外。

## 読み込み

`screen-spec compile file.screen --viewer [--contracts api.tsv]` と、通常の compile 結果に対する `toViewerIr(ir)` は同じ内容を返す。旧来の compile と単体の flow・array の形式は維持する。画面を持たない単体データには --viewer を指定しない。

```ts
import { createCompiledRuntime, replayScreen, toViewerIr } from "@screen-spec/core/runtime";

const viewer = toViewerIr(ir);
const live = createCompiledRuntime(viewer.program, initial);
const history = replayScreen(viewer, { initial, observe, steps });
```

- `program` は composition-v1。通常画面も screen に格納する。表示と操作は live の read・visible・available・send を使用する。条件式を Viewer で再評価しない。available が true の入力欄でも値の範囲などで send が拒否される場合がある。
- `items` は定義行順の一覧。id が操作先。通常は親を含むパス、コンポーネントは元の項目ID。group は親のパス、label は表示名、line はソースの1始まりの行。該当しない値や旧形式で不明な行は null。同じ行では通常項目を先に並べる。
- kind は group・modal・repeat・label・money・button・checkbox・number・text。rows は行の入力元、keys はキー項目名の宣言順。繰り返し外は null と空配列。実際のキー値は操作ごとに配列で渡す。binding は統合画面の結合先。通常項目は null で、詳細は program.screen.views に残る。
- 型定義は [ViewerIr](../../packages/core/src/viewer-ir.ts)。未知の形式・重複IDは変換時に拒否。実行時のIDやソース行は別のコンパイル結果に流用しない。

## 画面全体の再生

`screen-spec trace file.screen events.json [--contracts api.tsv]` は replayScreen と同じ処理を実行する。毎回、新しい Runtime を作り、外部通信は行わない。従来の `{component, plan}` は指定コンポーネントだけを再生する。

[CSV取り込み](composition-syntax.md)で0件と未受信を区別する例。

```json
{
  "observe": ["candidateTaskCount", "replace", "applyButton"],
  "steps": [
    { "input": "read", "flow": "importCsv", "data": { "csv": "sample" } },
    { "reply": "success", "to": 1, "data": { "candidate": "demo", "count": 0 } },
    { "send": "applyButton" }
  ]
}
```

週別で明示0を入力し、試算から反映までを確認する例。

```json
{
  "initial": { "assignments": [{ "member": "a", "week": "w", "standard": 80, "inPeriod": true }] },
  "observe": [{ "id": "weeklyRate", "key": ["a", "w"], "fields": ["effective"] }, "applyButton"],
  "steps": [
    { "send": "weeklyRate", "key": ["a", "w"], "value": 0 },
    { "preview": "assignments" },
    { "resolve": 2, "ok": true },
    { "send": "applyButton" },
    { "finish": 4, "ok": true }
  ]
}
```

| 操作               | 指定                                                                                                                                                            |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 通常項目・統合項目 | send に項目ID。必要に応じて key・value・event（click / change / enter）。通常の行入替は replaceRows に配列名、rows に新しい行を指定                             |
| 通常の外部応答     | respond に要求元の手順番号、response に kind と success の result または failure の任意の code。unknown は kind のみ。複数要求時は slot で1始まりの発行順を指定 |
| フロー             | flow と input、任意の data。reply または cancel にイベント名、to に要求元の手順番号。reply は data を指定可能                                                   |
| 配列の外部入力     | array と key、set に項目名、value に値                                                                                                                          |
| 試算と反映         | preview に配列名、resolve に試算元の手順番号、finish に反映ボタンの手順番号。両方の応答に ok を指定                                                             |

手順番号は1始まり。古い応答や操作不可は accepted が false で続行。存在しない要求、別種の応答、未知の項目など不正な計画はエラーで停止する。accepted はイベントの受理を表すため、失敗応答を正しく受け取った場合は true。

出力は initial と steps。各手順に step・accepted・requests（要求名の配列）・before・after がある。各時点は画面状態 state、フロー別状態 flows、observe 順の items。表示値 value は数値・真偽値に限り、それ以外や未受信・非表示は null。配列は指定した行の draft・applied・fields を非表示時も確認できる。入力文字列、行キー値、要求引数、応答本文、実行時の要求IDは出力しない。入力計画やIRには元データが含まれ得るためテスト用データを使う。比較できるのは再生した手順と観測した範囲に限る。
