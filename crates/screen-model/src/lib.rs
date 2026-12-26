//! Experimental keyed records for Screen Spec. No filesystem or UI dependencies.
mod array_ir;
mod edit_guard;
mod document;
pub use document::{compile_array_or_flow, compile_ir};
pub use array_ir::compile_array_ir;
mod compiler;
pub mod flow;
pub mod screen;
pub use compiler::{Diagnostic, Model};
use compiler::{Expr, Type};
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct Key(String, String);

impl Key {
    pub fn new(first: &str, second: &str) -> Self {
        Self(first.into(), second.into())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Value {
    Missing,
    Percent(u8),
    Bool(bool),
}

pub enum Input<'a> {
    Missing,
    Null,
    Text(&'a str),
}

impl Input<'_> {
    fn percentage(self) -> Result<Value, &'static str> {
        match self {
            Input::Missing => Err("missing"),
            Input::Null => Err("null"),
            Input::Text("") => Ok(Value::Missing),
            Input::Text(s) => {
                let n: f64 = s.parse().map_err(|_| "invalid")?;
                if !n.is_finite() {
                    return Err("invalid");
                }
                Ok(Value::Percent(n.clamp(0.0, 100.0).round() as u8))
            }
        }
    }
}

impl Type {
    fn accepts(self, value: Value) -> bool {
        matches!((self, value),
            (Self::Boolean, Value::Bool(_)) |
            (Self::Optional, Value::Missing) |
            (Self::Optional | Self::Percent, Value::Percent(0..=100)))
    }
}

type Values = BTreeMap<String, Value>;

#[derive(Clone)]
pub struct Record {
    key: Key,
    fields: Vec<(String, Value)>,
}

impl Record {
    pub fn new<const N: usize>(key: Key, fields: [(&str, Value); N]) -> Self {
        Self { key, fields: fields.into_iter().map(|(k, v)| (k.into(), v)).collect() }
    }
}

struct Row {
    values: Values,
    applied: Value,
}

pub struct Table<'a> {
    model: &'a Model,
    rows: BTreeMap<Key, Row>,
}

impl Model {
    fn derive(&self, values: &mut Values) {
        for (name, rule) in &self.rules {
            let read = |key: &str| if key == "0" { Value::Percent(0) } else { values[key] };
            let value = match rule {
                Expr::Alias(a) => read(a),
                Expr::Fallback(a, b) => match read(a) {
                    Value::Missing => read(b),
                    present => present,
                },
                Expr::Select(flag, yes, no) => {
                    read(if read(flag) == Value::Bool(true) { yes } else { no })
                }
            };
            values.insert(name.clone(), value);
        }
    }

    pub fn bind(&self, records: Vec<Record>) -> Result<Table<'_>, &'static str> {
        let mut rows = BTreeMap::new();
        for record in records {
            let key = record.key;
            if key.0.is_empty() || key.1.is_empty() {
                return Err("missing-key");
            }
            if rows.contains_key(&key) {
                return Err("duplicate-key");
            }
            let mut values = Values::new();
            for (name, value) in record.fields {
                let ty = self.fields.get(&name).ok_or("unknown-field")?;
                if !ty.accepts(value) {
                    return Err("type");
                }
                if values.insert(name, value).is_some() {
                    return Err("duplicate-field");
                }
            }
            let applied = *values.entry(self.draft.clone()).or_insert(Value::Missing);
            if values.len() != self.fields.len() {
                return Err("missing-field");
            }
            self.derive(&mut values);
            rows.insert(key, Row { values, applied });
        }
        Ok(Table { model: self, rows })
    }
}

impl Table<'_> {
    pub fn get(&self, key: &Key, name: &str) -> Result<Value, &'static str> {
        self.rows.get(key).ok_or("unknown-key")?.values.get(name).copied().ok_or("unknown-field")
    }

    pub fn applied(&self, key: &Key) -> Result<Value, &'static str> {
        Ok(self.rows.get(key).ok_or("unknown-key")?.applied)
    }

    pub fn edit(&mut self, key: &Key, input: Input<'_>) -> Result<(), &'static str> {
        let row = self.rows.get_mut(key).ok_or("unknown-key")?;
        if !self.model.editable.iter().all(|condition| condition.allows(&row.values)) {
            return Err("denied");
        }
        let value = input.percentage()?;
        row.values.insert(self.model.draft.clone(), value);
        self.model.derive(&mut row.values);
        Ok(())
    }

    pub fn set_field(&mut self, key: &Key, name: &str, value: Value) -> Result<(), &'static str> {
        let ty = self.model.fields.get(name).ok_or("unknown-field")?;
        if name == self.model.draft {
            return Err("use-edit");
        }
        if !ty.accepts(value) {
            return Err("type");
        }
        let row = self.rows.get_mut(key).ok_or("unknown-key")?;
        row.values.insert(name.into(), value);
        self.model.derive(&mut row.values);
        Ok(())
    }

    /// Only call with true after the current draft was successfully applied.
    pub fn apply(&mut self, succeeded: bool) -> Result<(), &'static str> {
        if !succeeded {
            return Err("denied");
        }
        for row in self.rows.values_mut() {
            row.applied = row.values[&self.model.draft];
        }
        Ok(())
    }
}
