import { contractDefinition } from "./contract.js";
import { DslService } from "./dsl.js";
import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  createConnection,
  TextDocuments,
  TextDocumentSyncKind,
  CompletionItemKind,
  DiagnosticSeverity,
  type Diagnostic,
} from "vscode-languageserver/node.js";
import { TextDocument } from "vscode-languageserver-textdocument";
import { workspaceFile } from "./workspace.js";

const connection = createConnection(process.stdin, process.stdout);
const dsl = new DslService();
const isDsl = (uri: string) => uri.startsWith("file:") && uri.endsWith(".screen");
connection.onShutdown(() => dsl.dispose());
const documents = new TextDocuments(TextDocument);
let root: string | undefined;
// vim-lsp uses strchars() and does not advertise a position encoding.
// Full sync keeps incremental UTF-16 edits out of this compatibility path.
let codepoints = false;
connection.onInitialize(({ rootUri, clientInfo, capabilities }) => {
  codepoints = clientInfo?.name === "vim-lsp" && !capabilities.general?.positionEncodings;
  if (rootUri?.startsWith("file:")) root = fileURLToPath(rootUri);
  return {
    capabilities: {
      textDocumentSync: codepoints ? TextDocumentSyncKind.Full : TextDocumentSyncKind.Incremental,
      completionProvider: { triggerCharacters: [" ", "."] },
      definitionProvider: true,
    },
  };
});

function offsetAt(doc: TextDocument, position: { line: number; character: number }) {
  if (!codepoints) return doc.offsetAt(position);
  const from = doc.offsetAt({ line: position.line, character: 0 });
  const until = doc.offsetAt({ line: position.line, character: Number.MAX_SAFE_INTEGER });
  return from + Array.from(doc.getText().slice(from, until)).slice(0, position.character).join("").length;
}
function positionAt(doc: TextDocument, offset: number) {
  const pos = doc.positionAt(offset);
  if (!codepoints) return pos;
  return {
    line: pos.line,
    character: Array.from(doc.getText().slice(offset - pos.character, offset)).length,
  };
}
async function load(uri: string) {
  if (!root) throw new Error("外部参照にはルートが必要です");

  const path = await workspaceFile(root, uri);
  const actual = pathToFileURL(path).href;

  return (
    documents.get(uri) ??
    documents.get(actual) ??
    TextDocument.create(actual, "yaml", 0, await readFile(path, "utf8"))
  );
}

connection.onCompletion(async ({ textDocument: { uri }, position }) => {
  const doc = documents.get(uri);
  if (doc && isDsl(uri)) {
    const version = doc.version;
    const model = await dsl.source(doc);
    if (doc.version !== version || documents.get(uri) !== doc) return [];
    return model.suggestions(offsetAt(doc, position)).map(({ name, kind }) => ({
      label: name,
      kind:
        kind === "action"
          ? CompletionItemKind.Function
          : kind === "state"
            ? CompletionItemKind.EnumMember
            : CompletionItemKind.Variable,
    }));
  }
  return [];
});

connection.onDefinition(async ({ textDocument: { uri }, position }) => {
  const doc = documents.get(uri);
  if (doc && isDsl(uri)) {
    const version = doc.version;
    const model = await dsl.source(doc);
    if (doc.version !== version || documents.get(uri) !== doc) return null;
    const offset = offsetAt(doc, position);
    const call = model.callAt(offset);
    if (call) {
      const target = await contractDefinition(call, root, load);
      if (!target || doc.version !== version || documents.get(uri) !== doc) return null;
      return {
        uri: target.doc.uri,
        range: { start: positionAt(target.doc, target.start), end: positionAt(target.doc, target.end) },
      };
    }
    const span = model.definition(offset);
    return span
      ? { uri, range: { start: positionAt(doc, span.start), end: positionAt(doc, span.end) } }
      : null;
  }
  return null;
});

const jobs = new Map<string, NodeJS.Timeout>();
async function publish(doc: TextDocument, timer: NodeJS.Timeout) {
  const { uri, version } = doc;
  const range = (start: number, end: number) => ({
    start: positionAt(doc, start),
    end: positionAt(doc, end),
  });
  let diagnostics: Diagnostic[];
  try {
    const { issue } = await dsl.source(doc);
    diagnostics = issue
      ? [
          {
            source: "screen-spec",
            severity: DiagnosticSeverity.Error,
            code: issue.code,
            message: issue.message,
            range: range(issue.start, issue.end),
          },
        ]
      : [];
  } catch (error) {
    diagnostics = [{ source: "screen-spec", message: String(error), range: range(0, 1) }];
  }
  if (jobs.get(uri) === timer && doc.version === version)
    await connection.sendDiagnostics({ uri, version, diagnostics });
}

function schedule(doc: TextDocument) {
  const { uri } = doc;
  clearTimeout(jobs.get(uri));
  const timer = setTimeout(() => void publish(doc, timer), 10);
  jobs.set(uri, timer);
}
documents.onDidChangeContent(({ document }) => {
  if (isDsl(document.uri)) schedule(document);
});
documents.onDidClose(({ document: { uri } }) => {
  clearTimeout(jobs.get(uri));
  if (jobs.delete(uri)) void connection.sendDiagnostics({ uri, diagnostics: [] });
});
documents.listen(connection);
connection.listen();
