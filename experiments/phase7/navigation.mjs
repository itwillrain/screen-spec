// Proposed assignment, kept separate from the published transition.
export const assignment = { userId: "selectedId" };
export function selectedUser(link, data) {
  const source = link.args?.userId;
  const id = source && Object.hasOwn(data, source) ? data[source] : undefined;
  if (link.to !== "user-edit" || typeof id !== "string" || !id.trim() || id === "." || id === "..")
    throw Error(
      `user-list#/transitions/toUserEdit rowSelect → openUser → args/userId (${source ?? "unmapped"}) → ${link.to}#/params/path/userId expected user-edit nonblank string, received ${typeof id} ${JSON.stringify(id)}`,
    );
  return "/users/" + encodeURIComponent(id) + "/edit";
}
export function destination(path) {
  const url = new URL(path, "https://example.test");
  const match = /^\/users\/([^/]+)\/edit$/.exec(url.pathname);
  const id = match && decodeURIComponent(match[1]);
  if (!id?.trim()) throw Error("user-edit#/params/path/userId");
  const tabs = url.searchParams.getAll("tab");
  const tab = tabs[0] ?? "profile";
  if (tabs.length > 1 || !["profile", "security"].includes(tab)) throw Error("user-edit#/params/query/tab");
  return { id, tab };
}
