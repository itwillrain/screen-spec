# screen-spec Domain Language

screen-specは、画面の構造、状態、振る舞い、外部連携を実装非依存の契約として記述するための言語である。

## Language

**Screen Specification**:
ひとつの画面の構造と振る舞いを定義する文書。画面実装そのものではない。
_Avoid_: Screen definition, UI config

**Field**:
入力欄、ボタン、ラベルを含む、画面を構成する識別可能なUI要素。
_Avoid_: Input（入力要素だけを指す場合を除く）

**Component**:
`components`配下に名前付きで登録された、取得元に依存しない再利用可能な仕様定義。実際の参照回数ではなく、登録された再利用意図によってComponentとなる。
_Avoid_: Template, Base Component, React Component

**Component Identity**:
Componentを一意に識別する、解決後の文書URIとJSON Pointerの組。表示名が同じでもIdentityが異なれば別Componentである。
_Avoid_: Component Name（表示名だけで同一性を表す場合）

**Direct Usage**:
Screen SpecificationまたはComponentが、記述上の`$ref`でComponentを直接参照する一つの参照箇所。
_Avoid_: Usage（Component Dependencyや変更影響を含む曖昧な用法）

**Component Dependency**:
Component自身の契約内に記述されたDirect Usageによる、Component間の依存関係。
_Avoid_: Composition, Inheritance

**Impacted Field**:
Direct UsageとComponent Dependencyを辿った結果、Componentの変更影響を受けるField。
_Avoid_: Direct Usage

**Component Usage Graph**:
Authored Specificationの`$ref`から導出される、Component Identity、Direct Usage、Component Dependency、Impacted Fieldのプロジェクト全体の関係。
_Avoid_: Component Registry, Component Catalog

**UI Component**:
複数のFieldを名前付きでまとめた、取得元と実装に依存しない再利用可能なField集合。専用のInput、Event、semantic partは持たず、各Fieldが通常のField契約と`eventId`を持つ。
_Avoid_: Composite Field, Widget, React Component

**Component Instance**:
UI Componentを特定Screenへ配置し、内部Fieldの値・属性と`eventId`を画面固有のData・Eventへ接続した利用実体。
_Avoid_: Component Usage, Widget

**Screen Group**:
複数のScreen Specificationを業務上のまとまりとして分類する名前。URL階層やファイル配置とは独立する。
_Avoid_: Folder, Route Group, Module

**Screen Elements**:
Layoutの定義順にScreen直下のFieldとComponent Instance、その内部Fieldを並べた画面構造の読み取り表現。
_Avoid_: Field List（Component Instanceを含む場合）, Screen Outline

**Impacted Component Instance**:
UI Componentの変更によって影響を受ける、Screen上のComponent Instance。
_Avoid_: Impacted Field

**Screen Data**:
APIレスポンスから作られ、Fieldへ読み取り用データを供給する、画面に必要な最小Projection。
_Avoid_: Domain Model, View Model, Store

**Field Binding**:
Screen直下またはComponent Instance内のFieldの値・属性を、Screen Data、APIの実行状態、固定値のいずれかへ明示的に接続する画面固有の契約。
_Avoid_: Component Binding, Prop Binding

**Binding Property**:
Component Instance内のFieldへ接続できる標準属性。Field型が語彙を定め、任意の実装固有propsは含まない。
_Avoid_: Prop, Component Input

**Event Context**:
Field操作がEventへ渡し、Event実行中に`event.<name>`で参照できる名前付きの値。
_Avoid_: Component Event Payload, Props

**Effective Field Value**:
実行時Binding、Fieldの`default`の順で解決されるFieldの実効値。`null`は明示値でありfallbackを起こさない。
_Avoid_: Merged Props, Initial Props

**Event**:
画面上の契機と、それによる状態変化・処理・期待結果をまとめた振る舞いの単位。
_Avoid_: Action（event内の副作用定義と区別する）

**Linear Event**:
単一の遷移結果を持つevent。
_Avoid_: Simple event

**Branched Event**:
実行前条件を記述順に評価し、最初に一致したBranchの結果を実行するevent。
_Avoid_: Conditional event, guarded event

**Branch**:
安定したID、実行前条件、遷移先、処理、期待結果を持つBranched Event内の分岐。
_Avoid_: Case（Error Caseと区別する）, Guard

**Fallback Branch**:
先行Branchが一致しなかった場合に選択される、`otherwise`を持つ最後のBranch。
_Avoid_: Default case, else case

**No Match**:
Fallback Branchがなく、どのBranchの条件にも一致しないためeventが実行されない結果。
_Avoid_: Error, failure

**Error Case**:
API実行後のHTTP statusやエラーコードに応じた`onError`内の分岐。実行前のBranchとは異なる。
_Avoid_: Branch

**Design Mapping**:
ひとつのScreen Elementとデザイン画像上の一つ以上の正規化領域を対応付ける契約。
_Avoid_: Hotspot（表示実装だけを指す場合）, Annotation（対応先を持たない注釈）

**Design Region**:
Design Mappingに属する、画像サイズに対して0から1で表す矩形領域。
_Avoid_: Pixel Coordinates, Bounding Box

**Design Tour**:
画像順とDesign Mappingの定義順にScreen Elementsを巡回し、デザインと仕様詳細を一緒に読むViewer体験。仕様へ別のstep定義は持たない。
_Avoid_: Tutorial Definition, Slideshow

**Completeness Diagnostic**:
Screen Specificationは構造的に有効でも、利用者や実装者が振る舞いを判断する説明が不足している場合に示すwarning。仕様を無効にはしない。
_Avoid_: Validation Error, Schema Error

**Field Review Workspace**:
デザインを参照しながらScreen Elementsと直接関連するEvent、Branch、API、診断を確認する、エンジニア向けの読み取り専用Viewer領域。
_Avoid_: Editor, Design preview

## 仕様検証の用語

[ロードマップ](./ROADMAP.md) で使う概念。現行 YAML の予約語ではない。

**Actor**:
画面を操作する主体。ユーザー編集画面では、操作者の権限と編集対象の `fields.role` は独立している。

**Operation Availability（操作可否）**:
現時点で対象の操作を開始できるかの判定。実行不可なら分岐を評価しない。操作できても、結果として同じ画面状態に戻ることがある。

**Missing Input（入力不足）**:
評価に必要な値が、既定値などの解決後も得られないこと。週指定がないときに標準稼働率が使える場合は入力不足に当たらない。空文字、明示的な null、数値0、false はいずれも提供された値である。

**Input Domain**:
検証対象の入力が取り得る値と組み合わせの範囲。Fixture に現れた値が全候補とは限らない。

**Inconclusive（判定不能）**:
入力不足、未対応の式、探索上限などにより結論を出せない結果。Fallback Branch がなく、すべての条件を偽と確認した No Match とは区別する。

**Branch Shadowing（分岐の隠蔽）**:
操作可能な入力に対して Branch の条件が真でも、先行する Branch が選択されるため選ばれないこと。調べた定義域の全件で選択されない場合と、一部の入力でのみ隠れる場合を区別する。

**Invariant（不変条件）**:
対象とするすべての観測時点で成立する必要がある性質。例として、送信中の状態では再送信できないことが挙げられる。M9 では指定する観測状態の Input Domain 内で Operation Availability が常に不可となることを検証する。

**Counterexample（反例）**:
検証対象の性質が成立しないことを再現できる具体的な入力と状態。全件一致を要求していない場合、No Match が起きる入力はそれだけでは反例にならない。ただし、操作開始不可という Invariant では、No Match であっても操作可であれば反例になる。

**Branch Coverage（分岐網羅率）**:
指定した Input Domain で選択可能と確認できた Branch のうち、テストデータと操作で選択を確認した Branch の割合。先行する Branch が選ばれた場合、後続の条件が真でも後続は数えない。分子は異なる Branch の数、分母ゼロの場合は率なし。Fixture は明示した given の射影から Effective Field Value を得る。期待値を実測値とみなさず、実装テストの実行率とも区別する。

## M11 の設計境界

[言語設計の原則](docs/domain/language-design.md) を参照。以下は意味評価と将来の実行モデルを区別するための用語であり、v0.1 の予約語ではない。

**Observation Input（観測入力）**:
ある時点の状態、Actor、Effective Field Value と必要な外部判定を評価器に渡した入力。Fixture の given から明示的に取得できるが、expects や expected によって不足値を補わない。M7〜M10 の EvaluationInput に相当する。

**Transition Result（遷移結果）**:
既存の評価器において、操作可かつ選択された Event または Branch の遷移先。Field の値の更新、外部処理の実行、画面の描画、永続化の完了を含まない。

**External Outcome（外部結果）**:
CSV 解析結果、API レスポンスなど、評価器の外で得られ、画面が次の振る舞いを決めるために使用する結果。業務側が決めた制約や判定を画面内で再計算しない。M13 では outcome メッセージで渡す。

## M12　値の受け渡し

**Screen Value（画面の値）**
入力（input）、編集中の下書き（draft）、反映された値（applied）、評価に使う実効値（effective）のいずれかの役割を持つ。反映と永続化は別の処理。未指定はキーの欠落、空欄は空文字、明示した null と 0 はそれぞれ提供された値として扱う。

**Value Contract（値の契約）**
受け手が要求する役割、スカラー型、省略可否、null 許可を表す。受け渡し時に [core で検査する](docs/domain/screen-values.md)。YAML の構文追加はない。

## M13　1操作の実行

**Effect Request（副作用の要求）**
ファイル解析などの処理名と必要な引数。core は要求をデータとして返す。外部アダプターが実行し、外部結果を次のイベントに渡す。

**Transition Result（M13 の遷移結果）**
M7 が選択した遷移先に更新済みの観測値と副作用の要求を合わせた結果。次の操作は next を観測入力として使用する。[実行規則](docs/domain/transitions.md) を参照。

## M14　連続操作の検証

**反例の操作列**
初期の観測入力から違反する遷移までを再現できる、操作候補の番号、イベント、メッセージ、操作前の観測入力、遷移結果の列。各操作は [M13 の実行規則](docs/domain/transitions.md) で評価する。判定不能な経路があるときは確認できた範囲での反例となる。

## M15　API 契約の照合

**ApiContractIssue（API 契約の診断）**
解決済み画面の API Binding と指定した OpenAPI の比較結果。at は画面側の JSON Pointer、code は不一致や検査できない理由、detail は対象の型・項目・ステータスなどを示す。[照合範囲](docs/domain/api-contract.md) を参照。

## M16　TypeScript からの利用

**生成モジュール**
解決済みの画面から状態・イベント・入力の型と操作評価用のデータを生成した TypeScript。アプリは createScreen で画面ごとに初期化する。

**Runtime**
生成モジュールと動的に読み込んだ画面が共有する評価処理。M7 の操作を準備して再利用する。[生成と実行の分担](docs/domain/typescript-runtime.md) を参照。

## M19.4　画面の振る舞いの比較

**中間表現（IR、設計案）**
記述形式に依存せず、検証器と Runtime が同じ操作・遷移規則を参照するためのデータ。観測入力と期待値は規則から分離する。[1操作の手順と判定例](docs/domain/semantics.md) を参照。

## M20　繰り返し項目

**複合キー** は配列内のレコードを特定する2つの識別子の組。週別アサインではメンバーIDと週を使い、行番号や表示順には依存しない。

**表示範囲** は今読み書きする配列の行集合。**変更差分** は範囲外も含め、反映済みの上書きと下書きが異なる複合キーだけを保持する。標準値と同じ数値を明示した場合も、継承とは区別する。

**派生値** は同じレコードの入力、下書き、他の派生値から計算する読み取り専用の値。表示値と実効値は別々に定義できる。期間外に表示を0にしても下書きや反映値を消去しない。[実験用のモデル](crates/screen-model/README.md)を参照。

**行の編集条件** は、複合キーで特定した行の下書きへの入力を許可する条件。表示値や実効値を決める規則とは独立している。編集不可になっても下書きと反映値は保持する。操作時にも同じ条件を再評価する。

## M21　操作と外部要求

**Session（画面ごとの実行状態）** はコンパイル済みの規則を共有し、現在の状態と項目値を保持する。外部要求はメッセージの受理と値の更新がすべて成功したときだけ返す。I/Oは実行しない。

**操作列の照合** は各メッセージを同じ規則で実行し、操作後の状態、全項目値、要求と引数または拒否理由を独立した期待値と比較する。最初の差を1始まりの手順番号と実測結果で返す。[CSV再読込](docs/domain/exchange-flow.md)を参照。

## M28　生成テスト

**再生候補** は初期入力と操作IDの列。未確認分岐の入力例や反例の手順から作り、実行結果を期待値には転用しない。手順ごとの期待値が未確定なら pending に残し、生成したテストではスキップする。[実行例](examples/test-generation/README.md) を参照。

## M29　生成モジュールの値更新と要求

生成モジュールの `createTransitions()` は指定されたイベントごとに M13 の規則を準備する。現在の観測入力とメッセージから次の観測入力と副作用の要求、または拒否・判定不能を返す。状態の保持と要求の実行は呼び出し側が担う。[生成例と計測](docs/domain/typescript-runtime.md#m29値更新と外部要求) を参照。

## M30　React の項目購読

画面ストアは画面ごとの観測結果を保持する。React 側は値、編集可能な項目、操作可否を個別に購読する。操作の実行時には最新の観測結果で再判定する。[CSV フォーム](docs/domain/react-exchange.md)を参照。

## M31.6　到達可能性と復帰可能性

**到達可能性** は初期状態から指定状態へ至る有限の操作列があること。**復帰可能性** は、到達した対象状態のすべての観測点で、いずれかの復帰先へ至る有限の操作列が存在すること。観測点は状態名、要求の有無、項目値の区分で識別する。外部結果を含む経路の存在だけでは、現実の通信が成功することや、全経路での復帰は保証しない。[CLIと検証範囲](docs/domain/recovery.md)を参照。
