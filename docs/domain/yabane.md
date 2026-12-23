# Yabane から見つけた画面仕様の境界

最初の設計課題は「値を消したとき、何が消え、どこに何が残るか」。[週別アサインの例](../../examples/yabane/README.md) を使って、入力値、計算に使う値、計画に反映した値を別々に観測する。

## M6.1　操作の棚卸し

| 領域 | 操作と観測する結果 | Screen Spec への問い | 調査状況 |
| --- | --- | --- | --- |
| アサイン | 週指定を消すと標準稼働率に戻る | 未指定、空欄、数値0を区別できるか | 初回サンプル |
| メンバー | 開始週・終了週を変更すると対象外セルが無効になる | 値を保持したまま表示を変えられるか | 実装確認 |
| メンバー | 名前の変更で担当作業も更新、削除で担当解除 | 操作の影響範囲と確認手順をどう書くか | 実装確認 |
| 試算 | 下書きの試算に失敗すると反映不可 | 操作前の可否と操作後の失敗を区別できるか | 実装確認 |
| 保存 | 不正入力は400、版競合は409 | 画面内の反映と保存完了の境界はどこか | サーバー側確認 |
| WBS | ガイド・検索・絞り込みが無い状態でグループを開閉。ガントと一覧は折り畳み状態を別に保持する | 表示形式を替えた後、どの状態を復帰するか | [Board.tsx](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/src/features/wbs/Board.tsx) の toggle と displayFold |
| 見積り | サンプル196人日（うちレビュー28）で4人なら49日、5人なら40日。人数上限2、20人日、バッファ20%の別例では6人を指定しても12日 | 画面に出す計算結果を外部入力として渡せるか | [日程テスト](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/src/features/wbs/schedule.test.ts) と [見積りテスト](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/src/features/estimation/estimate.test.ts) |
| 休日 | 2026年5月1日開始、作業4・レビュー2人日、2人。5月7日を休日に加えると終了が8日から11日に移る | 同じ工数での入力差分と再計算結果を分けられるか | 上記の日程テスト |
| CSV取込 | 有効な候補を読み込んだ後、工数列のないCSVを選ぶ。前の候補は消え、エラーを表示し、追加・入替はできない。計画は変わらない | 直前の成功結果を誤って適用できないか | [Exchange.tsx](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/src/features/exchange/Exchange.tsx) の run・onSave と [readSheet](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/src/features/exchange/sheet.ts) |

以上は参照版の実装とテストコードに基づく。フィルター解除後の展開状態、試算中の一時表示、複数の読込要求が前後した場合は未確認。数値は各テストの前提に限定する。

参照した Yabane の [用語集](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/docs/ubiquitous-language.md)、[Team.tsx](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/src/features/assignment/Team.tsx)、[edit.ts](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/src/features/assignment/edit.ts)、[capacity.ts](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/src/features/assignment/capacity.ts)、[save.ts](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/src/features/workspace/save.ts)。

## M6.2　観測対象を分ける

1. **入力欄**　空欄は文字列として観測できる。ヒントの80を入力済みとは扱わない。
2. **下書き**　空欄への変更で対象の週キーを削除する。0ならキーに0を保存する。明示的な null とも区別する。
3. **業務計算**　期間外なら0、期間内で週指定があればその値、なければ標準値。参加初週の補正やチーム上限を適用した稼働可能量とは区別する。
4. **計画**　「計画に反映」まで元の計画は変わらない。反映時点の下書きを親に渡す。
5. **永続化**　版を伴う別の処理。反映成功だけを根拠に保存成功とは判定できない。

## M6.3　検証結果と対応方針

[2名×2週の操作手順](../../examples/yabane/README.md) を参照。以下は参照版の実装を観測した結果。v0.1 の語彙は変更しない。

### [G02](https://github.com/itwillrain/screen-spec/issues/7)　同じ表示値でも操作可否は異なる

**既存機能で記述可能。** Fixture の `expected.fields` は初期値を記録する。初期表示を Event として切り出すと `expects.fields` に値と活性を併記できる。生成したテスト項目に a14 は0かつ編集可、b14 は0かつ編集不可が残る。鈴木の開始週を21日から14日に戻すと b14 は50かつ編集可になる。保持値は初期表示の0から復元できないため、前提データにも残す。

### [G03](https://github.com/itwillrain/screen-spec/issues/8)　変更先はメンバーIDと週開始日で指定する

**固定例は記述規約で対応。** 4セルで Event を共有し、Event Context にメンバーID、週開始日、入力文字列を宣言する。行番号や表示名は識別に使わない。セルの短いキーはこの例の表示項目を指すだけで、キーを分解してIDを計算しない。

Yabane の Team.tsx からセル表示式と setWeek を抜き出し、changeWeek と組み合わせて関数単位で確認した。2つの配列順ごとに、初期状態から a21 に50、a14 を消去、b21 に65、b21 に0を独立に入力した。全8件で他の3セルと元の計画は不変。画面の並べ替え操作を自動実行した結果ではない。

CI は4セルの契約、初期データの順序、生成される期待値を検査する。動的な行列からイベント引数を供給し、更新先の一意性まで証明する機能は含まれない。可変長の表を別の業務例で検討するまで、新しい構文の採用は保留する。

### [G01](https://github.com/itwillrain/screen-spec/issues/9)　補正と拒否は別の観測結果

**補正は記述規約で補足。** 週別入力の変更関数と、0〜100の整数を要求する [保存用モデル](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/src/features/wbs/model.ts) を比較した。保存列は補正を通さず元の数値を直接与えた場合のスキーマ上の判定。

| 入力 | 変更後の週指定 | 保存用モデル | テストで見る点 |
| --- | --- | --- | --- |
| −1 | 0 | 拒否 | 下限への補正 |
| 0 | 0 | 受理 | 明示0を保持 |
| 49.5 | 50 | 拒否 | 整数への丸め |
| 100 | 100 | 受理 | 上限を保持 |
| 101 | 100 | 拒否 | 上限への補正 |

拒否する項目には min / max を使える。補正する項目に同じ制約を付けると範囲外エラーが生成されるため、変更後の具体例を使う。汎用的な補正演算の追加は保留する。

### [G04](https://github.com/itwillrain/screen-spec/issues/10)　元の計画を変更しない

**前後の比較はシナリオで補足。** 標準80、別週30を前提に、各行を独立して観測する。最後の列は親の apply に渡すデータを表す。

| 操作 | 操作前の週指定 | 編集後の下書き | 反映直前の元の計画 | 反映時の週指定 |
| --- | --- | --- | --- | --- |
| W01 で50を入力 | なし | 50 | なし | 50 |
| W02 で指定を消去 | 50 | キーなし、実効80 | 50 | キーなし |

いずれも別週30は維持する。[画面テスト](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/src/features/assignment/Team.test.tsx) と変更関数を根拠にする。状態名だけで不変性を保証できないため、M7 では操作前の入力と期待値を別に用意する。

### [G05](https://github.com/itwillrain/screen-spec/issues/11)　失敗した時点で観測を分ける

| 境界 | 再現条件 | 観測する結果 | 記述方法 |
| --- | --- | --- | --- |
| 操作前 | 担当者別試算で未登録の担当者を指定 | 試算エラーと「未定」を表示。反映不可で元の計画は維持 | 直前の Event の期待値に enabled が false と記述 |
| 反映中 | 試算成功後、親の apply を更新前に例外を投げるテスト用関数に差し替える | アラートに例外のメッセージ。下書きは残る。親が更新後に投げた場合の巻き戻しは保証外 | ローカル例外の再現条件を別紙で補足 |
| 保存時 | 同じ版で再度保存して更新対象が0件 | 409と退避・再読込の案内を返す。保存済みの版を上書きせず再試行しない | API の onError.cases に分離 |

[試算処理](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/src/features/wbs/schedule.ts)、Team.tsx、[保存テスト](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/src/features/workspace/save.test.ts) の読み取りに基づく。[client.ts](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/src/features/workspace/client.ts) は409を競合に変換する。[useWorkspace.ts](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/src/features/workspace/useWorkspace.ts) では検証後に編集中の計画を保持し、保存時に競合すると次の保存を抑止する。[Planner.tsx](https://github.com/itwillrain/yabane/blob/efb60b36dba213bed190936188129f7486b28543/src/features/workspace/Planner.tsx) の競合時の操作は再読込。再読込後に未保存の計画が復元されるとは限らない。

## M7 へ渡す判定表

評価器は業務計算を外部から受け取る。期間判定や試算のアルゴリズムを言語の組み込み機能にしない。下表は入力を抽象化したテスト案で、現行の YAML キーではない。

| 期間内 | 試算成功 | セル編集 | 反映ボタン |
| --- | --- | --- | --- |
| はい | はい | 可 | 可 |
| はい | いいえ | 可 | 不可 |
| いいえ | はい | 不可 | 可 |
| いいえ | いいえ | 不可 | 不可 |
| 不明 | はい | 判定不能 | 可 |

「不明」は評価器に必要な入力が欠けた試験。Yabane で期間の制限を空欄にしたケースとは異なる。セルが無効でも他の変更は反映できる。操作不可は分岐評価前の結果なので No Match に変換しない。

**次の判断**　ユーザー編集画面の権限とこの判定表を比較し、共通の操作可否をどこまで既存の式で扱えるかを決める。新しい語彙を追加する前に、既存仕様での表現例と、そこで失われる観測結果を示す。
