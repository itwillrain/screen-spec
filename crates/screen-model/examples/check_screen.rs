//! Line-oriented result for comparing a single UTF-8 source on stdin.
use screen_model::screen::{analyze_typed, Contracts};
use std::io::{self, Read};
fn main() -> io::Result<()> {
    let mut source = String::new();
    io::stdin().read_to_string(&mut source)?;
    let contracts = Contracts::parse(include_str!("contracts.tsv")).unwrap();
    let contract = |path: &str| contracts.get(path);
    if std::env::args().nth(1).as_deref() == Some("--ir") {
        let ir = screen_model::compile_ir(&source, contract).map_err(|e| {
            io::Error::new(
                io::ErrorKind::InvalidData,
                format!("{} {} {}", e.code, e.line, e.detail),
            )
        })?;
        println!("{ir}");
        return Ok(());
    }
    match analyze_typed(&source, contract) {
        Ok(screen) => println!("accept {}", screen.name),
        Err(e) => println!("{} {} {} {}", e.code, e.byte, e.line, e.character),
    }
    Ok(())
}
