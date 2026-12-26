//! Structural analysis and lowering for the screen handoff.
mod check;
mod composition;
pub(crate) use composition::try_compile;
mod contracts;
pub use contracts::Contracts;
mod ir;
pub use check::Signature;
pub use ir::compile_screen_ir;
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

#[derive(Debug)]
pub struct Finding {
    pub code: &'static str,
    pub byte: usize,
    pub line: usize,
    pub character: usize,
}
#[derive(Debug, Default)]
pub struct Screen<'s> {
    pub name: &'s str,
    pub keys: Vec<Vec<String>>,
    pub actions: Vec<&'s str>,
    pub triggers: Vec<(&'s str, &'s str)>,
}
type Error = (&'static str, usize);
type Result<T> = std::result::Result<T, Error>;
#[derive(Clone, Copy)]
struct Token<'s> {
    text: &'s str,
    start: usize,
}
fn lex(s: &str) -> Result<Vec<Token<'_>>> {
    let mut out = vec![];
    let mut i = 0;
    let bytes = s.as_bytes();
    while i < s.len() {
        let start = i;
        let rest = &s[i..];
        if rest.starts_with("//") {
            i += rest.find(['\r', '\n']).unwrap_or(rest.len());
            continue;
        }
        let b = bytes[i];
        i += 1;
        match b {
            b'"' => loop {
                match bytes.get(i) {
                    Some(b'"') => {
                        i += 1;
                        break;
                    }
                    Some(b'\\') if matches!(bytes.get(i + 1), Some(b'n' | b't' | b'"' | b'\\')) => {
                        i += 2
                    }
                    None | Some(b'\\' | b'\n' | b'\r') => return Err(("syntax", start)),
                    _ => i += 1,
                }
            },
            b'a'..=b'z' | b'A'..=b'Z' | b'_' => {
                while i < s.len() && (bytes[i].is_ascii_alphanumeric() || bytes[i] == b'_') {
                    i += 1
                }
            }
            b'0'..=b'9' => {
                while i < s.len() && bytes[i].is_ascii_digit() {
                    i += 1
                }
                if b == b'0' && i > start + 1 {
                    return Err(("syntax", start));
                }
            }
            _ if b.is_ascii_whitespace() => continue,
            _ if ["->", "=>", "==", "!=", "<=", ">=", "..", "||", "&&"]
                .iter()
                .any(|x| rest.starts_with(x)) =>
            {
                i += 1
            }
            _ if b"{}(),.:?!<>=[]".contains(&b) && b.is_ascii() => {}
            _ => return Err(("syntax", start)),
        }
        out.push(Token {
            text: &s[start..i],
            start,
        });
    }
    Ok(out)
}
#[derive(Debug)]
struct Node<'s> {
    kind: &'static str,
    text: &'s str,
    start: usize,
    children: Vec<Node<'s>>,
}
impl<'s> Node<'s> {
    fn get(&self, k: &str) -> Option<&Self> {
        self.children.iter().find(|c| c.kind == k)
    }
    fn id(&self) -> &Self {
        self.get("ID").expect("identifier in production")
    }
    fn all(&self, k: &str) -> Vec<&Self> {
        let mut v = Vec::new();
        self.collect(k, &mut v);
        v
    }
    fn collect<'a>(&'a self, k: &str, v: &mut Vec<&'a Self>) {
        if self.kind == k {
            v.push(self)
        } else {
            for c in &self.children {
                c.collect(k, v)
            }
        }
    }
}
type Rules = HashMap<&'static str, Vec<Vec<&'static str>>>;
fn rules() -> &'static Rules {
    static RULES: OnceLock<Rules> = OnceLock::new();
    RULES.get_or_init(|| {
        include_str!("screen.ebnf")
            .lines()
            .map(|line| {
                let (k, v) = line.split_once(" = ").unwrap();
                (
                    k,
                    v.split(" | ")
                        .map(|seq| seq.split_ascii_whitespace().collect())
                        .collect(),
                )
            })
            .collect()
    })
}
struct Parser<'s> {
    components: bool,
    source: &'s str,
    tokens: Vec<Token<'s>>,
    furthest: usize,
    budget: usize,
}
impl<'s> Parser<'s> {
    // Bound speculative work and nesting independently of source size.
    fn parse(
        &mut self,
        k: &'static str,
        p: usize,
        depth: usize,
    ) -> Result<Option<(Node<'s>, usize)>> {
        self.furthest = self.furthest.max(p);
        let Some(t) = self.tokens.get(p).copied() else {
            return Ok(None);
        };
        if depth > 100 || self.budget == 0 {
            return Err(("limit", t.start));
        }
        self.budget -= 1;
        // Let the line-oriented component compilers own their bodies. Braces
        // inside strings and comments have already been handled by the lexer.
        if k == "region" {
            let mut level = 0;
            for (end, token) in self.tokens.iter().enumerate().skip(p) {
                match token.text {
                    "{" => level += 1,
                    "}" if level == 0 => {
                        if end == p {
                            return Ok(None);
                        }
                        return Ok(Some((
                            Node {
                                kind: k,
                                start: t.start,
                                text: &self.source[t.start..token.start],
                                children: vec![],
                            },
                            end,
                        )));
                    }
                    "}" => level -= 1,
                    _ => {}
                }
            }
            return Err(("syntax", t.start));
        }
        let starts = t.text.as_bytes()[0];
        // Terminals dominate speculative parses. Avoid a grammar hash lookup for each one.
        let production = if k.starts_with('"') {
            None
        } else {
            rules().get(k)
        };
        let Some(alts) = production else {
            let yes = match k {
                "STR" => starts == b'"',
                "NUM" => starts.is_ascii_digit(),
                "ID" => {
                    (starts.is_ascii_alphabetic() || starts == b'_')
                        && !matches!(t.text, "true" | "false" | "null")
                }
                _ => k.trim_matches('"') == t.text,
            };
            return Ok(yes.then(|| {
                (
                    Node {
                        kind: k,
                        text: t.text,
                        start: t.start,
                        children: vec![],
                    },
                    p + 1,
                )
            }));
        };
        // Leave the quantifier suffix for the enclosing atom.
        if k == "access"
            && self
                .tokens
                .get(p + 1)
                .is_some_and(|x| matches!(x.text, "all" | "any"))
            && self.tokens.get(p + 2).is_some_and(|x| x.text == "(")
        {
            return Ok(None);
        }
        let mut best = None;
        let extension = match k {
            "member" if self.components => rules().get("component"),
            "view" if self.components => rules().get("componentView"),
            _ => None,
        };
        'alt: for seq in alts.iter().chain(extension.into_iter().flatten()) {
            // A required leading literal can reject a branch without allocating a node.
            let first = seq[0];
            if first.starts_with('"')
                && first.ends_with('"')
                && &first[1..first.len() - 1] != t.text
            {
                continue;
            }
            let mut pos = p;
            let mut children = vec![];
            for symbol in seq {
                let base = symbol.trim_end_matches(['?', '*', '+']);
                let mark = &symbol[base.len()..];
                let begin = pos;
                while let Some((node, end)) = self.parse(base, pos, depth + 1)? {
                    children.push(node);
                    pos = end;
                    if !matches!(mark, "+" | "*") {
                        break;
                    }
                }
                if pos == begin && !matches!(mark, "?" | "*") {
                    continue 'alt;
                }
            }
            if best.as_ref().is_none_or(|(_, end)| *end < pos) {
                let last = self.tokens[pos - 1];
                best = Some((
                    Node {
                        kind: k,
                        text: &self.source[t.start..last.start + last.text.len()],
                        start: t.start,
                        children,
                    },
                    pos,
                ));
            }
        }
        Ok(best)
    }
}
pub fn analyze(s: &str) -> std::result::Result<Screen<'_>, Finding> {
    analyze_typed(s, |_| None)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Effect {
    Read,
    Change,
}

/// The host classifies external operations. Never infer effects from their names.
pub fn analyze_with_contract(
    s: &str,
    contract: impl Fn(&str) -> Option<Effect>,
) -> std::result::Result<Screen<'_>, Finding> {
    compile(s, |_, name| contract(name))
        .map(|(screen, _)| screen)
        .map_err(|err| finding(s, err))
}
pub fn analyze_typed<'s, 'a>(
    s: &'s str,
    contract: impl Fn(&str) -> Option<Signature<'a>>,
) -> std::result::Result<Screen<'s>, Finding> {
    checked(s, contract)
        .map(|checked| checked.screen)
        .map_err(|err| finding(s, err))
}
struct Checked<'s, 'a> {
    screen: Screen<'s>,
    root: Node<'s>,
    signatures: HashMap<usize, Signature<'a>>,
}
fn checked<'s, 'a>(
    s: &'s str,
    contract: impl Fn(&str) -> Option<Signature<'a>>,
) -> Result<Checked<'s, 'a>> {
    let mut signatures = HashMap::new();
    let (screen, root) = compile(s, |offset, path| {
        let sig = contract(path)?;
        signatures.insert(offset, sig);
        Some(sig.effect)
    })?;
    check::check(&root, &signatures)?;
    Ok(Checked {
        screen,
        root,
        signatures,
    })
}
fn finding(s: &str, (code, byte): Error) -> Finding {
    let prefix = &s[..byte];
    Finding {
        code,
        byte,
        line: prefix.matches('\n').count(),
        character: prefix.rsplit('\n').next().unwrap().encode_utf16().count(),
    }
}
fn compile(
    s: &str,
    mut contract: impl FnMut(usize, &str) -> Option<Effect>,
) -> Result<(Screen<'_>, Node<'_>)> {
    let tokens = lex(s)?;
    let mut parser = Parser {
        components: false,
        source: s,
        budget: tokens.len().saturating_mul(300),
        tokens,
        furthest: 0,
    };
    if let Some((root, end)) = parser.parse("screen", 0, 0)? {
        if end == parser.tokens.len() {
            return validate(root, &mut contract, false);
        }
    }
    Err((
        "syntax",
        parser
            .tokens
            .get(parser.furthest)
            .map_or(s.len(), |t| t.start),
    ))
}
fn validate<'s>(
    root: Node<'s>,
    mut contract: impl FnMut(usize, &str) -> Option<Effect>,
    stateless: bool,
) -> Result<(Screen<'s>, Node<'s>)> {
    let resolved = resolve(&root, stateless)?;
    for call in root.all("call") {
        let api = call.get("path").unwrap();
        let name = api
            .all("ID")
            .iter()
            .map(|id| id.text)
            .collect::<Vec<_>>()
            .join(".");
        let effect = contract(call.start, &name).ok_or(("api", api.start))?;
        let mode = call.get("policy").unwrap().get("mode").unwrap();
        if effect == Effect::Change && mode.text != "reject" {
            return Err(("policy", mode.start));
        }
        match (effect, call.get("unknown")) {
            (Effect::Change, None) => return Err(("unknown", api.start)),
            (Effect::Read, Some(outcome)) => return Err(("unknown", outcome.start)),
            _ => {}
        }
        let mut codes = HashSet::new();
        for branch in call.all("special") {
            if !codes.insert(branch.id().text) {
                return Err(("duplicate", branch.id().start));
            }
        }
    }
    Ok((resolved, root))
}
type Names<'s> = HashMap<&'s str, &'s str>;
type Facts<'s> = HashSet<&'s str>;
fn fields<'s>(n: &Node<'s>) -> Result<Names<'s>> {
    let mut map = Names::new();
    for f in n.all("field") {
        let id = f.id();
        if map.insert(id.text, f.get("type").unwrap().text).is_some() {
            return Err(("duplicate", id.start));
        }
    }
    Ok(map)
}
// Only direct non-null checks and named positive conditions provide evidence.
fn facts<'s>(n: &Node<'s>, known: &HashMap<&str, Facts<'s>>) -> Facts<'s> {
    match n.kind {
        "expr" | "term" => {
            let mut set = facts(&n.children[0], known);
            for tail in &n.children[1..] {
                let rhs = facts(&tail.children[1], known);
                if n.kind == "term" {
                    set.extend(rhs)
                } else {
                    set.retain(|x| rhs.contains(x))
                }
            }
            set
        }
        "comparison" if n.get("compare").is_some() => {
            let cmp = n.get("compare").unwrap();
            if cmp.children[0].text == "!=" && cmp.children[1].text == "null" {
                if let Some(path) = n.children[0].children[0].get("path") {
                    if path.children.len() == 1 {
                        return HashSet::from([path.id().text]);
                    }
                }
            }
            Facts::new()
        }
        "atom" if n.get("expr").is_some() && n.get("path").is_none() => {
            facts(n.get("expr").unwrap(), known)
        }
        "path" => known.get(n.text).cloned().unwrap_or_default(),
        _ if n.children.len() == 1 => facts(&n.children[0], known),
        _ => Facts::new(),
    }
}
fn resolve<'s>(root: &Node<'s>, stateless: bool) -> Result<Screen<'s>> {
    let mut screen = Screen {
        name: root.id().text,
        ..Screen::default()
    };
    let mut models = HashMap::new();
    for m in root.all("model") {
        if models.insert(m.id().text, fields(m)?).is_some() {
            return Err(("duplicate", m.id().start));
        }
    }
    let mut values = Names::new();
    for d in root.all("data") {
        for (name, t) in fields(d)? {
            if values.insert(name, t).is_some() {
                return Err(("duplicate", d.start));
            }
        }
    }
    let mut states = Facts::new();
    if !stateless && (root.all("state").len() != 1 || root.all("first").len() != 1) {
        return Err(("initial", root.start));
    }
    for e in root.all("entry") {
        if !states.insert(e.id().text) {
            return Err(("duplicate", e.id().start));
        }
    }
    let mut actions = Facts::new();
    for h in root.all("header") {
        let id = h.id();
        if !actions.insert(id.text) {
            return Err(("duplicate", id.start));
        }
        screen.actions.push(id.text);
        for src in h.get("sources").unwrap().all("ID") {
            if !states.contains(src.text) {
                return Err(("state", src.start));
            }
        }
    }
    for t in root.all("transition") {
        if !states.contains(t.id().text) {
            return Err(("state", t.id().start));
        }
    }
    let rules = root.all("rule");
    for r in &rules {
        if values.insert(r.id().text, "bool").is_some() {
            return Err(("duplicate", r.id().start));
        }
    }
    for p in root.all("param").into_iter().chain(root.all("repeat")) {
        if values.contains_key(p.id().text) || states.contains(p.id().text) {
            return Err(("shadow", p.id().start));
        }
    }
    for i in root.all("invoke") {
        if !actions.contains(i.id().text) {
            return Err(("action", i.id().start));
        }
    }
    for b in root.all("button") {
        screen
            .triggers
            .push((b.id().text, b.get("invoke").unwrap().id().text))
    }
    for r in root.all("repeat") {
        let list = r.get("path").unwrap();
        let row = values
            .get(list.text)
            .and_then(|t| t.strip_suffix("[]"))
            .and_then(|t| models.get(t))
            .ok_or(("type", list.start))?;
        let mut key = vec![];
        for p in r.get("rowKey").unwrap().all("path") {
            let parts = p.all("ID");
            if parts.len() != 2
                || parts[0].text != r.id().text
                || row.get(parts[1].text) != Some(&"string")
            {
                return Err(("key", p.start));
            }
            let name = format!("{}.{}", parts[0].text, parts[1].text);
            if key.contains(&name) {
                return Err(("key", p.start));
            }
            key.push(name);
        }
        screen.keys.push(key);
    }
    let mut known = HashMap::new();
    for _ in 0..rules.len() {
        let mut changed = false;
        for r in &rules {
            let f = facts(r.get("expr").unwrap(), &known);
            if known.get(r.id().text) != Some(&f) {
                known.insert(r.id().text, f);
                changed = true
            }
        }
        if !changed {
            break;
        }
    }
    for n in root.all("display").into_iter().chain(root.all("label")) {
        let Some(expr) = n
            .get("expr")
            .or_else(|| n.get("value").and_then(|v| v.get("expr")))
        else {
            continue;
        };
        let present = n
            .get("visible")
            .map(|v| facts(v.get("expr").unwrap(), &known))
            .unwrap_or_default();
        let mut result = None;
        for p in expr.all("path") {
            let Some(mut ty) = values.get(p.id().text).copied() else {
                continue;
            };
            for (i, member) in p.all("access").iter().enumerate() {
                if ty.ends_with('?') && (i != 0 || !present.contains(p.id().text)) {
                    return Err(("nullable", member.id().start));
                }
                ty = models
                    .get(ty.trim_end_matches('?'))
                    .and_then(|m| m.get(member.id().text))
                    .copied()
                    .ok_or(("member", member.id().start))?;
            }
            if p.text == expr.text {
                result = Some(ty)
            }
        }
        if n.kind == "display" && result != Some("money") {
            return Err(("type", n.start));
        }
    }
    Ok(screen)
}
