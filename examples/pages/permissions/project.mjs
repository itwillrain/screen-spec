// Build-time projection for the existing design, component and API tabs.
// Only layout and image coordinates are authored outside the compiled screens.
import { readFileSync } from "node:fs";

export const roleIds = ["role-list", "role-detail"];

export function roleDocument(id, ir) {
  const list = id === "role-list";
  if (!roleIds.includes(id) || ir.name !== (list ? "RoleList" : "RoleDetail"))
    throw Error("Wrong Role source: " + id);
  const { description, design, layout } = JSON.parse(
    readFileSync(new URL(id + ".design.json", import.meta.url), "utf8"),
  );
  const actions = new Map(ir.actions.map((a) => [a.name, a]));
  const views = new Map(ir.views.map((v) => [v.id, v]));
  const table = list ? "roleTable" : "permissionTable";
  const repeat = ir.views.find((v) => v.kind === "repeat");
  const [rows] = repeat.bind;
  const api = list ? "listRoles" : "getRole";
  const request = ir.actions.find((a) => a.call);
  const { call } = request;
  const operationId = call.api.split(".")[1];
  const fields = {},
    events = {},
    mapping = {};
  function event(name, trigger, target) {
    const {
      from: [from],
      start,
    } = actions.get(name);
    const invokes = start.effects.some(([kind, effect]) => kind === "run" && effect.name === request.name);
    events[name] = {
      trigger,
      from,
      to: invokes ? call.pending : (start.to ?? from),
      ...(target && { target }),
      ...(invokes && { action: { apiCall: api } }),
    };
  }
  event(views.get("loadedButton").click.name, "dataLoaded");
  if (list) event(views.get("emptyButton").click.name, "dataEmpty");
  const tableEvents = { sortChange: views.get("sortButton").click.name };
  if (list) tableEvents.rowSelect = repeat.children.find((v) => v.id === "open").click.name;
  for (const [trigger, name] of Object.entries(tableEvents))
    event(name, { component: table, event: trigger });
  const targets = new Map([[rows, "data." + rows]]);
  for (const key of layout.sections.flatMap((s) => s.fields ?? [])) {
    const { kind: type, label, click, value } = views.get(key);
    if (type === "button") {
      fields[key] = {
        type,
        label: key === "showUsersButton" ? "利用者表示ボタン" : label + "ボタン",
        text: label,
        eventId: click.name,
      };
      if (key === "searchButton") fields[key].label = "検索ボタン";
      event(click.name, "click", key);
    } else {
      fields[key] = { type, label };
      if (type === "label") targets.set(value[1][0], "fields." + key);
    }
  }
  if (list) {
    const [op, ref, limit] = request.guard;
    if (op !== "<=" || ref[1].join(".") !== "query.length" || !Number.isInteger(limit))
      throw Error("Unsupported search constraint");
    fields.keyword.placeholder = "Role名を検索";
    fields.keyword.validations = [
      { rule: "maxLength", value: limit, message: "Role名は" + limit + "文字以内で入力してください" },
    ];
  } else {
    const [op, ref, count] = ir.rules.find((r) => r.name === "hasUsers").expr;
    if (op !== ">" || !targets.has(ref[1][0]) || !Number.isInteger(count))
      throw Error("Unsupported user count");
    const condition = targets.get(ref[1][0]) + " > " + count;
    Object.assign(fields.showUsersButton, { visibleWhen: condition, enabledWhen: condition });
  }
  for (const [kind, path, value] of call.success.effects) {
    if (kind === "set" && targets.has(path[0])) mapping[targets.get(path[0])] = value[1].slice(1).join(".");
  }
  const titles = { loading: "読み込み中", loaded: "表示中", viewing: "表示中", empty: "該当なし" };
  const states = Object.fromEntries(
    ir.states.map((s) => [s, { name: titles[s], ...(s === ir.initial && { initial: true }) }]),
  );
  const transitions = list
    ? { toRoleDetail: { to: "role-detail", trigger: tableEvents.rowSelect } }
    : {
        toFilteredUsers: { to: "user-list", trigger: fields.showUsersButton.eventId },
        toRoleList: { to: "role-list", trigger: fields.backButton.eventId },
      };
  const columns = repeat.children
    .filter((v) => v.kind === "label")
    .map((v) => ({ key: v.value[1][1], label: v.label }));
  const screen = {
    id,
    name: ir.title,
    group: "権限管理",
    description,
    design,
    layout,
    route: list ? "/roles" : "/roles/{roleId}",
    ...(!list && {
      params: { path: { roleId: { type: "string", required: true, description: "Role ID" } } },
    }),
    fields,
    events,
    states,
    transitions,
    data: {
      [rows]: {
        description: list ? "一覧表示するRole" : "Roleに紐づくPermission",
        schema: { type: "array", items: { type: "object" } },
      },
    },
    ui: {
      [table]: {
        component: { $ref: "../../components/ui.yaml#/components/ui/DataTable" },
        bindings: {
          "rows.value": { source: "data." + rows },
          "rows.rowKey": { value: repeat.keys[0][1] },
          "rows.loading": { source: "api." + api + ".loading" },
          "header.value": { value: columns },
        },
        events: tableEvents,
      },
    },
    apiBindings: {
      [api]: {
        openapi: { operationId, specRef: "../../openapi/permissions.yaml" },
        request: list
          ? { query: { keyword: "{fields.keyword}" } }
          : { path: { roleId: "{screen.route.roleId}" } },
        response: { mapping },
      },
    },
  };
  return { specVersion: "0.1", screen };
}
