//! Line-oriented result for comparing a single UTF-8 source on stdin.
use screen_model::screen::{analyze_with_contract, compile_screen_ir, Effect};
use std::io::{self, Read};
fn main() -> io::Result<()> {
    let mut source = String::new();
    io::stdin().read_to_string(&mut source)?;
    let contract = |path: &str| match path {
        "Store.createOrder" | "Lab.setPower" => Some(Effect::Change),
        "Store.quote" | "Store.validateCoupon" | "Store.stock" | "Lab.read" => Some(Effect::Read),
        _ => None,
    };
    if std::env::args().nth(1).as_deref() == Some("--ir") {
        let ir = compile_screen_ir(&source, contract).map_err(|e| {
            io::Error::new(
                io::ErrorKind::InvalidData,
                format!("{} {}:{}", e.code, e.line, e.character),
            )
        })?;
        println!("{ir}");
        return Ok(());
    }
    match analyze_with_contract(&source, contract) {
        Ok(screen) => println!("accept {}", screen.name),
        Err(e) => println!("{} {} {} {}", e.code, e.byte, e.line, e.character),
    }
    Ok(())
}
