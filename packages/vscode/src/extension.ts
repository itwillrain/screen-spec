import { contractDefinition } from "./contract.js";
import { join } from "node:path";
import { DslService } from "./dsl.js";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import * as vscode from "vscode";
import { ScreenSource, diagnose, reference } from "./language.js";
import { workspaceFile } from "./workspace.js";

const dslSelector = { scheme: "file", pattern: "**/*.screen" };
const selector = { scheme: "file", pattern: "**/*.screen.{yaml,yml}" };
type Doc = vscode.TextDocument;
const uriOf = (doc: Doc) => pathToFileURL(doc.uri.fsPath).href;

export function activate(context: vscode.ExtensionContext) {
  const dsl = new DslService(join(context.extensionPath, "dist"));
  const diagnostics = vscode.languages.createDiagnosticCollection("screen-spec");
  const sources = new WeakMap<Doc, { version: number; source: ScreenSource }>();
  const pending = new Map<Doc, NodeJS.Timeout>();
  const dependencies = new Map<Doc, Set<string>>();
  function sourceOf(doc: Doc) {
    const cached = sources.get(doc);
    if (cached?.version === doc.version) return cached.source;
    const source = new ScreenSource(doc.getText());
    sources.set(doc, { version: doc.version, source });
    return source;
  }
  async function local(doc: Doc, uri: string) {
    const folder = vscode.workspace.getWorkspaceFolder(doc.uri);
    if (!folder) throw new Error("外部参照にはフォルダーを開いてください");
    return workspaceFile(folder.uri.fsPath, uri);
  }
  function schedule(doc: Doc) {
    if (doc.isClosed || !(vscode.languages.match(selector, doc) || vscode.languages.match(dslSelector, doc)))
      return;
    clearTimeout(pending.get(doc));
    const deps = new Set<string>();
    dependencies.set(doc, deps);
    pending.set(
      doc,
      setTimeout(
        () => {
          pending.delete(doc);
          void publish(doc, deps);
        },
        doc.uri.fsPath.endsWith(".screen") ? 10 : 150,
      ),
    );
  }
  async function publish(doc: Doc, deps: Set<string>) {
    const range = (start: number, end: number) =>
      new vscode.Range(doc.positionAt(start), doc.positionAt(end));
    let items: vscode.Diagnostic[];
    try {
      if (doc.uri.fsPath.endsWith(".screen")) {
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
      } else {
        const findings = await diagnose(sourceOf(doc), uriOf(doc), async (uri) => {
          deps.add(uri);
          const path = await local(doc, uri);
          deps.add(pathToFileURL(path).href);
          const open = vscode.workspace.textDocuments.find(
            (d) => d.uri.scheme === "file" && (d.uri.fsPath === path || uriOf(d) === uri),
          );
          return open ? open.getText() : readFile(path, "utf8");
        });
        items = findings.map((f) => {
          const item = new vscode.Diagnostic(
            range(f.start, f.end),
            f.message,
            f.warning ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Error,
          );
          item.source = "screen-spec";
          return item;
        });
      }
    } catch (error) {
      items = [new vscode.Diagnostic(range(0, 1), String(error))];
    }
    // A subsequent edit, close or dependency change invalidates this result.
    if (dependencies.get(doc) === deps && !doc.isClosed) diagnostics.set(doc.uri, items);
  }
  function changed(uri: string) {
    for (const [doc, deps] of dependencies) if (deps.has(uri)) schedule(doc);
  }
  const watcher = vscode.workspace.createFileSystemWatcher("**/*.{yaml,yml,json}");
  const refresh = (uri: vscode.Uri) => {
    if (uri.scheme === "file") changed(pathToFileURL(uri.fsPath).href);
  };
  context.subscriptions.push(
    diagnostics,
    watcher,
    watcher.onDidChange(refresh),
    watcher.onDidCreate(refresh),
    watcher.onDidDelete(refresh),
    vscode.workspace.onDidOpenTextDocument(schedule),
    vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
      if (!contentChanges.length || document.uri.scheme !== "file") return;
      schedule(document);
      changed(uriOf(document));
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      clearTimeout(pending.get(doc));
      pending.delete(doc);
      if (dependencies.delete(doc)) diagnostics.delete(doc.uri);
      if (doc.uri.scheme === "file") changed(uriOf(doc));
    }),
    {
      dispose() {
        for (const timer of pending.values()) clearTimeout(timer);
        pending.clear();
        dependencies.clear();
      },
    },
    vscode.languages.registerCompletionItemProvider(
      selector,
      {
        provideCompletionItems(doc, position) {
          return sourceOf(doc)
            .symbols(doc.offsetAt(position))
            .map(({ name }) => {
              const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Reference);
              item.range = doc.getWordRangeAtPosition(position, /[\w-]+/);
              return item;
            });
        },
      },
      " ",
      ".",
    ),
    vscode.languages.registerDefinitionProvider(selector, {
      async provideDefinition(doc, position) {
        const source = sourceOf(doc);
        const offset = doc.offsetAt(position);
        const ref = source.referenceAt(offset);
        if (ref === undefined) {
          const key = source.definition(offset);
          return key && new vscode.Location(doc.uri, doc.positionAt(key.start));
        }
        const target = reference(uriOf(doc), ref);
        if (!target) return;
        try {
          const other =
            target.uri === uriOf(doc)
              ? doc
              : await vscode.workspace.openTextDocument(vscode.Uri.file(await local(doc, target.uri)));
          const start = target.path.length ? sourceOf(other).locate(target.path)?.start : 0;
          if (start !== undefined) return new vscode.Location(other.uri, other.positionAt(start));
        } catch {
          return;
        }
      },
    }),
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
