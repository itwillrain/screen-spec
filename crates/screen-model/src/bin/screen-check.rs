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
        Model::compile(&source).map(|_| ())
    } else {
        Machine::compile(&source).map(|_| ())
    };
    match result {
        Err(err) => {
            println!("{path}:{}: {} {}", err.line, err.code, err.detail);
            ExitCode::FAILURE
        }
        Ok(()) => {
            println!("{path}:1: ok");
            ExitCode::SUCCESS
        }
    }
}
