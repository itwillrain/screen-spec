import { validateSpec, type DocumentLoader, type ValidationIssue } from "@screen-spec/core";
import { isMap, isScalar, isSeq, parseDocument } from "yaml";

interface Span {
  start: number;
  end: number;
}
interface SymbolLocation extends Span {
  name: string;
}
interface Value extends Span {
  path: string[];
  value: string;
}
const pointer = (s: string) =>
  s
    .slice(1)
    .split("/")
    .map((x) => x.replaceAll("~1", "/").replaceAll("~0", "~"));

export function reference(base: string, ref: string) {
  const index = ref.indexOf("#");
  const file = index < 0 ? ref : ref.slice(0, index);
  const fragment = index < 0 ? "" : ref.slice(index + 1);
  if (/^(?:[a-z][a-z0-9+.-]*:|[/\\])/i.test(file) || (fragment && !fragment.startsWith("/"))) return;
  try {
    const uri = new URL(file, base);
    if (uri.protocol !== "file:" || uri.host || uri.search) return;
    return { uri: uri.href, path: fragment ? pointer(fragment) : [] };
  } catch {
    return;
  }
}

// YAML ranges and VS Code offsets both use UTF-16. Never expand aliases to build the index.
export class ScreenSource {
  private readonly keys = new Map<string, SymbolLocation>();
  private readonly groups = new Map<string, SymbolLocation[]>();
  private readonly values: Value[] = [];
  private readonly syntax?: Span;
  constructor(readonly text: string) {
    const doc = parseDocument(text, { prettyErrors: false, logLevel: "silent" });
    const error = doc.errors[0];
    if (error) this.syntax = { start: error.pos[0], end: error.pos[1] };
    this.index(doc.contents, []);
  }
  private index(node: unknown, path: string[]) {
    if (isMap(node)) {
      for (const { key, value } of node.items) {
        if (!isScalar(key) || !key.range) continue;
        const name = String(key.value);
        const next = [...path, name];
        const location = { name, start: key.range[0], end: key.range[1] };
        this.keys.set(JSON.stringify(next), location);
        if (path.length === 2 && path[0] === "screen") {
          const list = this.groups.get(path[1]) ?? [];
          list.push(location);
          this.groups.set(path[1], list);
        }
        this.index(value, next);
      }
    } else if (isSeq(node)) {
      node.items.forEach((item, i) => this.index(item, [...path, String(i)]));
    } else if (isScalar(node) && node.range) {
      this.values.push({ path, value: String(node.value ?? ""), start: node.range[0], end: node.range[1] });
    }
  }
  locate(path: string[]) {
    return this.keys.get(JSON.stringify(path));
  }
  private at(offset: number) {
    return this.values.find((v) => v.start <= offset && offset <= v.end);
  }
  referenceAt(offset: number) {
    const v = this.at(offset);
    if (v?.path.at(-1) === "$ref") return v.value;
  }
  private context(offset: number) {
    const v = this.at(offset);
    if (!v || v.path[0] !== "screen") return;
    const key = v.path.at(-1);
    const group = v.path[1];
    if (key === "eventId" || (v.path.at(-2) === "events" && group !== "events"))
      return { kind: "events", name: v.value };
    if (group === "transitions" && key === "trigger") return { kind: "events", name: v.value.split(".")[0] };
    if (key === "target" || key === "field" || (v.path.at(-2) === "fields" && group === "layout"))
      return { kind: "fields", name: v.value };
    if (key === "when" || key?.endsWith("When") || group === "apiBindings") {
      for (const match of this.text.slice(v.start, v.end).matchAll(/\bfields\.([\w-]*)/g)) {
        const start = v.start + match.index + 7;
        if (start <= offset && offset <= start + match[1].length) return { kind: "fields", name: match[1] };
      }
    }
  }
  symbols(offset: number) {
    const ctx = this.context(offset);
    if (!ctx) return [];
    return this.groups.get(ctx.kind) ?? [];
  }
  definition(offset: number) {
    const ctx = this.context(offset);
    if (ctx) return this.locate(["screen", ctx.kind, ctx.name]);
  }
  diagnosticRange(issue: ValidationIssue): Span {
    const path = pointer(issue.path);
    if (issue.stage === "raw" && this.syntax) return this.syntax;
    if (issue.stage === "analyze" && path.length === 2) {
      const key = path[1];
      // Core reports the owning symbol. Prefer a referenced scalar when the
      // message identifies it, otherwise keep the owning definition as fallback.
      const referenceValue = this.values.find((v) => {
        const [, group, owner] = v.path;
        if (!v.value || !issue.message.includes(JSON.stringify(v.value))) return false;
        if (group === "events" && owner === key)
          return ["from", "to", "target"].includes(v.path.at(-1) ?? "");
        return group === "layout" && v.path.at(-2) === "fields" && issue.message.includes("layout");
      });
      if (referenceValue) return referenceValue;
      if (issue.message.includes("eventId")) {
        const value = this.values.find(
          (v) => v.path[1] === "fields" && v.path[2] === key && v.path[3] === "eventId",
        );
        if (value) return value;
      }
      for (const group of ["fields", "events", "states", "apiBindings"]) {
        const found = this.locate(["screen", group, key]);
        if (found) return found;
      }
    }
    while (path.length) {
      const key = this.locate(path);
      if (key) return key;
      path.pop();
    }
    return { start: 0, end: 1 };
  }
}
export async function diagnose(source: ScreenSource, uri: string, load: DocumentLoader) {
  const result = await validateSpec(source.text, uri, load);
  const item = (issue: ValidationIssue, warning: boolean) => ({
    ...source.diagnosticRange(issue),
    warning,
    message: "[" + issue.stage + "] " + issue.message,
  });
  return [...result.issues.map((i) => item(i, false)), ...result.warnings.map((i) => item(i, true))];
}
