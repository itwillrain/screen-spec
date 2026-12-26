import { contractDefinition } from "./contract.js";
import { join } from "node:path";
import { DslService } from "./dsl.js";
import * as vscode from "vscode";
import { workspaceFile } from "./workspace.js";

const dslSelector = { scheme: "file", pattern: "**/*.screen" };
type Doc = vscode.TextDocument;
export function activate(context: vscode.ExtensionContext) {
  const dsl = new DslService(join(context.extensionPath, "dist"));
  const diagnostics = vscode.languages.createDiagnosticCollection("screen-spec");
  const pending = new Map<Doc, NodeJS.Timeout>();
  async function local(doc: Doc, uri: string) {
    const folder = vscode.workspace.getWorkspaceFolder(doc.uri);
    if (!folder) throw new Error("外部参照にはフォルダーを開いてください");
    return workspaceFile(folder.uri.fsPath, uri);
  }
  function schedule(doc: Doc) {
    if (doc.isClosed || !vscode.languages.match(dslSelector, doc)) return;
    clearTimeout(pending.get(doc));
    const timer = setTimeout(() => void publish(doc, timer), 10);
    pending.set(doc, timer);
  }
  async function publish(doc: Doc, timer: NodeJS.Timeout) {
    const range = (start: number, end: number) =>
      new vscode.Range(doc.positionAt(start), doc.positionAt(end));
    let items: vscode.Diagnostic[];
    try {
      const { issue } = await dsl.source(doc);
      items = [];
      if (issue) {
        const d = new vscode.Diagnostic(
          range(issue.start, issue.end),
          issue.message,
          vscode.DiagnosticSeverity.Error,
        );
        d.source = "screen-spec";
        d.code = issue.code;
        items.push(d);
      }
    } catch (error) {
      items = [new vscode.Diagnostic(range(0, 1), String(error))];
    }
    if (pending.get(doc) === timer && !doc.isClosed) diagnostics.set(doc.uri, items);
  }
  context.subscriptions.push(
    diagnostics,
    vscode.workspace.onDidOpenTextDocument(schedule),
    vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
      if (contentChanges.length) schedule(document);
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      clearTimeout(pending.get(doc));
      if (pending.delete(doc)) diagnostics.delete(doc.uri);
    }),
    {
      dispose() {
        for (const timer of pending.values()) clearTimeout(timer);
        pending.clear();
      },
    },
    dsl,
    vscode.languages.registerCompletionItemProvider(
      dslSelector,
      {
        async provideCompletionItems(doc, position) {
          const version = doc.version;
          const model = await dsl.source(doc);
          if (doc.isClosed || doc.version !== version) return [];
          return model
            .suggestions(doc.offsetAt(position))
            .map(
              ({ name, kind }) =>
                new vscode.CompletionItem(
                  name,
                  kind === "action"
                    ? vscode.CompletionItemKind.Function
                    : kind === "state"
                      ? vscode.CompletionItemKind.EnumMember
                      : vscode.CompletionItemKind.Variable,
                ),
            );
        },
      },
      " ",
      ".",
    ),
    vscode.languages.registerDefinitionProvider(dslSelector, {
      async provideDefinition(doc, position) {
        const version = doc.version;
        const model = await dsl.source(doc);
        if (doc.isClosed || doc.version !== version) return;
        const offset = doc.offsetAt(position);
        const call = model.callAt(offset);
        if (call) {
          const root = vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.fsPath;
          const target = await contractDefinition(call, root, async (uri) =>
            vscode.workspace.openTextDocument(vscode.Uri.file(await local(doc, uri))),
          );
          if (!target || doc.isClosed || doc.version !== version) return;
          return new vscode.Location(target.doc.uri, target.doc.positionAt(target.start));
        }
        const span = model.definition(offset);
        if (span) return new vscode.Location(doc.uri, doc.positionAt(span.start));
      },
    }),
  );
  vscode.workspace.textDocuments.forEach(schedule);
}
