use std::{collections::HashSet, env, fs, time::Instant};

fn check(source: &str) -> usize {
    let mut seen = HashSet::new();
    let mut errors = 0;
    for line in source.split('\n') {
        if line.is_empty() { continue; }
        let parts: Vec<_> = line.split(' ').collect();
        if parts[0] == "screen" {
            seen.clear();
            continue;
        }
        if parts.len() != 9 || parts[0] != "input" || parts[2] != "editing"
            || parts[3] != "->" || parts[4] != "applied" || parts[5] != "when"
            || parts[7] != "!=" || parts[8] != "0" {
            errors += 1;
        }
        if !seen.insert(parts[1]) { errors += 1; }
    }
    errors
}

fn main() {
    let source = fs::read_to_string(env::args().nth(1).unwrap()).unwrap();
    let expected: usize = env::args().nth(2).unwrap().parse().unwrap();
    let mut times = Vec::new();
    for i in 0..40 {
        let start = Instant::now();
        let errors = check(&source);
        let ms = start.elapsed().as_secs_f64() * 1000.0;
        assert_eq!(errors, expected);
        if i >= 9 { times.push(ms); }
    }
    times.sort_by(f64::total_cmp);
    println!("median_ms {}", times[15]);
}
