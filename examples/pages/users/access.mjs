const execute = { execute: true };
export const accessControl = {
  roles: {
    admin: { screen: { view: true }, fields: { "*": { view: true, edit: true } }, events: { "*": execute } },
    editor: {
      screen: { view: true },
      fields: { "*": { view: true, edit: false }, name: { edit: true }, email: { edit: true } },
      events: { edit: execute, submit: execute, cancel: execute },
    },
    viewer: { screen: { view: true }, fields: { "*": { view: true, edit: false } } },
  },
};
export function accessFor(actor) {
  const roles = accessControl.roles;
  const policy = Object.hasOwn(roles, actor) ? roles[actor] : undefined;
  const allowed = (id) => (policy?.events?.[id] ?? policy?.events?.["*"])?.execute === true;
  const edit = (id) => policy?.fields?.[id]?.edit ?? policy?.fields?.["*"]?.edit ?? false;
  return {
    canEdit: allowed("edit"),
    canSubmit: allowed("submit"),
    canRetry: allowed("retry"),
    canCancel: allowed("cancel"),
    canLogout: allowed("logout"),
    canNavigate: allowed("navigateFromSidebar"),
    canChangeName: edit("name"),
    canChangeEmail: edit("email"),
    canChangeRole: edit("role"),
    canChangeAlt: edit("altEmail"),
  };
}

// A replacement runtime can reuse a request ID. Keep the authority epoch on the wire.
export function editSession(runtime, ir, user, actor) {
  let epoch = 0;
  const start = (role) =>
    runtime(ir, {
      userId: user.id,
      loadedId: user.id,
      fullName: user.name,
      address: user.email,
      assignedRole: user.role,
      ...accessFor(role),
    });
  let rt = start(actor);
  return {
    changeActor(next) {
      if (next === actor) return;
      actor = next;
      epoch++;
      rt = start(next);
    },
    snapshot: () => rt.snapshot(),
    read: (id) => rt.read(id),
    send(id, input) {
      const out = rt.send(id, input);
      if (out && id === "cancelButton") {
        epoch++;
        rt = start(actor);
      }
      return out && out.map((req) => ({ ...req, id: epoch + ":" + req.id }));
    },
    reply(id, result) {
      const prefix = epoch + ":";
      return id.startsWith(prefix) && rt.reply(id.slice(prefix.length), result);
    },
  };
}
