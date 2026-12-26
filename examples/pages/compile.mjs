import { parseYaml } from "@screen-spec/core";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { roleDocument, roleIds } from "./permissions/project.mjs";
import { notificationDocument } from "./notifications/project.mjs";
import { userDocument } from "./users/project.mjs";
import { auditDocument } from "./audit/project.mjs";

const local = (path) => fileURLToPath(new URL(path, import.meta.url));
export const sources = [
  ...roleIds.map((id) => ({
    id,
    kind: "role",
    base: "permissions/" + id,
    project: (ir) => roleDocument(id, ir),
  })),
  { id: "audit-log", kind: "audit", base: "audit/log", project: auditDocument },
  ...["list", "detail", "edit"].map((name) => ({
    id: "notification-" + name,
    kind: "notification",
    base: "notifications/" + name,
    project: (ir) => notificationDocument(name, ir),
  })),
  ...["list", "edit"].map((name) => ({
    id: "user-" + name,
    kind: "user",
    base: "users/" + name,
    project: (ir) => userDocument(name, ir),
  })),
];

export function compileAdmin(id) {
  const entry = sources.find((source) => source.id === id);
  if (!entry) throw Error("Unknown admin screen");
  const { kind, base, project } = entry;
  const compiler =
    process.env.SCREEN_CHECK ??
    process.env.SCREEN_SPEC_COMPILER ??
    local(
      "../../crates/screen-model/target/debug/screen-check" + (process.platform === "win32" ? ".exe" : ""),
    );
  const file = local(base + ".screen");
  const source = readFileSync(file, "utf8");
  const ir = JSON.parse(
    execFileSync(
      compiler,
      [file, "--ir", "--contracts", fileURLToPath(new URL("contracts.tsv", new URL(base, import.meta.url)))],
      { encoding: "utf8" },
    ),
  );
  if (ir.version !== 1 || readFileSync(file, "utf8") !== source)
    throw Error("Invalid admin compilation: " + id);
  const revision = createHash("sha256").update(source).digest("hex").slice(0, 16);
  const example = {
    id,
    kind,
    title: ir.title,
    path: "examples/pages/" + base + ".screen",
    source,
    revision,
    ir,
  };
  if (kind === "user") {
    const { fixtures } = parseYaml(
      readFileSync(local("../fixtures/users/edit.fixtures.yaml"), "utf8"),
    ).testData;
    example.users = fixtures.map((f) => f.given.user);
    example.options = fixtures[0].given.roleOptions;
    const roles = parseYaml(readFileSync(local("../openapi/users.yaml"), "utf8")).components.schemas.Role
      .enum;
    if (
      !fixtures.every((f) => JSON.stringify(f.given.roleOptions.map((r) => r.id)) === JSON.stringify(roles))
    )
      throw Error("Role options differ from OpenAPI");
  }
  return { example, document: project(ir) };
}
