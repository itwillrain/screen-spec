//! Resolve component references before any runtime is constructed.
use super::ir::{arr, literal, obj, q};
use super::{lex, Node, Parser};
use crate::compiler::{error, Type};
use crate::{array_ir, flow::Machine, Diagnostic, Model};
use std::collections::{BTreeMap, HashSet};

type Result<T> = std::result::Result<T, Diagnostic>;

pub(crate) fn try_compile(source: &str) -> Option<Result<String>> {
    if !source.contains("array") && !source.contains("flow") {
        return None;
    }
    let tokens = lex(source).ok()?;
    let mut depth = 0;
    for window in tokens.windows(3) {
        match window[0].text {
            "{" => depth += 1,
            "}" => depth -= 1,
            "flow" | "array"
                if depth == 1
                    && matches!(
                        (window[0].text, window[2].text),
                        ("flow", "{") | ("array", "key")
                    ) =>
            {
                let mut parser = Parser {
                    source,
                    budget: tokens.len().saturating_mul(300),
                    tokens,
                    furthest: 0,
                };
                return Some(compile(&mut parser));
            }
            _ => {}
        }
    }
    None
}

struct Source {
    starts: Vec<usize>,
}
impl Source {
    fn line(&self, offset: usize) -> usize {
        self.starts.partition_point(|&x| x <= offset)
    }
    fn err(&self, node: &Node, code: &'static str) -> Diagnostic {
        error(code, self.line(node.start), node.text)
    }
    fn states<'s>(&self, node: &'s Node) -> Result<Vec<&'s str>> {
        let mut result = vec![];
        let mut initial = None;
        let mut seen = HashSet::new();
        for entry in node.all("entry") {
            let name = entry.id();
            if !seen.insert(name.text) {
                return Err(self.err(name, "duplicate"));
            }
            if entry.get("first").is_some() {
                if initial.replace(name.text).is_some() {
                    return Err(self.err(name, "initial"));
                }
            } else {
                result.push(name.text);
            }
        }
        result.insert(0, initial.ok_or_else(|| self.err(node, "initial"))?);
        Ok(result)
    }
    fn body(&self, node: &Node, header: String) -> (String, usize) {
        let region = node.get("region").unwrap();
        let mut text = header;
        for line in region.text.lines() {
            text.push('\n');
            let mut quoted = false;
            let mut escaped = false;
            for (i, c) in line.char_indices() {
                if !quoted && line[i..].starts_with("//") {
                    break;
                }
                if !escaped && c == '"' {
                    quoted = !quoted;
                }
                escaped = !escaped && c == '\\';
                text.push(c);
            }
        }
        (text, self.line(region.start))
    }
    fn array(&self, node: &Node) -> Result<Model> {
        let ids = node.all("ID");
        let (body, first) = self.body(
            node,
            format!("array {} key {} {}", ids[0].text, ids[1].text, ids[2].text),
        );
        let mut lines = Vec::new();
        let mut extra = Vec::new();
        let mut generated = vec![];
        // Lower only the array-local parenthesized fallback. Never capture a user name.
        let mut used: HashSet<_> = body
            .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
            .map(String::from)
            .collect();
        let mut serial = 0;
        for (index, line) in body.lines().enumerate() {
            let words: Vec<_> = line.split_whitespace().collect();
            if let ["derive", name, "=", "if", flag, "then", left, "??", right, "else", other] =
                words.as_slice()
            {
                if let (Some(a), Some(b)) = (left.strip_prefix('('), right.strip_suffix(')')) {
                    let temp = loop {
                        serial += 1;
                        let id = format!("fallback{serial}");
                        if used.insert(id.clone()) {
                            break id;
                        }
                    };
                    lines.push(format!(
                        "derive {name} = if {flag} then {temp} else {other}"
                    ));
                    extra.push((index, format!("derive {temp} = {a} ?? {b}")));
                    generated.push(temp);
                    continue;
                }
            }
            lines.push(line.to_owned());
        }
        let count = lines.len();
        lines.extend(extra.iter().map(|(_, line)| line.clone()));
        let mut model = Model::compile(&lines.join("\n")).map_err(|mut e| {
            let i = e.line.saturating_sub(1);
            let original = if i >= count { extra[i - count].0 } else { i };
            e.line = if original == 0 {
                self.line(node.start)
            } else {
                first + original - 1
            };
            e
        })?;
        for name in generated {
            model.types.remove(&name);
        }
        Ok(model)
    }
}

fn compile(parser: &mut Parser) -> Result<String> {
    let source = parser.source;
    let src = Source {
        starts: std::iter::once(0)
            .chain(source.match_indices('\n').map(|(i, _)| i + 1))
            .collect(),
    };
    let parsed = parser
        .parse("composed", 0, 0)
        .map_err(|(code, pos)| error(code, src.line(pos), "composition"))?;
    let root = match parsed {
        Some((root, end)) if end == parser.tokens.len() => root,
        _ => {
            let t = parser.tokens.get(parser.furthest);
            return Err(error(
                "syntax",
                src.line(t.map_or(source.len(), |t| t.start)),
                t.map_or("", |t| t.text),
            ));
        }
    };
    for s in root.all("STR") {
        if s.text.chars().any(|c| c < ' ' && c != '\t') {
            return Err(src.err(s, "string"));
        }
    }
    let parts: Vec<_> = root
        .all("part")
        .into_iter()
        .map(|p| &p.children[0])
        .collect();
    let mut flows = BTreeMap::new();
    let mut arrays = BTreeMap::new();
    let mut drafts = BTreeMap::new();
    let mut names = HashSet::new();
    let mut states = vec![];
    let mut actions = vec![];
    for p in &parts {
        match p.kind {
            "state" => {
                if !states.is_empty() {
                    return Err(src.err(p, "duplicate"));
                }
                states = src.states(p)?;
            }
            "flags" => {
                for flag in p.all("flag") {
                    if !names.insert(flag.id().text) {
                        return Err(src.err(flag.id(), "duplicate"));
                    }
                    drafts.insert(flag.id().text, flag.get("truth").unwrap().text);
                }
            }
            "embeddedFlow" | "embeddedArray" | "applyAction" => {
                let id = p.id();
                if !names.insert(id.text) {
                    return Err(src.err(id, "duplicate"));
                }
                if p.kind == "embeddedFlow" {
                    let local = src.states(p.get("state").unwrap())?;
                    let (body, first) =
                        src.body(p, format!("screen {} {}", id.text, local.join(" ")));
                    let machine = Machine::compile(&body).map_err(|mut e| {
                        e.line = if e.line <= 1 {
                            src.line(p.start)
                        } else {
                            first + e.line - 2
                        };
                        e
                    })?;
                    flows.insert(id.text, machine);
                } else if p.kind == "embeddedArray" {
                    arrays.insert(id.text, src.array(p)?);
                }
            }
            _ => {}
        }
    }
    for p in parts.iter().filter(|p| p.kind == "applyAction") {
        let ids = p.all("ID");
        for i in [1, 4] {
            if !states.contains(&ids[i].text) {
                return Err(src.err(ids[i], "state"));
            }
        }
        if !arrays.contains_key(ids[2].text) {
            return Err(src.err(ids[2], "unknown-array"));
        }
        if ids[2].text != ids[3].text {
            return Err(src.err(ids[3], "preview-target"));
        }
        actions.push(obj([
            ("name", q(ids[0].text)),
            ("from", q(ids[1].text)),
            ("array", q(ids[2].text)),
            ("to", q(ids[4].text)),
        ]));
    }
    let mut views = vec![];
    let mut view_ids = HashSet::new();
    for p in &parts {
        let mut group = "null".to_string();
        let mut gate = "null".to_string();
        if p.kind == "panel" {
            if !view_ids.insert(p.id().text.to_owned()) {
                return Err(src.err(p.id(), "duplicate"));
            }
            group = q(p.id().text);
            if let Some(state) = p.get("stateGate") {
                if !states.contains(&state.id().text) {
                    return Err(src.err(state.id(), "state"));
                }
                gate = q(state.id().text);
            }
        }
        for control in p.all("control") {
            let c = &control.children[0];
            let ids = c.all("ID");
            let mut emit = |v: &Node, binding: String| -> Result<()> {
                if !view_ids.insert(v.id().text.to_owned()) {
                    return Err(src.err(v.id(), "duplicate"));
                }
                views.push(obj([
                    ("id", q(v.id().text)),
                    ("label", literal(v.get("STR").unwrap())),
                    ("group", group.clone()),
                    ("when", gate.clone()),
                    ("line", src.line(v.start).to_string()),
                    ("binding", binding),
                ]));
                Ok(())
            };
            if c.kind == "cells" {
                let model = arrays
                    .get(ids[1].text)
                    .ok_or_else(|| src.err(ids[1], "unknown-array"))?;
                if names.contains(ids[0].text) {
                    return Err(src.err(ids[0], "shadow"));
                }
                for input in c.all("cellInput") {
                    let mut args = input.all("ID");
                    if args.len() == 3 {
                        args.extend_from_within(1..3);
                    }
                    for i in [1, 3] {
                        if args[i].text != ids[0].text {
                            return Err(src.err(args[i], "unknown-row"));
                        }
                    }
                    if args[2].text != model.draft {
                        return Err(src.err(args[2], "not-draft"));
                    }
                    if !matches!(
                        model.types.get(args[4].text),
                        Some(Type::Percent | Type::Optional)
                    ) {
                        return Err(src.err(args[4], "type"));
                    }
                    emit(
                        input,
                        arr([
                            q("number"),
                            q(ids[1].text),
                            q(args[2].text),
                            q(args[4].text),
                        ]),
                    )?;
                }
                continue;
            }
            if c.kind == "applyButton" {
                if !parts
                    .iter()
                    .any(|x| x.kind == "applyAction" && x.id().text == ids[1].text)
                {
                    return Err(src.err(ids[1], "action"));
                }
                emit(c, arr([q("apply"), q(ids[1].text)]))?;
                continue;
            }
            let idx = if c.kind == "toggle" { 2 } else { 1 };
            let flow = flows
                .get(ids[idx].text)
                .ok_or_else(|| src.err(ids[idx], "unknown-flow"))?;
            let name = q(ids[idx].text);
            let binding = match c.kind {
                "receivedLabel" => {
                    if !flow.receives(ids[2].text) {
                        return Err(src.err(ids[2], "unknown-received"));
                    }
                    arr([q("label"), name, q(ids[2].text)])
                }
                "toggle" => {
                    if !drafts.contains_key(ids[1].text) {
                        return Err(src.err(ids[1], "not-draft"));
                    }
                    let field = flow
                        .guards
                        .get(ids[3].text)
                        .ok_or_else(|| src.err(ids[3], "unknown-rule"))?;
                    arr([q("checkbox"), name, q(ids[1].text), q(field)])
                }
                "flowButton" => {
                    let arg = flow
                        .bool_argument(ids[2].text)
                        .ok_or_else(|| src.err(ids[2], "input-signature"))?;
                    if !drafts.contains_key(ids[3].text) {
                        return Err(src.err(ids[3], "not-draft"));
                    }
                    arr([q("input"), name, q(ids[2].text), q(arg), q(ids[3].text)])
                }
                _ => unreachable!(),
            };
            emit(c, binding)?;
        }
    }
    let flows = flows
        .into_iter()
        .map(|(name, m)| m.to_ir().map(|ir| arr([q(name), ir])))
        .collect::<Result<Vec<_>>>()?;
    Ok(obj([
        ("format", q("composition-v1")),
        ("name", q(root.id().text)),
        ("title", literal(root.get("STR").unwrap())),
        ("states", arr(states.into_iter().map(q))),
        (
            "drafts",
            arr(drafts
                .into_iter()
                .map(|(name, value)| arr([q(name), value.to_owned()]))),
        ),
        ("arrays", arr(arrays.values().map(array_ir::encode))),
        ("flows", arr(flows)),
        ("views", arr(views)),
        ("actions", arr(actions)),
    ]))
}
