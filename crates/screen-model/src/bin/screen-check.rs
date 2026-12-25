use screen_model::{flow::Machine, Model};
use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let Some(path) = args.first() else {
        eprintln!("usage: screen-check FILE");
        return ExitCode::from(64);
    };
    let source = match std::fs::read_to_string(path) {
        Ok(source) => source,
        Err(err) => {
            eprintln!("{path}: {err}");
            return ExitCode::from(64);
        }
    };
    if args[1..] == ["--array-ir"] || args.get(1).is_some_and(|arg| arg == "--ir") {
        let result = if args[1] == "--array-ir" {
            screen_model::compile_array_ir(&source)
        } else {
            let input;
            let contracts = match &args[2..] {
                [] => screen_model::screen::Contracts::default(),
                [flag, file] if flag == "--contracts" => {
                    input = match std::fs::read_to_string(file) {
                        Ok(text) => text,
                        Err(err) => {
                            eprintln!("{file}: {err}");
                            return ExitCode::from(64);
                        }
                    };
                    match screen_model::screen::Contracts::parse(&input) {
                        Ok(table) => table,
                        Err((line, reason)) => {
                            eprintln!("{file}:{line}: {reason}");
                            return ExitCode::from(64);
                        }
                    }
                }
                _ => return usage(),
            };
            screen_model::compile_ir(&source, |api| contracts.get(api))
        };
        return match result {
            Ok(ir) => {
                println!("{ir}");
                ExitCode::SUCCESS
            }
            Err(err) => {
                eprintln!("{path}:{}: {} {}", err.line, err.code, err.detail);
                ExitCode::FAILURE
            }
        };
    }
    if args.len() > 1 {
        return query(&source, &args[1..]);
    }
    let result = if source.split_whitespace().next() == Some("array") {
        Model::compile(&source).map(|_| Vec::new())
    } else {
        Machine::compile(&source).map(|machine| machine.diagnostics(4096))
    };
    match result {
        Err(err) => {
            println!("{path}:{}: {} {}", err.line, err.code, err.detail);
            ExitCode::FAILURE
        }
        Ok(findings) if !findings.is_empty() => {
            let mut status = 2;
            for d in findings {
                let reason = match d.code {
                    "unknown-limit" => "探索上限",
                    "unknown-state-external" | "unknown-event" => "外部結果に依存",
                    _ => {
                        status = 1;
                        "初期状態から有効な操作列が存在しない"
                    }
                };
                println!("{path}:{}: {} {} ({reason})", d.line, d.code, d.detail);
            }
            ExitCode::from(status)
        }
        Ok(_) => {
            println!("{path}:1: ok");
            ExitCode::SUCCESS
        }
    }
}

// Identifiers are restricted to ASCII letters, digits and underscores by
// the compiler. Only synthetic message values are emitted, never snapshots.
fn steps(items: &[screen_model::flow::paths::Step]) -> String {
    use screen_model::flow::Scalar;
    let mut rows = Vec::new();
    for item in items {
        let fields = item
            .values
            .iter()
            .map(|(key, value)| {
                let v = match value {
                    Scalar::Text(_) => "\"x\"".to_owned(),
                    Scalar::Bool(v) => v.to_string(),
                    Scalar::Count(v) => v.to_string(),
                    Scalar::Null => "null".to_owned(),
                };
                format!(r#""{key}":{v}"#)
            })
            .collect::<Vec<_>>()
            .join(",");
        rows.push(format!(
            r#"{{"event":"{}","kind":"{}","line":{},"values":{{{fields}}}}}"#,
            item.event, item.kind, item.line
        ));
    }
    format!("[{}]", rows.join(","))
}
fn query(source: &str, args: &[String]) -> ExitCode {
    let (from, goals, limit) = match args {
        [cmd, goals, rest @ ..] if cmd == "reach" => (None, goals, rest),
        [cmd, from, goals, rest @ ..] if cmd == "recover" => (Some(from.as_str()), goals, rest),
        _ => return usage(),
    };
    let budget = match limit {
        [] => 10000,
        [value] => match value.parse::<usize>() {
            Ok(n @ 1..=100000) => n,
            _ => return usage(),
        },
        _ => return usage(),
    };
    let machine = match Machine::compile(source) {
        Ok(machine) => machine,
        Err(err) => {
            println!(
                r#"{{"status":"invalid","line":{},"reason":"{}"}}"#,
                err.line, err.code
            );
            return ExitCode::from(64);
        }
    };
    let r = machine.paths(from, &goals.split(',').collect::<Vec<_>>(), budget);
    println!(
        r#"{{"status":"{}","reason":"{}","line":{},"budget":{budget},"visited":{},"evaluated":{},"sources":{},"complete":{},"trace":{},"recovery":{}}}"#,
        r.status,
        r.reason,
        r.line,
        r.visited,
        r.evaluated,
        r.sources,
        r.complete,
        steps(&r.trace),
        steps(&r.recovery)
    );
    ExitCode::from(match r.status {
        "reached" | "verified" => 0,
        "unreachable" | "counterexample" => 1,
        "inconclusive" => 2,
        _ => 64,
    })
}
fn usage() -> ExitCode {
    eprintln!("usage: screen-check FILE [--ir [--contracts FILE] | --array-ir | reach GOALS [BUDGET] | recover SOURCE GOALS [BUDGET]]");
    ExitCode::from(64)
}
