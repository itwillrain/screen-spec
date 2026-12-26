//! Row-local edit permissions. Display and effective values remain independent.
use crate::compiler::{error, identifier, Diagnostic, Type};
use crate::{Value, Values};
use std::collections::BTreeMap;

pub(crate) enum Condition {
    Flag(String),
    Greater(String, u8),
}

impl Condition {
    pub fn compile(
        line: usize,
        source: &str,
        types: &BTreeMap<String, Type>,
    ) -> Result<Vec<Self>, Diagnostic> {
        let syntax = || error("syntax", line, source);
        source
            .split("&&")
            .map(|term| {
                let (name, threshold) = match term.split_once('>') {
                    Some((name, raw)) => {
                        let raw = raw.trim();
                        let n = raw.parse::<u8>().map_err(|_| syntax())?;
                        if n > 100 || raw != n.to_string() {
                            return Err(syntax());
                        }
                        (name.trim(), Some(n))
                    }
                    None => (term.trim(), None),
                };
                if !identifier(name) {
                    return Err(syntax());
                }
                match (types.get(name), threshold) {
                    (Some(Type::Boolean), None) => Ok(Self::Flag(name.into())),
                    (Some(Type::Percent), Some(n)) => Ok(Self::Greater(name.into(), n)),
                    (None, _) => Err(error("unknown-name", line, name)),
                    _ => Err(error("type", line, name)),
                }
            })
            .collect()
    }

    pub fn allows(&self, row: &Values) -> bool {
        match self {
            Self::Flag(name) => row[name] == Value::Bool(true),
            Self::Greater(name, n) => matches!(row[name], Value::Percent(p) if p > *n),
        }
    }
}
