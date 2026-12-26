# M34.8 保守負担の追試

[保守コスト #124](https://github.com/itwillrain/screen-spec/issues/124) ・ [合格基準 #159](https://github.com/itwillrain/screen-spec/issues/159) ・ [評価対象 c4b5429](https://github.com/itwillrain/screen-spec/tree/c4b5429c82d14dd305b43bc2c6209b5f9d54eb3e)

[差分とCIの照合](#差分とciの照合) を追加。React関連のグループ化、Yabane同期、アプリ別ビルドは反映済み。人の変更時間と次回の定期更新の効果は未判定。

## 変更の種類と作業範囲

| 対象 | 実装・設定 | テスト・文書・生成物 | CIのログ区間 |
| --- | --- | --- | --- |
| [FORMSの仕様変更](trial.md) | 手書き2か所、DSL3か所。どちらも利用側への転記0 | 同じ受入試験。試行用の設計書は配布用で、恒久的な同期対象にしない | ローカル予行のみ |
| [#175 応答型](https://github.com/itwillrain/screen-spec/pull/175) 6481faf | Rust 4ファイル・Runtime 1ファイル、追加と削除の合計84行 | テスト2ファイル79行、説明1ファイル8行、生成例1ファイル2行 | [43.93秒](https://github.com/itwillrain/screen-spec/actions/runs/51829898458) |
| [#179 表示崩れ](https://github.com/itwillrain/screen-spec/pull/179) ee71820 | CSS 1ファイル22行 | E2E 1ファイル52行、文書・生成物なし | [45.96秒](https://github.com/itwillrain/screen-spec/actions/runs/51831397380) |
| [#49〜#57 依存更新](#依存更新9件) | Actions 4件で12か所、npm 5件で直接依存7項目 | npmの5件でロック更新。全9件で専用テスト・文書の変更なし | 中央値36.20秒、最大61.52秒 |

PR単位で変更ファイルの追加行と削除行を合算した。生成物やロックの行数を人の編集量に換算しない。CIは各先端コミットの通常CIのcheckジョブについて、ログ先頭から末尾までを1回ずつ集計した。別ワークフロー、キュー待ち、再実行、レビュー、開発者の実作業は含まない。失敗も集計に含み、試行間でCIの内容が違うため速度比較には使わない。

## バグ修正で残す検査

- **#175** は修正前 6c676a1 と修正後 6481faf のコンパイラ・Runtimeを組み合わせず、それぞれの版で同じCartをコンパイルした。注文要求を毎回作り直し、成功応答の値に null、空配列、false、文字列、0、関数を持つオブジェクトを渡した。修正前は最初の5個で誤って完了し、最後は複製例外。修正後は6個とも拒否して状態を保持し、同じ要求IDに正常なオブジェクトを返すと完了した。最後の例はホスト境界の検査で、JSON通信の例ではない。
- Rustが戻り値型を解決し、Runtimeが受信値を調べる。片方だけでは上記の誤完了を防げない。[契約の検査](../../crates/screen-model/tests/bridge.rs) と [応答の検査](../../crates/screen-model/tests/behavior.mjs) を維持する。Receipt内部の項目は未検査。生成例の再生成手順は残し、生成された値を手で直さない。
- **#179** はPRに記録された実描画結果を使用。フォーカスが合っても末尾が見えない例と、処理図でページ幅が広がる例はCSSの変更行だけでは判定できない。関連するナビ・レイアウトの変更時に [該当E2E](../../apps/viewer/e2e/accessibility.e2e.ts) を残す。通常CIの成功はブラウザ試験を実行した証拠にはならない。今回はブラウザを再実行していない。

## 依存更新9件

評価時点の未マージPR。各リンクは計測した通常CI。ロック欄は pnpm-lock.yaml の追加＋削除行数。

| PR・先端 | 更新対象 | 設定の変更 | ロック | 結果・秒 |
| --- | --- | --- | ---: | --- |
| [#49](https://github.com/itwillrain/screen-spec/pull/49) a02c88a | pnpm/action-setup | 4ファイル | — | [成功 61.52](https://github.com/itwillrain/screen-spec/actions/runs/51830822186) |
| [#50](https://github.com/itwillrain/screen-spec/pull/50) 595343b | actions/checkout | 6ファイル | — | [成功 47.12](https://github.com/itwillrain/screen-spec/actions/runs/51830838251) |
| [#51](https://github.com/itwillrain/screen-spec/pull/51) 695c82e | deploy-pages | 1ファイル | — | [成功 29.36](https://github.com/itwillrain/screen-spec/actions/runs/51704584264) |
| [#52](https://github.com/itwillrain/screen-spec/pull/52) 70c266f | upload-pages-artifact | 1ファイル | — | [成功 31.01](https://github.com/itwillrain/screen-spec/actions/runs/51704589791) |
| [#53](https://github.com/itwillrain/screen-spec/pull/53) ba576bc | React DOM・型 | 2項目 | 40 | [失敗 27.19](https://github.com/itwillrain/screen-spec/actions/runs/51704647506) |
| [#54](https://github.com/itwillrain/screen-spec/pull/54) 5946245 | React・型 | 2項目 | 44 | [失敗 31.93](https://github.com/itwillrain/screen-spec/actions/runs/51704668749) |
| [#55](https://github.com/itwillrain/screen-spec/pull/55) aa22531 | blume | 1項目 | 1686 | [成功 36.20](https://github.com/itwillrain/screen-spec/actions/runs/51704687203) |
| [#56](https://github.com/itwillrain/screen-spec/pull/56) 803d0b0 | tsx | 1項目 | 100 | [成功 48.13](https://github.com/itwillrain/screen-spec/actions/runs/51828280915) |
| [#57](https://github.com/itwillrain/screen-spec/pull/57) 37a03e5 | @vitejs/plugin-react | 1項目 | 24 | [成功 36.50](https://github.com/itwillrain/screen-spec/actions/runs/51704721020) |

- **#53・#54** はともに apps/viewer/examples/exchange.test.ts の読み込みで停止。React / React DOM は順に 19.2.8 / 19.3.1 と 19.3.1 / 19.2.8。2ジョブのログ区間の合計は59.11秒。並行実行のため人の待ち時間を表さず、まとめた場合の短縮見込みでもない。
- **#55** はロック差分1,894行中1,686行を占める。直接の変更はblumeのメジャー更新1項目。生成差分の大きさだけで判断せず、直接依存、推移依存の増減、ドキュメントのビルド結果を分ける。当時のCIはPRでdocs・Viewerのビルドを省く。#55のログでもdocsビルドは確認できず、#57もViewerビルドは未確認。
- **#49〜#52** は変更後のActionsがすべて同一ジョブで動くわけではない。特にPages関連は通常CIで公開を試せない。SHA固定、読み取り権限、公開工程の確認を維持する。

## 初回の削減候補と検証方法

1. **実施済み**　[予行](trial.md) を1コマンドにした。従来の手動コピー、2方式への故障の挿入、失敗箇所の判定と後片付けを自動化。搬入確認を追加するDSLの3編集は [1か所](../ir-verification/delivery.mjs) に集約した。期待値は入力の変換処理から独立させる。実作業の計測では参加者が編集する。
2. **次の依存更新で試す**　[Dependabotのnpm設定](../../.github/dependabot.yml) で react、react-dom、@types/react、@types/react-dom の4項目を同じ更新単位にする案。実行時の2パッケージは解決後の版の一致を確認し、型の2パッケージに同じ版番号を要求しない。対象PR数、版ずれ失敗数、追加修正数を次回記録する。現行2件は個別に取り込まない。設定変更、統合ロックの生成、統合後の合格確認は今回の評価外。
3. **依存の影響先だけを追加確認**　#55ならdocs、#57ならViewerのビルドを個別に確認する。一般のPRに一律でブラウザ試験を追加しない。Actionsの複数ファイル更新はすでに1PRで処理できており、共通化のための新たな独自Actionは保留。
4. **次の実案件で確認**　Yabaneの固定リビジョン更新と同期先5ファイルは [初回調査](README.md) 時点の値。生成物の直接利用を試す際は手動同期箇所と再生成回数を前後で数える。別プロジェクトで確認するまで手動同期0とは判定しない。

初回調査時点では実作業とCIキューの値は未取得。現在は [CI待ち](measurements.md) を追記済み。次回は [試行表](trial.md) に初回編集前の調査、編集と手戻り、生成待ち、CI投入・開始・終了を記録する。同じ課題・同じ合格条件の人の試行が揃うまで、30%削減の達否は保留する。

## 追試と反映状況（2026-12-26）

- **定期更新**　[#189](https://github.com/itwillrain/screen-spec/pull/189) でReact関連4項目をグループ化。既存の #53・#54 の失敗と次回の定期更新は別に数える。版ずれ解消は次の更新で実行時の2パッケージとテストを照合して判定する。
- **Yabane**　[同期の自動化](https://github.com/itwillrain/yabane/pull/2) を統合。固定SHAをスクリプトに手入力する箇所は1→0。更新コマンドの実行と差分レビューは残る。5入力を取得したローカルの検証用Git履歴で、生成内容が同じ2版を切り替えると固定ファイルだけ変更、再実行で差分0。上流の実履歴を通した一括照合は未実施。
- **依存の修正**　[Yabane #3](https://github.com/itwillrain/yabane/pull/3) でsemverを6.3.2・7.8.6に揃えた。直接依存・設定変更0、ロック1ファイル（追加7、削除14）。同一アドバイザリの2件が監査で0件に。通常50件、Worker 9件、E2E 6件が成功。人による手修正時間は未計測。

### アプリ別のビルド確認

#55・#57 の先端のマニフェストとロックを別々の作業ディレクトリに置き、pnpm 11.25.0 で `pnpm install --frozen-lockfile --ignore-scripts` を実行した。ソースはローカルのスナップショットを使用し、Viewer・Coreの変更対象は #57 の版に戻した。PR全体をマージした結果や本番公開の確認は含まない。

| 更新 | 追加確認 | 観測結果 |
| --- | --- | --- |
| #55 blume 2.3.2 | `pnpm --filter @screen-spec/docs run build` | 31ページと404を生成 |
| #57 @vitejs/plugin-react 6.4.0 | `VIEWER_BASE=/screen-spec/viewer/ pnpm --filter @screen-spec/viewer run build` | ビルド成功。11画面のマニフェスト、500 kB超のチャンク警告あり |

両出力を一時ディレクトリでPagesと同じ配置にし、[公開前の4検査](../../.github/workflows/deploy-docs.yml) を通過。単独ビルドに成功しても、最新mainとの統合や依存の互換性全体は保証しない。

[通常CI](../../.github/workflows/ci.yml) のPR判定では、ロックと対象アプリの package.json が両方変わるときに限りビルドを追加する。両アプリの変更は両方、Markdown単独・通常のソース変更・ルート依存とロック・アプリのマニフェスト単独・ロック単独は追加なし。Gitの2コミットで計8パターンを検査した。差分はファイル単位。ロックだけの推移依存更新は取り込み後の通常ビルドで確認する。

## 差分とCIの照合

[CI待ちと人の試行の集計](measurements.md) に加え、PRのファイル一覧と通常CIの check ジョブを照合した。**13件のうち2件はCI失敗、2件はCI成功でも現在の基準で必要なアプリのビルドが未実施。** 後者は #192 より前の記録で、当時のCIの失敗には数えない。

| 対象 | 追加＋削除行の分類と確認結果 | 残す検査・減らす作業 |
| --- | --- | --- |
| #175・#179 | #175 は実装84、テスト79、文書8、生成例2。#179 は実装22、テスト52。手集計と一致 | 型解決と応答拒否、描画のE2Eは別の不具合を検出する。ファイル別の手集計を省き、生成例は再生成する |
| #49〜#52 | 設定12ファイル分、計24行。4件とも通常CI成功 | Actionsの固定SHAと公開工程は別に確認する |
| #53・#54 | いずれも設定4行。ロック40・44行。2件とも失敗 | 同じ版ずれを別々に調査せず、下記の版照合で切り分ける |
| #55〜#57 | 設定各2行、ロック1,686・100・24行。#55 はdocs、#57 はViewerが skipped。ルート更新の #56 は追加ビルド対象外 | 対象ビルドの結果を個別に確認する。ロックの行数を手修正数に含めない |
| #192・[#196](https://github.com/itwillrain/screen-spec/pull/196) | いずれも追加ビルド対象外。[#196 の通常CI](https://github.com/itwillrain/screen-spec/actions/runs/51874304029/job/160378573472) は開始待ち8秒、実行60秒 | 評価資料の変更だけでアプリの追加ビルドを要求しない |

### 再現手順

リポジトリ直下で Bash、GitHub CLI、jq、Node.js 24 を使用する。PR番号と、対象の pull_request 実行の check ジョブIDを指定する。再実行は別の試行として扱う。

```bash
(
  set -euo pipefail
  pr=196
  job=160378573472
  repo=repos/itwillrain/screen-spec
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  gh api "$repo/pulls/$pr" > "$tmp/pr.json"
  gh api --paginate "$repo/pulls/$pr/files?per_page=100" | jq -s 'add' > "$tmp/files.json"
  gh api "$repo/actions/jobs/$job" > "$tmp/job.json"
  test "$(gh api "$repo/pulls/$pr" --jq .head.sha)" = "$(jq -r .head.sha "$tmp/pr.json")"
  node experiments/m34-evaluation/assess.mjs "$tmp/pr.json" "$tmp/files.json" "$tmp/job.json"
)
node --test experiments/m34-evaluation/*.node-test.mjs
```

- PR先端とジョブのSHA、ファイル数、追加・削除行の総数を照合する。分類はパスによる目安。変更後のパスで1回数え、移動前もビルド判定に使う。生成例はテスト配下でも生成物に分類。未分類の other や複数の用途を持つファイルは paths を見直す。論理的な編集箇所や重複の有無は差分で判断する。
- verified は通常CIの成功と、[現在の対象判定](../../.github/workflows/ci.yml) に該当する追加ビルドの成功だけを示す。ロックとアプリの package.json が両方変わった場合、対応ステップの欠落・重複は null、省略は skipped とし、いずれも未確認とする。対象外は builds が空。公開やE2Eの合否には使わない。

### Reactの次回更新

対象PR先端の作業用コピーで、インストールせずにロック上の直接依存を確認する。比較用に #53、#54、#57、#196 のロックとViewerマニフェストを個別に取り出して検査した。

```sh
pnpm --filter ./apps/viewer list --lockfile-only --depth 0 --json |
  node experiments/m34-evaluation/assess.mjs react
```

| PR | React / React DOM | 型 React / DOM | aligned |
| --- | --- | --- | --- |
| #53 | 19.2.8 / 19.3.1 | 19.2.17 / 19.3.0 | false |
| #54 | 19.3.1 / 19.2.8 | 19.3.4 / 19.2.3 | false |
| #57・#196 | 19.2.8 / 19.2.8 | 19.2.17 / 19.2.3 | true |

次回の定期更新では同一更新機会ごとにPR数、実行時の版ずれによる失敗数、手動の追加修正数と理由を記録する。型の版番号は一致を要求しない。aligned は実行時2パッケージの一致だけを示し、テストと対象ビルドの確認も必要。過去2件の失敗だけではグループ化による削減量は判定できない。
