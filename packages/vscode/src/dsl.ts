import { Navigation } from "./navigation.js";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline";

const messages: Record<string, string> = {
  "unknown-received": "copy で受け取る項目を指定してください",
  "unknown-flow": "フローが未定義です",
  "unknown-rule": "条件が未定義です",
  "unknown-array": "配列が未定義です",
  "unknown-row": "行の名前を確認してください",
  "not-draft": "編集可能な下書きを指定してください",
  "input-signature": "真偽値を受け取る入力を指定してください",
  "duplicate-write": "同じ操作で項目を複数回更新しています",
  "unknown-name": "参照先の名前が未定義です",
  "unknown-field": "項目が未定義です",
  syntax: "構文を確認してください",
  action: "呼び出し先の操作が未定義です",
  state: "状態が未定義です",
  initial: "初期状態を一つ指定してください",
  duplicate: "名前が重複しています",
  shadow: "外側の名前と重複しています",
  nullable: "値が存在する条件を確認してください",
  member: "メンバーが未定義です",
  type: "型を確認してください",
  key: "行キーを確認してください",
  api: "外部操作の read / change 区分が未設定です（SCREEN_SPEC_EFFECTS）",
  policy: "変更操作には concurrency reject が必要です",
  unknown: "結果不明時の処理を確認してください",
  limit: "解析の上限を超えました",
};
type Symbol = { name: string; start: number; end: number };
type Finding = { code: string; message: string; start: number; end: number };
class DslSource {
  issue?: Finding;
  private actions: Symbol[] = [];
  private buttons: Symbol[] = [];
  private index?: Navigation;
  private get navigation() {
    return (this.index ??= new Navigation(this.text, this.actions, !!this.issue));
  }
  constructor(
    private readonly text: string,
    reply: string,
  ) {
    const [code, ...items] = reply.split(" ");
    const bytes = Buffer.from(text);
    if (code !== "ok") {
      const start = bytes.toString("utf8", 0, Number(items[0])).length;
      const token =
        /^[A-Za-z_][A-Za-z_0-9]*/.exec(text.slice(start))?.[0] ??
        String.fromCodePoint(text.codePointAt(start) ?? 0);
      this.issue = {
        code,
        message: messages[code] ?? code,
        start,
        end: Math.min(text.length, start + token.length),
      };

      return;
    }
    // Convert UTF-8 positions in source order, without rescanning each prefix.
    let byte = 0,
      offset = 0;
    const entries = items.map((item) => item.split(":")).sort((a, b) => Number(a[1]) - Number(b[1]));
    for (const [kind, position, name] of entries) {
      offset += bytes.toString("utf8", byte, Number(position)).length;
      byte = Number(position);
      (kind === "d" ? this.actions : this.buttons).push({ name, start: offset, end: offset + name.length });
    }
  }
  private button(offset: number) {
    return this.buttons.find((b) => b.start <= offset && offset <= b.end);
  }
  suggestions(offset: number) {
    if (this.button(offset)) return this.actions.map((a) => ({ name: a.name, kind: "action" }));
    return this.navigation.suggestions(offset);
  }
  completions(offset: number) {
    return this.suggestions(offset).map((x) => x.name);
  }
  callAt(offset: number) {
    return this.navigation.callAt(offset);
  }
  definition(offset: number) {
    if (this.issue) return;
    const b = this.button(offset);
    const a = b && this.actions.find((a) => a.name === b.name);
    return a ? { start: a.start, end: a.end } : this.navigation.definition(offset);
  }
}

type Task = { resolve: (s: string) => void; reject: (error: Error) => void };
function contracts() {
  const raw: unknown = JSON.parse(process.env.SCREEN_SPEC_EFFECTS ?? "{}");
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new Error("SCREEN_SPEC_EFFECTS must be a JSON object");
  return Object.entries(raw).map(([key, value]) => {
    if (!/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/.test(key) || (value !== "read" && value !== "change"))
      throw new Error("Invalid SCREEN_SPEC_EFFECTS");
    return key + "=" + value;
  });
}
export class DslService {
  constructor(private readonly directory = __dirname) {}
  private worker?: ChildProcessWithoutNullStreams;
  private pending: Task[] = [];
  private cache = new WeakMap<object, { version: number; result: Promise<DslSource> }>();
  private start() {
    const bin = join(
      this.directory,
      "native",
      "release",
      process.platform === "win32" ? "screen-editor.exe" : "screen-editor",
    );
    const child = spawn(bin, contracts(), { windowsHide: true });
    this.worker = child;
    const stop = () => {
      if (this.worker === child) this.dispose();
    };
    child.once("error", stop);
    child.stdin.on("error", stop);
    child.once("close", stop);
    child.stderr.resume();
    createInterface({ input: child.stdout }).on("line", (line) => {
      if (this.worker === child) this.pending.shift()?.resolve(line);
    });
    return child;
  }
  async inspect(text: string) {
    const bytes = Buffer.from(text);
    if (bytes.length > 4 * 1024 * 1024) throw new Error("Screen Spec: 4 MiB を超える文書は解析できません");
    const child = this.worker ?? this.start();
    const response = await new Promise<string>((resolve, reject) => {
      this.pending.push({ resolve, reject });
      const header = Buffer.alloc(4);
      header.writeUInt32LE(bytes.length);
      child.stdin.write(Buffer.concat([header, bytes]));
    });
    return new DslSource(text, response);
  }
  source(doc: { version: number; getText(): string }) {
    const prev = this.cache.get(doc);
    if (prev?.version === doc.version) return prev.result;
    const result = this.inspect(doc.getText());
    this.cache.set(doc, { version: doc.version, result });
    return result;
  }
  dispose() {
    this.worker?.kill();
    this.worker = undefined;
    this.cache = new WeakMap();
    for (const task of this.pending.splice(0))
      task.reject(new Error("Screen Spec の解析器を起動できません。pnpm build:vscode を確認してください"));
  }
}
