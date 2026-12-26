# CSVの候補と入替指定を通常Viewerで照合する

[独立期待](csv-expectations.mjs)を [Runtime試験](csv-selection.integration.mjs) と [ブラウザ試験](csv-browser.mjs) で共用する。期待値はDSL・Runtime・画面表示から生成しない。ブラウザ側は操作と表示だけを使い、模擬反映要求までを確認する。実データの更新や初見者の評価は含まない。

## 実行

依存導入後、リポジトリ直下で対象のViewer URLを渡す。ローカル配信の場合もViewerの入口までを指定する。OS上のChromiumを指定するときは環境変数 CHROMIUM_PATH を使える。

```sh
dir=experiments/m34-evaluation
pnpm exec playwright install chromium
url=https://itwillrain.github.io/screen-spec/viewer/
node "$dir/csv-browser.mjs" "$url"
node "$dir/csv-browser.mjs" "$url" --require-late-success
```

ブラウザ試験は既存のPlaywrightを使う任意実行。次のRuntime試験は同じ版のRustコンパイラを用意して実行する。

```sh
(cd crates/screen-model && cargo build --locked --example check_screen --target-dir target)
node --import tsx --test experiments/m34-evaluation/csv-selection.integration.mjs
```

## 照合範囲

毎回初期化し、2件受信後に入替を選ぶ。候補数が同じでもIDを照合するため、表示された updatePlan のJSONを読み、候補と入替の両方を検査する。模擬データの対応は prior → sample、B → fresh。反映後はボタンが無効になることも確認する。

| 操作                                      | 判定                                                                                   |
| ----------------------------------------- | -------------------------------------------------------------------------------------- |
| そのまま反映                              | sample、入替あり                                                                       |
| A読込 → B再読込 → B成功 → A遅延失敗       | A読込で指定解除、待機中は件数未観測・反映不可。B成功後は2件、Aを拒否し fresh、入替なし |
| B成功後に入替を再選択                     | fresh、入替あり                                                                        |
| B要求後、B成功の前と後にそれぞれA遅延成功 | 旧Aを拒否。B待機中なら待機を維持しB成功を受け取る。両方とも fresh、入替なし            |

- 通常実行では「A成功（遅延）」ボタンがない各経路を UNOBSERVED として個別に報告する。表示名が変わった場合も操作対応を再確認する。ボタンがあって結果が違う場合や、必須の表示・操作が欠けた場合は失敗する。
- 全経路の合格には --require-late-success を使う。未観測が1件でもあれば終了コードは非ゼロ。結果を共有する際は配信版、実行条件、PASSとUNOBSERVEDの内訳を残す。
- preview中のrefresh拒否と内部エラー値はRuntimeで検査する。画面の最初の経路は反映時の対照。旧Aの遅延成功と取消後成功を混同しない。
