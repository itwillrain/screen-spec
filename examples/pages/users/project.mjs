import { readFileSync } from "node:fs";
import { parseYaml } from "@screen-spec/core";
import { accessControl } from "./access.mjs";
const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
const specRef = "../../openapi/users.yaml";
const api = parseYaml(read(specRef));
const ref = (section, name) => ({
  $ref: "../../components/" + section + ".yaml#/components/" + section + "/" + name,
});
const ui = (name, bindings, events) => ({ component: ref("ui", name), bindings, ...(events && { events }) });
const titles = {
  loading: "読み込み中",
  loaded: "表示中",
  empty: "該当なし",
  viewing: "閲覧中",
  editing: "編集中",
  submitting: "送信中",
  error: "エラー",
  uncertain: "結果確認待ち",
};
const integer = (description) => ({ description, schema: { type: "integer" } });
const message = (state, kind, text) => ({ state, message: { kind, text } });

export function userDocument(name, ir) {
  const list = name === "list";
  if (ir.name !== (list ? "UserList" : "UserEdit")) throw Error("Unexpected user source");
  const { roleDesign, ...design } = JSON.parse(read(name + ".design.json"));
  const views = new Map(ir.views.map((v) => [v.id, v]));
  const actions = new Map(ir.actions.map((a) => [a.name, a]));
  const fields = {},
    events = {},
    apiBindings = {},
    transitions = {};
  const screen = {
    id: "user-" + name,
    name: ir.title,
    group: "ユーザー管理",
    ...design,
    route: list ? "/users" : "/users/{userId}/edit",
    fields,
    states: Object.fromEntries(
      ir.states

        .map((s) => [s, { name: titles[s], ...(s === ir.initial && { initial: true }) }]),
    ),
    events,
    transitions,
    apiBindings,
  };
  function bind(key, operation, request, mapping, call) {
    const operationId = operation.operationId;
    if (call && call.api !== "Users." + operationId) throw Error("Operation mismatch: " + key);
    apiBindings[key] = {
      openapi: { operationId, specRef },
      request,
      ...(mapping && { response: { mapping } }),
    };
  }
  function event(button, trigger = "click", target) {
    const view = typeof button === "string" ? views.get(button) : button;
    const id = view.click.name;
    const {
      from: [from],
      start,
      call,
    } = actions.get(id);
    const fetch = actions.get(start.effects.find(([kind]) => kind === "run")?.[1].name)?.call;
    events[id] = {
      trigger,
      ...(target && { target }),
      from,
      to: call?.pending ?? fetch?.pending ?? start.to ?? from,
      ...(fetch && { action: { apiCall: "listUsers" } }),
    };
    return id;
  }
  function button(id, label, trigger) {
    fields[id] = { label, type: "button", text: views.get(id).label, eventId: event(id, trigger, id) };
  }
  const componentEvent = (button, component, key) => event(button, { component, event: key });
  screen.ui = {
    appHeader: ui(
      "AppHeader",
      { "currentUserName.text": { value: "山田 太郎" }, "notifications.value": { value: 3 } },
      { logout: componentEvent("logoutButton", "appHeader", "logout") },
    ),
    adminSidebar: ui(
      "AdminSidebar",
      { "navigationItems.activeItem": { value: "users" } },
      { navigate: componentEvent("navigationButton", "adminSidebar", "navigate") },
    ),
    appFooter: ui("AppFooter", {
      "copyright.text": { value: "© 2026 Example Inc." },
      "legalLinks.value": {
        value: [
          { id: "privacy", label: "プライバシー" },
          { id: "terms", label: "利用規約" },
        ],
      },
    }),
  };
  if (list) {
    fields.keyword = {
      label: views.get("keyword").label,
      type: "text",
      validations: [ref("validations", "Required")],
    };
    fields.role = { label: views.get("role").label, type: "select", options: ref("options", "RoleOptions") };
    button("searchButton", "検索ボタン", "submit");
    event("loadedButton", "dataLoaded");
    event("emptyButton", "dataEmpty");
    const rows = views.get("row");
    const columns = rows.children
      .filter((v) => v.kind === "label")
      .map((v) => ({ key: v.value[1][1], label: v.label }));
    const loading = { source: "api.listUsers.loading" };
    const source = (id) => ({ source: "data." + views.get(id).value[1][0] });
    screen.data = {
      [rows.bind[0]]: {
        description: "一覧に表示するユーザー",
        schema: { type: "array", items: { type: "object" } },
      },
      userTotal: integer("検索結果の総件数"),
      userPage: integer("現在ページ"),
      userPageSize: integer("1ページの表示件数"),
    };
    const rowSelect = componentEvent(
      rows.children.find((v) => v.id === "open"),
      "userTable",
      "rowSelect",
    );
    screen.ui.userTable = ui(
      "DataTable",
      {
        "rows.value": { source: "data." + rows.bind[0] },
        "header.value": { value: columns },
        "rows.rowKey": { value: rows.keys[0][1] },
        "rows.loading": loading,
        "emptyState.text": { value: "条件に一致するユーザーはいません" },
      },
      { rowSelect, sortChange: componentEvent("sortButton", "userTable", "sortChange") },
    );
    screen.ui.userPagination = ui(
      "Pagination",
      {
        "summary.value.currentPage": source("currentPage"),
        "summary.value.pageSize": source("size"),
        "summary.value.totalCount": source("totalCount"),
        "pageNumbers.loading": loading,
        "pageSizeSelector.options": { value: [20, 50, 100] },
      },
      {
        pageChange: componentEvent("pageButton", "userPagination", "pageChange"),
        pageSizeChange: componentEvent("sizeButton", "userPagination", "pageSizeChange"),
      },
    );
    transitions.toUserEdit = { to: "user-edit", trigger: rowSelect };
    transitions.toAuditLog = { to: "audit-log", trigger: screen.ui.adminSidebar.events.navigate };
    const fetch = actions.get("fetchUsers").call;
    const mapping = {};
    for (const [, [dest], [, [, key]]] of fetch.success.effects) mapping["data." + dest] = key;
    bind(
      "listUsers",
      api.paths["/users"].get,
      {
        query: {
          keyword: "{fields.keyword}",
          role: "{fields.role}",
          page: "{event.page}",
          pageSize: "{event.pageSize}",
        },
      },
      mapping,
      fetch,
    );
  } else {
    screen.params = {
      path: { userId: { type: "string", required: true, description: "対象ユーザーの ID" } },
      query: { tab: { type: "string", default: "profile", enum: ["profile", "security"] } },
    };
    screen.accessControl = structuredClone(accessControl);
    fields.introText = { label: "編集画面の説明", type: "label", text: views.get("introText").label };
    button("editButton", "編集開始ボタン");
    button("submitButton", "保存ボタン");
    fields.name = {
      label: views.get("name").label,
      type: "text",
      required: true,
      width: "half",
      validations: [
        ref("validations", "Required"),
        { rule: "maxLength", value: 50, message: "50文字以内で入力してください" },
      ],
    };
    fields.email = ref("fields", "EmailField");
    fields.role = {
      label: views.get("role").label,
      type: "select",
      default: "viewer",
      placeholder: "ロールを選択",
      enabledWhen: 'fields.name != ""',
      design: roleDesign,
    };
    fields.altEmail = {
      label: views.get("altEmail").label,
      type: "email",
      required: false,
      width: "half",
      validations: [ref("validations", "EmailFormat")],
      visibleWhen: 'fields.role == "admin"',
    };
    screen.data = {
      roleOptions: {
        description: "ロール選択肢",
        schema: {
          type: "array",
          items: {
            type: "object",
            required: ["id", "name"],
            properties: { id: { type: "string" }, name: { type: "string" } },
          },
        },
      },
    };
    screen.fieldBindings = {
      role: {
        options: { source: "data.roleOptions", item: { value: "id", label: "name" } },
        loading: { source: "api.getUser.loading" },
      },
    };
    const { to, ...edit } = events.edit;
    events.edit = {
      ...edit,
      branches: [
        { id: "editable", when: 'fields.role != "viewer"', to },
        {
          id: "readOnly",
          otherwise: true,
          to: edit.from,
          expects: message(edit.from, "warning", "編集権限がありません"),
        },
      ],
    };
    event("cancelButton", "click", "cancelButton");
    event("retryButton");
    const call = actions.get("submit").call;
    function outcome(step, kind) {
      const text = step.effects.find(([op]) => op === "show")[1];
      return { to: step.to, expects: message(step.to, kind, text) };
    }
    const success = outcome(call.success, "success");
    success.navigate = success.expects.navigate = "user-list";
    events.submit = {
      ...events.submit,
      expects: { state: call.pending },
      action: { apiCall: "updateUser" },
      onSuccess: success,
      onError: {
        ...outcome(call.failure, "error"),
        cases: [
          ...call.errors.map(([code, step]) => ({
            when: { status: 400, code },
            ...outcome(step, "error"),
          })),
          { when: { code: "RESULT_UNKNOWN" }, ...outcome(call.unknown, "error") },
        ],
      },
    };
    transitions.toUserList = { to: success.navigate, trigger: "submit.onSuccess" };
    const path = { userId: "{screen.route.userId}" };
    const operations = api.paths["/users/{userId}"];
    bind(
      "getUser",
      operations.get,
      { path },
      {
        "fields.name": "data.name",
        "fields.email": "data.email",
        "fields.role": "data.role",
        "data.roleOptions": "roleOptions",
      },
    );
    const body = Object.fromEntries(
      api.components.schemas.UserInput.required.map((k) => [k, "{fields." + k + "}"]),
    );
    bind("updateUser", operations.put, { path, body }, null, call);
  }
  return { specVersion: "0.1", screen };
}
