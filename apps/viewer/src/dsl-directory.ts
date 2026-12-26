import { createContext } from "react";
import { analyzeProject, analyzeTestData, type ProjectTestData } from "@screen-spec/core";
import type { ScreenIr, CompositionIr } from "@screen-spec/core/runtime";
import type { Source } from "../experiments/dsl-review/navigation";
import type { Revision } from "../experiments/dsl-review/compare";
import type { ScreenView } from "./screen-view";

type Item = {
  id: string;
  title: string;
  kind: "csv" | "weekly" | "matrix" | "role" | "audit" | "user" | "notification" | "observation";
};
export type DslScreen = Item &
  (
    | (Revision<CompositionIr> & { kind: "csv" | "weekly"; ir: CompositionIr })
    | (Source & {
        kind: "user";
        ir: ScreenIr;
        users: import("../../../examples/pages/users/access.mjs").User[];
        options: { id: string; name: string }[];
      })
    | (Source & { kind: "notification"; ir: ScreenIr })
    | (Source & { kind: "audit"; ir: ScreenIr })
    | (Source & { kind: "role"; ir: ScreenIr })
    | (Source & { kind: "matrix"; ir: ScreenIr })
    | (Source & {
        kind: "observation";
        ir: ScreenIr;
        button: string;
        observations: { name: string; values: Record<string, unknown> }[];
      })
  );
export type DslProject = {
  items: (Item & { fields: string[]; transitions?: ScreenView["transitions"] })[];
  screens: Record<string, DslScreen>;
};
export const CurrentScreen = createContext<ScreenView | undefined>(undefined);
export const ReviewContext = createContext<DslScreen | undefined>(undefined);
export const folder = import.meta.env.BASE_URL + "specs/dsl/";
export async function loadDsl(): Promise<DslProject> {
  const response = await fetch(folder + "first.json");
  if (!response.ok) throw new Error("DSLの索引を取得できません。");
  const project: DslProject = await response.json();
  if (
    !Array.isArray(project.items) ||
    !project.items.every(
      (item) =>
        /^[a-z0-9-]+$/.test(item.id) &&
        ["csv", "weekly", "matrix", "role", "audit", "user", "notification", "observation"].includes(
          item.kind,
        ) &&
        (item.transitions === undefined ||
          (Array.isArray(item.transitions) &&
            item.transitions.every(
              (t) =>
                t &&
                typeof t.key === "string" &&
                typeof t.to === "string" &&
                t.to.length > 0 &&
                (t.trigger === undefined || typeof t.trigger === "string"),
            ))) &&
        Array.isArray(item.fields) &&
        item.fields.every((id) => typeof id === "string" && id.length > 0),
    ) ||
    new Set(project.items.map((item) => item.id)).size !== project.items.length
  )
    throw new Error("DSLの索引が不正です。");
  return project;
}

export function directory(screens: ScreenView[], project?: DslProject) {
  const entries = screens.map((s) => ({
    id: s.id,
    name: s.name,
    group: s.group,
    route: s.route,
    valid: s.valid,
    issueCount: s.issueCount,
    warnings: s.warnings,
    diagnostics: s.diagnostics,
    transitions: s.transitions as ScreenView["transitions"] | undefined,
    dsl: false,
  }));
  const byId = new Map(entries.map((s) => [s.id, s]));
  for (const { id, title, kind, transitions } of project?.items ?? []) {
    const old = byId.get(id);
    byId.set(id, {
      group:
        kind === "user"
          ? "ユーザー管理"
          : kind === "notification"
            ? "お知らせ管理"
            : kind === "audit"
              ? "監査・ログ"
              : kind === "role"
                ? "権限管理"
                : kind === "observation"
                  ? "操作条件"
                  : "Yabane",
      route: undefined,
      valid: true,
      issueCount: 0,
      warnings: [],
      diagnostics: [],
      ...old,
      // An absent DSL index entry cannot establish that there are zero outgoing edges.
      transitions: transitions ?? old?.transitions,
      id,
      name: title,
      dsl: true,
    });
  }
  return Array.from(byId.values());
}

export function legacyLocation() {
  const params = new URLSearchParams(location.search);
  return (
    params.get("mode") === "edit" ||
    ["tab", "field", "component", "instance", "design", "event", "api"].some((key) => params.has(key))
  );
}

// Keep transitions and events from legacy documents while resolving fixture
// fields against the same compiled item IDs as the DSL testgen command.
export function projectDiagnostics(
  screens: ScreenView[],
  documents: ProjectTestData[],
  project?: DslProject,
) {
  const fields = new Map(
    project?.items.map((item) => [item.id, Object.fromEntries(item.fields.map((id) => [id, {}]))]),
  );
  const inputs = screens.map(({ id, resolvedScreen }) => {
    const compiled = fields.get(id);
    if (!compiled) return { id, screen: resolvedScreen };
    fields.delete(id);
    return {
      id,
      screen: {
        ...(resolvedScreen && typeof resolvedScreen === "object" ? resolvedScreen : {}),
        fields: compiled,
      },
    };
  });
  for (const [id, compiled] of fields) inputs.push({ id, screen: { fields: compiled } });
  return [
    ...analyzeProject(inputs, documents),
    ...documents.flatMap(({ testData, source }) =>
      analyzeTestData(testData).map((issue) => ({ ...issue, where: source ?? issue.where })),
    ),
  ];
}
