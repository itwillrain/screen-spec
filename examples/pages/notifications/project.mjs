import { readFileSync } from "node:fs";
import { parseYaml } from "@screen-spec/core";
const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
const specRef = "../../openapi/notifications.yaml";
const api = parseYaml(read(specRef));
const titles = {
  loading: "読み込み中",
  loaded: "表示中",
  empty: "該当なし",
  viewing: "表示中",
  archiving: "アーカイブ中",
  archived: "アーカイブ済み",
  error: "エラー",
  uncertain: "結果確認待ち",
  editing: "編集中",
  previewing: "プレビュー中",
  submitting: "保存中",
  saved: "保存済み",
};
const options = (values, labels) => values.map((value) => ({ value, label: labels[value] }));
const component = (name, bindings, events) => ({
  component: { $ref: "../../components/ui.yaml#/components/ui/" + name },
  bindings,
  events,
});
const maximum = (label, value) => ({
  rule: "maxLength",
  value,
  message: label + "は" + value + "文字以内で入力してください",
});
const path = { notificationId: "{screen.route.notificationId}" };
const mapping = (ids) => Object.fromEntries(ids.map((id) => ["fields." + id, "data." + id]));
const scheduled = 'fields.deliveryTiming == "scheduled"';

function outcome(step, kind) {
  const text = step.effects.find(([op]) => op === "show")[1];
  return { to: step.to, expects: { state: step.to, message: { kind, text } } };
}
// The reference format groups indeterminate transport outcomes under error cases.
function failed(call) {
  return {
    ...outcome(call.failure, "error"),
    cases: [{ when: { code: "RESULT_UNKNOWN" }, ...outcome(call.unknown, "error") }],
  };
}

export function notificationDocument(name, ir) {
  if (ir.name !== "Notification" + name[0].toUpperCase() + name.slice(1))
    throw Error("Wrong notification source");
  const views = new Map(ir.views.map((v) => [v.id, v]));
  const actions = new Map(ir.actions.map((a) => [a.name, a]));
  const fields = {},
    events = {},
    apiBindings = {},
    transitions = {};
  const screen = {
    id: "notification-" + name,
    name: ir.title,
    group: "お知らせ管理",
    route: "/notifications",
    ...JSON.parse(read(name + ".design.json")),
    fields,
    events,
    apiBindings,
    transitions,
    states: Object.fromEntries(
      ir.states.map((s) => [s, { name: titles[s], ...(s === ir.initial && { initial: true }) }]),
    ),
  };
  function bind(action, method, route, request, response) {
    const call = actions.get(action).call;
    const { operationId } = api.paths[route][method];
    if (call.api !== "Notifications." + operationId) throw Error("Wrong operation for " + action);
    const key = operationId.replace(/ById$/, "");
    apiBindings[key] = { openapi: { operationId, specRef }, request, response: { mapping: response } };
    return key;
  }
  function field(id, type, props = {}) {
    fields[id] = { label: views.get(id).label, type, ...props };
  }
  function event(view, trigger, target) {
    const id = view.click.name;
    const {
      from: [from],
      start,
      call,
    } = actions.get(id);
    const request = call ?? actions.get(start.effects.find(([kind]) => kind === "run")?.[1].name)?.call;
    events[id] = {
      trigger,
      ...(target && { target }),
      from,
      to: request?.pending ?? start.to ?? from,
      ...(request && { action: { apiCall: request.api.split(".")[1].replace(/ById$/, "") } }),
    };
    return id;
  }
  function button(id, label, props = {}) {
    field(id, "button", {
      label: label + "ボタン",
      text: views.get(id).label,
      eventId: event(views.get(id), "click", id),
      ...props,
    });
    return fields[id].eventId;
  }
  function go(to, trigger, key = "toNotification" + to[0].toUpperCase() + to.slice(1)) {
    transitions[key] = { to: "notification-" + to, trigger };
  }
  event(
    views.get(name === "edit" ? "closeButton" : "loadedButton"),
    name === "edit" ? "close" : "dataLoaded",
  );
  if (name === "list") {
    event(views.get("emptyButton"), "dataEmpty");
    field("keyword", "text", {
      placeholder: "タイトルまたは本文を検索",
      validations: [maximum("検索キーワード", 100)],
    });
    const status = api.paths[screen.route].get.parameters.find((p) => p.name === "status");
    field("status", "select", {
      options: options(status.schema.enum, {
        draft: "下書き",
        scheduled: "公開予約",
        published: "公開中",
        archived: "アーカイブ",
      }),
    });
    button("searchButton", "検索");
    go("edit", button("createButton", "新規作成"));
    const row = views.get("row"),
      rows = row.bind[0];
    const table = (v, key) => event(v, { component: "notificationTable", event: key });
    const rowSelect = table(
      row.children.find((v) => v.id === "open"),
      "rowSelect",
    );
    go("detail", rowSelect);
    screen.data = {
      [rows]: { description: "一覧表示するお知らせ", schema: { type: "array", items: { type: "object" } } },
    };
    const summary = {};
    for (const [id, key] of [
      ["totalCount", "totalCount"],
      ["currentPage", "currentPage"],
      ["size", "pageSize"],
    ]) {
      const v = views.get(id);
      screen.data[v.value[1][0]] = { description: v.label, schema: { type: "integer" } };
      summary["summary.value." + key] = { source: "data." + v.value[1][0] };
    }
    const response = {};
    for (const [, [dest], [, [, key]]] of actions.get("fetchRows").call.success.effects)
      response["data." + dest] = key;
    const list = bind(
      "fetchRows",
      "get",
      screen.route,
      { query: { keyword: "{fields.keyword}", status: "{fields.status}", page: "{event.page}" } },
      response,
    );
    screen.ui = {
      notificationTable: component(
        "DataTable",
        {
          "rows.value": { source: "data." + rows },
          "rows.rowKey": { value: row.keys[0][1] },
          "rows.loading": { source: "api." + list + ".loading" },
          "header.value": {
            value: row.children
              .filter((v) => v.kind === "label")
              .map((v) => ({ key: v.value[1][1], label: v.label })),
          },
        },
        { rowSelect, sortChange: table(views.get("sortButton"), "sortChange") },
      ),
      notificationPagination: component("Pagination", summary, {
        pageChange: event(views.get("pageButton"), {
          component: "notificationPagination",
          event: "pageChange",
        }),
      }),
    };
  } else {
    const route = "/notifications/{notificationId}";
    screen.route = route + (name === "edit" ? "/edit" : "");
    screen.params = {
      path: {
        notificationId: {
          type: "string",
          required: true,
          description: name === "edit" ? "更新時のID。新規作成は一覧からIDなしでPOST" : "お知らせID",
        },
      },
    };
    if (name === "detail") {
      const labels = ir.views.filter((v) => v.kind === "label").map((v) => v.id);
      for (const id of labels) field(id, "label");
      bind("fetchNotice", "get", route, { path }, mapping(labels));
      go("edit", button("editButton", "編集"));
      go("list", button("backButton", "一覧へ戻る"));
      const archive = button("archiveButton", "アーカイブ", { visibleWhen: 'fields.status != "archived"' });
      bind(archive, "post", route + "/archive", { path }, mapping(["status"]));
      const call = actions.get(archive).call;
      events[archive].onSuccess = outcome(call.success, "success");
      events[archive].onError = failed(call);
    } else {
      const schema = api.components.schemas.NotificationInput.properties;
      for (const id of ["title", "body"])
        field(id, id === "title" ? "text" : "textarea", {
          required: true,
          validations: [
            { $ref: "../../components/validations.yaml#/components/validations/Required" },
            maximum(views.get(id).label, schema[id].maxLength),
          ],
        });
      for (const [id, type, labels] of [
        ["channel", "select", { web: "Web", email: "メール", push: "プッシュ通知" }],
        ["deliveryTiming", "radio", { now: "保存後すぐに公開", scheduled: "日時を指定して公開" }],
      ])
        field(id, type, {
          options: options(schema[id].enum, labels),
          validations: [{ rule: "required", message: views.get(id).label + "を選択してください" }],
        });
      fields.deliveryTiming.default = "now";
      field("publishAt", "date", {
        visibleWhen: scheduled,
        validations: [
          { rule: "minDate", value: "now", message: "公開日時は現在より後の日時を指定してください" },
        ],
      });
      button("previewButton", "プレビュー");
      go("list", button("cancelButton", "キャンセル"));
      const save = button("saveButton", "保存", {
        enabledWhen:
          'fields.title != "" && fields.body != "" && fields.channel != "" && fields.deliveryTiming == "now" || fields.title != "" && fields.body != "" && fields.channel != "" && fields.deliveryTiming == "scheduled" && fields.publishAt != ""',
      });
      const create = event(views.get("createSaveButton"), "submit");
      for (const id of [save, create]) {
        const body = Object.fromEntries(Object.keys(schema).map((k) => [k, "{fields." + k + "}"]));
        const apiCall =
          id === save
            ? bind(id, "put", route, { path, body }, mapping(["title", "channel", "publishAt"]))
            : bind(id, "post", "/notifications", { body }, mapping(["title", "channel", "publishAt"]));
        const { trigger, target, from, to } = events[id];
        const state = actions.get(id).call.success.to,
          navigate = "notification-detail";
        events[id] = {
          trigger,
          ...(target && { target }),
          from,
          branches: ["schedule", "now"].map((branch) => ({
            id: branch,
            ...(branch === "schedule" ? { when: scheduled } : { otherwise: true }),
            to,
            action: { apiCall },
            onError: failed(actions.get(id).call),
            onSuccess: {
              to: state,
              navigate,
              expects: {
                state,
                navigate,
                message: {
                  kind: "success",
                  text: branch === "schedule" ? "公開予約しました" : "公開しました",
                },
              },
            },
          })),
        };
        go("detail", id + ".onSuccess", id === save ? "toNotificationDetail" : "afterCreate");
      }
    }
  }
  return { specVersion: "0.1", screen };
}
