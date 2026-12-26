use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug)]
pub struct Diagnostic {
    pub code: &'static str,
    pub line: usize,
    pub detail: String,
}

pub(crate) fn error(code: &'static str, line: usize, detail: &str) -> Diagnostic {
    Diagnostic { code, line, detail: detail.into() }
}

#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Type {
    Boolean,
    Percent,
    Optional,
}

pub(crate) enum Expr {
    Alias(String),
    Fallback(String, String),
    Select(String, String, String),
}

impl Expr {
    fn references(&self) -> Vec<&str> {
        match self {
            Self::Alias(a) => vec![a],
            Self::Fallback(a, b) => vec![a, b],
            Self::Select(a, b, c) => vec![a, b, c],
        }
    }

    fn infer(&self, types: &BTreeMap<String, Type>) -> Option<Type> {
        use Type::*;
        let ty = |key: &str| if key == "0" { Percent } else { types[key] };
        match self {
            Self::Alias(a) => Some(ty(a)),
            Self::Fallback(a, b) if ty(a) == Optional && ty(b) == Percent => Some(Percent),
            Self::Select(a, b, c) if ty(a) == Boolean => match (ty(b), ty(c)) {
                (x, y) if x == y => Some(x),
                (Optional, Percent) | (Percent, Optional) => Some(Optional),
                _ => None,
            },
            _ => None,
        }
    }
}

pub struct Model {
    pub array: String,
    pub keys: [String; 2],
    pub(crate) types: BTreeMap<String, Type>,
    pub(crate) fields: BTreeMap<String, Type>,
    pub(crate) draft: String,
    pub(crate) editable: String,
    pub(crate) rules: Vec<(String, Expr)>,
}

pub(crate) fn identifier(s: &str) -> bool {
    s.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)
        && s.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
}

impl Model {
    pub fn compile(source: &str) -> Result<Self, Diagnostic> {
        let mut lines = source.lines().enumerate().filter(|(_, s)| !s.trim().is_empty());
        let (i, header) = lines.next().ok_or_else(|| error("array", 1, "missing header"))?;
        let words: Vec<_> = header.split_whitespace().collect();
        let ["array", name, "key", first, second] = words.as_slice() else {
            return Err(error("array", i + 1, header));
        };
        if !identifier(name) || !identifier(first) || !identifier(second) || first == second {
            return Err(error("array", i + 1, header));
        }
        let mut names = BTreeSet::from([*first, *second]);
        let mut fields = BTreeMap::new();
        let mut pending = BTreeMap::new();
        let mut draft = None;
        let mut editable = None;
        for (index, text) in lines {
            let line = index + 1;
            let parts: Vec<_> = text.split_whitespace().collect();
            if let ["editable", flag] = parts.as_slice() {
                if editable.replace((line, *flag)).is_some() {
                    return Err(error("duplicate", line, "editable"));
                }
                continue;
            }
            // Both spellings feed the same symbol table and type checks.
            let compact;
            let parts = if let Some((left, ty)) = text.split_once(':') {
                let mut names = left.split_whitespace();
                let (kind, name) = match (names.next(), names.next(), names.next()) {
                    (Some(name), None, None) => ("field", name),
                    (Some("draft"), Some(name), None) => ("draft", name),
                    _ => return Err(error("syntax", line, text)),
                };
                compact = [kind, name, ty.trim()];
                &compact[..]
            } else {
                parts.as_slice()
            };
            let Some(&id) = parts.get(1) else { return Err(error("syntax", line, text)) };
            if !identifier(id) || !names.insert(id) {
                return Err(error("name", line, id));
            }
            match parts {
                ["field", _, "bool" | "boolean"] => { fields.insert(id.to_owned(), Type::Boolean); }
                ["field", _, "percent"] => { fields.insert(id.to_owned(), Type::Percent); }
                ["draft", _, "percent?"] if draft.is_none() => {
                    draft = Some(id.to_owned());
                    fields.insert(id.to_owned(), Type::Optional);
                }
                ["derive", _, "=", tokens @ ..] => {
                    let expr = match tokens {
                        [a] => Expr::Alias((*a).into()),
                        [a, "??", b] => Expr::Fallback((*a).into(), (*b).into()),
                        ["if", a, "then", b, "else", c] => Expr::Select((*a).into(), (*b).into(), (*c).into()),
                        _ => return Err(error("syntax", line, text)),
                    };
                    pending.insert(id, (line, expr));
                }
                _ => return Err(error("syntax", line, text)),
            }
        }
        let draft = draft.ok_or_else(|| error("draft", i+1, "missing draft"))?;
        let (line, flag) = editable.ok_or_else(|| error("editable", i+1, "missing guard"))?;
        let mut types = fields.clone();
        let rules = order(&mut pending, &mut types)?;
        match types.get(flag) {
            None => return Err(error("unknown-name", line, flag)),
            Some(Type::Boolean) => {}
            _ => return Err(error("type", line, flag)),
        }
        Ok(Self {
            array: (*name).into(),
            keys: [(*first).into(), (*second).into()],
            types, fields, draft, editable: flag.into(), rules,
        })
    }
}

// Resolve forward references once. The explicit stack also handles long chains.
fn order<'a>(
    pending: &mut BTreeMap<&'a str, (usize, Expr)>,
    types: &mut BTreeMap<String, Type>,
) -> Result<Vec<(String, Expr)>, Diagnostic> {
    let mut rules = Vec::new();
    let mut path: Vec<&'a str> = Vec::new();
    let mut active = BTreeMap::new();
    while let Some((&first, _)) = pending.first_key_value() {
        let id = path.last().copied().unwrap_or(first);
        if path.is_empty() {
            active.insert(id, 0);
            path.push(id);
        }
        let (line, expr) = &pending[id];
        let missing = expr.references().into_iter()
            .find(|&key| key != "0" && !types.contains_key(key));
        if let Some(key) = missing {
            let Some((&next, _)) = pending.get_key_value(key) else {
                return Err(error("unknown-name", *line, key));
            };
            if let Some(&start) = active.get(next) {
                let mut cycle = path[start..].to_vec();
                let pos = (0..cycle.len()).min_by_key(|&i| pending[cycle[i]].0).unwrap();
                cycle.rotate_left(pos);
                cycle.push(cycle[0]);
                return Err(error("cycle", pending[cycle[0]].0, &cycle.join(" -> ")));
            }
            active.insert(next, path.len());
            path.push(next);
            continue;
        }
        let ty = expr.infer(types).ok_or_else(|| error("type", *line, id))?;
        types.insert(id.into(), ty);
        rules.push((id.into(), pending.remove(id).unwrap().1));
        active.remove(id);
        path.pop();
    }
    Ok(rules)
}
