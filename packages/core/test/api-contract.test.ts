import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { it } from "vitest";
import { resolveDocument } from "../src/node.js";
import { parseYaml } from "../src/parse.js";
import { checkApiBinding } from "../src/openapi.js";

const example = (path: string) => fileURLToPath(new URL(`../../../examples/${path}`, import.meta.url));
const { screen } = (await resolveDocument(example("pages/users/edit.screen.yaml"))) as { screen: any };
const users = parseYaml(readFileSync(example("openapi/users.yaml"), "utf8")) as any;

it("ユーザー編集の修正前のパス引数と400応答の欠落を特定する", () => {
  const old = structuredClone(screen);
  const api = structuredClone(users);
  delete old.apiBindings.updateUser.request.path;
  delete api.paths["/users/{userId}"].put.responses["400"];
  const issues = checkApiBinding(old, "updateUser", api);
  assert.deepEqual(
    issues.map((i) => [i.code, i.at]),
    [
      ["missing-required", "/screen/apiBindings/updateUser/request/path/userId"],
      ["undeclared-status", "/screen/events/submit/onError/cases/0/when/status"],
    ],
  );
  assert.deepEqual(checkApiBinding(screen, "updateUser", users), []);
  assert.deepEqual(checkApiBinding(screen, "getUser", users), []);
});

it("内部参照をたどり送信する値の型・必須性と受信する値の型を照合する", () => {
  const api = structuredClone(users);
  api.components.schemas.UserInput.properties.name.type = "boolean";
  api.components.schemas.User.properties.email.type = "integer";
  const edit = structuredClone(screen);
  edit.fields.email.required = false;
  const update = checkApiBinding(edit, "updateUser", api);
  assert.deepEqual(
    update.map((i) => [i.code, i.at]),
    [
      ["type-mismatch", "/screen/apiBindings/updateUser/request/body/name"],
      ["optional-source", "/screen/apiBindings/updateUser/request/body/email"],
    ],
  );
  const get = checkApiBinding(edit, "getUser", api);
  assert.equal(get[0].at, "/screen/apiBindings/getUser/response/mapping/fields.email");
  assert.equal(get[0].code, "type-mismatch");
});

// Yabane の保存契約の抜粋。revision と競合処理に限定した検証用モデル。
const save = {
  fields: { revision: { type: "number", required: true } },
  apiBindings: {
    save: { openapi: { operationId: "saveWorkspace" }, request: { body: { revision: "{fields.revision}" } } },
  },
  events: {
    submit: {
      action: { apiCall: "save" },
      onError: {
        cases: [
          { when: { status: 400 }, to: "invalid" },
          { when: { status: 409 }, to: "conflict" },
        ],
      },
    },
  },
};
const schema = { type: "object", required: ["revision"], properties: { revision: { type: "integer" } } };
const errorResponse = {
  content: { "application/json": { schema: { type: "object", properties: { code: { type: "string" } } } } },
};
const workspace = {
  paths: {
    "/workspace": {
      put: {
        operationId: "saveWorkspace",
        requestBody: { content: { "application/json": { schema } } },
        responses: { "200": {}, "400": {}, "409": errorResponse },
      },
    },
  },
};

it("Yabane の保存競合が未処理ならイベントを特定し、409の処理を戻すと解消する", () => {
  const broken = structuredClone(save);
  broken.events.submit.onError.cases.pop();
  const issues = checkApiBinding(broken, "save", workspace);
  assert.deepEqual(
    issues.map((i) => [i.code, i.at, i.detail]),
    [["unhandled-status", "/screen/events/submit/onError", "409"]],
  );
  assert.deepEqual(checkApiBinding(save, "save", workspace), []);
});

it("未知の操作、解決不能な型、欠落した必須項目を見逃さない", () => {
  assert.equal(checkApiBinding(save, "save", users)[0].code, "unknown-operation");
  const api = structuredClone(workspace);
  api.paths["/workspace"].put.requestBody.content["application/json"].schema.properties.revision.type =
    "object";
  assert.equal(checkApiBinding(save, "save", api)[0].code, "unsupported");
  const missing = structuredClone(save);
  Object.assign(missing.apiBindings.save.request, { body: {} });
  assert.equal(checkApiBinding(missing, "save", workspace)[0].code, "missing-required");
});

it("特定コードだけの処理は409全体を扱わない。共通遷移とステータス範囲を考慮する", () => {
  const branch = {
    action: { apiCall: "save" },
    onError: {
      cases: [
        { when: { status: 400 }, to: "invalid" },
        { when: { status: 409, code: "STALE" }, to: "conflict" },
      ],
    },
  };
  const screen = { ...save, events: { "edit/save": { branches: [branch] } } };
  const issues = checkApiBinding(screen, "save", workspace);
  assert.deepEqual(issues, [
    {
      code: "unhandled-status",
      at: "/screen/events/edit~1save/branches/0/onError",
      apiAt: "/paths/~1workspace/put/responses/409",
      detail: "409",
    },
  ]);
  Object.assign(branch.onError, { to: "error" });
  const api = structuredClone(workspace);
  Object.assign(api.paths["/workspace"].put, { responses: { "4XX": errorResponse } });
  assert.deepEqual(checkApiBinding(screen, "save", api), []);
});

it("未宣言の送信パラメータと消えたレスポンス項目を区別する", () => {
  const edit = structuredClone(screen);
  edit.apiBindings.getUser.request.query = { removed: "{fields.name}" };
  edit.apiBindings.getUser.response.mapping["fields.email"] = "data.removed";
  assert.deepEqual(
    checkApiBinding(edit, "getUser", users).map((i) => i.at),
    [
      "/screen/apiBindings/getUser/request/query/removed",
      "/screen/apiBindings/getUser/response/mapping/fields.email",
    ],
  );
});

it("更新の送信・成功・エラーを参照先まで両側の位置で示す", () => {
  const api = structuredClone(users);
  const edit = structuredClone(screen);
  edit.apiBindings.updateUser.response = { mapping: { "fields.name": "data.name" } };
  assert.deepEqual(checkApiBinding(edit, "updateUser", api), []);
  api.components.schemas.UserInput.required.push("revision");
  api.components.schemas.UserInput.properties.revision = { type: "integer" };
  api.components.schemas.User.properties.name.type = "boolean";
  api.components.schemas.Error.properties.code.enum = ["OTHER"];
  assert.deepEqual(
    checkApiBinding(edit, "updateUser", api).map((i) => [i.code, i.at, i.apiAt]),
    [
      [
        "missing-required",
        "/screen/apiBindings/updateUser/request/body/revision",
        "/components/schemas/UserInput/required/3",
      ],
      [
        "type-mismatch",
        "/screen/apiBindings/updateUser/response/mapping/fields.name",
        "/components/schemas/User/properties/name/type",
      ],
      [
        "undeclared-code",
        "/screen/events/submit/onError/cases/0/when/code",
        "/components/schemas/Error/properties/code/enum",
      ],
    ],
  );
});

it("未対応の合成型、外部参照、2件目の成功応答も黙認しない", () => {
  const api = structuredClone(users);
  api.components.schemas.UserInput.properties.name.oneOf = [{ type: "string" }];
  api.components.schemas.Error.properties.code = { $ref: "other.yaml#/code" };
  assert.deepEqual(
    checkApiBinding(screen, "updateUser", api).map((i) => i.code),
    ["unsupported", "unsupported"],
  );
  api.paths["/users/{userId}"].get.responses["201"] = {
    content: { "application/json": { schema: { type: "object", properties: {} } } },
  };
  assert.ok(checkApiBinding(screen, "getUser", api).some((i) => i.apiAt?.includes("/responses/201/")));
});

it("パス共通引数の型変更とエラー本体の型変更を参照元まで追う", () => {
  const api = structuredClone(users);
  api.paths["/users/{userId}"].parameters[0].schema.type = "integer";
  api.components.schemas.Error.properties.code.type = "integer";
  assert.deepEqual(
    checkApiBinding(screen, "updateUser", api).map((i) => i.apiAt),
    ["/paths/~1users~1{userId}/parameters/0/schema/type", "/components/schemas/Error/properties/code/type"],
  );
});
