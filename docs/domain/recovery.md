# M31.6　エラーから戻れるかを調べる

[Issue #93](https://github.com/itwillrain/screen-spec/issues/93) の実装は Rust の screen-check。入力は [CSV 取込モデル](../../examples/yabane/exchange.screen) と同じ形式の .screen ファイル。YAMLやブラウザの検証範囲は[導入評価](yabane-review.md)を参照。

## 再現手順

リポジトリのルートで実行する。

```sh
cd crates/screen-model
cargo build --locked --offline --release
model=../../examples/yabane/exchange.screen
target/release/screen-check "$model" reach applied
target/release/screen-check "$model" recover failed preview,idle
target/release/screen-check "$model" recover failed preview 1
```

1. reach は初期状態からの最短の操作列を一つ返す。初期状態が目標なら0操作で成功する。
2. recover は到達したすべての failed の観測点から、preview か idle に至る経路を調べる。通常例では6点、12試行。read → failure の後、read → cancelRead で idle に戻る。preview だけを指定すると read → success の経路になる。成功応答の到着は仮定であり、必ず復帰できるという結論にはならない。
3. 上限を1試行に制限すると判定不能で終了する。既定は10,000、指定できる範囲は1〜100,000。

[再読込だけが失敗する回帰例](../../crates/screen-model/tests/paths.rs)では read → success → again → failure の後に再試行を削ると dead-end になる。再試行を戻すと preview に復帰できる。どちらも旧候補は消えており、apply は拒否される。反映の禁止と復帰経路の存在は別々に検証する。

## JSONの読み方

| 終了値 | status | 解釈 |
| --- | --- | --- |
| 0 | reached / verified | 到達する経路がある、または全対象点から復帰できる |
| 1 | unreachable / counterexample | 探索完了後に到達できない、または復帰不能な点がある |
| 2 | inconclusive | 上限、無効な遷移、または検査対象の状態自体が未到達 |
| 64 | invalid | 未定義の状態やモデルのコンパイルエラー。引数とファイルのエラーは標準エラーに出力 |

- line は画面宣言行、visited は発見した点数、evaluated は試行数、budget は試行上限。complete は全探索の完了を示す。到達の証拠があれば途中でも reached を返せる。sources は復帰検査の全探索後に数えた対象点数。
- trace は初期状態から目標・検査対象・反例のいずれかに至る操作列。verified の場合は最初の対象点と、そこからの recovery を例示する。複数の対象点で経路が同じとは限らない。
- 各手順の event、kind、line、values はイベント名、入力種別、定義行、合成したメッセージ値。outcome と cancel はその時点の保留要求のIDで再生する。実データや通信内容を出力しない。
- 復帰不能の reason は、保留要求ありなら waiting、保留なしで次の操作がなければ dead-end、それ以外は no-path。終了状態は目標に含める。終了とみなす状態を検査対象外から自動推定しない。

## 探索と制約

M25と同じ Session.dispatch で受理・拒否と要求の世代を判定する。M25 が指定された有限の応答順を調べるのに対し、今回は規則を繰り返し使う。古い応答は状態を変えないので省き、要求番号の枯渇は対象外。状態、保留の有無、項目の null・0件・その他で観測点を区別する。現在の条件は非負件数の正値検査だけなので、条件に使う copy の件数は0と1の全組合せを試す。型と条件が増える場合はこの抽象化を再評価する。

初期点から幅優先探索し、復帰先から辺を逆にたどって復帰できる点を印付けする。閉じた循環にも対応する。探索を打ち切った場合、予算超過は budget、組合せ数の表現限界は variant-limit、不正な遷移が残れば invalid-transition を返す。対象状態に一度も到達できなければ source-unreachable とし、成功に数えない。

## 費用

Linux x86_64、Rust 1.101.0。下記を order、recovery、recovery、order の順で別プロセスで実行。各1万回の準備後、1万回ずつ9組の中央値を採用した。

```sh
cargo run --release --locked --offline --example measure_flow -- order
cargo run --release --locked --offline --example measure_flow -- recovery
```

同じCSVモデルでM25の4メッセージの順序検査は2.90〜3.02 µs、復帰検査は11.46〜11.81 µs。プロセス全体のピーク常駐メモリは順に1,364 KiB、1,392〜1,412 KiB。共通の準備と他の計測を含み、探索単独の使用量は分離していない。探索対象が異なるため速度の優劣は判定しない。Rustの検証側に閉じており、Viewerの本番バンドルとTypeScript Runtimeに探索器を追加していない。
