# 配列の表示範囲と変更差分

合成 Runtime は同じ編集セッションのまま表示行を交換できる。週別アサインで翌月に移る例を示す。

```ts
runtime.setArrayWindow("assignments", nextRows);
const value = runtime.changeAt("assignments", [member.id, week]);
const override = value === undefined ? member.weeks[week] : value;
const rate = override ?? member.rate;
const changes = runtime.changes("assignments");
```

- nextRows には移動先の反映済みの行を渡す。編集条件と導出値を再評価する。範囲外の行は破棄し、未反映の差分だけを保持する。通常の read、send、applied には表示中のキーを使う。
- changeAt は差分なしで undefined、解除で null、明示値で 0 を含む数値を返す。changes は全差分の独立したコピーを { key, before, after } の配列で返す。before と after の null は継承を表す。入力を元に戻すと差分は消える。
- 第3引数にメンバーIDの配列を指定すると、その第1キーの下書きを範囲外も含め破棄する。削除や明示リセットに限って使う。重複・不正行・未破棄の差分と基準値の衝突があれば、交換全体が失敗する。
- 交換成功時は保留中の試算・反映を無効化する。全差分を含めて再試算し、反映先が受理したら finishApply(id, true) で全差分を消す。以降の行は受理済みデータから渡す。失敗時は false で差分を維持する。外部の永続化・版競合は呼び出し側が扱う。
- 単体の配列では setWindow、changeAt、changes を配列名なしで呼ぶ。保持量は表示行数と変更キー数の和に比例し、1件の参照はマップ検索、一覧取得は変更キー数に比例する。
