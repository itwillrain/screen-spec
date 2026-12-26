# M13　状態遷移と副作用の要求

[Issue #30](https://github.com/itwillrain/screen-spec/issues/30) では [Yabane の v0.1 固定入力](../../packages/core/test/fixtures/exchange-v01.yaml) のイベントを [core のテスト](../../packages/core/test/transition.test.ts) から実行する。YAML は操作可否・分岐・遷移先を定義する。値更新と外部処理の要求は TypeScript の規則で補う。DSL への追加は未決定。

## 1操作の契約

```ts
const readAgain = prepareTransition(screen, "readAgain", {
  kind: "input",
  set: { candidate: null, candidateTaskCount: 0, error: null },
  request: { name: "parseCsv", arguments: { csv: "string" } },
});
const result = readAgain(current, { kind: "input", fields: { csv } });
```

1. 検証・参照解決済みの画面からイベントを準備する。set と copy で同じキーへの書き込み、非有限数の定数は準備時に拒否する。
2. input（操作入力）と outcome（外部結果）を区別する。種別が一致したら M7 で現在の観測入力を評価する。操作不可、分岐不一致、判定不能の場合はその結果だけを返す。
3. メッセージはどちらも今回の操作への入力として M12 の input 契約で検査する。copy と要求引数で指定したキーだけを読み、欠落・null・型違いなら位置と理由を返す。途中結果や要求は返さない。
4. set の定数と copy の検査済みスカラーで同名の観測値を更新し、M7 の遷移先と合わせて next を返す。他の項目と Actor は引き継ぐ。要求は0件または1件。core は I/O を行わない。expects を読まない。

## CSV の再読込

| イベント | 次状態 | 候補 | 要求 |
| --- | --- | --- | --- |
| readFirst | reading | なし、0件 | CSV 解析 |
| readSucceeded | preview | 外部結果の候補識別子と件数 | なし |
| readAgain | reading | なし、0件 | 新しい CSV の解析 |
| readFailed | failed | なしのまま。エラーを記録 | なし |

元の計画は識別子で追跡する。再読込の開始時に候補を消去するため、失敗時にはエラーだけを更新する。消去を省くと旧候補が残ることもテストする。M14 ではこのような規則の差を有限の操作列で探索する。

## 適用範囲と速度

単一の読込だけが進行し、アダプターが対応する結果を一度返す前提。要求の並行処理、遅延応答の照合、CSV の妥当性や件数の範囲検査、計画本体の永続化は対象外。既存の観測値は解決済みとして扱い、外部結果の正当性や出所までは検証しない。更新は浅いコピーで、未変更の参照先は読み取り専用として扱う。

新しい依存関係はない。準備済みの4操作を連続実行し、失敗状態と候補消去を照合した。Node v24.24.0 の型除去実行で1万組のウォームアップ後、5万組を7回測定し、中央値は1組あたり約2.63 µs。解析、I/O、規則の準備、ブラウザ描画を除く。開発時は同じ操作列を外部サービスなしでテストできる。
