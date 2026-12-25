use super::{Fields, Scalar, Session};
use crate::compiler::{error, identifier, Diagnostic};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Surface {
    Page,
    Modal,
}

pub struct Destination<'a> {
    pub name: &'a str,
    pub surface: Surface,
    pub parameters: Fields,
}

pub(super) struct Route {
    surface: Surface,
    keys: BTreeSet<String>,
}

impl Route {
    pub(super) fn declare(
        surface: Surface, params: &[&str], initial: &Fields, is_initial: bool, line: usize,
    ) -> Result<Self, Diagnostic> {
        let mut keys = BTreeSet::new();
        for &key in params {
            let value = initial.get(key).ok_or_else(|| error("unknown-field", line, key))?;
            if is_initial && value == &Scalar::Null {
                return Err(error("null-parameter", line, key));
            }
            if !keys.insert(key.into()) {
                return Err(error("duplicate-parameter", line, key));
            }
        }
        Ok(Self { surface, keys })
    }

    pub(super) fn missing_value<'a>(&'a self, fields: &Fields) -> Option<&'a String> {
        self.keys.iter().find(|k| fields[*k] == Scalar::Null)
    }
}

pub(super) fn target<'a>(
    token: &'a str, routes: &BTreeMap<String, Route>, states: &BTreeSet<&str>, line: usize,
) -> Result<&'a str, Diagnostic> {
    let (name, arguments) = match token.split_once('(') {
        Some((name, rest)) => (name, rest.strip_suffix(')').ok_or_else(|| error("syntax", line, token))?),
        None => (token, ""),
    };
    if !states.contains(name) {
        return Err(error("unknown-state", line, name));
    }
    let Some(route) = routes.get(name) else {
        if !routes.is_empty() || token != name {
            return Err(error("unknown-destination", line, name));
        }
        return Ok(name);
    };
    let mut seen = BTreeSet::new();
    if !arguments.is_empty() {
        for key in arguments.split(',') {
            if !identifier(key) || !route.keys.contains(key) {
                return Err(error("unknown-parameter", line, key));
            }
            if !seen.insert(key) {
                return Err(error("duplicate-parameter", line, key));
            }
        }
    }
    for key in &route.keys {
        if !seen.contains(key.as_str()) {
            return Err(error("missing-parameter", line, key));
        }
    }
    Ok(name)
}

impl Session<'_> {
    /// Project only declared arguments, leaving session-local fields private.
    pub fn destination(&self) -> Option<Destination<'_>> {
        let name = self.current.state.as_str();
        let route = self.machine.routes.get(name)?;
        let parameters = route.keys.iter()
            .map(|key| (key.clone(), self.current.values[key].clone()))
            .collect();
        Some(Destination { name, surface: route.surface, parameters })
    }
}
