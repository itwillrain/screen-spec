import { dir } from "./analyzer.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";
import type { ExtensionContext } from "vscode";
import { activate } from "../src/extension.js";

const host = vi.hoisted(() => ({
  completion: vi.fn(),
  definition: vi.fn(),
  change: vi.fn(),
  close: vi.fn(),
  report: vi.fn(),
  remove: vi.fn(),
  documents: [] as unknown[],
}));
vi.mock("vscode", () => ({
  languages: {
    createDiagnosticCollection: () => ({ set: host.report, delete: host.remove }),
    registerCompletionItemProvider: host.completion,
    registerDefinitionProvider: host.definition,
    match: (selector: { pattern: string }, doc: { uri: { fsPath: string } }) =>
      doc.uri.fsPath.endsWith(selector.pattern === "**/*.screen" ? ".screen" : ".screen.yaml") ? 10 : 0,
  },
  workspace: {
    textDocuments: host.documents,
    onDidOpenTextDocument: vi.fn(),
    onDidChangeTextDocument: host.change,
    onDidCloseTextDocument: host.close,
    createFileSystemWatcher: () => ({ onDidCreate: vi.fn(), onDidChange: vi.fn(), onDidDelete: vi.fn() }),
    getWorkspaceFolder: () => ({
      uri: { fsPath: fileURLToPath(new URL("../../../examples", import.meta.url)) },
    }),
    openTextDocument: () => host.documents[1],
  },
  Uri: { file: (fsPath: string) => ({ fsPath, scheme: "file" }) },
  CompletionItemKind: { Reference: 17 },
  CompletionItem: class {
    constructor(public label: string) {}
  },
  Location: class {
    constructor(
      public uri: unknown,
      public position: number,
    ) {}
  },
  Range: class {
    constructor(
      public start: number,
      public end: number,
    ) {}
  },
  Diagnostic: class {
    constructor(
      public range: unknown,
      public message: string,
    ) {}
  },
  DiagnosticSeverity: { Warning: 1, Error: 0 },
}));
function document(path: string) {
  const url = new URL("../../../examples/" + path, import.meta.url);
  return {
    uri: { fsPath: fileURLToPath(url), scheme: "file" },
    version: 1,
    text: readFileSync(url, "utf8"),
    getText() {
      return this.text;
    },
    offsetAt: (p: number) => p,
    positionAt: (p: number) => p,
    getWordRangeAtPosition: () => undefined,
  };
}
it("拡張が補完・F12を登録し、参照元は未保存の変更で再診断される", async () => {
  const screen = document("../packages/vscode/test/fixtures/reference.screen.yaml");
  const shared = document("components/fields.yaml");
  host.documents.push(screen, shared);
  const subscriptions: ExtensionContext["subscriptions"] = [];
  activate({ subscriptions, extensionPath: dir } as ExtensionContext);
  try {
    const completion = host.completion.mock.calls[0][1];
    const definition = host.definition.mock.calls[0][1];
    expect(
      completion.provideCompletionItems(screen, screen.text.indexOf("eventId: submit") + 10),
    ).toContainEqual(expect.objectContaining({ label: "submit" }));
    expect(await definition.provideDefinition(screen, screen.text.indexOf("EmailField"))).toMatchObject({
      uri: shared.uri,
      position: shared.text.indexOf("EmailField:"),
    });
    await vi.waitFor(() => expect(host.report).toHaveBeenCalledTimes(1), { timeout: 5000 });
    const change = host.change.mock.calls[0][0];
    shared.text = shared.text.replace("EmailField:", "Removed:");
    shared.version++;
    change({ document: shared, contentChanges: [{}] });
    await vi.waitFor(
      () =>
        expect(host.report).toHaveBeenLastCalledWith(
          screen.uri,
          expect.arrayContaining([
            expect.objectContaining({ message: expect.stringContaining("[resolve]") }),
          ]),
        ),
      { timeout: 5000 },
    );
    shared.text = shared.text.replace("Removed:", "EmailField:");
    shared.version++;
    change({ document: shared, contentChanges: [{}] });
    await vi.waitFor(() => expect(host.report).toHaveBeenCalledTimes(3), { timeout: 5000 });
    expect(host.report.mock.calls[2][1]).toEqual(host.report.mock.calls[0][1]);
    host.close.mock.calls[0][0](screen);
    expect(host.remove).toHaveBeenCalledWith(screen.uri);
  } finally {
    for (const item of subscriptions) item?.dispose?.();
  }
});

it("VS Code の .screen で修正、補完、定義移動が同じ解析結果を使う", async () => {
  vi.clearAllMocks();
  const doc = document("yabane/screens/weekly.screen");
  doc.text =
    'screen Shop "店" { state { initial ready, done } button next "🛒購入" -> checout draft { agreed bool = false } action checkout: ready -> done require agreed }';
  host.documents.splice(0, host.documents.length, doc);
  const subscriptions: ExtensionContext["subscriptions"] = [];
  activate({ subscriptions, extensionPath: dir } as ExtensionContext);
  try {
    const provider = (calls: unknown[][]) =>
      calls.find(([s]) => (s as { pattern: string }).pattern === "**/*.screen")!;
    const complete = provider(host.completion.mock.calls)[1] as {
      provideCompletionItems(d: typeof doc, p: number): Promise<unknown[]>;
    };
    const go = provider(host.definition.mock.calls)[1] as {
      provideDefinition(d: typeof doc, p: number): Promise<unknown>;
    };
    const offset = doc.text.indexOf("checout");
    expect(await complete.provideCompletionItems(doc, offset)).toMatchObject([{ label: "checkout" }]);
    await vi.waitFor(() =>
      expect(host.report).toHaveBeenCalledWith(doc.uri, [
        expect.objectContaining({ code: "action", range: expect.objectContaining({ start: offset }) }),
      ]),
    );
    doc.text = doc.text.replace("checout", "checkout");
    doc.version++;
    host.change.mock.calls[0][0]({ document: doc, contentChanges: [{}] });
    expect(await go.provideDefinition(doc, offset)).toMatchObject({
      position: doc.text.lastIndexOf("checkout"),
    });
    for (const name of ["done", "agreed"]) {
      const pos = doc.text.lastIndexOf(name);
      expect(await complete.provideCompletionItems(doc, pos)).toContainEqual(
        expect.objectContaining({ label: name }),
      );
      expect(await go.provideDefinition(doc, pos)).toMatchObject({ position: doc.text.indexOf(name) });
    }
    await vi.waitFor(() => expect(host.report).toHaveBeenLastCalledWith(doc.uri, []));
    const api = document("openapi/users.yaml");
    host.documents.push(api);
    vi.stubEnv("SCREEN_SPEC_OPENAPI", '{"Store":"openapi/users.yaml"}');
    doc.text = 'screen Cart "店" { action buy: ready { call Store.updateUserById() {';
    doc.version++;
    const at = doc.text.indexOf("Store");
    expect(await go.provideDefinition(doc, at)).toMatchObject({
      uri: api.uri,
      position: api.text.indexOf("updateUserById"),
    });
    api.text =
      "openapi: 3.1.0\npaths:\n  /a: { get: { operationId: updateUserById }, post: { operationId: updateUserById } }";
    expect(await go.provideDefinition(doc, at)).toBeUndefined();
    vi.stubEnv("SCREEN_SPEC_OPENAPI", '{"Store":"../package.json"}');
    api.text = readFileSync(api.uri.fsPath, "utf8");
    expect(await go.provideDefinition(doc, at)).toBeUndefined();
  } finally {
    for (const item of subscriptions) item?.dispose?.();
    vi.unstubAllEnvs();
    host.documents.length = 0;
  }
});

it.each([
  ["weekly", "editable inPeriod", "unknown-name"],
  ["screens/weekly", "bind cell.override", "not-draft"],
  ["screens/exchange", "importCsv.received.count", "unknown-received"],
  ["exchange", "copy count", "unknown-field"],
])("VS Code の %s.screen で誤記を修正すると診断が消える", async (name, token, code) => {
  vi.clearAllMocks();
  const doc = document("yabane/" + name + ".screen");
  const valid = doc.text.replace(/\r?\n/g, "\r\n");
  doc.text = valid.replace(token, token.replace(/\w+$/, "missingField"));
  const start = doc.text.indexOf("missingField");
  expect(start).toBeGreaterThan(0);
  host.documents.splice(0, host.documents.length, doc);
  const subscriptions: ExtensionContext["subscriptions"] = [];
  activate({ subscriptions, extensionPath: dir } as ExtensionContext);
  try {
    await vi.waitFor(() =>
      expect(host.report).toHaveBeenCalledWith(doc.uri, [
        expect.objectContaining({ code, range: expect.objectContaining({ start, end: start + 12 }) }),
      ]),
    );
    doc.text = valid;
    doc.version++;
    host.change.mock.calls[0][0]({ document: doc, contentChanges: [{}] });
    await vi.waitFor(() => expect(host.report).toHaveBeenLastCalledWith(doc.uri, []));
  } finally {
    for (const item of subscriptions) item?.dispose?.();
    host.documents.length = 0;
  }
});
