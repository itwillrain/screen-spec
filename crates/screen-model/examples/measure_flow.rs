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
    let mut samples = Vec::new();
    for batch in 0..10 {
        let start = Instant::now();
        for _ in 0..10000 {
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
        }
        if batch > 0 {
            samples.push(start.elapsed().as_nanos() / 10000);
        }
    }
    samples.sort_unstable();
    println!("csv_four_steps_ns={}", samples[4]);
}
