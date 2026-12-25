// M34.1 experiment. All offsets and slices use UTF-16 code units.
const messages = {
  syntax: "構文を確認してください。引用符、式の続き、閉じ括弧を確認します。",
  type: "型が一致しません。値の型と受け取り側の宣言を確認します。",
  nullable: "値が未確定です。同じ評価内で null でないことを確認してください。",
  duplicate: "名前が重複しています。先の宣言と異なる名前に変更してください。",
  shadow: "外側の値を隠しています。引数または行の名前を変更してください。",
  unbound: "この範囲から参照できない値です。宣言の場所を確認してください。",
  member: "この型に該当する項目がありません。モデル定義を確認してください。",
  action: "未定義の操作です。",
  state: "未定義の状態です。",
  initial: "初期状態を1つ指定してください。",
  cycle: "導出規則の循環を解消してください。",
  readonly: "読み取り専用です。書き込み先を確認してください。",
  key: "安定した行の識別子を指定してください。",
  arity: "操作の引数の数を確認してください。",
  api: "外部契約にない呼び出しです。",
  "unknown-type": "未定義の型です。",
};
const direct = (n, k) => n.children.find((c) => c.kind === k);
function nodes(n, k) {
  const found = [];
  function visit(t) {
    if (t.kind === k) found.push(t);
    else t.children.forEach(visit);
  }
  visit(n);
  return found;
}
function near(name, other) {
  if (Math.abs(name.length - other.length) > 1) return false;
  let i = 0;
  while (i < name.length && name[i] === other[i]) i++;
  if (i === name.length && i === other.length) return false;
  return (
    name.slice(i + Number(name.length >= other.length)) ===
    other.slice(i + Number(other.length >= name.length))
  );
}
function diagnostic(src, err, root) {
  const start = err.offset;
  const rows = src.slice(0, start).split("\n");
  const token = /^\w+|^./u.exec(src.slice(start))?.[0] ?? "";
  let message = messages[err.code] ?? "定義を確認してください。";
  if (err.target) message = `${err.target} が必要ですが、指定された値は ${err.actual} です。`;
  if (root && ["action", "state"].includes(err.code)) {
    const names = nodes(root, err.code === "action" ? "header" : "entry").map((n) => direct(n, "ID").text);
    const suggestions = names.filter((x) => near(token, x));
    if (suggestions.length === 1) message += " 候補は " + suggestions[0] + " です。";
  }
  return {
    code: err.code,
    start,
    end: start + token.length,
    line: rows.length - 1,
    character: rows.at(-1).length,
    related: err.previous,
    message,
  };
}
// Interleave the grammar leaves with the original trivia. Error spans keep
// their original bytes even when the parser saw a whitespace placeholder.
function concrete(root, source, errors) {
  errors.sort((a, b) => a.start - b.start);
  let cursor = 0;
  const leaves = [];
  function gap(end) {
    for (const error of errors) {
      if (error.start < cursor || error.end > end) continue;
      if (cursor < error.start) leaves.push({ kind: "trivia", text: source.slice(cursor, error.start) });
      leaves.push({ kind: "error", text: source.slice(error.start, error.end) });
      cursor = error.end;
    }
    if (cursor < end) leaves.push({ kind: "trivia", text: source.slice(cursor, end) });
    cursor = end;
  }
  function visit(n) {
    if (!n.children.length) {
      gap(n.offset);
      leaves.push(n);
      cursor = n.offset + n.text.length;
    } else n.children.forEach(visit);
    n.end = cursor;
  }
  if (root) visit(root);
  gap(source.length);
  return leaves;
}
function inspect(source, parse, check) {
  let working = source,
    root;
  const errors = [],
    diagnostics = [];
  for (let attempt = 0; attempt <= 4; attempt++) {
    try {
      root = parse(working);
      break;
    } catch (err) {
      if (err.code !== "syntax") throw err;
      const line = working.lastIndexOf("\n", err.offset - 1) + 1;
      const choices = [line];
      if (line) choices.push(working.lastIndexOf("\n", line - 2) + 1);
      let recovered = false;
      if (attempt < 4)
        for (const start of choices) {
          const text = working.slice(start).split(/\r?\n/, 1)[0];
          // Never skip a structural boundary or a line containing two declarations.
          const body = text.trimStart();
          if (!body || /[{}]/.test(body)) continue;
          if (!/^(?:button|label|money)\s+\w+\s+"[^"]*$/.test(body) && !/(?:&&|\|\||=|->)\s*$/.test(body))
            continue;
          const end = start + text.length;
          const continuation = /(?:&&|\|\|)\s*$/.exec(text);
          const offset = start + (continuation?.index ?? text.length - body.length);
          const bad = { code: "syntax", offset };
          diagnostics.push({ ...diagnostic(source, bad), end });
          errors.push({ start: offset, end });
          working = working.slice(0, offset) + " ".repeat(end - offset) + working.slice(end);
          recovered = true;
          break;
        }
      if (!recovered) {
        diagnostics.push(diagnostic(source, err));
        break;
      }
    }
  }
  if (root)
    try {
      check(working, root);
    } catch (err) {
      if (!err.code) throw err;
      diagnostics.push(diagnostic(source, err, root));
    }
  const leaves = concrete(root, source, errors);
  const fields = new Map();
  function index(n, scope) {
    if (n.kind === "view") {
      const item = n.children[0];
      const id = direct(item, "ID");
      const path = [...scope, id.text];
      const label = direct(item, "STR");
      const invoke = direct(item, "invoke");
      if (label)
        fields.set(path.join("."), {
          label: JSON.parse(label.text),
          action: invoke && direct(invoke, "ID").text,
          token: label,
          item,
        });
      scope = path;
    }
    for (const child of n.children) index(child, scope);
  }
  if (root) index(root, []);
  return { source, root, fields, diagnostics, leaves, errors };
}
function format(doc) {
  if (doc.diagnostics.length) throw Error("invalid");
  let depth = 0,
    output = "",
    prior = "",
    gap = "";
  for (const token of doc.leaves) {
    if (token.kind === "trivia") {
      gap += token.text;
      continue;
    }
    const t = token.text;
    if (t === "}") depth--;

    const line = gap.includes("\n");
    if (line || !prior) {
      const prefix = gap.slice(0, gap.lastIndexOf("\n") + 1);
      output += prefix.replace(/^[ \t]+(?=\/\/)/, " ") + "  ".repeat(depth);
    } else {
      const compact =
        /^[.,:)?\]]$/.test(t) || ["(", "[", ".", "!", ".."].includes(prior) || ["(", "[", ".."].includes(t);
      output += compact ? "" : " ";
    }

    output += t;
    if (t === "{") depth++;
    prior = t;
    gap = "";
  }
  return output + gap;
}
function impacted(doc, id) {
  const depends = new Set([id]);
  const references = (n) => nodes(n, "path").some((p) => depends.has(p.text));
  const rules = nodes(doc.root, "rule");
  let changed = true;
  while (changed) {
    changed = false;
    for (const r of rules)
      if (!depends.has(r.text) && references(r)) {
        depends.add(r.text);
        changed = true;
      }
  }
  const actions = nodes(doc.root, "action")
    .filter((a) => {
      const guard = direct(a, "guard");
      return guard && references(guard);
    })
    .map((a) => direct(direct(a, "header"), "ID").text)
    .sort();
  return {
    actions,
    buttons: [...doc.fields]
      .filter(([, f]) => actions.includes(f.action))
      .map(([name]) => name)
      .sort(),
  };
}
function lineRange(src, node) {
  const start = src.lastIndexOf("\n", node.offset - 1) + 1;
  const nl = src.indexOf("\n", node.end);
  const end = nl < 0 ? src.length : nl;
  if (
    !/^[ \t]*$/.test(src.slice(start, node.offset)) ||
    !/^\s*(?:\/\/.*)?\r?$/.test(src.slice(node.end, end)) ||
    src.slice(node.offset, node.end).includes("\n")
  )
    throw Error("readonly");
  return [start, end];
}
function edit(doc, op) {
  const { source, fields, diagnostics, root } = doc;
  if (!root || diagnostics.some((d) => d.code !== "syntax") || (diagnostics.length && op.kind !== "label"))
    throw Error("readonly");
  const item = fields.get(op.id);
  if (op.kind === "label" && item) {
    if (diagnostics.some((d) => source.slice(d.start, d.end).split(/\s+/)[1] === op.id.split(".").at(-1)))
      throw Error("readonly");
    if (
      typeof op.value !== "string" ||
      !op.value.isWellFormed() ||
      [...op.value].some((c) => c.charCodeAt(0) < 32 && !["\n", "\t"].includes(c))
    )
      throw Error("invalid label");
    const { offset, end } = item.token;
    return { start: offset, end, insert: JSON.stringify(op.value) };
  }
  if (op.kind === "condition") {
    const rule = nodes(root, "rule").find((r) => r.text === op.id);
    if (!rule || !/^[A-Za-z_]\w*$/.test(op.value) || ["true", "false", "null"].includes(op.value))
      throw Error("readonly");
    const expr = direct(rule, "expr");
    const raw = source.slice(expr.offset, expr.end);
    if (!/^!?\w+(?:\.\w+)*(?:\s*&&\s*!?\w+(?:\.\w+)*)*$/.test(raw)) throw Error("readonly");
    return { start: expr.end, end: expr.end, insert: " && " + op.value, ...impacted(doc, op.id) };
  }
  if (op.kind === "swap" && item && fields.has(op.with)) {
    if (op.id.split(".").slice(0, -1).join(".") !== op.with.split(".").slice(0, -1).join("."))
      throw Error("readonly");
    const [[start, a], [b, end]] = [item, fields.get(op.with)]
      .map((f) => lineRange(source, f.item))
      .sort((x, y) => x[0] - y[0]);
    if (source.slice(a, b) !== "\n" || /^\s*\/\//.test(source.slice(0, start).split("\n").at(-2) ?? ""))
      throw Error("ambiguous comments or nonadjacent rows");
    return { start, end, insert: source.slice(b, end) + "\n" + source.slice(start, a) };
  }
  throw Error("readonly");
}
// Only a validated STR token changes. Rebuild offsets without mutating the
// current tree: a preview may be cancelled, or compete with another preview.
function relabel(root, { start, end, insert }) {
  const delta = insert.length - (end - start);
  function copy(n) {
    if (n.end <= start) return n;
    return {
      kind: n.kind,
      text: n.offset === start ? insert : n.text,
      offset: n.offset >= end ? n.offset + delta : n.offset,
      children: n.children.map(copy),
    };
  }
  return copy(root);
}
export function editor(source, parse, check) {
  const analyze = (s) => inspect(s, parse, check);
  let doc = analyze(source);
  const pending = new WeakMap(),
    past = [],
    future = [];
  let version = 0;
  function change(next) {
    past.push(doc.source);
    future.length = 0;
    doc = next;
    version++;
  }
  return {
    print: () => doc.leaves.map((t) => t.text).join(""),
    get fields() {
      return new Map([...doc.fields].map(([id, { label, action }]) => [id, { label, action }]));
    },
    get diagnostics() {
      return doc.diagnostics.map((d) => ({ ...d }));
    },
    format() {
      const formatted = format(doc);
      const parsed = analyze(formatted);
      const tokens = (d) => d.leaves.filter((t) => t.kind !== "trivia").map((t) => t.text);
      if (parsed.diagnostics.length || JSON.stringify(tokens(parsed)) !== JSON.stringify(tokens(doc)))
        throw Error("unsafe format");
      return formatted;
    },
    preview(op) {
      const patch = edit(doc, op);
      const { start, end, insert } = patch;
      const updated = doc.source.slice(0, start) + insert + doc.source.slice(end);

      const after =
        op.kind === "label" && !doc.diagnostics.length
          ? inspect(updated, () => relabel(doc.root, patch), check)
          : analyze(updated);
      const broken = (d) => d.diagnostics.map((x) => [x.code, d.source.slice(x.start, x.end), x.line]);
      if (!after.root || JSON.stringify(broken(doc)) !== JSON.stringify(broken(after)))
        throw Error("unsafe change");
      const preview = Object.freeze({ ...patch, removed: doc.source.slice(start, end), version });
      pending.set(preview, after);
      return preview;
    },
    cancel(plan) {
      pending.delete(plan);
    },
    apply(plan) {
      if (!pending.has(plan) || version !== plan.version) throw Error("stale edit");
      change(pending.get(plan));
      pending.delete(plan);
    },
    replace(text) {
      change(analyze(text));
    },
    undo() {
      if (past.length) {
        future.push(doc.source);
        doc = analyze(past.pop());
        version++;
      }
    },
    redo() {
      if (future.length) {
        past.push(doc.source);
        doc = analyze(future.pop());
        version++;
      }
    },
  };
}
