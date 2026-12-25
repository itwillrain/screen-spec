use super::{Fields, Kind, Machine, Message, Rule, Scalar, Type, Write};
use crate::compiler::{error, Diagnostic};
use std::collections::{BTreeSet, VecDeque};

// The only data guard is count > 0. Positive input enables every path that
// zero enables, and no rule tests equality of text or boolean inputs.
fn representative(ty: Type) -> Scalar {
    match ty {
        Type::Text => Scalar::Text("x".into()),
        Type::Count => Scalar::Count(1),
        Type::Bool => Scalar::Bool(true),
    }
}

impl Rule {
    pub(super) fn sample(&self, name: &str) -> Message {
        let mut values = Fields::new();
        if self.kind != Kind::Cancel {
            for (key, write) in &self.writes {
                if let Write::Copy(ty) = write {
                    values.insert(key.clone(), representative(*ty));
                }
            }
            if let Some(effect) = &self.effect {
                for (key, ty) in &effect.arguments {
                    if let Some(ty) = ty {
                        values.insert(key.clone(), representative(*ty));
                    }
                }
            }
        }
        Message { kind: self.kind, name: name.into(), values, id: None }
    }
}

impl Machine {
    /// Only report unreachable after exhausting the abstract state space.
    pub fn diagnostics(&self, limit: usize) -> Vec<Diagnostic> {
        let mut seen = BTreeSet::new();
        let mut states = BTreeSet::new();
        let mut events = BTreeSet::new();
        let mut queue = VecDeque::from([(self.start(), false)]);
        let mut samples: Vec<_> = self.rules.iter().map(|(name, r)| (r, r.sample(name))).collect();
        let mut truncated = false;
        while let Some((session, external)) = queue.pop_front() {
            let snapshot = session.snapshot();
            let flags: Vec<_> = snapshot.values.values().map(|v| match v {
                Scalar::Null => 0,
                Scalar::Count(0) => 1,
                _ => 2,
            }).collect();
            if !seen.insert((snapshot.state.clone(), session.pending.is_some(), flags, external)) {
                continue;
            }
            if seen.len() > limit {
                truncated = true;
                break;
            }
            states.insert((snapshot.state.clone(), external));
            for (rule, msg) in &mut samples {
                if !rule.from.contains(&snapshot.state) {
                    continue;
                }
                if rule.kind != Kind::Input {
                    let Some(id) = session.pending else { continue };
                    msg.id = Some(id);
                }
                let mut next = session.clone();
                if next.dispatch(msg).is_ok() {
                    let depends = external || rule.kind == Kind::Outcome;
                    events.insert((msg.name.clone(), depends));
                    if queue.len() >= limit {
                        truncated = true;
                        break;
                    }
                    queue.push_back((next, depends));
                }
            }
            if truncated {
                break;
            }
        }
        if truncated {
            return vec![error("unknown-limit", self.header, "analysis budget exhausted")];
        }
        let mut result = Vec::new();
        for state in &self.states {
            if !states.contains(&(state.clone(), false)) {
                let code = if states.contains(&(state.clone(), true)) {
                    "unknown-state-external"
                } else {
                    "unreachable-state"
                };
                result.push(error(code, self.header, state));
            }
        }
        for (name, rule) in &self.rules {
            if !events.contains(&(name.clone(), false)) {
                let code = if events.contains(&(name.clone(), true)) {
                    "unknown-event"
                } else {
                    "unreachable-event"
                };
                result.push(error(code, rule.line, name));
            }
        }
        result.sort_by_key(|d| d.line);
        result
    }
}
