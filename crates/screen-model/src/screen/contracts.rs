//! Host-supplied API signatures. Borrow type names for one compilation.
use super::{Effect, Signature};
use std::collections::HashMap;

struct Operation<'a> {
    effect: Effect,
    result: &'a str,
    arguments: Vec<&'a str>,
}
#[derive(Default)]
pub struct Contracts<'a>(HashMap<&'a str, Operation<'a>>);

fn id(s: &str) -> bool {
    s.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}
pub(super) fn valid_type(s: &str) -> bool {
    let s = s.strip_suffix('?').unwrap_or(s);
    id(s.strip_suffix("[]").unwrap_or(s))
}
impl<'a> Contracts<'a> {
    /// TSV rows: operation, effect, result type, then zero or more argument types.
    /// Returns the one-based line and reason on the first invalid row.
    pub fn parse(input: &'a str) -> Result<Self, (usize, &'static str)> {
        let mut rows = HashMap::new();
        for (i, line) in input.lines().enumerate() {
            if line.is_empty() {
                continue;
            }
            let mut fields = line.split('\t');
            let path = fields.next().unwrap();
            if !path.split('.').all(id) {
                return Err((i + 1, "invalid operation"));
            }
            let effect = match fields.next() {
                Some("read") => Effect::Read,
                Some("change") => Effect::Change,
                _ => return Err((i + 1, "expected read or change")),
            };
            let result = fields.next().unwrap_or_default();
            let arguments: Vec<_> = fields.collect();
            if !valid_type(result) || arguments.iter().any(|ty| !valid_type(ty)) {
                return Err((i + 1, "invalid type"));
            }
            if rows
                .insert(
                    path,
                    Operation {
                        effect,
                        result,
                        arguments,
                    },
                )
                .is_some()
            {
                return Err((i + 1, "duplicate operation"));
            }
        }
        Ok(Self(rows))
    }
    pub fn get(&self, path: &str) -> Option<Signature<'_>> {
        let op = self.0.get(path)?;
        Some(Signature {
            effect: op.effect,
            arguments: &op.arguments,
            result: op.result,
        })
    }
}
