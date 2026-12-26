// Isolated history and HTTP adapter for #233. Never served by the Viewer.
import { accessFor, accessControl } from "../../examples/pages/users/access.mjs";
import { destination, assignment, selectedUser } from "./navigation.mjs";
const main = document.querySelector("main");
function add(tag, text, fn) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (fn) node.onclick = fn;
  main.append(node);
  return node;
}
const current = () => location.pathname + location.search;
function go(path, state = null) {
  history.pushState(state, "", path);
  void render();
}
let generation = 0;
async function render() {
  const turn = ++generation;
  main.replaceChildren();
  if (location.pathname === "/users") {
    add("p", current());
    for (const id of ["B", "A"])
      add("button", id, () =>
        go(selectedUser({ to: "user-edit", args: assignment }, { selectedId: id }), { list: current() }),
      );
    return;
  }
  const { id, tab } = destination(current());
  const list = history.state?.list ?? "/users";
  const url = "/api/users/" + encodeURIComponent(id);
  const authority = async () => (await (await fetch("/actor")).json()).actor;
  const [actor, row] = await Promise.all([authority(), fetch(url).then((r) => r.json())]);
  if (turn !== generation) return;
  function stop(reason) {
    main.replaceChildren();
    add("p", reason);
    add("button", "一覧", () => go(list));
    add("button", "再照合", render);
  }
  if (row.id !== id) return stop("対象不一致");
  if (!Object.hasOwn(accessControl.roles, actor)) return stop("判定不能");
  add("p", id + " " + tab);
  const rights = accessFor(actor);
  if (!rights.canEdit || !rights.canChangeName || !rights.canSubmit) return stop("閲覧のみ");
  const name = add("input", "");
  name.value = row.name;
  const save = add("button", "保存", async () => {
    if (save.disabled || turn !== generation) return;
    save.disabled = true;
    name.disabled = true;
    const next = await authority();
    if (turn !== generation) return;
    if (next !== actor) return render();
    const response = await fetch(url, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.value, email: row.email, role: row.role }),
    });
    const result = await response.json();
    if (turn !== generation) return;
    if (response.status === 403) return stop("権限なし");
    if (response.status === 404) return stop("対象消失");
    if (!response.ok || result.id !== id) return stop("結果不明");
    go(list);
  });
}
window.addEventListener("popstate", render);
await render();
