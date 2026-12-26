import { assignment, selectedUser, destination as receive } from "./navigation.mjs";
import assert from "node:assert/strict";
import { createCompiledRuntime } from "@screen-spec/core/runtime";
import { editSession } from "../../examples/pages/users/access.mjs";
import { checkUpdate } from "./handoff.mjs";

// Independent expectations from #233. No role is inferred from the selected row.
const policy = {
  admin: { view: true, edit: true, role: true },
  editor: { view: true, edit: true, role: false },
  viewer: { view: true, edit: false, role: false },
  missing: { view: false, edit: false, role: false },
};
const person = (id, role) => ({
  id,
  role,
  name: "Person " + id,
  email: id + "@example.test",
  status: "active",
});

function select(list, rows, chosen = "B") {
  const session = createCompiledRuntime(list, { userRows: rows });
  assert.deepEqual(session.send("loadedButton"), []);
  session.send("keyword", { value: "Person" });
  for (const button of ["searchButton", "sortButton"]) {
    const [q] = session.send(button);
    assert.equal(q.args[0], "Person");
    const data = button === "sortButton" ? rows.toReversed() : rows;
    assert.deepEqual(
      session.reply(q.id, { kind: "success", result: { data, total: 2, page: 1, pageSize: 20 } }),
      [],
    );
    assert.deepEqual(session.send("loadedButton"), []);
  }
  assert.deepEqual(session.send("row.open", { key: [chosen] }), []);
  return session.snapshot().data;
}

function route(edit, id, query = "") {
  if (typeof id !== "string" || !id.trim())
    throw Error("user-edit#/params/path/userId requires a nonblank string");
  const url = new URL(edit.route.replace("{userId}", encodeURIComponent(id)) + query, "https://example.test");
  const tabs = url.searchParams.getAll("tab");
  const spec = edit.params.query.tab;
  const tab = tabs[0] ?? spec.default;
  if (tabs.length > 1 || !spec.enum.includes(tab)) throw Error("user-edit#/params/query/tab");
  return { id: decodeURIComponent(/^\/users\/([^/]+)\/edit$/.exec(url.pathname)[1]), tab };
}

// Simulate two outstanding GETs. Each navigation invalidates the previous
// response, even if it later arrives with the correct user for that old URL.
function receiver(ir, ignoreGeneration = false) {
  let generation = 0,
    active;
  return {
    load(id, actor) {
      const token = ++generation;
      active = undefined;
      return (row) => {
        if (!ignoreGeneration && token !== generation) return false;
        generation++;
        if (!row || row.id !== id || actor === undefined) return false;
        active = editSession(createCompiledRuntime, ir, row, actor);
        return true;
      };
    },
    get current() {
      return active;
    },
  };
}

function observe(list, edit, link, ir, entry, actor, target) {
  const rows = [person("A", "editor"), person("B", target)];
  const path =
    entry === "list" ? selectedUser({ ...link, args: assignment }, select(list, rows)) : "/users/B/edit";
  const { id } = receive(path);
  const destination = route(edit, id);
  assert.equal(destination.id, "B");
  const get = receiver(ir);
  const user = rows.find((r) => r.id === destination.id);
  const loaded = get.load(destination.id, actor === "missing" ? undefined : actor)(user);
  const rt = get.current;
  if (!loaded) return { view: false, edit: false, role: false };
  const view = rt.read("currentName") === user.name;
  const editable = rt.send("editButton") !== false;
  assert.equal(rt.send("name", { value: "New" }) !== false, editable);
  assert.equal(rt.send("email", { value: "new@example.test" }) !== false, editable);
  const role = rt.send("role", { value: "editor" }) !== false;
  const writes = rt.send("submitButton");
  if (!editable) assert.equal(writes, false);
  else {
    assert.equal(writes.length, 1);
    assert.equal(writes[0].api, "Users.updateUserById");
    assert.deepEqual(writes[0].args, [
      "B",
      "New",
      "new@example.test",
      policy[actor].role ? "editor" : target,
    ]);
    assert.equal(rt.send("submitButton"), false);
    assert.deepEqual(rt.reply(writes[0].id, { kind: "success", result: { data: user } }), []);
    assert.equal(rt.snapshot().state, "viewing");
  }
  return { view, edit: editable, role };
}

export function identityCases(contract, list, actual, candidate) {
  const { edit, api } = contract;
  assert.ok(api.components.schemas.UserInput.required.includes("role"));
  assert.equal(contract.list.transitions.toUserEdit.to, edit.id);
  const link = contract.list.transitions.toUserEdit;
  assert.equal(link.trigger, "openUser");
  assert.equal(contract.list.events.openUser.trigger.event, "rowSelect");
  assert.throws(() => selectedUser(link, { selectedId: "B" }), /unmapped/);
  for (const key of ["getUser", "updateUser"])
    assert.equal(edit.apiBindings[key].request.path.userId, "{screen.route.userId}");
  // B is first after sorting. Selecting the second row must not reuse B.
  const sorted = select(list, [person("A", "editor"), person("B", "admin")], "A");
  assert.equal(selectedUser({ ...link, args: assignment }, sorted), "/users/A/edit");
  const differences = [];
  let checked = 0;
  for (const entry of ["list", "direct"])
    for (const target of ["viewer", "admin"])
      for (const [actor, expected] of Object.entries(policy)) {
        const key = [entry, target, actor].join("/");
        const live = observe(list, edit, link, actual, entry, actor, target);
        if (live.edit !== expected.edit) {
          differences.push(key);
          console.log(
            "M37 deviation",
            JSON.stringify({
              key,
              sequence: [entry, "B", "editButton"],
              first: "examples/pages/users/edit.screen#action edit",
              expected,
              live,
              publicWrites: 0,
              expectedRequest: [
                "Users.updateUserById",
                "B",
                "New",
                "new@example.test",
                expected.role ? "editor" : target,
              ],
            }),
          );
          assert.deepEqual(live, { view: true, edit: false, role: false });
        } else assert.deepEqual(live, expected);
        assert.deepEqual(observe(list, edit, link, candidate, entry, actor, target), expected, key);
        checked++;
      }
  assert.equal(checked, 16);
  assert.deepEqual(differences, [
    "list/viewer/admin",
    "list/viewer/editor",
    "direct/viewer/admin",
    "direct/viewer/editor",
  ]);
  assert.deepEqual(route(edit, "12"), { id: "12", tab: "profile" });
  for (const tab of ["profile", "security"]) assert.equal(route(edit, "B", "?tab=" + tab).tab, tab);
  for (const id of [null, undefined, 12, "", "  "]) assert.throws(() => route(edit, id), /userId/);
  for (const query of ["?tab=other", "?tab=profile&tab=profile"])
    assert.throws(() => route(edit, "B", query), /tab/);

  const a = person("A", "admin"),
    b = person("B", "admin");
  for (const late of [a, null]) {
    const get = receiver(candidate);
    const old = get.load("A", "admin");
    assert.ok(get.load("B", "editor")(b));
    const rt = get.current;
    rt.send("editButton");
    rt.send("name", { value: "Keep" });
    assert.equal(old(late), false);
    assert.equal(get.current, rt);
    assert.equal(rt.snapshot().data.fullName, "Keep");
    rt.changeActor("viewer");
    assert.equal(rt.send("submitButton"), false);
    rt.changeActor("admin");
    assert.equal(rt.send("submitButton"), false);
    assert.equal(get.load("B", "admin")(null), false);
    assert.equal(get.current, undefined);
  }
  for (const code of ["403", "404"]) {
    const get = receiver(candidate);
    assert.ok(get.load("B", "editor")(b));
    const rt = get.current;
    rt.send("editButton");
    rt.send("name", { value: "New" });
    const [write] = rt.send("submitButton");
    assert.equal(rt.send("submitButton"), false);
    assert.notEqual(rt.reply(write.id, { kind: "failure", code }), false);
    assert.equal(rt.snapshot().state, "error");
    assert.equal(rt.send("submitButton"), false);
    assert.equal(rt.reply(write.id, { kind: "success", result: { data: b } }), false);
  }
  const args = { actor: "editor", targetRole: "admin", args: { userId: "B" } };
  const faults = [];
  for (const [change, code] of [
    [{ to: "missing" }, "missing-screen"],
    [{ args: {} }, "missing-argument"],
    [{ args: { userId: 1 } }, "wrong-type"],
    [{ actor: "viewer" }, "forbidden"],
  ]) {
    const issues = checkUpdate(contract, { ...args, ...change });
    assert.deepEqual(
      issues.map((x) => x.code),
      [code],
    );
    console.log(
      "M37 definition",
      JSON.stringify({ expected: args, actual: { ...args, ...change }, diagnosis: issues[0], requests: [] }),
    );
    assert.deepEqual(checkUpdate(contract, args), []);
    faults.push(code);
  }
  // Inject faults in the test host, never in the public examples.
  for (const defect of ["wrong-row", "target-as-actor", "revoked", "late"]) {
    function probe(inject) {
      const get = receiver(candidate, inject && defect === "late");
      const old = get.load("A", "admin");
      const id = inject && defect === "wrong-row" ? "A" : "B";
      const actor = inject && defect === "target-as-actor" ? b.role : "editor";
      get.load(id, actor)(id === "A" ? a : b);
      old(a);
      const rt = get.current;
      rt.send("editButton");
      if (defect === "revoked" && !inject) rt.changeActor("viewer");
      const role = rt.send("role", { value: "viewer" }) !== false;
      const out = rt.send("submitButton");
      if (!out) return { role, request: null };
      assert.equal(out.length, 1);
      const [
        {
          api,
          args: [userId, name, email, assignedRole],
        },
      ] = out;
      return { role, request: { api, userId, name, email, assignedRole } };
    }
    const request = (userId, assignedRole) => ({
      api: "Users.updateUserById",
      userId,
      name: "Person " + userId,
      email: userId + "@example.test",
      assignedRole,
    });
    const expected = { role: false, request: defect === "revoked" ? null : request("B", "admin") };
    const [first, role, wrong] = {
      "wrong-row": ["list.screen#openUser", false, request("A", "admin")],
      "target-as-actor": ["access.mjs#accessFor", true, request("B", "viewer")],
      revoked: ["access.mjs#changeActor", false, request("B", "admin")],
      late: ["identity.mjs#receiver", true, request("A", "viewer")],
    }[defect];
    assert.deepEqual(probe(false), expected);
    const actual = probe(true);
    assert.deepEqual(actual, { role, request: wrong });
    const sequence = ["load A", "select B", "reply B", "late A", "edit"];
    if (defect === "revoked") sequence.push("revoke");
    sequence.push("role=viewer", "submit");
    console.log("M37 counterexample", JSON.stringify({ defect, sequence, first, expected, actual }));
    faults.push(defect);
  }
  console.log("M37 identity", JSON.stringify({ checked, differences, faults }));
}
