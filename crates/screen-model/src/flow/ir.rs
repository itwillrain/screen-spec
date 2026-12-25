//! Export the checked machine, including message validation and request policy.
use super::{Effect, Kind, Machine, Policy, Rule, Scalar, Type, Write};
use crate::compiler::{error, Diagnostic};
use std::fmt::Write as _;

fn string(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' | '\\' => {
                out.push('\\');
                out.push(c)
            }
            c if c < ' ' => write!(out, "\\u{:04x}", c as u32).unwrap(),
            _ => out.push(c),
        }
    }
    out.push('"');
    out
}
fn list(values: impl Iterator<Item = String>) -> String {
    format!("[{}]", values.collect::<Vec<_>>().join(","))
}
fn scalar(x: &Scalar) -> String {
    match x {
        Scalar::Null => "null".into(),
        Scalar::Text(v) => string(v),
        Scalar::Bool(v) => v.to_string(),
        Scalar::Count(v) => v.to_string(),
    }
}
fn tag(ty: &Type) -> String {
    string(match ty {
        Type::Count => "count",
        Type::Bool => "bool",
        Type::Text => "text",
    })
}
fn effect(e: &Effect) -> String {
    let policy = match e.policy {
        Policy::Notify => "notify",
        Policy::Latest => "latest",
        Policy::Reject => "reject",
    };
    let args = list(e.arguments.iter().map(|(name, kind)| {
        format!(
            "[{},{}]",
            string(name),
            kind.as_ref().map_or_else(|| "null".into(), tag)
        )
    }));
    format!(
        r#"{{"name":{},"policy":"{policy}","args":{args}}}"#,
        string(&e.name)
    )
}
fn rule(name: &str, r: &Rule) -> String {
    let kind = match r.kind {
        Kind::Input => "input",
        Kind::Outcome => "outcome",
        Kind::Cancel => "cancel",
    };
    let from = list(r.from.iter().map(|s| string(s)));
    let positive = r.positive.as_deref().map_or_else(|| "null".into(), string);
    let writes = list(r.writes.iter().map(|(name, write)| {
        let key = string(name);
        match write {
            Write::Literal(x) => format!(r#"[{key},"set",{}]"#, scalar(x)),
            Write::Copy(t) => format!(r#"[{key},"copy",{}]"#, tag(t)),
        }
    }));
    let request = r.effect.as_ref().map_or_else(|| "null".into(), effect);
    format!(
        r#"{{"name":{},"kind":"{kind}","from":{from},"to":{},"positive":{positive},"writes":{writes},"request":{request}}}"#,
        string(name),
        string(&r.to)
    )
}
impl Machine {
    pub fn to_ir(&self) -> Result<String, Diagnostic> {
        // A navigation contract cannot be represented in this version.
        if !self.routes.is_empty() {
            return Err(error("unsupported-navigation", self.header, "flow-v1"));
        }
        let fields = list(
            self.initial
                .values
                .iter()
                .map(|(k, v)| format!("[{},{}]", string(k), scalar(v))),
        );
        let rules = self
            .rules
            .iter()
            .map(|(k, r)| rule(k, r))
            .collect::<Vec<_>>()
            .join(",\n");
        Ok(format!(
            r#"{{"format":"flow-v1","initial":{},"fields":{fields},"rules":[
{rules}
]}}"#,
            string(&self.initial.state)
        ))
    }
}
