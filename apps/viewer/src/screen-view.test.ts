import { parseYaml } from "@screen-spec/core";
import { describe, expect, it, vi } from "vitest";
import {
  buildScreenView,
  loadAllScreens,
  type EventView,
  type FieldView,
  type ScreenView,
  type UIInstanceView,
} from "./screen-view";
import {
  COMPONENT_IDENTITY_COPY_DESCRIPTION,
  relatedEventsForField,
  relatedEventsForInstance,
  writeClipboardText,
} from "./FieldReviewWorkspace";

describe("copy feedback", () => {
  it("Clipboardへの書き込みが完了した時だけ成功を返す", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);

    await expect(writeClipboardText("placeholder", { writeText })).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith("placeholder");
  });

  it("Clipboardが利用できないか書き込みに失敗した場合は成功扱いにしない", async () => {
    await expect(writeClipboardText("placeholder", undefined)).resolves.toBe(false);
    await expect(
      writeClipboardText("placeholder", { writeText: vi.fn().mockRejectedValue(new Error("denied")) }),
    ).resolves.toBe(false);
  });
});

describe("Drawerの関連Event", () => {
  const saveEvent = { key: "save" } as EventView;
  const cancelEvent = { key: "cancel", target: "cancelButton" } as EventView;
  const screen = {
    events: [saveEvent, cancelEvent],
    componentGraph: {
      components: [
        {
          id: "Pagination",
          contract: { fields: { saveButton: { eventId: "submit" }, label: { type: "label" } } },
        },
      ],
    },
  } as unknown as ScreenView;
  const instance = {
    componentId: "Pagination",
    events: [
      { fieldEvent: "submit", screenEvent: "save" },
      { fieldEvent: "cancel", screenEvent: "cancel" },
      { fieldEvent: "missing", screenEvent: "unknown" },
    ],
  } as UIInstanceView;

  it("通常FieldはeventIdまたはtargetで紐づくScreen Eventを解決する", () => {
    expect(
      relatedEventsForField(screen, { key: "cancelButton", eventId: "save" } as FieldView).map(
        (event) => event.key,
      ),
    ).toEqual(["save", "cancel"]);
  });

  it("Component Instanceはマッピング済みのScreen Eventを定義順で解決する", () => {
    expect(relatedEventsForInstance(screen, instance).map((event) => event.key)).toEqual(["save", "cancel"]);
  });

  it("Component Fieldは自身のEvent IDにマッピングされたScreen Eventだけを解決する", () => {
    expect(relatedEventsForInstance(screen, instance, "saveButton").map((event) => event.key)).toEqual([
      "save",
    ]);
    expect(relatedEventsForInstance(screen, instance, "label")).toEqual([]);
  });
});

describe("Component Identityのコピー", () => {
  it("コピー対象が表示名ではなくURIとJSON Pointerだと説明する", () => {
    expect(COMPONENT_IDENTITY_COPY_DESCRIPTION).toBe("Component Identity（URI + JSON Pointer）");
  });
});

const spec = JSON.stringify(
  parseYaml(`specVersion: "0.1"
screen:
  id: review
  name: Review
  group: Reviews
  fields:
    role:
      label: Role
      type: select
      options:
        - { value: admin, label: Administrator }
      visibleWhen: fields.missing == true
`),
);

describe("Field Review Workspace view model", () => {
  it("Fieldのoptionsと構造化診断を保持する", async () => {
    const view = await buildScreenView("https://example.test/review.view.json", async () => spec);
    expect(view.group).toBe("Reviews");
    expect(view.fields[0].options).toEqual([{ value: "admin", label: "Administrator" }]);
    expect(
      view.diagnostics.some(
        (diagnostic) => diagnostic.severity === "warning" && diagnostic.path.endsWith("/role"),
      ),
    ).toBe(true);
  });

  it("動的Optionsの供給元とOpenAPI path照合状態を保持する", async () => {
    const dynamicSpec = JSON.stringify(
      parseYaml(`specVersion: "0.1"
screen:
  id: dynamic
  name: Dynamic
  fields:
    role: { label: Role, type: select }
  data:
    roles:
      schema:
        type: array
        items:
          type: object
          properties:
            id: { type: string }
            name: { type: string }
  fieldBindings:
    role:
      options:
        source: data.roles
        item: { value: id, label: name }
      loading: { source: api.getRoles.loading }
  apiBindings:
    getRoles:
      openapi: { operationId: getRoles, specRef: ./api.yaml }
      response:
        mapping:
          data.roles: data.roles`),
    );
    const api = `openapi: 3.1.0
info: { title: API, version: 1.0.0 }
paths:
  /roles:
    get:
      operationId: getRoles
      responses:
        "200":
          description: OK
          content:
            application/json:
              schema:
                type: object
                properties:
                  data:
                    type: object
                    properties:
                      roles:
                        type: array
                        items:
                          type: object
                          properties:
                            id: { type: string }
                            name: { type: string }`;
    const view = await buildScreenView("https://example.test/dynamic.view.json", async (uri) =>
      uri.endsWith("/api.yaml") ? api : dynamicSpec,
    );
    expect(view.valid).toBe(true);
    expect(view.apiBindings[0].responseMappings).toEqual([
      { target: "data.roles", expr: "data.roles", pathStatus: "valid" },
    ]);
    expect(view.screenData).toEqual([
      {
        key: "roles",
        producers: [{ apiBinding: "getRoles", responsePath: "data.roles", pathStatus: "valid" }],
      },
    ]);
    expect(view.fields[0].binding?.options).toEqual({
      source: "data.roles",
      valuePath: "id",
      labelPath: "name",
      apiBinding: "getRoles",
      responsePath: "data.roles",
      pathStatus: "valid",
    });
  });
});

describe("UI Component Screen Elements view model", () => {
  it("Instance Bindingと定義順itemsを保持する", async () => {
    const screen = JSON.stringify(
      parseYaml(`specVersion: "0.1"
screen:
  id: users
  name: Users
  design:
    images:
      - url: wireframe.svg
        mappings:
          - target: keyword
            regions: [{ x: 0.1, y: 0.2, width: 0.3, height: 0.1 }]
          - target: pagination.pageNumbers
            regions: [{ x: 0.5, y: 0.7, width: 0.4, height: 0.1 }]
  layout:
    sections:
      - id: results
        items:
          - field: keyword
          - component: pagination
        fields: [keyword]
  fields:
    keyword: { label: Keyword, type: text }
  ui:
    pagination:
      component: { $ref: "./common.yaml#/components/ui/Pagination" }
      bindings:
        pageNumbers.value: { value: 1 }
      events:
        pageChange: changePage
  states:
    loaded: { initial: true }
  events:
    changePage: { trigger: { component: pagination, event: pageChange }, from: loaded, to: loaded }
`),
    );
    const common = `specVersion: "0.1"
components:
  ui:
    Pagination:
      name: Pagination
      fields:
        pageNumbers: { label: Page numbers, type: list, eventId: pageChange, eventContext: { page: { type: integer } } }
`;
    const view = await buildScreenView("https://example.test/users.view.json", async (uri) =>
      uri.endsWith("/common.yaml") ? common : screen,
    );
    expect(view.valid).toBe(true);
    expect(view.uiInstances[0]).toMatchObject({
      key: "pagination",
      componentRef: "./common.yaml#/components/ui/Pagination",
      bindings: [{ target: "pageNumbers.value", value: 1 }],
      events: [{ fieldEvent: "pageChange", screenEvent: "changePage" }],
    });
    expect(view.layout?.sections[0].items).toEqual([
      { kind: "field", key: "keyword" },
      { kind: "component", key: "pagination" },
    ]);
    expect(view.design?.images[0].mappings).toEqual([
      { target: "keyword", regions: [{ x: 0.1, y: 0.2, width: 0.3, height: 0.1 }] },
      { target: "pagination.pageNumbers", regions: [{ x: 0.5, y: 0.7, width: 0.4, height: 0.1 }] },
    ]);
    expect(view.events[0].trigger).toBe("pagination.pageChange");
    expect(view.events[0].context).toEqual([{ name: "page", type: "integer" }]);
    expect(view.stateMachine?.edges).toContainEqual({
      from: "loaded",
      to: "loaded",
      label: "changePage (pagination.pageChange)",
    });
  });
});

it("遅い画面を待たずに他画面の参照を解決し、一覧と影響範囲はmanifest順に返す", async () => {
  const screen = (id: string) =>
    JSON.stringify(
      parseYaml(`specVersion: "0.1"
screen:
  id: ${id}
  name: ${id}
  fields:
    role: { $ref: "shared.yaml#/components/fields/Role" }
    name: { $ref: "name.yaml#/components/fields/Name" }
`),
    );
  let release!: (text: string) => void;
  const slow = new Promise<string>((resolve) => {
    release = resolve;
  });
  const reads: string[] = [];
  const result = loadAllScreens("https://example.test/", (uri) => {
    const file = new URL(uri).pathname;
    reads.push(file);
    switch (file) {
      case "/manifest.json":
        return '["slow.view.json", "fast.view.json"]';
      case "/test-data-manifest.json":
        return "[]";
      case "/component-manifest.json":
        return '["shared.yaml"]';
      case "/slow.view.json":
        return slow;
      case "/fast.view.json":
        return screen("fast");
      case "/name.yaml":
        return 'specVersion: "0.1"\ncomponents:\n  fields:\n    Name: { type: text, label: Name }';
      case "/shared.yaml":
        return 'specVersion: "0.1"\ncomponents:\n  fields:\n    Role: { type: text, label: Role }';
      default:
        throw new Error(file);
    }
  });
  try {
    await vi.waitFor(() => expect(reads).toContain("/name.yaml"));
  } finally {
    release(screen("slow"));
  }
  const screens = await result;
  expect(screens.map((view) => view.id)).toEqual(["slow", "fast"]);
  expect(screens.map((view) => view.fields[0].label)).toEqual(["Role", "Role"]);
  expect(reads.filter((file) => file === "/shared.yaml")).toHaveLength(1);
  expect(screens[0].componentGraph).toBe(screens[1].componentGraph);
  expect(screens[0].componentGraph.usages.map((usage) => usage.screenId)).toEqual([
    "slow",
    "slow",
    "fast",
    "fast",
  ]);
});
