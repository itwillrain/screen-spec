//! Finite-state reachability and AG(source => EF goal) over the dispatch rules.
use super::{Kind, Machine, Message, Rejection, Scalar, Session, Type, Write};
use std::collections::{BTreeMap, VecDeque};

#[derive(Debug)]
pub struct Step {
    pub event: String,
    pub line: usize,
    pub kind: &'static str,
    pub values: BTreeMap<String, Scalar>,
}

#[derive(Debug)]
pub struct Report {
    pub status: &'static str,
    pub reason: &'static str,
    pub line: usize,
    pub visited: usize,
    pub evaluated: usize,
    pub sources: usize,
    pub complete: bool,
    pub trace: Vec<Step>,
    pub recovery: Vec<Step>,
}

struct Node<'a> {
    session: Session<'a>,
    parent: Option<(usize, usize)>,
    incoming: Vec<(usize, usize)>,
    outgoing: bool,
    route: Option<(usize, usize)>,
}

impl<'a> Node<'a> {
    fn new(session: Session<'a>, parent: Option<(usize, usize)>) -> Self {
        Self {
            session,
            parent,
            incoming: vec![],
            outgoing: false,
            route: None,
        }
    }
}

// Only nullability, zero vs positive and the presence of a pending request
// affect dispatch. A stale response cannot change the snapshot (M25).
fn key(session: &Session<'_>) -> (String, bool, Vec<u8>) {
    let flags = session
        .current
        .values
        .values()
        .map(|value| match value {
            Scalar::Null => 0,
            Scalar::Count(0) => 1,
            _ => 2,
        })
        .collect();
    (
        session.current.state.clone(),
        session.pending.is_some(),
        flags,
    )
}

impl Machine {
    /// Without a source, find a shortest path from the initial state.
    /// With a source, check every reachable valuation of that state.
    pub fn paths(&self, source: Option<&str>, goals: &[&str], budget: usize) -> Report {
        let mut report = Report {
            status: "inconclusive",
            reason: "budget",
            line: self.header,
            visited: 1,
            evaluated: 0,
            sources: 0,
            complete: false,
            trace: vec![],
            recovery: vec![],
        };
        if goals.is_empty()
            || source
                .iter()
                .chain(goals)
                .any(|s| !self.states.iter().any(|v| v == s))
        {
            report.status = "invalid";
            report.reason = "unknown-state";
            return report;
        }
        let mut nodes = vec![Node::new(self.start(), None)];
        let is_goal = |node: &Node<'_>| goals.contains(&node.session.current.state.as_str());
        if source.is_none() && is_goal(&nodes[0]) {
            report.status = "reached";
            report.reason = "initial";
            return report;
        }
        let mut seen = BTreeMap::from([(key(&nodes[0].session), 0)]);
        let mut samples: Vec<(usize, Message)> = vec![];
        let mut cursor = 0;
        let mut unknown = false;
        // Generate variants only when their source is reached. Store each
        // representative once, including reads of multiple count fields.
        let mut variants = BTreeMap::new();
        let guards: std::collections::BTreeSet<_> = self
            .rules
            .values()
            .filter_map(|r| r.positive.as_ref())
            .collect();
        while cursor < nodes.len() {
            for (name, rule) in &self.rules {
                let current = &nodes[cursor].session;
                if !rule.from.contains(&current.current.state)
                    || (rule.kind != Kind::Input && current.pending.is_none())
                {
                    continue;
                }
                let counts: Vec<_> = rule
                    .writes
                    .iter()
                    .filter_map(|(field, write)| {
                        (matches!(write, Write::Copy(Type::Count)) && guards.contains(field))
                            .then_some(field)
                    })
                    .collect();
                let Some(size) = 1usize.checked_shl(counts.len() as u32) else {
                    report.reason = "variant-limit";
                    return report;
                };
                for mask in 0..size {
                    if report.evaluated >= budget {
                        return report;
                    }
                    report.evaluated += 1;
                    let action = *variants.entry((name, mask)).or_insert_with(|| {
                        let mut msg = rule.sample(name);
                        for (bit, field) in counts.iter().enumerate() {
                            if mask & (1 << bit) != 0 {
                                msg.values.insert((*field).clone(), Scalar::Count(0));
                            }
                        }
                        samples.push((rule.line, msg));
                        samples.len() - 1
                    });
                    let mut next = nodes[cursor].session.clone();
                    let msg = &mut samples[action].1;
                    if msg.kind != Kind::Input {
                        msg.id = next.pending;
                    }
                    match next.dispatch(msg) {
                        Ok(_) => {}
                        Err(Rejection::Denied | Rejection::StaleRequest) => continue,
                        Err(_) => {
                            unknown = true;
                            continue;
                        }
                    }
                    let id = *seen.entry(key(&next)).or_insert_with(|| {
                        nodes.push(Node::new(next, Some((cursor, action))));
                        report.visited += 1;
                        nodes.len() - 1
                    });
                    nodes[cursor].outgoing = true;
                    nodes[id].incoming.push((cursor, action));
                    if source.is_none() && is_goal(&nodes[id]) {
                        report.status = "reached";
                        report.reason = "path";
                        report.trace = trace(&nodes, &samples, id);
                        return report;
                    }
                }
            }
            cursor += 1;
        }
        if unknown {
            report.reason = "invalid-transition";
            return report;
        }
        report.complete = true;
        let Some(source) = source else {
            report.status = "unreachable";
            report.reason = "no-path";
            return report;
        };
        // Reverse BFS marks all snapshots with a path to any goal. A visited
        // cycle by itself is not a witness of recovery.
        let mut work = VecDeque::new();
        for (i, node) in nodes.iter().enumerate() {
            if is_goal(node) {
                work.push_back(i);
            }
            if node.session.current.state == source {
                report.sources += 1;
            }
        }
        while let Some(id) = work.pop_front() {
            for (prev, action) in std::mem::take(&mut nodes[id].incoming) {
                if !is_goal(&nodes[prev]) && nodes[prev].route.is_none() {
                    nodes[prev].route = Some((id, action));
                    work.push_back(prev);
                }
            }
        }
        let mut sources = nodes
            .iter()
            .enumerate()
            .filter(|(_, n)| n.session.current.state == source);
        let Some((first, _)) = sources.clone().next() else {
            report.reason = "source-unreachable";
            return report;
        };
        if let Some((bad, node)) = sources.find(|(_, n)| !is_goal(n) && n.route.is_none()) {
            report.status = "counterexample";
            report.reason = if node.session.pending.is_some() {
                "waiting"
            } else if node.outgoing {
                "no-path"
            } else {
                "dead-end"
            };
            report.trace = trace(&nodes, &samples, bad);
            return report;
        }
        report.status = "verified";
        report.reason = "path";
        report.trace = trace(&nodes, &samples, first);
        let mut id = first;
        while let Some((next, action)) = nodes[id].route {
            report.recovery.push(step(&samples[action]));
            id = next;
        }
        report
    }
}

fn step((line, msg): &(usize, Message)) -> Step {
    Step {
        line: *line,
        event: msg.name.clone(),
        values: msg.values.clone(),
        kind: match msg.kind {
            Kind::Input => "input",
            Kind::Outcome => "outcome",
            Kind::Cancel => "cancel",
        },
    }
}
fn trace(nodes: &[Node<'_>], samples: &[(usize, Message)], mut id: usize) -> Vec<Step> {
    let mut steps = vec![];
    while let Some((parent, action)) = nodes[id].parent {
        steps.push(step(&samples[action]));
        id = parent;
    }
    steps.reverse();
    steps
}
