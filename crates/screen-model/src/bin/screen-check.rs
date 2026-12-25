use screen_model::{flow::Machine, Model};
use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let [path] = args.as_slice() else {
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
