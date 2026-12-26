// Read-only migration adapter. A missing document cannot prove that a screen has no links.
export function roleLinks(screen) {
  if (!screen) return { status: "unavailable" };
  const links = screen.transitions;
  if (!links || typeof links !== "object" || Array.isArray(links)) return { status: "undefined" };
  const entries = Object.entries(links);
  if (entries.some(([, link]) => !link?.to || !link.trigger)) return { status: "undefined" };
  return {
    status: entries.length ? "known" : "none",
    links: entries.map(([id, { trigger, to }]) => ({ id, trigger, to })),
  };
}

// The list stores the raw row key. Encode only the URL segment, never the API argument.
export function roleDestination(list, detail, data) {
  const link = roleLinks(list).links?.find((item) => item.id === "toRoleDetail");
  const roleId = data.selectedId;
  if (
    list?.id !== "role-list" ||
    link?.trigger !== "openRole" ||
    link.to !== "role-detail" ||
    detail?.id !== link.to ||
    detail.route !== "/roles/{roleId}" ||
    detail.params?.path?.roleId?.required !== true ||
    detail.params.path.roleId.type !== "string" ||
    typeof roleId !== "string" ||
    !roleId ||
    roleId === "." ||
    roleId === ".." ||
    !roleId.isWellFormed()
  )
    return undefined;
  return { url: detail.route.replace("{roleId}", encodeURIComponent(roleId)), params: { roleId } };
}
