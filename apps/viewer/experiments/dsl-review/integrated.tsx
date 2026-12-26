import { slot } from "./review-state";
import { recorder } from "./trace";
import {
  createCompiledRuntime,
  toViewerIr,
  type ViewerItem,
  type CompositionIr,
} from "@screen-spec/core/runtime";
import type { Revision } from "./compare";
import { SourceButton } from "./navigation";
import { CsvCheck, type CheckMemory } from "./csv-check";
import { useScenario, type ScenarioMemory } from "./scenario";

const keys = [
  ["a", "w1"],
  ["b", "w1"],
] as const;
type Key = (typeof keys)[number];
const percent = (value: unknown) => (value === undefined ? "空欄" : String(value) + "%");
const actions = (enabled: boolean) => (enabled ? "操作可能" : "操作不可");

// Synthetic I/O belongs to the example host. Request IDs never leave this session.
function session(ir: CompositionIr) {
  const weekly = ir.arrays.some((array) => array.array === "assignments");
  const viewer = toViewerIr(ir);
  const initial = weekly
    ? {
        assignments: [
          { member: "b", week: "w1", standard: 70, inPeriod: true },
          { member: "a", week: "w1", standard: 80, inPeriod: false, override: 50 },
        ],
      }
    : {};
  const runtime = createCompiledRuntime(viewer.program, structuredClone(initial));
  const trace = recorder(
    viewer,
    initial,
    weekly
      ? ["applyButton", ...keys.map((key) => ({ id: "weeklyRate", key, fields: ["inPeriod", "effective"] }))]
      : ["candidateTaskCount", "replace", "applyButton"],
  );
  const { record } = trace;
  type Pending = { id: string; to: number };
  const previews: Pending[] = [];
  const applies: Pending[] = [];
  function start(input: string, csv: string) {
    const data = { csv };
    const request = runtime.input("importCsv", input, data);
    const to = record({ flow: "importCsv", input, data }, request);
    return request && request.id ? { id: request.id, to } : undefined;
  }
  function respond({ id, to }: Pending, reply: string, data: Record<string, unknown>) {
    const result = runtime.reply("importCsv", id, reply, data);
    record({ reply, to, data }, result);
    return result;
  }
  let first: Pending | undefined, second: Pending | undefined;
  function race(stage: number, success = false) {
    if (stage === 0) {
      first = start("read", "old");
      return first ? "Aを要求" : "読込要求なし";
    }
    if (stage === 1) {
      second = start("refresh", "new");
      return second ? "Bを要求" : "再読込要求なし";
    }
    if (stage === 2 && second) {
      const result = respond(second, "success", { candidate: "fresh", count: 2 });
      second = undefined;
      return result === false ? "B成功を拒否" : "B成功を受理";
    }
    if (!first) throw new Error("Missing A");
    const result = success
      ? respond(first, "success", { candidate: "obsolete", count: 2 })
      : respond(first, "failure", { error: "obsolete" });
    first = undefined;
    return "Aの遅延" + (success ? "成功" : "失敗") + (result === false ? "を拒否" : "を受理");
  }
  function stage() {
    return second ? 2 : !first ? 0 : runtime.snapshot().flows.importCsv.state === "reading" ? 1 : 3;
  }
  function readCsv(value: number | "failure" | "cancel") {
    const request = start("read", "sample");
    if (!request) return "読込要求なし";
    const { id } = request;
    if (value === "cancel") {
      const cancelled = runtime.cancel("importCsv", id, "cancelRead");
      record({ cancel: "cancelRead", to: request.to }, cancelled);
      if (cancelled === false) return "取消を拒否";
      const late = respond(request, "success", { candidate: "late", count: 2 });
      return late === false ? "取消後の遅延応答を拒否" : "遅延応答を受理";
    }
    const reply =
      value === "failure"
        ? respond(request, "failure", { error: "invalid" })
        : respond(request, "success", { candidate: "sample", count: value });
    return reply === false ? "応答を拒否" : value === "failure" ? "読込失敗" : "読込完了";
  }
  function send(id: string, value?: number | boolean | "", key?: Key) {
    const out = runtime.send(id, { key, value });
    const to = record({ send: id, key, value }, out);
    if (out === false) return "操作を拒否";
    if (out === true) return "入力を受理";
    if (!out) return "要求なし";
    if (Array.isArray(out)) throw new Error("Ordinary screen requests are not supported by this fixture");
    if ("args" in out) return out.name + " " + JSON.stringify(out.args);
    applies.push({ id: out.id, to });
    return "反映を要求";
  }
  function request() {
    previews.push({
      id: runtime.requestPreview("assignments"),
      to: record({ preview: "assignments" }, { name: "assignments" }),
    });
    return "試算を要求";
  }
  function reply(kind: "試算" | "反映", ok: boolean) {
    const pending = (kind === "試算" ? previews : applies).shift();
    if (!pending) return "応答対象なし";
    const { id, to } = pending;
    const accepted = kind === "試算" ? runtime.resolvePreview(id, ok) : runtime.finishApply(id, ok);
    record(kind === "試算" ? { resolve: to, ok } : { finish: to, ok }, accepted);
    return accepted ? kind + (ok ? "成功" : "失敗") : kind + "の古い応答を拒否";
  }
  function period(inside: boolean) {
    runtime.setField("assignments", keys[0], "inPeriod", inside);
    record({ set: "inPeriod", array: "assignments", key: keys[0], value: inside }, true);
    return "対象 a / w1 の期間を変更";
  }
  function observe(): Record<string, string> {
    const snap = runtime.snapshot();
    const facts: Record<string, string> = {
      状態: snap.state ?? snap.flows.importCsv.state,
      反映操作: runtime.visible("applyButton") ? actions(runtime.available("applyButton")) : "非表示",
    };
    if (!weekly) {
      const count = runtime.read("candidateTaskCount");
      const candidate = snap.flows.importCsv.data.candidate;
      facts.採用候補 =
        candidate === "fresh"
          ? "B（fresh）"
          : candidate === "obsolete"
            ? "A（obsolete）"
            : String(candidate ?? "未観測");
      facts.受信した候補数 = count === undefined ? "未観測" : String(count) + "件";
      facts.入替欄 = runtime.visible("replace") ? "表示" : "非表示";
      facts.入替 = runtime.read("replace") ? "あり" : "なし";
    } else {
      facts.試算応答待ち = String(previews.length);
      facts.反映応答待ち = String(applies.length);
      for (const key of keys) {
        const prefix = key === keys[0] ? "" : "b / w1 ";
        facts[prefix + "期間"] = runtime.get("assignments", key, "inPeriod") ? "期間内" : "期間外";
        facts[prefix + "表示値"] = runtime.visible("weeklyRate")
          ? percent(runtime.read("weeklyRate", key))
          : "非表示";
        facts[prefix + "下書き"] = percent(runtime.get("assignments", key, "override"));
        facts[prefix + "実効値"] = percent(runtime.get("assignments", key, "effective"));
        facts[prefix + "反映済み"] = percent(runtime.applied("assignments", key));
        facts[prefix + "編集"] = actions(runtime.available("weeklyRate", key));
      }
    }
    return facts;
  }
  return {
    viewer,
    trace,
    race,
    stage,
    canReplyA: () => Boolean(first && (second || stage() === 3)),
    rejectRefresh() {
      const request = start("refresh", "new");
      if (request) second = request;
      return request ? "Bを要求" : "再読込を拒否";
    },
    runtime,
    observe,
    send,
    readCsv,
    period,
    request,
    reply,
    previews,
    applies,
  };
}

function csvLine(source: string, event: Record<string, unknown>) {
  const declaration =
    event.send === "applyButton"
      ? "input apply"
      : event.send === "replace"
        ? "checkbox replace"
        : event.reply
          ? "outcome " + event.reply
          : event.cancel
            ? "cancel " + event.cancel
            : "input " + event.input;
  const matches = source
    .split(/\r?\n/)
    .flatMap((line, i) => (line.trimStart().startsWith(declaration + " ") ? [i + 1] : []));
  return matches.length === 1 ? matches[0] : undefined;
}

// The owner is the immutable loaded screen object. A new revision, reload
// or another tab cannot inherit inputs. Rebuild the runtime from commands.
type Memory = ScenarioMemory<ReturnType<typeof session>> & CheckMemory;
const reviews = new WeakMap<object, Memory>();
export function csvMemory(screen: object, reset = false) {
  if (reset) reviews.delete(screen);
  let memory = reviews.get(screen);
  if (!memory) {
    memory = { steps: slot(), review: slot(), check: slot(), comparison: slot() };
    reviews.set(screen, memory);
  }
  return memory;
}

export function Integrated({
  memory,
  name,
  ir,
  example,
}: {
  memory?: Memory;
  name: "csv" | "weekly";
  ir: CompositionIr;
  example: Revision<CompositionIr>;
}) {
  const {
    session: live,
    perform,
    focusReplay,
    last,
    history,
  } = useScenario(ir, example, session, name === "csv" ? csvLine : undefined, memory);
  const { runtime } = live;
  const facts = live.observe();
  const inside = name === "weekly" && runtime.get("assignments", keys[0], "inPeriod") === true;
  const stage = name === "csv" ? live.stage() : 0;
  const raceLabel = ["Aを読込", "Bを再読込", "B成功（2件）", "A失敗（遅延）"][stage];
  function render(view: ViewerItem) {
    const { id, label, binding, line } = view;
    if (!binding || !label || !runtime.visible(id)) return null;
    const enabled = runtime.available(id);
    const rule =
      binding[0] === "input"
        ? ir.flows
            .find(([flow]) => flow === binding[1])?.[1]
            .rules.find((r) => r.name === binding[2] && r.kind === "input")
        : undefined;
    const blocked =
      rule && !rule.from.includes(facts.状態)
        ? "必要な状態は " + rule.from.join(" / ") + " です。"
        : rule?.positive && runtime.snapshot().flows[binding[1]]?.data[rule.positive] === 0
          ? rule.positive + " > 0 を満たしていません。"
          : "";
    const link = (
      <SourceButton name={name} example={example} line={line ?? undefined} label={label + "の定義"} />
    );
    switch (binding[0]) {
      case "label":
        return (
          <div className="actions" key={id}>
            <strong>
              {label}　{String(runtime.read(id) ?? "未観測")}
            </strong>
            {link}
          </div>
        );
      case "checkbox":
        return (
          <div className="actions" key={id}>
            <label>
              <input
                type="checkbox"
                disabled={!enabled}
                checked={runtime.read(id) === true}
                onChange={(e) => {
                  const value = e.target.checked;
                  perform(value ? "入替を選択" : "入替を解除", (s) => s.send(id, value));
                }}
              />
              {label}
            </label>
            {link}
          </div>
        );
      case "number":
        return (
          <div key={id}>
            <div className="actions">
              <strong>{label}</strong>
              {runtime.available(id, keys[0]) && link}
            </div>
            {keys.map((key) => {
              const editable = runtime.available(id, key);
              return (
                <div className="actions" key={key[0]}>
                  <strong>
                    {key.join(" / ")}　{percent(runtime.read(id, key))}
                  </strong>
                  {([0, 50, ""] as const).map((value) => {
                    const text =
                      (key === keys[0] ? "" : "b / w1 ") + (value === "" ? "空欄に戻す" : value + "を入力");
                    return (
                      <button
                        key={value}
                        disabled={!editable}
                        onClick={() => perform(text, (s) => s.send(id, value, key))}
                      >
                        {text}
                      </button>
                    );
                  })}
                </div>
              );
            })}
            {!runtime.available(id, keys[0]) && (
              <aside>
                <strong>a / w1 は{facts.期間}です。編集できません。</strong>
                <SourceButton name={name} example={example} line={line ?? undefined} />
              </aside>
            )}
          </div>
        );
      case "input":
      case "apply":
        return (
          <div key={id}>
            <div className="actions">
              <button disabled={!enabled} onClick={() => perform(label, (s) => s.send(id))}>
                {label}
              </button>
              {(enabled || name !== "csv") && link}
            </div>
            {!enabled && name === "csv" && (
              <aside>
                <strong>
                  現在は {facts.状態}、候補は{facts.受信した候補数}です。{blocked}反映できません。
                </strong>
                <div className="actions">
                  <SourceButton name={name} example={example} line={line ?? undefined} />
                  {rule && (
                    <SourceButton
                      name={name}
                      example={example}
                      line={csvLine(example.source, { input: rule.name })}
                      label="反映条件の定義へ"
                    />
                  )}
                </div>
              </aside>
            )}
          </div>
        );
    }
  }
  return (
    <>
      <dl>
        {Object.entries(facts).map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {name === "csv" && (
        <div className="csv-examples">
          <div role="group" aria-label="通常の受信">
            <h3>通常の受信</h3>
            {stage !== 0 && <p>「初期状態に戻す」で、件数ごとの受信を試せます。</p>}
            <div className="actions">
              {" "}
              {stage === 0 && (
                <>
                  <button onClick={() => perform("0件を受信", (s) => s.readCsv(0))}>0件を受信</button>
                  <button onClick={() => perform("2件を受信", (s) => s.readCsv(2))}>2件を受信</button>
                  {focusReplay && (
                    <button type="button" onClick={focusReplay}>
                      再生ボタンへ
                    </button>
                  )}
                  <button onClick={() => perform("読込失敗", (s) => s.readCsv("failure"))}>読込失敗</button>
                  <button onClick={() => perform("取消後に成功応答", (s) => s.readCsv("cancel"))}>
                    取消後に成功応答
                  </button>
                </>
              )}
            </div>
          </div>
          <div role="group" aria-label="遅延応答の検証">
            <h3>遅延応答の検証</h3>
            <p>先に送ったAの応答が、再読込したBにどう影響するかを確認します。</p>
            <div className="actions">
              <button
                disabled={facts.状態 === "applied"}
                onClick={() => perform(raceLabel, (s) => s.race(stage))}
              >
                {raceLabel}
              </button>
              {live.canReplyA() && (
                <>
                  <button onClick={() => perform("A成功（遅延）", (s) => s.race(3, true))}>
                    A成功（遅延）
                  </button>
                  {stage === 2 && (
                    <button onClick={() => perform("A失敗（遅延）", (s) => s.race(3))}>A失敗（遅延）</button>
                  )}
                </>
              )}
              {stage === 0 && facts.状態 === "preview" && (
                <button onClick={() => perform("候補確認中に再読込", (s) => s.rejectRefresh())}>
                  候補確認中に再読込
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {name === "weekly" && runtime.visible("weeklyRate") && (
        <div className="actions">
          <button onClick={() => perform(inside ? "期間外にする" : "期間内に戻す", (s) => s.period(!inside))}>
            {inside ? "期間外にする" : "期間内に戻す"}
          </button>
        </div>
      )}
      {live.viewer.items.map(render)}
      {name === "csv" &&
        live.viewer.items.map((button) =>
          button.id === "applyButton" ? (
            <CsvCheck
              key={button.id}
              viewer={live.viewer}
              button={button}
              example={example}
              memory={memory}
            />
          ) : null,
        )}
      {name === "weekly" && (
        <>
          <div className="actions">
            {runtime.visible("applyButton") && (
              <button onClick={() => perform("試算を要求", (s) => s.request())}>試算を要求</button>
            )}
            {(["試算", "反映"] as const).map(
              (kind) =>
                (kind === "試算" ? live.previews : live.applies).length > 0 &&
                [true, false].map((ok) => {
                  const text = kind + (ok ? "成功" : "失敗");
                  return (
                    <button key={text} onClick={() => perform(text, (s) => s.reply(kind, ok))}>
                      {text}
                    </button>
                  );
                }),
            )}
          </div>
          <p>試算と反映は要求した順に応答を返します。古い応答の扱いを確認できます。</p>
        </>
      )}
      <p role="status">{last ?? "操作を選んでください。"}</p>
      {history}
    </>
  );
}
