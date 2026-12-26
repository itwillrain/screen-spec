//! Lower the validated tree once. The host supplies the external effect contracts.
use super::{checked, finding, Checked, Finding, HashMap, Node, Signature};

// Only grammar-checked identifiers and constant tags pass through q.
// Source string literals already carry quotes and JSON-compatible escapes.
pub(super) fn q(id: &str) -> String {
    format!("\"{id}\"")
}
pub(super) fn arr(parts: impl IntoIterator<Item = String>) -> String {
    format!("[{}]", parts.into_iter().collect::<Vec<_>>().join(","))
}
pub(super) fn obj<const N: usize>(fields: [(&str, String); N]) -> String {
    let entries = fields
        .into_iter()
        .map(|(k, v)| format!("{}:{v}", q(k)))
        .collect::<Vec<_>>();
    format!("{{{}}}", entries.join(","))
}
fn opt(n: Option<&Node>, f: fn(&Node) -> String) -> String {
    n.map_or_else(|| "null".into(), f)
}
pub(super) fn literal(n: &Node) -> String {
    n.text.replace('\t', "\\t")
}
fn id(n: &Node) -> String {
    q(n.id().text)
}
fn path(n: &Node) -> String {
    arr(n.all("ID").iter().map(|v| q(v.text)))
}
fn value(n: &Node) -> String {
    let c = &n.children;
    match n.kind {
        "literal" if n.text == "null" => arr([q("null")]),
        "literal" => literal(n),
        "path" => arr([q("get"), path(n)]),
        "expr" | "term" if c.len() > 1 => arr([
            q(if n.kind == "expr" { "or" } else { "and" }),
            arr(std::iter::once(value(&c[0]))
                .chain(c[1..].iter().map(|tail| value(&tail.children[1])))),
        ]),
        "comparison" if c.len() > 1 => {
            let cmp = &c[1].children;
            if cmp[1].kind == "interval" {
                arr([
                    q("in"),
                    value(&c[0]),
                    value(&cmp[1].children[0]),
                    value(&cmp[1].children[2]),
                ])
            } else {
                arr([q(cmp[0].text), value(&c[0]), value(&cmp[1])])
            }
        }
        "unary" if c.len() == 2 => arr([q("not"), value(&c[1])]),
        "atom" if n.get("quantifier").is_some() => arr([
            q(n.get("quantifier").unwrap().text),
            value(&c[0]),
            id(n),
            value(n.get("expr").unwrap()),
        ]),
        "atom" if c.len() > 1 => value(&c[1]),
        "expr" | "term" | "comparison" | "atom" | "unary" => value(&c[0]),
        _ => unreachable!("unexpected expression node {}", n.kind),
    }
}
fn args(n: &Node) -> String {
    arr(n
        .get("args")
        .into_iter()
        .flat_map(|a| a.all("expr"))
        .map(value))
}
fn invoke(n: &Node) -> String {
    obj([
        ("name", id(n)),
        ("args", args(n.get("actual").unwrap_or(n))),
    ])
}
fn effect(n: &Node) -> String {
    if let Some(p) = n.get("path") {
        arr([q("set"), path(p), value(n.get("expr").unwrap())])
    } else if let Some(i) = n.get("invoke") {
        arr([q("run"), invoke(i)])
    } else {
        arr([q("show"), literal(n.get("STR").unwrap())])
    }
}
fn outcome(n: &Node) -> String {
    obj([
        ("to", opt(n.get("transition"), id)),
        (
            "effects",
            arr(n
                .get("effects")
                .unwrap_or(n)
                .children
                .iter()
                .filter(|x| x.kind == "effect")
                .map(effect)),
        ),
    ])
}
fn call(n: &Node, sig: &Signature) -> String {
    let policy = n.get("policy").unwrap();
    let branch = |kind| outcome(n.get(kind).unwrap().get("outcome").unwrap());
    obj([
        (
            "api",
            q(&n.get("path")
                .unwrap()
                .all("ID")
                .iter()
                .map(|x| x.text)
                .collect::<Vec<_>>()
                .join(".")),
        ),
        ("args", args(n)),
        ("resultType", q(sig.result)),
        ("mode", q(policy.get("mode").unwrap().text)),
        (
            "key",
            opt(policy.get("scope").and_then(|x| x.get("path")), path),
        ),
        (
            "pending",
            opt(n.get("pending").and_then(|x| x.get("transition")), id),
        ),
        ("success", branch("success")),
        ("failure", branch("fallback")),
        (
            "errors",
            arr(n
                .all("special")
                .into_iter()
                .map(|x| arr([id(x), outcome(x.get("outcome").unwrap())]))),
        ),
        (
            "unknown",
            opt(n.get("unknown").and_then(|x| x.get("outcome")), outcome),
        ),
    ])
}
fn action(n: &Node, signatures: &HashMap<usize, Signature>) -> String {
    let h = n.get("header").unwrap();
    obj([
        ("name", id(h)),
        (
            "from",
            arr(h
                .get("sources")
                .unwrap()
                .all("ID")
                .into_iter()
                .map(|x| q(x.text))),
        ),
        ("params", arr(h.all("param").into_iter().map(id))),
        (
            "guard",
            opt(n.get("guard").and_then(|g| g.get("expr")), value),
        ),
        ("start", outcome(n.get("body").unwrap_or(n))),
        (
            "call",
            n.get("body")
                .and_then(|b| b.get("call"))
                .map_or_else(|| "null".into(), |c| call(c, &signatures[&c.start])),
        ),
    ])
}
fn view(n: &Node, lines: &[usize]) -> String {
    let v = &n.children[0];
    let options = v.get("options").map_or_else(Vec::new, |o| o.all("option"));
    let event = |name: &str| {
        opt(
            options
                .iter()
                .find(|o| o.children[0].text == name)
                .and_then(|o| o.get("invoke")),
            invoke,
        )
    };
    let kind = match v.kind {
        "input" => v.get("widget").unwrap().text,
        "repeat" => "repeat",
        _ => v.children[0].text,
    };
    obj([
        ("kind", q(kind)),
        ("id", id(v)),
        ("line", lines.partition_point(|&i| i <= v.start).to_string()),
        ("label", opt(v.get("STR"), literal)),
        (
            "when",
            opt(v.get("visible").and_then(|w| w.get("expr")), value),
        ),
        ("bind", opt(v.get("path"), path)),
        (
            "keys",
            arr(v
                .get("rowKey")
                .into_iter()
                .flat_map(|k| k.all("path"))
                .map(path)),
        ),
        ("value", opt(v.get("value").unwrap_or(v).get("expr"), value)),
        ("click", opt(v.get("invoke"), invoke)),
        ("change", event("change")),
        ("enter", event("enter")),
        (
            "range",
            opt(options.iter().find_map(|o| o.get("interval")), |i| {
                arr(i.all("unary").into_iter().map(value))
            }),
        ),
        (
            "children",
            arr(v
                .get("children")
                .into_iter()
                .flat_map(|c| c.children.iter().filter(|x| x.kind == "view"))
                .map(|child| view(child, lines))),
        ),
    ])
}
/// Versioned JSON for the Runtime. No file access, network calls or source evaluation.
pub fn compile_screen_ir<'a>(
    source: &str,
    contract: impl Fn(&str) -> Option<Signature<'a>>,
) -> Result<String, Finding> {
    encode(
        source,
        checked(source, contract).map_err(|e| finding(source, e))?,
    )
}
pub(super) fn encode(source: &str, checked: Checked) -> Result<String, Finding> {
    let Checked {
        screen,
        root,
        signatures,
    } = checked;
    for token in root.all("NUM") {
        if token
            .text
            .parse::<u64>()
            .map_or(true, |n| n > 9_007_199_254_740_991)
        {
            return Err(finding(source, ("integer", token.start)));
        }
    }
    for s in root.all("STR") {
        if s.text.chars().any(|c| c < ' ' && c != '\t') {
            return Err(finding(source, ("string", s.start)));
        }
    }
    let offsets: Vec<_> = std::iter::once(0)
        .chain(source.match_indices('\n').map(|(i, _)| i + 1))
        .collect();
    let lines = offsets.as_slice();
    let states = root.all("entry");
    let field = |f: &Node| {
        obj([
            ("name", id(f)),
            ("type", {
                let ty = f.get("type").unwrap();
                q(&format!(
                    "{}{}{}",
                    ty.id().text,
                    if ty.get("array").is_some() { "[]" } else { "" },
                    if ty.get("nullable").is_some() {
                        "?"
                    } else {
                        ""
                    }
                ))
            }),
            (
                "init",
                opt(f.get("init").and_then(|i| i.get("literal")), literal),
            ),
        ])
    };
    Ok(obj([
        ("version", "1".into()),
        ("name", q(screen.name)),
        ("title", literal(root.get("STR").unwrap())),
        (
            "initial",
            states
                .iter()
                .find(|x| x.get("first").is_some())
                .map_or_else(|| q(""), |n| id(n)),
        ),
        ("states", arr(states.into_iter().map(id))),
        (
            "models",
            arr(root.all("model").into_iter().map(|m| {
                obj([
                    ("name", id(m)),
                    ("fields", arr(m.all("field").into_iter().map(field))),
                ])
            })),
        ),
        (
            "data",
            arr(root
                .all("data")
                .into_iter()
                .flat_map(|d| d.all("field"))
                .map(field)),
        ),
        (
            "rules",
            arr(root
                .all("rule")
                .into_iter()
                .map(|r| obj([("name", id(r)), ("expr", value(r.get("expr").unwrap()))]))),
        ),
        (
            "views",
            arr(root.all("view").into_iter().map(|child| view(child, lines))),
        ),
        (
            "actions",
            arr(root
                .all("action")
                .into_iter()
                .map(|a| action(a, &signatures))),
        ),
    ]))
}
