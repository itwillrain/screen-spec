import { useContext, useMemo } from "react";
import { createCompiledRuntime, type ScreenIr } from "@screen-spec/core/runtime";
import { notificationRequest } from "../../../examples/pages/notifications/request.mjs";

import { ReviewContext } from "./dsl-directory";

// Exercise the same request boundary as the form. Never commit a response or read a user's draft.
function probe(ir: ScreenIr, field: string) {
  const view = ir.views.find((v) => v.id === field);
  if (view?.bind?.[0] !== "date") return;
  const buttons = ir.views.filter(
    (v) =>
      v.click &&
      ir.actions.some((a) => a.name === v.click?.name && a.call?.api === "Notifications.createNotification"),
  );
  const create = buttons[0];
  if (!create || buttons.length !== 1) return;
  const save = ir.views.find(
    (v) =>
      v.click &&
      ir.actions.some(
        (a) => a.name === v.click?.name && a.call?.api === "Notifications.updateNotificationById",
      ),
  );
  const now = Date.UTC(2030, 0, 1);
  function run(timing: string, date: string) {
    const rt = createCompiledRuntime(ir, {
      creating: true,
      subject: "確認",
      content: "本文",
      destination: "web",
      timing,
      date,
    });
    const visible = rt.read(field) !== undefined;
    if (rt.read(create.id) === undefined) return;
    const output = rt.send(create.id);
    if (output === false) return { visible, status: "DSLで拒否" };
    if (output.length !== 1) return;
    try {
      const wire = notificationRequest(output[0], now);
      if (wire.method !== "POST" || wire.body.deliveryTiming !== timing) return;
      return { visible, status: "送信可" };
    } catch (error) {
      return { visible, status: "送信前に拒否", reason: error instanceof Error ? error.message : undefined };
    }
  }
  const cases = [
    ["即時", run("now", "")],
    ["予約・空欄", run("scheduled", "")],
    ["予約・過去", run("scheduled", "2030-01-01T08:59:00+09:00")],
    ["予約・未来", run("scheduled", "2030-01-01T09:01:00+09:00")],
  ] as const;
  const required =
    cases[1][1]?.visible && cases[1][1].status !== "送信可" && cases[3][1]?.status === "送信可";
  return { cases, required, create, save };
}

export default function InputEvidence({
  id,
  field,
  optional,
}: {
  id: string;
  field: string;
  optional: boolean;
}) {
  const screen = useContext(ReviewContext);
  const evidence = useMemo(() => {
    if (screen?.id !== id || screen.kind !== "notification") return;
    try {
      return probe(screen.ir, field);
    } catch {
      return;
    }
  }, [screen, field, id]);
  if (!evidence) return <p>操作時の入力条件は未確認です。</p>;
  const { cases, required, create, save } = evidence;
  return (
    <section aria-label="操作時の入力条件" style={{ overflowWrap: "anywhere" }}>
      <h3>操作時の入力条件</h3>
      <p>
        <strong>{required ? "予約時は必須" : "予約時の必須条件は未確認"}</strong>
        {required && optional ? "。静的定義の「任意」と異なります。" : null}
      </p>
      <p>
        {create.label}（{create.id} → {create.click?.name}
        ）の模擬検証。日本時間・分単位、基準時刻は2030年1月1日 09:00。実際には送信しません。
      </p>
      <dl>
        {cases.map(([name, result]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>
              {result ? (
                <>
                  {result.visible ? "表示" : "非表示"} · {result.status}
                  {result.reason && <div>{result.reason}</div>}
                </>
              ) : (
                "未確認"
              )}
            </dd>
          </div>
        ))}
      </dl>
      {save && (
        <p>
          編集時の操作は{save.label}（{save.id} → {save.click?.name}）です。
        </p>
      )}
    </section>
  );
}
