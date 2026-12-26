use super::{navigation, Route, Surface};
use super::{Effect, Fields, Kind, Machine, Policy, Rule, Scalar, Snapshot, Type, Write};
use crate::compiler::{error, identifier, Diagnostic};
use std::collections::{BTreeMap, BTreeSet};

type Schema = BTreeMap<String, (Type, bool)>;

fn scalar_type(word: &str) -> Option<Type> {
    match word {
        "string" | "text" => Some(Type::Text),
        "count" => Some(Type::Count),
        "bool" => Some(Type::Bool),
        _ => None,
    }
}

fn literal(word: &str, (ty, nullable): (Type, bool)) -> Option<Scalar> {
    if nullable && word == "null" {
        return Some(Scalar::Null);
    }
    match ty {
        Type::Count => word.parse().ok().map(Scalar::Count),
        Type::Bool => word.parse().ok().map(Scalar::Bool),
        Type::Text => word.strip_prefix('"')?.strip_suffix('"').map(|s| Scalar::Text(s.into())),
    }
}

// Flow literals have just one numeric type (u32). Screen integers and array
// percentages use their own declarations and do not participate in this inference.
fn declaration<'a>(text: &'a str, words: &[&'a str], line: usize)
    -> Result<Option<(&'a str, &'a str, &'a str)>, Diagnostic>
{
    if let ["field", key, kind, value] = words {
        if identifier(key) {
            return Ok(Some((key, kind, value)));
        }
    }
    let (left, value) = match text.split_once('=') {
        Some((left, value)) => (left.trim(), Some(value.trim())),
        None => (text.trim(), None),
    };
    let (key, kind) = match (left.split_once(':'), value) {
        (Some((key, ty)), _) if identifier(key.trim()) => (key.trim(), ty.trim()),
        (None, Some(initial)) if identifier(left) => {
            let ty = match initial {
                "true" | "false" => "bool",
                s if !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()) => "count",
                s if s.starts_with('"') => "string",
                _ => return Err(error("type", line, left)),
            };
            (left, ty)
        }
        _ => return Ok(None),
    };
    let value = match value {
        Some(s) => s,
        None if kind.ends_with('?') => "null",
        None => return Err(error("missing-initial", line, key)),
    };
    if value.starts_with('"') && (value.len() < 2 || !value.ends_with('"')
        || value[1..value.len()-1].contains('"')) {
        return Err(error("syntax", line, key));
    }
    Ok(Some((key, kind, value)))
}

fn effect(name: &str, policy: Policy, args: &[&str], schema: &Schema, line: usize) -> Result<Effect, Diagnostic> {
    let mut arguments = BTreeMap::new();
    let mut args = args.iter().copied().peekable();
    while let Some(arg) = args.next() {
        let typed = arg.split_once(':').or_else(|| {
            args.next_if(|next| next.starts_with(':')).map(|suffix| (arg, &suffix[1..]))
        });
        let (key, source) = match typed {
            Some((key, ty)) => {
                let ty = if ty.is_empty() { args.next().ok_or_else(|| error("type", line, key))? } else { ty };
                (key, Some(scalar_type(ty).ok_or_else(|| error("type", line, ty))?))
            }
            None if schema.contains_key(arg) => (arg, None),
            None => return Err(error("unknown-field", line, arg)),
        };
        if !identifier(key) || arguments.insert(key.into(), source).is_some() {
            return Err(error("argument", line, key));
        }
    }
    Ok(Effect { policy, name: name.into(), arguments })
}

impl Rule {
    fn write(&mut self, key: &str, write: Write, line: usize) -> Result<(), Diagnostic> {
        if let Write::Copy(copy) = &write {
            if let Some(Some(arg)) = self.effect.as_ref().and_then(|e| e.arguments.get(key)) {
                if copy != arg { return Err(error("type", line, key)); }
            }
        }
        if self.writes.insert(key.into(), write).is_some() {
            return Err(error("duplicate-write", line, key));
        }
        Ok(())
    }

    fn clause(&mut self, words: &[&str], schema: &Schema, initial: &Fields, line: usize) -> Result<(), Diagnostic> {
        match words {
            ["when", key, ">", "0"] => {
                match schema.get(*key) {
                    None => return Err(error("unknown-field", line, key)),
                    Some((Type::Count, false)) => {}
                    _ => return Err(error("type", line, key)),
                }
                if self.positive.replace((*key).into()).is_some() {
                    return Err(error("duplicate-guard", line, key));
                }
            }
            [verb @ ("request" | "start"), name, args @ ..] if identifier(name) => {
                let (policy, args) = match (*verb, args) {
                    ("request", args) => (Policy::Notify, args),
                    ("start", ["reject", rest @ ..]) => (Policy::Reject, rest),
                    ("start", ["latest", rest @ ..]) => (Policy::Latest, rest),
                    _ => return Err(error("policy", line, name)),
                };
                if self.effect.is_some() {
                    return Err(error("duplicate-request", line, name));
                }
                let request = effect(name, policy, args, schema, line)?;
                for (key, source) in &request.arguments {
                    if let (Some(ty), Some(Write::Copy(copy))) = (source, self.writes.get(key)) {
                        if ty != copy {
                            return Err(error("type", line, key));
                        }
                    }
                }
                self.effect = Some(request);
            }
            ["set", key, value] => {
                let ty = *schema.get(*key).ok_or_else(|| error("unknown-field", line, key))?;
                let v = literal(value, ty).ok_or_else(|| error("type", line, value))?;
                self.write(key, Write::Literal(v), line)?;
            }
            [op @ ("copy" | "reset"), rest @ ..] => {
                for key in rest.join(" ").split(',').map(str::trim) {
                    if !identifier(key) { return Err(error("syntax", line, key)); }
                    let ty = schema.get(key).ok_or_else(|| error("unknown-field", line, key))?;
                    let write = if *op == "reset" {
                        Write::Literal(initial[key].clone())
                    } else {
                        Write::Copy(ty.0)
                    };
                    self.write(key, write, line)?;
                }
            }
            _ => return Err(error("syntax", line, &words.join(" "))),
        }
        Ok(())
    }
}

impl Machine {
    pub fn compile(source: &str) -> Result<Self, Diagnostic> {
        let mut lines = source.lines().enumerate().filter(|(_, s)| !s.trim().is_empty());
        let (index, header) = lines.next().ok_or_else(|| error("screen", 1, "missing header"))?;
        let parts: Vec<_> = header.split_whitespace().collect();
        let ["screen", name, states @ ..] = parts.as_slice() else {
            return Err(error("screen", index + 1, header));
        };
        if !identifier(name) || states.is_empty() {
            return Err(error("screen", index + 1, header));
        }
        let mut declared = BTreeSet::new();
        for &state in states {
            if !identifier(state) || !declared.insert(state) {
                return Err(error("state", index + 1, state));
            }
        }
        let mut values = Fields::new();
        let mut schema = Schema::new();
        let mut guards = BTreeMap::new();
        let mut rules = BTreeMap::new();
        let mut routes = BTreeMap::new();
        let mut tracked = None;
        let mut current: Option<&str> = None;
        for (i, text) in lines {
            let line = i + 1;
            let words: Vec<_> = text.split_whitespace().collect();
            if let ["rules", "{", name, "=", key, ">", "0", "}"] = words.as_slice() {
                if current.is_some() || !identifier(name) || guards.contains_key(*name) || schema.contains_key(*name) {
                    return Err(error("invalid-rule",line,name));
                }
                if !matches!(schema.get(*key), Some((Type::Count,false))) {
                    return Err(error("type",line,key));
                }
                guards.insert(*name,*key);
                continue;
            }
            if current.is_none() {
                if let Some((key, kind, value)) = declaration(text, &words, line)? {
                    let base = kind.strip_suffix('?').unwrap_or(kind);
                    let ty = scalar_type(base).ok_or_else(|| error("type", line, kind))?;
                    let spec = (ty, kind.ends_with('?'));
                    let initial = literal(value, spec).ok_or_else(|| error("type", line, value))?;
                    if guards.contains_key(key) || schema.insert(key.into(), spec).is_some() {
                        return Err(error("duplicate-field", line, key));
                    }
                    values.insert(key.into(), initial);
                    continue;
                }
            }
            match words.as_slice() {
                [kind @ ("page" | "modal"), state, params @ ..] if current.is_none() => {
                    if !declared.contains(*state) {
                        return Err(error("unknown-state", line, state));
                    }
                    let surface = if *kind == "page" { Surface::Page } else { Surface::Modal };
                    let route = Route::declare(surface, params, &values, *state == states[0], line)?;
                    if routes.insert((*state).into(), route).is_some() {
                        return Err(error("duplicate-destination", line, state));
                    }
                }
                [tag @ ("input" | "outcome" | "cancel"), id, "from", sources @ .., "->", to]
                    if identifier(id) && !sources.is_empty() =>
                {
                    let destination = navigation::target(to, &routes, &declared, line)?;
                    let list = sources.join(" ");
                    let sources: Vec<_> = if list.contains(',') {
                        list.split(',').map(str::trim).collect()
                    } else {
                        sources.to_vec()
                    };
                    let mut seen = BTreeSet::new();
                    for &state in &sources {
                        if !declared.contains(state) {
                            return Err(error("unknown-state", line, state));
                        }
                        if !seen.insert(state) {
                            return Err(error("duplicate-source", line, state));
                        }
                    }
                    let rule = Rule {
                        line,
                        kind: match *tag {
                            "input" => Kind::Input,
                            "cancel" => Kind::Cancel,
                            _ => Kind::Outcome,
                        },
                        from: sources.iter().map(|s| (*s).into()).collect(),
                        to: destination.into(),
                        positive: None,
                        writes: BTreeMap::new(),
                        effect: None,
                    };
                    if rules.insert((*id).into(), rule).is_some() {
                        return Err(error("duplicate-event", line, id));
                    }
                    current = Some(*id);
                }
                _ => {
                    let rule = current.and_then(|id| rules.get_mut(id))
                        .ok_or_else(|| error("syntax", line, text))?;
                    if let ["require", name] = words.as_slice() {
                        let key = guards.get(*name).ok_or_else(|| error("unknown-rule",line,name))?;
                        rule.clause(&["when",key,">","0"], &schema, &values, line)?;
                    } else {
                        rule.clause(&words, &schema, &values, line)?;
                    }
                    if let ["start", name, ..] = words.as_slice() {
                        if tracked.replace(*name).is_some_and(|old| old != *name) {
                            return Err(error("multiple-operations", line, name));
                        }
                    }
                }
            }
        }
        if !routes.is_empty() {
            for &state in states {
                if !routes.contains_key(state) {
                    return Err(error("unknown-destination", index + 1, state));
                }
            }
        }
        Ok(Self {
            guards: guards.into_iter().map(|(k,v)| (k.into(),v.into())).collect(),
            header: index + 1,
            states: states.iter().map(|s| (*s).into()).collect(),
            routes,
            initial: Snapshot { state: states[0].into(), values },
            rules,
        })
    }
}
