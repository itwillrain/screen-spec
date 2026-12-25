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
import { ScreenSource, diagnose, reference } from "./language.js";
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
const screen = (uri: string) => uri.startsWith("file:") && /\.screen\.ya?ml$/.test(uri);
const cache = new WeakMap<TextDocument, { version: number; source: ScreenSource }>();
function parse(doc: TextDocument) {
  const hit = cache.get(doc);
  if (hit?.version === doc.version) return hit.source;
  const source = new ScreenSource(doc.getText());
  cache.set(doc, { version: doc.version, source });
  return source;
}

async function load(uri: string, deps?: Set<string>) {
  if (!root) throw new Error("外部参照にはルートが必要です");
  deps?.add(uri);
  const path = await workspaceFile(root, uri);
  const actual = pathToFileURL(path).href;
  deps?.add(actual);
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
  if (!doc || !screen(uri)) return [];
  return parse(doc)
    .symbols(offsetAt(doc, position))
    .map(({ name }) => ({ label: name, kind: CompletionItemKind.Reference }));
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
  if (!doc || !screen(uri)) return null;
  const version = doc.version;
  const source = parse(doc);
  const offset = offsetAt(doc, position);
  const ref = source.referenceAt(offset);
  let other = doc;
  let span;
  if (ref === undefined) span = source.definition(offset);
  else {
    const target = reference(uri, ref);
    if (!target) return null;
    try {
      if (target.uri !== uri) other = await load(target.uri);
      span = target.path.length ? parse(other).locate(target.path) : { start: 0, end: 0 };
    } catch {
      return null;
    }
  }
  if (!span || documents.get(uri) !== doc || doc.version !== version) return null;
  return {
    uri: other.uri,
    range: { start: positionAt(other, span.start), end: positionAt(other, span.end) },
  };
});

const jobs = new Map<string, { timer: NodeJS.Timeout; deps: Set<string> }>();
async function publish(doc: TextDocument, deps: Set<string>) {
  const { uri, version } = doc;
  const range = (start: number, end: number) => ({
    start: positionAt(doc, start),
    end: positionAt(doc, end),
  });
  let diagnostics: Diagnostic[];
  try {
    if (isDsl(uri)) {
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
    } else {
      const findings = await diagnose(parse(doc), uri, async (key) => (await load(key, deps)).getText());
      diagnostics = findings.map((f) => ({
        source: "screen-spec",
        severity: f.warning ? DiagnosticSeverity.Warning : DiagnosticSeverity.Error,
        message: f.message,
        range: range(f.start, f.end),
      }));
    }
  } catch (error) {
    diagnostics = [{ source: "screen-spec", message: String(error), range: range(0, 1) }];
  }
  if (jobs.get(uri)?.deps === deps) await connection.sendDiagnostics({ uri, version, diagnostics });
}

function schedule(doc: TextDocument) {
  const { uri } = doc;
  clearTimeout(jobs.get(uri)?.timer);
  const deps = new Set<string>();
  const timer = setTimeout(() => void publish(doc, deps), isDsl(uri) ? 10 : 150);
  jobs.set(uri, { timer, deps });
}
function refresh(uri: string) {
  for (const [key, { deps }] of jobs) {
    const doc = documents.get(key);
    if (doc && deps.has(uri)) schedule(doc);
  }
}
documents.onDidChangeContent(({ document }) => {
  if (isDsl(document.uri) || screen(document.uri)) schedule(document);
  refresh(document.uri);
});
documents.onDidClose(({ document: { uri } }) => {
  clearTimeout(jobs.get(uri)?.timer);
  if (jobs.delete(uri)) void connection.sendDiagnostics({ uri, diagnostics: [] });
  refresh(uri);
});
connection.onDidChangeWatchedFiles(({ changes }) => changes.forEach(({ uri }) => refresh(uri)));
documents.listen(connection);
connection.listen();
