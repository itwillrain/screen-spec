# M34.8 保守負担の追試

[保守コスト #124](https://github.com/itwillrain/screen-spec/issues/124) ・ [合格基準 #159](https://github.com/itwillrain/screen-spec/issues/159) ・ [評価対象 c4b5429](https://github.com/itwillrain/screen-spec/tree/c4b5429c82d14dd305b43bc2c6209b5f9d54eb3e)

**最初にまとめたいのはReactとReact DOMの更新。** 依存更新9件のうち2件が同じ版ずれで失敗した。購入条件の変更ではすでに確認と確定が1つの条件を参照している。ここで減らせたのは比較実験の準備作業で、製品の開発工数の削減率はまだ出せない。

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
- **#55** はロック差分1,894行中1,686行を占める。直接の変更はblumeのメジャー更新1項目。生成差分の大きさだけで判断せず、直接依存、推移依存の増減、ドキュメントのビルド結果を分ける。[現行CI](../../.github/workflows/ci.yml) はPRでdocs・Viewerのビルドを省く。#55のログでもdocsビルドは確認できず、#57もViewerビルドは未確認。
- **#49〜#52** は変更後のActionsがすべて同一ジョブで動くわけではない。特にPages関連は通常CIで公開を試せない。SHA固定、読み取り権限、公開工程の確認を維持する。

## 初回の削減候補と検証方法

1. **実施済み**　[予行](trial.md) を1コマンドにした。従来の手動コピー、2方式への故障の挿入、失敗箇所の判定と後片付けを自動化。搬入確認を追加するDSLの3編集は [1か所](../ir-verification/delivery.mjs) に集約した。期待値は入力の変換処理から独立させる。実作業の計測では参加者が編集する。
2. **次の依存更新で試す**　[Dependabotのnpm設定](../../.github/dependabot.yml) で react、react-dom、@types/react、@types/react-dom の4項目を同じ更新単位にする案。実行時の2パッケージは解決後の版の一致を確認し、型の2パッケージに同じ版番号を要求しない。対象PR数、版ずれ失敗数、追加修正数を次回記録する。現行2件は個別に取り込まない。設定変更、統合ロックの生成、統合後の合格確認は今回の評価外。
3. **依存の影響先だけを追加確認**　#55ならdocs、#57ならViewerのビルドを個別に確認する。一般のPRに一律でブラウザ試験を追加しない。Actionsの複数ファイル更新はすでに1PRで処理できており、共通化のための新たな独自Actionは保留。
4. **次の実案件で確認**　Yabaneの固定リビジョン更新と同期先5ファイルは [初回調査](README.md) 時点の値。生成物の直接利用を試す際は手動同期箇所と再生成回数を前後で数える。別プロジェクトで確認するまで手動同期0とは判定しない。

実作業とCIキューの値は未取得。次回は [試行表](trial.md) に初回編集前の調査、編集と手戻り、生成待ち、CI投入・開始・終了を記録する。同じ課題・同じ合格条件の人の試行が揃うまで、30%削減の達否は保留する。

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
