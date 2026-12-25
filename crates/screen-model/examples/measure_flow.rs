use screen_model::flow::{Machine, Message, Scalar::*};
use std::hint::black_box;
use std::time::Instant;

const SOURCE: &str = include_str!("../../../examples/yabane/exchange.screen");

fn main() {
    let machine = Machine::compile(SOURCE).unwrap();
    let sequence = [
        Message::input("read", [("csv", Text("first".into()))]),
        Message::outcome("success", 1, [("candidate", Text("old".into())), ("count", Count(1))]),
        Message::input("read", [("csv", Text("next".into()))]),
        Message::outcome("failure", 2, [("error", Text("invalid".into()))]),
    ];
    let csv = median_ns(|| {
        let mut session = machine.start();
        let mut requests = 0;
        for message in &sequence {
            if black_box(session.dispatch(message)).unwrap().is_some() {
                requests += 1;
            }
        }
        assert_eq!(requests, 2);
        assert_eq!(session.snapshot().state, "failed");
        assert_eq!(session.snapshot().values["candidate"], Null);
    });
    println!("csv_four_steps_ns={csv}");

    let users = Machine::compile(include_str!("users.screen")).unwrap();
    let actions = [
        Message::input("search", [("filter", Text("active".into()))]),
        Message::input("open", [("userId", Text("42".into())), ("draft", Text("Ada".into()))]),
        Message::input("review", []),
        Message::input("save", []),
        Message::outcome("saved", 1, []),
    ];
    let navigation = median_ns(|| {
        let mut session = users.start();
        for message in &actions {
            let _ = black_box(session.dispatch(message)).unwrap();
            black_box(session.destination().unwrap());
        }
        assert_eq!(session.snapshot().state, "list");
        assert_eq!(session.snapshot().values["draft"], Null);
    });
    println!("navigation_five_steps_ns={navigation}");

    let check = median_ns(|| {
        assert!(!black_box(users.diagnostics(4096)).is_empty());
    });
    println!("static_users_ns={check}");

    let schedule = [
        Message::input("read", [("csv", Text("A".into()))]),
        Message::input("refresh", [("csv", Text("B".into()))]),
        Message::outcome("success", 1, [("candidate", Text("A".into())), ("count", Count(1))]),
        Message::outcome("success", 2, [("candidate", Text("B".into())), ("count", Count(2))]),
    ];
    let mode = std::env::args().nth(1);
    if mode.as_deref() != Some("recovery") {
        let order = median_ns(|| {
            let report = black_box(machine.check_order(&schedule, 100));
            assert_eq!(report.verdict, screen_model::flow::order::Verdict::Verified);
            assert_eq!(report.complete, 2);
        });
        println!("response_order_ns={order}");
    }
    if mode.as_deref() != Some("order") {
        let recovery = median_ns(|| {
            let report = black_box(machine.paths(Some("failed"), &["preview", "idle"], 100));
            assert_eq!(report.status, "verified");
        });
        println!("recovery_ns={recovery}");
    }
    if let Ok(status) = std::fs::read_to_string("/proc/self/status") {
        if let Some(peak) = status.lines().find(|line| line.starts_with("VmHWM:")) {
            println!("{peak}");
        }
    }
}

fn median_ns(mut run: impl FnMut()) -> u128 {
    let mut samples = Vec::new();
    for batch in 0..10 {
        let start = Instant::now();
        for _ in 0..10000 {
            run();
        }
        if batch > 0 {
            samples.push(start.elapsed().as_nanos() / 10000);
        }
    }
    samples.sort_unstable();
    samples[4]
}
