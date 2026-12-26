import assert from "node:assert/strict";
import { test } from "node:test";
import { compareContracts, routeGaps } from "./contracts.mjs";

import { load } from "./load.mjs";

test("admin migration reports changes at the original external contract path", () => {
  const { screens } = load();
  const byId = Object.fromEntries(screens.map((s) => [s.id, s]));
  assert.deepEqual(Object.keys(byId).sort(), [
    "audit-log",
    "notification-detail",
    "notification-edit",
    "notification-list",
    "role-detail",
    "role-list",
    "user-edit",
    "user-list",
  ]);
  assert.deepEqual(compareContracts(screens, [...screens].reverse()), []);
  const next = structuredClone(byId);
  next["audit-log"].design.images[0].mappings[0].regions[0].width = 0.5;
  delete next["user-edit"].accessControl;
  next["role-detail"].params.path.roleId.required = false;
  next["notification-list"].transitions.toNotificationDetail.to = "user-list";
  delete next["role-list"].ui.roleTable.bindings["rows.rowKey"];
  next["user-list"].apiBindings.listUsers.request.query.keyword = "{fields.role}";
  delete next["notification-edit"].apiBindings.updateNotification.request.body.title;
  delete next["notification-detail"];
  assert.deepEqual(compareContracts(screens, Object.values(next)), [
    "audit-log#/design/images/0/mappings/0/regions/0/width",
    "notification-detail#",
    "notification-edit#/apiBindings/updateNotification/request/body/title",
    "notification-list#/transitions/toNotificationDetail/to",
    "role-detail#/params/path/roleId/required",
    "role-list#/ui/roleTable/bindings/rows.rowKey",
    "user-edit#/accessControl",
    "user-list#/apiBindings/listUsers/request/query/keyword",
  ]);
});

test("optional route values cannot always supply mandatory OpenAPI path arguments", () => {
  const { screens, apis } = load();
  const gap = "notification-edit#/apiBindings/updateNotification/request/path/notificationId";
  assert.deepEqual(routeGaps(screens, apis), [gap]);
  const detail = screens.find((s) => s.id === "role-detail");
  detail.params.path.roleId.required = false;
  assert.deepEqual(routeGaps(screens, apis), [gap, "role-detail#/apiBindings/getRole/request/path/roleId"]);
  delete detail.apiBindings.getRole.request.path.roleId;
  assert.deepEqual(routeGaps(screens, apis), [gap, "role-detail#/apiBindings/getRole/request/path/roleId"]);
});
