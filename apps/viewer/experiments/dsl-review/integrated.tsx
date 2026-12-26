import { createCompiledRuntime, type CompositionIr } from "@screen-spec/core/runtime";
import type { Revision } from "./compare";
import { SourceButton } from "./navigation";
import { useScenario } from "./scenario";

type View = CompositionIr["views"][number];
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
  const runtime = createCompiledRuntime(
    ir,
    weekly
      ? {
          assignments: [
            { member: "b", week: "w1", standard: 70, inPeriod: true },
            { member: "a", week: "w1", standard: 80, inPeriod: false, override: 50 },
          ],
        }
      : {},
  );
  const previews: string[] = [];
  const applies: string[] = [];
  function readCsv(value: number | "failure" | "cancel") {
    const request = runtime.input("importCsv", "read", { csv: "sample" });
    if (!request || !request.id) return "読込要求なし";
    const { id } = request;
    if (value === "cancel") {
      if (runtime.cancel("importCsv", id, "cancelRead") === false) return "取消を拒否";
      const late = runtime.reply("importCsv", id, "success", { candidate: "late", count: 2 });
      return late === false ? "取消後の遅延応答を拒否" : "遅延応答を受理";
    }
    const reply =
      value === "failure"
        ? runtime.reply("importCsv", id, "failure", { error: "invalid" })
        : runtime.reply("importCsv", id, "success", { candidate: "sample", count: value });
    return reply === false ? "応答を拒否" : value === "failure" ? "読込失敗" : "読込完了";
  }
  function send(id: string, value?: number | boolean | "", key?: Key) {
    const out = runtime.send(id, { key, value });
    if (out === false) return "操作を拒否";
    if (out === true) return "入力を受理";
    if (!out) return "要求なし";
    if (Array.isArray(out)) throw new Error("Ordinary screen requests are not supported by this fixture");
    if ("args" in out) return out.name + " " + JSON.stringify(out.args);
    applies.push(out.id);
    return "反映を要求";
  }
  function request() {
    previews.push(runtime.requestPreview("assignments"));
    return "試算を要求";
  }
  function reply(kind: "試算" | "反映", ok: boolean) {
    const id = (kind === "試算" ? previews : applies).shift();
    if (!id) return "応答対象なし";
    const accepted = kind === "試算" ? runtime.resolvePreview(id, ok) : runtime.finishApply(id, ok);
    return accepted ? kind + (ok ? "成功" : "失敗") : kind + "の古い応答を拒否";
  }
  function period(inside: boolean) {
    runtime.setField("assignments", keys[0], "inPeriod", inside);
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
  return { runtime, observe, send, readCsv, period, request, reply, previews, applies };
}

export function Integrated({
  name,
  ir,
  example,
}: {
  name: "csv" | "weekly";
  ir: CompositionIr;
  example: Revision<CompositionIr>;
}) {
  const { session: live, perform, last, history } = useScenario(ir, example, session);
  const { runtime } = live;
  const facts = live.observe();
  const inside = name === "weekly" && runtime.get("assignments", keys[0], "inPeriod") === true;
  function render(view: View) {
    const { id, label, binding, line } = view;
    if (!runtime.visible(id)) return null;
    const enabled = runtime.available(id);
    const link = <SourceButton name={name} example={example} line={line} label={label + "の定義"} />;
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
                <SourceButton name={name} example={example} line={line} />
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
                  現在は {facts.状態}、候補は{facts.受信した候補数}です。反映できません。
                </strong>
                <SourceButton name={name} example={example} line={line} />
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
        <div className="actions">
          <button onClick={() => perform("0件を受信", (s) => s.readCsv(0))}>0件を受信</button>
          <button onClick={() => perform("2件を受信", (s) => s.readCsv(2))}>2件を受信</button>
          <button onClick={() => perform("読込失敗", (s) => s.readCsv("failure"))}>読込失敗</button>
          <button onClick={() => perform("取消後に成功応答", (s) => s.readCsv("cancel"))}>
            取消後に成功応答
          </button>
        </div>
      )}
      {name === "weekly" && runtime.visible("weeklyRate") && (
        <div className="actions">
          <button onClick={() => perform(inside ? "期間外にする" : "期間内に戻す", (s) => s.period(!inside))}>
            {inside ? "期間外にする" : "期間内に戻す"}
          </button>
        </div>
      )}
      {ir.views.map(render)}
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
