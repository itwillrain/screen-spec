# M34.8　CI待ちと実作業の記録

[保守負担の追試](maintenance.md) ・ [搬入確認の課題](trial.md) ・ [#124](https://github.com/itwillrain/screen-spec/issues/124)

**Screen Specの依存更新9件（#49〜#57）では、ジョブの開始待ちは中央値7秒・最大18秒、実行は中央値38秒・最大66秒。** 失敗2件を含む。#53・#54 の版ずれに費やした時間は待ち7＋8秒、実行31＋36秒。並行するジョブの合計は人の拘束時間やグループ化の削減効果には使えない。グループ化後の新しい更新はまだ比較対象に含めていない。

## 追試した18件

各PRで1回目の通常CIの単一ジョブ（Screen Specは check、Yabaneは verify）を選んだ。依存更新9件、その他のScreen Specの7件、Yabaneの2件は別集計とする。ジョブ作成から開始までを待ち、開始から終了までを実行とし、単位は秒。以前のログ先頭・末尾の差とは計測点が違う。たとえば #192 はジョブ作成19:26:17、開始19:26:35、終了19:27:32（2026-12-25 UTC）。再実行、デプロイ、別のワークフローは含めない。

| PR | 対象 | 待ち | 実行 | ジョブ |
| --- | --- | ---: | ---: | --- |
| [#99](https://github.com/itwillrain/screen-spec/pull/99) | 仕様修正の実験 | 8 | 41 | [成功](https://github.com/itwillrain/screen-spec/actions/runs/51797367152/job/160132388113) |
| [#175](https://github.com/itwillrain/screen-spec/pull/175) | 応答型の修正 | 7 | 49 | [成功](https://github.com/itwillrain/screen-spec/actions/runs/51829898458/job/160236049921) |
| [#179](https://github.com/itwillrain/screen-spec/pull/179) | 表示崩れの修正 | 6 | 50 | [成功](https://github.com/itwillrain/screen-spec/actions/runs/51831397380/job/160240818601) |
| [#49](https://github.com/itwillrain/screen-spec/pull/49) | 依存更新 | 18 | 66 | [成功](https://github.com/itwillrain/screen-spec/actions/runs/51830822186/job/160239002946) |
| [#50](https://github.com/itwillrain/screen-spec/pull/50) | 依存更新 | 14 | 52 | [成功](https://github.com/itwillrain/screen-spec/actions/runs/51830838251/job/160239052386) |
| [#51](https://github.com/itwillrain/screen-spec/pull/51) | 依存更新 | 7 | 32 | [成功](https://github.com/itwillrain/screen-spec/actions/runs/51704584264/job/159833838472) |
| [#52](https://github.com/itwillrain/screen-spec/pull/52) | 依存更新 | 6 | 34 | [成功](https://github.com/itwillrain/screen-spec/actions/runs/51704589791/job/159833855474) |
| [#53](https://github.com/itwillrain/screen-spec/pull/53) | 依存更新 | 7 | 31 | [失敗](https://github.com/itwillrain/screen-spec/actions/runs/51704647506/job/159834046910) |
| [#54](https://github.com/itwillrain/screen-spec/pull/54) | 依存更新 | 8 | 36 | [失敗](https://github.com/itwillrain/screen-spec/actions/runs/51704668749/job/159834110594) |
| [#55](https://github.com/itwillrain/screen-spec/pull/55) | 依存更新 | 18 | 40 | [成功](https://github.com/itwillrain/screen-spec/actions/runs/51704687203/job/159834169740) |
| [#56](https://github.com/itwillrain/screen-spec/pull/56) | 依存更新 | 6 | 52 | [成功](https://github.com/itwillrain/screen-spec/actions/runs/51828280915/job/160230901971) |
| [#57](https://github.com/itwillrain/screen-spec/pull/57) | 依存更新 | 7 | 38 | [成功](https://github.com/itwillrain/screen-spec/actions/runs/51704721020/job/159834279362) |
| [#183](https://github.com/itwillrain/screen-spec/pull/183) | 評価の準備 | 7 | 47 | [成功](https://github.com/itwillrain/screen-spec/actions/runs/51832851512/job/160245474757) |
| [#187](https://github.com/itwillrain/screen-spec/pull/187) | 予行の自動化 | 7 | 58 | [成功](https://github.com/itwillrain/screen-spec/actions/runs/51833854813/job/160248647610) |
| [#189](https://github.com/itwillrain/screen-spec/pull/189) | 依存のグループ化 | 7 | 58 | [成功](https://github.com/itwillrain/screen-spec/actions/runs/51834760912/job/160251555838) |
| [#192](https://github.com/itwillrain/screen-spec/pull/192) | ビルド対象の選択 | 18 | 57 | [成功](https://github.com/itwillrain/screen-spec/actions/runs/51836271932/job/160256393403) |
| [Yabane #2](https://github.com/itwillrain/yabane/pull/2) | 同期の自動化 | 7 | 83 | [成功](https://github.com/itwillrain/yabane/actions/runs/51835227668/job/160253046902) |
| [Yabane #3](https://github.com/itwillrain/yabane/pull/3) | semverの修正 | 7 | 94 | [成功](https://github.com/itwillrain/yabane/actions/runs/51835850608/job/160255020851) |

#192 のPRでは docs・Viewer のビルドを両方省略し、[mainのCI](https://github.com/itwillrain/screen-spec/actions/runs/51873719203) で両方成功。[Pages公開](https://github.com/itwillrain/screen-spec/actions/runs/51873719132) と [Yabane #3 統合後のCI](https://github.com/itwillrain/yabane/actions/runs/51873730410) も成功した。実際に依存更新PRで対象ビルドが走ったかは、次回そのPRで確認する。

## ジョブ時間を再計算する

リポジトリ直下、Node.js 24系。GitHub CLIで読み取り可能なジョブ一覧を取得する。ツール自体は標準入力のJSONだけを読み、通信やファイル保存を行わない。

```sh
gh api 'repos/itwillrain/screen-spec/actions/runs/51836271932/attempts/1/jobs?per_page=100' |
  node experiments/m34-evaluation/measure.mjs ci
node --test experiments/m34-evaluation/measure.node-test.mjs
```

[GitHubのジョブ一覧](https://docs.github.com/en/rest/actions/workflow-jobs) の各ジョブの `created_at`、`started_at`、`completed_at` を使う。時刻欠損は該当する区間を `null` とし、開始と同時刻の投入は0秒。ページが欠けている入力は拒否する。複数ジョブがあれば行ごとに出し、並行ジョブは合算しない。

## 人の変更時間を集計する

[試行表](trial.md) から、同じ開始コミット・課題・合格条件の組だけを1ファイルにする。次は**動作確認用の架空値**。予行、AIの操作時間、初見の設計レビューを入れない。

```sh
node experiments/m34-evaluation/measure.mjs work <<'JSON'
{
  "kind": "spec",
  "task": "route-R1-R3",
  "revision": "872bb8958f3a738af93de57f565a5ca625b388dc",
  "rows": [
    {"person":"A","order":1,"method":"manual","passed":true,"active":100,"wait":8,"edits":2,"sync":0},
    {"person":"A","order":2,"method":"dsl","passed":true,"active":90,"wait":4,"edits":3,"sync":0}
  ]
}
JSON
```

- 変更種別は `spec`（仕様）、`fix`（修正）、`deps`（依存）。同じ匿名IDで手書き版とDSL版を1回ずつ記録し、順序を参加者間で交替する。出力の people と manualFirst で偏りを確認する。
- activeは初回編集から合格までの実作業秒。途中の調査、同期の手操作、生成の指示、手戻りも含める。waitは他の作業と重ならない自動待ち秒。初回編集前の調査、CI、レビューは元の表に分けて残す。editsは手修正箇所、syncは手動同期箇所。未計測は `null`。
- passedは共通試験と差分確認の両方が成功したときだけtrue。片方の方式しかない、未合格、実作業の欠測、従来の中央値0の場合は reductionPercent を `null` とする。不完全な行を勝手に取り除かない。短縮率は手書きとDSLの実作業中央値の差を手書きの中央値で割った百分率。負なら増加。
- **人による実測は未実施。** 合格条件の同一性や参加者数の妥当性は評価者が確認する。ツールは30%目標の合否を自動判定しない。
