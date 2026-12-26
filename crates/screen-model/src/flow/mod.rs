//! One synchronous transition per message. Requests are data; this crate performs no I/O.
mod ir;
mod parse;
mod analysis;
pub mod order;
pub mod paths;
mod navigation;
pub use navigation::{Destination, Surface};
use navigation::Route;

use std::collections::BTreeMap;
use std::sync::Arc;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Scalar {
    Null,
    Text(Arc<str>),
    Count(u32),
    Bool(bool),
}

type Fields = BTreeMap<String, Scalar>;

fn fields<const N: usize>(values: [(&str, Scalar); N]) -> Fields {
    values.into_iter().map(|(k, v)| (k.into(), v)).collect()
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Input,
    Outcome,
    Cancel,
}

#[derive(Clone)]
pub struct Message {
    id: Option<u64>,
    kind: Kind,
    name: String,
    values: Fields,
}

impl Message {
    pub fn input<const N: usize>(name: &str, values: [(&str, Scalar); N]) -> Self {
        Self { id: None, kind: Kind::Input, name: name.into(), values: fields(values) }
    }

    pub fn outcome<const N: usize>(name: &str, id: u64, values: [(&str, Scalar); N]) -> Self {
        Self { id: Some(id), kind: Kind::Outcome, name: name.into(), values: fields(values) }
    }

    pub fn cancel(name: &str, id: u64) -> Self {
        Self { id: Some(id), kind: Kind::Cancel, name: name.into(), values: Fields::new() }
    }

    fn read(&self, key: &str, ty: Type) -> Result<&Scalar, Rejection> {
        self.values.get(key)
            .filter(|v| ty.accepts(v))
            .ok_or_else(|| Rejection::InvalidValue(key.into()))
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Snapshot {
    pub state: String,
    pub values: Fields,
}

impl Snapshot {
    pub fn new<const N: usize>(state: &str, values: [(&str, Scalar); N]) -> Self {
        Self { state: state.into(), values: fields(values) }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct Request {
    pub id: Option<u64>,
    pub name: String,
    pub arguments: Fields,
}

impl Request {
    pub fn new<const N: usize>(name: &str, arguments: [(&str, Scalar); N]) -> Self {
        Self { id: None, name: name.into(), arguments: fields(arguments) }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum Rejection {
    StaleRequest,
    ExhaustedIds,
    UnknownEvent,
    InvalidMessage,
    Denied,
    InvalidValue(String),
}

pub type ResultOfStep = Result<Option<Request>, Rejection>;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Type {
    Text,
    Bool,
    Count,
}

impl Type {
    fn accepts(self, value: &Scalar) -> bool {
        matches!((self, value),
            (Self::Text, Scalar::Text(_)) |
            (Self::Bool, Scalar::Bool(_)) |
            (Self::Count, Scalar::Count(_)))
    }
}

enum Write {
    Literal(Scalar),
    Copy(Type),
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Policy {
    Notify,
    Reject,
    Latest,
}

struct Effect {
    policy: Policy,
    name: String,
    // None is a field from the updated snapshot, Some is a typed message argument.
    arguments: BTreeMap<String, Option<Type>>,
}

struct Rule {
    line: usize,
    kind: Kind,
    from: Vec<String>,
    to: String,
    positive: Option<String>,
    writes: BTreeMap<String, Write>,
    effect: Option<Effect>,
}

pub struct Machine {
    pub(crate) guards: BTreeMap<String,String>,
    header: usize,
    states: Vec<String>,
    initial: Snapshot,
    routes: BTreeMap<String, Route>,
    rules: BTreeMap<String, Rule>,
}

#[derive(Clone)]
pub struct Session<'a> {
    machine: &'a Machine,
    current: Snapshot,
    issued: u64,
    pending: Option<u64>,
}

impl Session<'_> {
    pub fn snapshot(&self) -> &Snapshot {
        &self.current
    }

    pub fn dispatch(&mut self, message: &Message) -> ResultOfStep {
        let rule = self.machine.rules.get(&message.name).ok_or(Rejection::UnknownEvent)?;
        if message.kind != rule.kind {
            return Err(Rejection::InvalidMessage);
        }
        if message.kind != Kind::Input && message.id != self.pending {
            return Err(Rejection::StaleRequest);
        }
        if message.kind == Kind::Input && self.pending.is_some()
            && !matches!(&rule.effect, Some(effect) if effect.policy == Policy::Latest)
        {
            return Err(Rejection::Denied);
        }
        if !rule.from.contains(&self.current.state) {
            return Err(Rejection::Denied);
        }
        if let Some(field) = &rule.positive {
            if self.current.values[field] == Scalar::Count(0) {
                return Err(Rejection::Denied);
            }
        }

        // Build the entire result before committing. A bad request argument can still fail here.
        let mut next = self.current.values.clone();
        for (key, write) in &rule.writes {
            let value = match write {
                Write::Literal(v) => v,
                Write::Copy(ty) => message.read(key, *ty)?,
            };
            next.insert(key.clone(), value.clone());
        }
        if let Some(key) = self.machine.routes.get(&rule.to).and_then(|route| route.missing_value(&next)) {
            return Err(Rejection::InvalidValue(key.clone()));
        }
        let mut request = None;
        if let Some(effect) = &rule.effect {
            let mut arguments = Fields::new();
            for (key, source) in &effect.arguments {
                let value = match source {
                    Some(ty) => message.read(key, *ty)?,
                    None => &next[key],
                };
                if value == &Scalar::Null {
                    return Err(Rejection::InvalidValue(key.clone()));
                }
                arguments.insert(key.clone(), value.clone());
            }
            let id = match effect.policy {
                Policy::Notify => None,
                Policy::Reject | Policy::Latest => {
                    Some(self.issued.checked_add(1).ok_or(Rejection::ExhaustedIds)?)
                }
            };
            request = Some(Request { id, name: effect.name.clone(), arguments });
        }
        // Only a fully validated transition may settle or supersede the pending attempt.
        self.pending = request.as_ref().and_then(|r| r.id);
        if let Some(id) = self.pending {
            self.issued = id;
        }
        self.current = Snapshot { state: rule.to.clone(), values: next };
        Ok(request)
    }
}

/// Independent oracle for one step. The result is never passed into dispatch.
pub struct Expected(pub Message, pub Snapshot, pub ResultOfStep);

#[derive(Debug)]
pub struct Counterexample {
    pub step: usize,
    pub event: String,
    pub actual: Snapshot,
    pub result: ResultOfStep,
}

impl Machine {
    pub fn start(&self) -> Session<'_> {
        Session { machine: self, current: self.initial.clone(), issued: 0, pending: None }
    }

    pub fn verify(&self, trace: &[Expected]) -> Result<(), Box<Counterexample>> {
        let mut session = self.start();
        for (index, Expected(message, snapshot, expected)) in trace.iter().enumerate() {
            let result = session.dispatch(message);
            if session.snapshot() != snapshot || &result != expected {
                return Err(Box::new(Counterexample {
                    step: index + 1,
                    event: message.name.clone(),
                    actual: session.current,
                    result,
                }));
            }
        }
        Ok(())
    }
}

impl Machine {
    pub(crate) fn receives(&self, key: &str) -> bool {
        self.rules.values().any(|rule| matches!(rule.writes.get(key),Some(Write::Copy(_))))
    }

    pub(crate) fn bool_argument(&self, name: &str) -> Option<&str> {
        let rule = self.rules.get(name)?;
        if rule.kind != Kind::Input { return None; }
        let mut args = rule.effect.as_ref()?.arguments.iter().filter(|(_,ty)| ty.is_some());
        match (args.next(), args.next()) {
            (Some((key, Some(Type::Bool))), None) => Some(key),
            _ => None,
        }
    }
}
