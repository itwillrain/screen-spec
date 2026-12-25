//! Run with cargo run --release --offline --locked --example measure
use screen_model::{Input, Key, Model, Record, Value::*};
use std::hint::black_box;
use std::time::Instant;

const SOURCE: &str = include_str!("../../../examples/yabane/weekly.screen");

fn median_ns(mut run: impl FnMut(), count: u32) -> u128 {
    let mut samples = [0; 9];
    for _ in 0..count {
        run();
    }
    for sample in &mut samples {
        let start = Instant::now();
        for _ in 0..count {
            run();
        }
        *sample = start.elapsed().as_nanos() / u128::from(count);
    }
    samples.sort_unstable();
    samples[4]
}

fn main() {
    let compile = median_ns(|| {
        black_box(Model::compile(black_box(SOURCE)).unwrap());
    }, 1000);
    println!("compile_ns={compile}");
    let model = Model::compile(SOURCE).unwrap();
    for (members, weeks) in [(2, 2), (100, 8), (1000, 8)] {
        let mut records = Vec::new();
        for m in 0..members {
            for w in 0..weeks {
                records.push(Record::new(
                    Key::new(&m.to_string(), &w.to_string()),
                    [("standard", Percent(80)), ("inPeriod", Bool(true))],
                ));
            }
        }
        let mut table = model.bind(records).unwrap();
        let key = Key::new(&(members - 1).to_string(), &(weeks - 1).to_string());
        let mut zero = false;
        let edit = median_ns(|| {
            zero = !zero;
            let text = if zero { "0" } else { "" };
            table.edit(&key, Input::Text(black_box(text))).unwrap();
            let value = table.get(&key, "effective").unwrap();
            assert_eq!(value, Percent(if zero { 0 } else { 80 }));
        }, 10000);
        assert_eq!(table.applied(&key), Ok(Missing));
        assert_eq!(table.get(&Key::new("0", "0"), "override"), Ok(Missing));
        println!("cells={} edit_read_ns={edit}", members * weeks);
    }
}
