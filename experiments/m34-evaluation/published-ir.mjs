import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createCompiledRuntime } from "../../packages/core/src/compiled-runtime.ts";
import { verifyIr } from "../../packages/core/src/verify-ir.ts";

// Independent inventory. Never take a local filename or command from the downloaded index.
const inventory = {
  "yabane-exchange": ["yabane/screens/exchange", "Exchange", "csv", "import"],
  "yabane-weekly": ["yabane/screens/weekly", "Weekly", "weekly", "allocation"],
  "yabane-matrix": ["yabane/screens/matrix", "Matrix", "matrix"],
  "role-list": ["pages/permissions/role-list", "RoleList", "role"],
  "role-detail": ["pages/permissions/role-detail", "RoleDetail", "role"],
  "audit-log": ["pages/audit/log", "AuditLog", "audit"],
  "notification-list": ["pages/notifications/list", "NotificationList", "notification"],
  "notification-detail": ["pages/notifications/detail", "NotificationDetail", "notification"],
  "notification-edit": ["pages/notifications/edit", "NotificationEdit", "notification"],
  "user-list": ["pages/users/list", "UserList", "user"],
  "user-edit": ["pages/users/edit", "UserEdit", "user"],
};
const dir = process.argv[2];
const compiler = process.env.SCREEN_CHECK ?? "crates/screen-model/target/debug/screen-check";
function compile(file, path, contractsDir) {
  const args = [file, "--ir"];
  if (path.startsWith("pages/")) args.push("--contracts", join(contractsDir, "contracts.tsv"));
  return JSON.parse(execFileSync(compiler, args, { encoding: "utf8" }));
}
const read = (file) => JSON.parse(readFileSync(join(dir, "specs", file), "utf8"));
const first = read("dsl/first.json");
const ids = Object.keys(inventory);
assert.deepEqual(first.items.map((x) => x.id).sort(), ids.toSorted());
assert.deepEqual(Object.keys(first.screens), ["yabane-exchange"]);
assert.deepEqual(
  read("manifest.json").sort(),
  Object.values(inventory)
    .filter(([path]) => path.startsWith("pages/"))
    .map(([path]) => path + ".view.json")
    .sort(),
);
function fields(views, prefix = "") {
  return views.flatMap((v) => [prefix + v.id, ...fields(v.children ?? [], prefix + v.id + ".")]);
}
const screens = {};
for (const item of first.items) {
  const { id } = item;
  const [path, name, kind, group] = inventory[id];
  const file = "examples/" + path + ".screen";
  const source = readFileSync(file, "utf8");
  const published = first.screens[id] ?? read("dsl/" + id + ".json");
  assert.equal(published.id, id);
  assert.equal(published.path, file);
  assert.equal(published.source, source, id);
  assert.equal(published.revision, createHash("sha256").update(source).digest("hex").slice(0, 16));
  const ir = compile(file, path, dirname(file));
  assert.deepEqual(published.ir, ir, id + " compiled IR");
  assert.equal(ir.name, name);
  assert.equal(published.kind, kind);
  assert.equal(item.kind, kind);
  assert.equal(item.title, ir.title);
  assert.equal(published.title, ir.title);
  assert.deepEqual(item.fields.toSorted(), [...(group ? [group] : []), ...fields(ir.views)].sort(), id);
  screens[id] = published.ir;
  console.log(id, published.revision, item.fields.length);
}

let checked = 0,
  evaluated = 0;
const plans = new Map();
function targetFor(id, ir) {
  // verifyIr accepts the nested flow or array, not the enclosing composition.
  return id === "yabane-weekly" ? ir.arrays[0] : id === "yabane-exchange" ? ir.flows[0][1] : ir;
}
function verify(id, initial, steps, predicate) {
  const plan = { initial, steps, check: (t) => (t.length === steps.length ? predicate(t) : undefined) };
  if (!plans.has(id)) plans.set(id, []);
  plans.get(id).push(plan);
  const result = verifyIr(targetFor(id, screens[id]), plan);
  assert.equal(result.status, "verified", id + " " + JSON.stringify(result));
  assert.equal(
    result.checked,
    steps.reduce((n, s) => n * s.length, 1),
  );
  checked += result.checked;
  evaluated += result.evaluated;
}
const send = (name) => ({ send: name });
const only = (step, api) => step.accepted && step.requests.length === 1 && step.requests[0] === api;
const denied = (step) => !step.accepted && step.requests.length === 0;
function idRow(rows, id) {
  if (rows === "roleRows") return { id, name: id, description: "", userCount: 1, permissionCount: 0 };
  if (rows === "notificationRows")
    return { id, title: id, status: "published", channel: "web", publishAt: "" };
  return { id, name: id, email: "a@example.com", role: "editor", status: "active" };
}
const loaded = [send("loadedButton")];
for (const [id, rows] of [
  ["role-list", "roleRows"],
  ["notification-list", "notificationRows"],
  ["user-list", "userRows"],
]) {
  for (const keys of [
    ["A", "B"],
    ["B", "A"],
  ]) {
    verify(
      id,
      { [rows]: keys.map((id) => idRow(rows, id)) },
      [loaded, ["A", "B", "missing"].map((key) => ({ send: "row.open", input: { key: [key] } }))],
      ([start, open]) => {
        const key = open.step.input.key[0];
        return (
          start.accepted &&
          (key === "missing"
            ? denied(open) && open.data.selectedId === ""
            : open.accepted && open.data.selectedId === key)
        );
      },
    );
  }
}
for (const id of ["role-detail", "notification-detail"]) {
  const role = id === "role-detail";
  for (const key of ["A", "B"]) {
    const initial = role ? { roleId: key, permissionRows: [] } : { notificationId: key };
    const replies = ["A", "B"].map((id) => ({
      request: 0,
      reply: {
        kind: "success",
        result: role
          ? { data: idRow("roleRows", id), permissions: [] }
          : { data: { ...idRow("notificationRows", id), body: "body" } },
      },
    }));
    verify(
      id,
      initial,
      [[send("fetchButton")], replies, loaded, [send(role ? "showUsersButton" : "archiveButton")]],
      ([fetch, reply, show, act]) => {
        const same = reply.step.reply.result.data.id === key;
        return (
          only(fetch, role ? "Permissions.getRoleById" : "Notifications.getNotificationById") &&
          reply.accepted &&
          show.accepted === same &&
          (same ? (role ? act.accepted : only(act, "Notifications.archiveNotificationById")) : denied(act))
        );
      },
    );
  }
}
verify(
  "audit-log",
  { auditRows: [], auditPage: 2 },
  [
    loaded,
    [send("searchButton")],
    [send("searchButton"), send("sortButton")],
    [{ request: 1, reply: { kind: "failure" } }],
    [send("searchButton")],
  ],
  ([start, search, repeat, fail, retry]) =>
    start.accepted &&
    only(search, "Audit.listAuditLogs") &&
    denied(repeat) &&
    fail.accepted &&
    fail.data.auditPage === 2 &&
    only(retry, "Audit.listAuditLogs"),
);
for (const creating of [true, false]) {
  for (const notificationId of ["", "N1"]) {
    verify(
      "notification-edit",
      { creating, notificationId, subject: "a", content: "b", destination: "web" },
      [["createSaveButton", "saveButton"].map(send)],
      ([save]) => {
        const correct =
          creating === (notificationId === "") && creating === (save.step.send === "createSaveButton");
        return correct
          ? only(save, creating ? "Notifications.createNotification" : "Notifications.updateNotificationById")
          : denied(save);
      },
    );
  }
}
for (const canEdit of [false, true])
  for (const loadedId of ["A", "B"])
    for (const assignedRole of ["editor", "viewer", "other"]) {
      verify(
        "user-edit",
        {
          userId: "A",
          loadedId,
          assignedRole,
          canEdit,
          canSubmit: true,
          fullName: "T",
          address: "a@example.com",
        },
        [[send("editButton")], [send("submitButton")], [send("submitButton")]],
        ([edit, save, repeat]) => {
          const ok = canEdit && loadedId === "A" && assignedRole === "editor";
          return (
            (ok ? edit.accepted && only(save, "Users.updateUserById") : denied(edit) && denied(save)) &&
            denied(repeat)
          );
        },
      );
    }
verify(
  "yabane-matrix",
  {},
  [[send("openButton")], ["a14", "a21", "b14", "b21"].map((send) => ({ send, input: { value: 0 } }))],
  ([start, edit]) => {
    const cell = edit.step.send;
    return (
      start.accepted &&
      (cell === "b14"
        ? denied(edit)
        : edit.accepted &&
          edit.data.memberId === cell[0] &&
          edit.data.weekStart === "2026-12-" + cell.slice(1))
    );
  },
);
for (const inPeriod of [true, false]) {
  verify(
    "yabane-weekly",
    [{ member: "A", week: "W", standard: 80, inPeriod }],
    [[0, 50, 100, ""].map((value) => ({ edit: ["A", "W"], value }))],
    ([edit]) => edit.accepted === inPeriod && edit.data.editable === inPeriod,
  );
}
const readCsv = (csv) => ({ input: "read", payload: { csv } });
const success = (request, count) => ({
  request,
  outcome: "success",
  payload: { candidate: request ? "B" : "A", count },
});
verify(
  "yabane-exchange",
  undefined,
  [
    [readCsv("A")],
    [{ input: "refresh", payload: { csv: "B" } }],
    [success(1, 0), success(1, 2)],
    [success(0, 0), success(0, 2)],
    [{ input: "apply", payload: { replace: false } }],
  ],
  ([a, b, latest, late, apply]) =>
    only(a, "parseCsv") &&
    only(b, "parseCsv") &&
    latest.accepted &&
    denied(late) &&
    late.data.candidate === "B" &&
    late.data.count === latest.step.payload.count &&
    (late.data.count ? only(apply, "updatePlan") : denied(apply)),
);
// A transport outcome of "unknown" is a business state, not a verifier timeout.
const writes = [
  {
    id: "user-edit",
    initial: {
      userId: "A",
      loadedId: "A",
      assignedRole: "editor",
      canEdit: true,
      canSubmit: true,
      canRetry: true,
      fullName: "T",
      address: "a@example.com",
    },
    steps: [send("editButton"), send("submitButton")],
    api: "Users.updateUserById",
    again: ["submitButton", "retryButton"],
    success: "viewing",
  },
  {
    id: "notification-edit",
    initial: { notificationId: "A", creating: false, subject: "T", content: "b", destination: "web" },
    steps: [send("saveButton")],
    api: "Notifications.updateNotificationById",
    again: ["saveButton", "createSaveButton"],
    success: "saved",
  },
  {
    id: "notification-edit",
    initial: { notificationId: "", creating: true, subject: "T", content: "b", destination: "web" },
    steps: [send("createSaveButton")],
    api: "Notifications.createNotification",
    again: ["saveButton", "createSaveButton"],
    success: "saved",
  },
  {
    id: "notification-detail",
    initial: { notificationId: "A" },
    steps: [
      send("fetchButton"),
      {
        request: 0,
        reply: { kind: "success", result: { data: { ...idRow("notificationRows", "A"), body: "b" } } },
      },
      send("loadedButton"),
      send("archiveButton"),
    ],
    api: "Notifications.archiveNotificationById",
    again: ["archiveButton", "editButton"],
    success: "archived",
  },
];
for (const { id, initial, steps, api, again } of writes) {
  verify(
    id,
    initial,
    [...steps.map((s) => [s]), [{ request: steps.length - 1, reply: { kind: "unknown" } }], again.map(send)],
    (t) =>
      t.slice(0, -2).every((s) => s.accepted) &&
      only(t.at(-3), api) &&
      t.at(-2).accepted &&
      t.at(-2).state === "uncertain" &&
      denied(t.at(-1)) &&
      t.at(-1).state === "uncertain",
  );
}

// Proposed postcondition, reported separately from the established acceptance cases.
if (process.argv.includes("--response-ids")) {
  for (const { id, initial, steps, api, success } of writes) {
    if (initial.creating) continue;
    // verifyIr records operation names. Validate the actual target argument separately.
    const runtime = createCompiledRuntime(screens[id], initial);
    const calls = [];
    for (const step of steps) {
      const output =
        "send" in step ? runtime.send(step.send) : runtime.reply(calls[step.request][0].id, step.reply);
      assert.notEqual(output, false);
      calls.push(output);
    }
    assert.equal(calls.at(-1).length, 1);
    assert.equal(calls.at(-1)[0].api, api);
    assert.equal(calls.at(-1)[0].args[0], "A");
    for (const responseId of ["A", "B"]) {
      const data =
        id === "user-edit"
          ? { ...idRow("userRows", "A"), id: responseId }
          : {
              ...idRow("notificationRows", "A"),
              id: responseId,
              body: "b",
              status: id === "notification-detail" ? "archived" : "published",
            };
      const result = verifyIr(screens[id], {
        initial,
        steps: [
          ...steps.map((s) => [s]),
          [{ request: steps.length - 1, reply: { kind: "success", result: { data } } }],
        ],
        check: (t) => {
          if (t.length !== steps.length + 1) return undefined;
          assert.ok(t.slice(0, -1).every((s) => s.accepted) && only(t.at(-2), api));
          return (t.at(-1).accepted && t.at(-1).state === success) === (responseId === "A");
        },
      });
      assert.notEqual(result.status, "inconclusive");
      if (responseId === "A") assert.equal(result.status, "verified");
      if (result.status === "counterexample") process.exitCode = 1;
      console.log(
        "response ID probe",
        api,
        "requested A, received",
        responseId,
        result.status,
        result.trace?.at(-1)?.state ?? "",
      );
    }
  }
}

function weeklyDisplay(ir) {
  const rt = createCompiledRuntime(ir, {
    assignments: [{ member: "A", week: "W", standard: 80, inPeriod: true }],
  });
  return [rt.read("weeklyRate", ["A", "W"]), rt.get("assignments", ["A", "W"], "effective")];
}
assert.deepEqual(weeklyDisplay(screens["yabane-weekly"]), [undefined, 80]);
assert.equal(plans.size, ids.length);
console.log({ checked, evaluated });

// Change the source and recompile. A compiler error or a changed revision is not a detected violation.
const changes = {
  "role-list": ["selectedId = chosen", 'selectedId = "A"'],
  "user-list": ["selectedId = chosen", 'selectedId = "A"'],
  "notification-list": ["selectedId = chosen", 'selectedId = "A"'],
  "role-detail": [" && receivedId == roleId", ""],
  "notification-detail": [" && notice.id == notificationId", ""],
  "user-edit": ["matches && canEdit && knownRole", "matches && knownRole"],
  "notification-edit": ['!creating && notificationId != ""', "!creating"],
  "audit-log": ["failure -> loaded", "failure -> loading"],
  "yabane-matrix": ['"2026-12-14", b14InPeriod', '"2026-12-14", true'],
  "yabane-weekly": ["then override else 0", "then (override ?? standard) else 0"],
  "yabane-exchange": ["require hasTasks", ""],
};
if (process.argv.includes("--mutations")) {
  const folder = mkdtempSync(join(tmpdir(), "screen-review-"));
  try {
    for (const id of ids) {
      const [path] = inventory[id];
      const original = "examples/" + path + ".screen";
      const source = readFileSync(original, "utf8");
      const [before, after] = changes[id];
      assert.equal(source.split(before).length, 2, id);
      const file = join(folder, id + ".screen");
      writeFileSync(file, source.replace(before, after));
      const ir = compile(file, path, dirname(original));
      const results = plans.get(id).map((plan) => verifyIr(targetFor(id, ir), plan));
      assert.ok(
        results.every((r) => r.status !== "inconclusive"),
        id + " inconclusive",
      );
      if (id === "yabane-weekly") {
        assert.ok(results.every((r) => r.status === "verified"));
        assert.deepEqual(weeklyDisplay(ir), [80, 80]);
        console.log("runtime only", id, "blank became 80");
        continue;
      }
      const violation = results.find((r) => r.status === "counterexample");
      assert.ok(violation, id + " undetected");
      console.log("counterexample", id, JSON.stringify(violation.trace.map((t) => t.step)));
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
