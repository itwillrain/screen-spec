//! Finite schedules. User inputs and cancellations stay ordered; responses
//! can arrive in any order after their request has actually been issued.
use super::{Kind, Machine, Message, Rejection, ResultOfStep, Session};
use std::collections::VecDeque;

#[derive(Debug, PartialEq, Eq)]
pub enum Verdict {
    Verified,
    Violation(Vec<usize>),
    Cutoff,
    Unknown,
}

#[derive(Debug)]
pub struct Report {
    pub verdict: Verdict,
    pub explored: usize,
    pub complete: usize,
    pub depth: usize,
}

impl Machine {
    /// Each supplied action is used at most once. Repeat an outcome to model
    /// duplicate delivery. Violation indices refer to the supplied slice.
    pub fn check_order(&self, actions: &[Message], budget: usize) -> Report {
        explore(self, actions, budget, |session, msg| session.dispatch(msg))
    }
}

fn explore(
    machine: &Machine,
    actions: &[Message],
    budget: usize,
    deliver: impl Fn(&mut Session<'_>, &Message) -> ResultOfStep,
) -> Report {
    let mut report = Report { verdict: Verdict::Unknown, explored: 0, complete: 0, depth: 0 };
    if actions.is_empty() || actions.iter().any(|m| {
        m.id == Some(0) || !matches!(machine.rules.get(&m.name), Some(rule) if rule.kind == m.kind)
    }) {
        return report;
    }
    let mut queue = VecDeque::from([(machine.start(), Vec::<usize>::new())]);
    let mut invalid = false;
    while let Some((session, trace)) = queue.pop_front() {
        let mut user_turn = true;
        for (index, msg) in actions.iter().enumerate() {
            if trace.contains(&index) {
                continue;
            }
            if msg.kind != Kind::Outcome {
                if !user_turn {
                    continue;
                }
                user_turn = false;
            }
            if msg.id.is_some_and(|id| id > session.issued) {
                continue;
            }
            if report.explored >= budget || queue.len() >= 4096 {
                report.verdict = Verdict::Cutoff;
                return report;
            }
            report.explored += 1;
            let mut next = session.clone();
            let result = deliver(&mut next, msg);
            let stale = msg.kind == Kind::Outcome && msg.id != session.pending;
            let mut path = trace.clone();
            path.push(index);
            report.depth = report.depth.max(path.len());
            if stale {
                if result != Err(Rejection::StaleRequest) || next.current != session.current
                    || next.pending != session.pending || next.issued != session.issued
                {
                    report.verdict = Verdict::Violation(path);
                    return report;
                }
            } else if let Err(reason) = result {
                match reason {
                    Rejection::Denied | Rejection::StaleRequest => continue,
                    _ => {
                        invalid = true;
                        continue;
                    }
                }
            }
            if path.len() == actions.len() {
                report.complete += 1;
            } else {
                queue.push_back((next, path));
            }
        }
    }
    if !invalid && report.complete > 0 {
        report.verdict = Verdict::Verified;
    }
    report
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::flow::Scalar::*;

    fn actions() -> Vec<Message> {
        vec![
            Message::input("read", [("csv", Text("A".into()))]),
            Message::input("refresh", [("csv", Text("B".into()))]),
            Message::outcome("success", 1, [("candidate", Text("A".into())), ("count", Count(1))]),
            Message::outcome("success", 2, [("candidate", Text("B".into())), ("count", Count(2))]),
        ]
    }

    fn model() -> Machine {
        Machine::compile(include_str!("../../../../examples/yabane/exchange.screen")).unwrap()
    }

    // Deliberate host defect: tag a late reply with the newest ID.
    fn broken(session: &mut Session<'_>, msg: &Message) -> ResultOfStep {
        let mut wrong = msg.clone();
        if wrong.kind == Kind::Outcome {
            wrong.id = session.pending.or(msg.id);
        }
        session.dispatch(&wrong)
    }

    #[test]
    fn minimal_counterexample_is_replayable_and_disappears_after_fix() {
        let machine = model();
        let actions = actions();
        let report = explore(&machine, &actions, 100, broken);
        assert_eq!(report.verdict, Verdict::Violation(vec![0, 1, 2]));
        let mut replay = machine.start();
        let Verdict::Violation(trace) = report.verdict else { unreachable!() };
        assert_eq!(format!("{trace:?}"), include_str!("../../tests/stale.trace.json").trim());
        for index in trace {
            broken(&mut replay, &actions[index]).unwrap();
        }
        assert_eq!(replay.snapshot().values["candidate"], Text("A".into()));
        let fixed = machine.check_order(&actions, 100);
        assert_eq!(fixed.verdict, Verdict::Verified);
        assert_eq!(fixed.complete, 2);
        assert_eq!(fixed.depth, 4);
    }

    #[test]
    fn cancel_failure_and_duplicate_success_are_interleaved() {
        let mut steps = actions();
        steps[1] = Message::input("read", [("csv", Text("B".into()))]);
        steps.insert(1, Message::cancel("cancelRead", 1));
        steps.push(steps[4].clone());
        steps.push(Message::outcome("failure", 1, [("error", Text("late".into()))]));
        let report = model().check_order(&steps, 10000);
        assert_eq!(report.verdict, Verdict::Verified);
        assert!(report.complete >= 24);
    }

    #[test]
    fn limits_unissued_responses_and_invalid_payloads_are_not_proofs() {
        let machine = model();
        let mut steps = actions();
        assert_eq!(machine.check_order(&steps, 1).verdict, Verdict::Cutoff);
        assert_eq!(machine.check_order(&steps[2..], 100).verdict, Verdict::Unknown);
        steps[3] = Message::outcome("success", 2, []);
        assert_eq!(machine.check_order(&steps, 100).verdict, Verdict::Unknown);
    }
}
