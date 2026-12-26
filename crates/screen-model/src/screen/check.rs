//! Static checks for executable screens. Inputs are collected before checking uses.
use super::{facts, Facts, Names, Node, Result};
use std::collections::HashMap;

#[derive(Clone, Copy)]
pub struct Signature<'a> {
    pub effect: super::Effect,
    pub arguments: &'a [&'a str],
    pub result: &'a str,
}

fn expect(n: &Node, actual: &str, target: &str) -> Result<()> {
    if target == actual
        || target
            .strip_suffix('?')
            .is_some_and(|t| actual == "null" || actual == t)
    {
        Ok(())
    } else {
        Err(("type", n.start))
    }
}
fn literal(n: &Node) -> &'static str {
    match n.text.as_bytes()[0] {
        b'"' => "string",
        b'0'..=b'9' => "int",
        b'n' => "null",
        _ => "bool",
    }
}
#[derive(Clone, Default)]
struct Scope<'s> {
    names: Names<'s>,
    present: Facts<'s>,
    writable: Facts<'s>,
}
struct Checker<'s> {
    models: HashMap<&'s str, Names<'s>>,
    actions: HashMap<&'s str, Vec<&'s str>>,
    calls: Facts<'s>,
    known: HashMap<&'s str, Facts<'s>>,
    signatures: &'s HashMap<usize, Signature<'s>>,
}
impl<'s> Checker<'s> {
    fn bind(&self, env: &mut Scope<'s>, id: &Node<'s>, ty: &'s str) -> Result<()> {
        if self.actions.contains_key(id.text) || env.names.insert(id.text, ty).is_some() {
            return Err(("shadow", id.start));
        }
        Ok(())
    }
    fn path(&self, n: &Node<'s>, env: &Scope<'s>, write: bool) -> Result<&'s str> {
        let name = n.id();
        let access = n.all("access");
        let Some(mut ty) = env.names.get(name.text).copied() else {
            if !write
                && self.calls.contains(name.text)
                && access.len() == 1
                && matches!(access[0].id().text, "pending" | "failed")
            {
                return Ok("bool");
            }
            return Err(("unbound", name.start));
        };
        if write
            && (!env.writable.contains(name.text)
                || access.last().is_some_and(|a| a.id().text == "id"))
        {
            return Err(("readonly", name.start));
        }
        if env.present.contains(name.text) && (!write || !access.is_empty()) {
            ty = ty.trim_end_matches('?')
        }
        for a in access {
            let field = a.id();
            if ty.ends_with('?') {
                return Err(("nullable", field.start));
            }
            if !write && ty == "string" && field.text == "length" {
                ty = "int";
                continue;
            }
            if !write && ty.ends_with("[]") && field.text == "empty" {
                ty = "bool";
                continue;
            }
            ty = self
                .models
                .get(ty)
                .and_then(|m| m.get(field.text))
                .copied()
                .ok_or(("member", field.start))?;
        }
        Ok(ty)
    }
    fn infer(&self, n: &Node<'s>, env: &Scope<'s>) -> Result<&'s str> {
        let first = &n.children[0];
        match n.kind {
            "expr" | "term" if n.children.len() > 1 => {
                let mut local = env.clone();
                for part in
                    std::iter::once(first).chain(n.children[1..].iter().map(|t| &t.children[1]))
                {
                    expect(part, self.infer(part, &local)?, "bool")?;
                    if n.kind == "term" {
                        local.present.extend(facts(part, &self.known))
                    }
                }
                Ok("bool")
            }
            "comparison" if n.children.len() > 1 => {
                let a = self.infer(first, env)?;
                let cmp = &n.children[1];
                let right = &cmp.children[1];
                if right.kind == "interval" {
                    expect(first, a, "int")?;
                    self.interval(right, env)?
                } else {
                    let b = self.infer(right, env)?;
                    if matches!(cmp.children[0].text, "==" | "!=") {
                        if a != "null" && b != "null" {
                            let base = a.trim_end_matches('?');
                            if base != b.trim_end_matches('?')
                                || !matches!(base, "string" | "bool" | "int")
                            {
                                return Err(("type", cmp.start));
                            }
                        }
                    } else {
                        expect(first, a, "int")?;
                        expect(right, b, "int")?
                    }
                }
                Ok("bool")
            }
            "unary" if n.children.len() == 2 => {
                expect(n, self.infer(&n.children[1], env)?, "bool")?;
                Ok("bool")
            }
            "atom" if n.get("quantifier").is_some() => {
                let item = self
                    .path(first, env, false)?
                    .strip_suffix("[]")
                    .ok_or(("type", first.start))?;
                let mut local = env.clone();
                self.bind(&mut local, n.id(), item)?;
                expect(n, self.infer(n.get("expr").unwrap(), &local)?, "bool")?;
                Ok("bool")
            }
            "atom" if first.kind == "literal" => Ok(literal(first)),
            "atom" if first.kind == "path" => self.path(first, env, false),
            "atom" => self.infer(&n.children[1], env),
            _ => self.infer(first, env),
        }
    }
    fn interval(&self, n: &Node<'s>, env: &Scope<'s>) -> Result<()> {
        for v in n.all("unary") {
            expect(v, self.infer(v, env)?, "int")?
        }
        Ok(())
    }
    fn args(&self, n: &Node<'s>, types: &[&str], env: &Scope<'s>) -> Result<()> {
        let exprs = n.get("args").map_or_else(Vec::new, |a| a.all("expr"));
        if exprs.len() != types.len() {
            return Err(("arity", n.start));
        }
        for (arg, ty) in exprs.into_iter().zip(types) {
            expect(arg, self.infer(arg, env)?, ty)?
        }
        Ok(())
    }
    fn condition(&self, n: &Node<'s>, env: &mut Scope<'s>) -> Result<()> {
        let e = n.get("expr").unwrap();
        expect(e, self.infer(e, env)?, "bool")?;
        env.present.extend(facts(e, &self.known));
        Ok(())
    }
    fn walk(&self, n: &Node<'s>, parent: &Scope<'s>) -> Result<()> {
        let mut env = parent.clone();
        match n.kind {
            "screen" | "children" => {
                let mut seen = Facts::new();
                for v in n.all("view") {
                    let item = &v.children[0];
                    if !seen.insert(item.id().text) {
                        return Err(("duplicate", item.id().start));
                    }
                    self.walk(item, &env)?;
                }
                return Ok(());
            }
            "repeat" => {
                let t = self
                    .path(n.get("path").unwrap(), &env, false)?
                    .strip_suffix("[]")
                    .ok_or(("type", n.start))?;
                self.bind(&mut env, n.id(), t)?;
                env.writable.insert(n.id().text);
            }
            "action" => {
                let h = n.get("header").unwrap();
                for p in h.all("param") {
                    self.bind(&mut env, p.id(), p.get("type").unwrap().text)?;
                    env.writable.insert(p.id().text);
                }
                if let Some(g) = n.get("guard") {
                    self.condition(g, &mut env)?
                }
                if let Some(body) = n.get("body") {
                    self.walk(body, &env)?
                }
                return Ok(());
            }
            "invoke" => {
                return self.args(
                    n.get("actual").unwrap_or(n),
                    &self.actions[n.id().text],
                    &env,
                )
            }
            "call" => {
                let sig = self.signatures[&n.start];
                if !super::contracts::valid_type(sig.result) {
                    return Err(("type", n.start));
                }
                self.args(n, sig.arguments, &env)?;
                if let Some(scope) = n.get("policy").unwrap().get("scope") {
                    let path = scope.get("path").unwrap();
                    if self.path(path, &env, false)? != "string"
                        || path.all("ID").last().unwrap().text != "id"
                    {
                        return Err(("key", path.start));
                    }
                }
                env.present.clear();
                for branch in n.children.iter().filter(|c| c.get("outcome").is_some()) {
                    let mut local = env.clone();
                    if branch.kind == "success"
                        && (local.names.insert("result", sig.result).is_some()
                            || self.actions.contains_key("result"))
                    {
                        return Err(("shadow", branch.start));
                    }
                    self.walk(branch.get("outcome").unwrap(), &local)?;
                }
                return Ok(());
            }
            "effect" if n.get("path").is_some() => {
                let ty = self.path(n.get("path").unwrap(), &env, true)?;
                return expect(n, self.infer(n.get("expr").unwrap(), &env)?, ty);
            }
            "input" => {
                let t = match n.get("widget").unwrap().text {
                    "number" => "int?",
                    "checkbox" => "bool",
                    _ => "string",
                };
                expect(n, self.path(n.get("path").unwrap(), &env, true)?, t)?;
            }
            "option" => {
                if let Some(range) = n.get("interval") {
                    self.interval(range, &env)?
                }
            }
            _ => {}
        }
        if let Some(v) = n.get("visible") {
            self.condition(v, &mut env)?
        }
        if let Some(e) = n.get("expr") {
            let ty = self.infer(e, &env)?;
            if n.kind == "display" {
                expect(n, ty, "money")?
            }
        }
        for child in &n.children {
            if matches!(
                child.kind,
                "children"
                    | "value"
                    | "options"
                    | "option"
                    | "invoke"
                    | "effect"
                    | "effects"
                    | "call"
            ) {
                self.walk(child, &env)?;
                if child.kind == "effect" {
                    env.present.clear()
                }
            }
        }
        Ok(())
    }
}
pub(super) fn check<'s>(
    root: &Node<'s>,
    signatures: &'s HashMap<usize, Signature<'s>>,
) -> Result<()> {
    let mut env = Scope::default();
    let mut checker = Checker {
        models: HashMap::new(),
        actions: HashMap::new(),
        calls: Facts::new(),
        known: HashMap::new(),
        signatures,
    };
    for model in root.all("model") {
        checker
            .models
            .insert(model.id().text, super::fields(model)?);
    }
    for t in root.all("type") {
        let name = t.id().text;
        if !matches!(name, "bool" | "int" | "money" | "string")
            && !checker.models.contains_key(name)
        {
            return Err(("unknown-type", t.start));
        }
    }
    for f in root.all("field") {
        if let Some(init) = f.get("init") {
            expect(
                init,
                literal(init.get("literal").unwrap()),
                f.get("type").unwrap().text,
            )?
        }
    }
    for d in root.all("data") {
        for (name, t) in super::fields(d)? {
            env.names.insert(name, t);
            env.writable.insert(name);
        }
    }
    for s in root.all("entry").into_iter().chain(root.all("rule")) {
        if env.names.insert(s.id().text, "bool").is_some() {
            return Err(("duplicate", s.id().start));
        }
    }
    for a in root.all("action") {
        let h = a.get("header").unwrap();
        let name = h.id().text;
        if env.names.contains_key(name) {
            return Err(("duplicate", h.id().start));
        }
        checker.actions.insert(
            name,
            h.all("param")
                .into_iter()
                .map(|p| p.get("type").unwrap().text)
                .collect(),
        );
        if a.get("body").and_then(|b| b.get("call")).is_some() {
            checker.calls.insert(name);
        }
    }
    // Resolve forward references in dependency order, including statically short-circuited branches.
    let mut todo = root.all("rule");
    let mut waiting: Facts = todo.iter().map(|r| r.id().text).collect();
    while !todo.is_empty() {
        let count = todo.len();
        let mut remaining = vec![];
        for rule in todo {
            let expr = rule.get("expr").unwrap();
            if expr
                .all("path")
                .iter()
                .any(|p| waiting.contains(p.id().text))
            {
                remaining.push(rule);
                continue;
            }
            expect(expr, checker.infer(expr, &env)?, "bool")?;
            checker
                .known
                .insert(rule.id().text, facts(expr, &checker.known));
            waiting.remove(rule.id().text);
        }
        if count == remaining.len() {
            return Err(("cycle", remaining[0].id().start));
        }
        todo = remaining;
    }
    // Only synchronous starts participate. A reply begins a separate step.
    let mut starts: HashMap<_, _> = root
        .all("action")
        .into_iter()
        .map(|action| {
            let name = action.get("header").unwrap().id().text;
            let deps = action
                .get("body")
                .into_iter()
                .flat_map(|body| body.get("effects").unwrap_or(body).children.iter())
                .filter_map(|effect| effect.get("invoke"))
                .map(|i| i.id())
                .collect::<Vec<_>>();
            (name, deps)
        })
        .collect();
    while !starts.is_empty() {
        let live: Facts = starts.keys().copied().collect();
        starts.retain(|_, deps| deps.iter().any(|id| live.contains(id.text)));
        if starts.len() == live.len() {
            let offset = starts
                .values()
                .flatten()
                .filter(|id| live.contains(id.text))
                .map(|id| id.start)
                .min()
                .unwrap();
            return Err(("cycle", offset));
        }
    }
    checker.walk(root, &env)?;
    for action in root.all("action") {
        checker.walk(action, &env)?
    }
    Ok(())
}
