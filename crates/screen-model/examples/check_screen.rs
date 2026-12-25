//! Line-oriented result for comparing a single UTF-8 source on stdin.
use screen_model::screen::{analyze_with_contract, Effect};
use std::io::{self, Read};
fn main() -> io::Result<()> {
    let mut source = String::new();
    io::stdin().read_to_string(&mut source)?;
    match analyze_with_contract(&source, |path| match path {
        "Store.createOrder" | "Lab.setPower" => Some(Effect::Change),
        "Store.quote" | "Store.validateCoupon" | "Store.stock" | "Lab.read" => Some(Effect::Read),
        _ => None,
    }) {
        Ok(screen) => println!("accept {}", screen.name),
        Err(e) => println!("{} {} {} {}", e.code, e.byte, e.line, e.character),
    }
    Ok(())
}
