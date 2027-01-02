import { BUILD } from "../storage/editor-src/release.mjs";
export const files = document.querySelector("meta[name=files]")?.content;
export const localLabel = files ? "ファイル" : "SQLite";
export const localToken = files || document.querySelector("meta[name=sqlite]")?.content;
export const team = document.querySelector("meta[name=workspace]").content === "team";
export let account;
export function identify(value) {
  account = value;
}
let tag, lastRead;
export function ledgerVersion() {
  return lastRead;
}
export function applied(rows) {
  tag = lastRead = rows.etag;
}

export async function request(path, data, method, extras = {}) {
  const res = await fetch("/api/" + path, {
    method: method || (data ? "POST" : "GET"),
    headers: {
      "X-Screen-Build": BUILD,
      ...(localToken ? { "X-Screen-Local": localToken } : {}),
      ...(path === "rows" && !data && tag ? { "If-None-Match": tag } : {}),
      ...(account ? { "X-Screen-User": account.user, "X-Screen-Project": account.project } : {}),
      ...(data ? { "Content-Type": "application/json" } : {}),
      ...extras,
    },
    body: data ? JSON.stringify(data) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  if (res.status === 304) return null;
  const result = await res.json();
  if (!res.ok)
    throw Object.assign(new Error(result.error || "保存できません"), {
      status: res.status,
      current: result.current,
    });
  if (path === "rows" && data) tag = null;
  if (path === "rows" && !data) Object.defineProperty(result, "etag", { value: res.headers.get("ETag") });
  return result;
}
