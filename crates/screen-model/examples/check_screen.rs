//! Line-oriented result for comparing a single UTF-8 source on stdin.
use screen_model::screen::{analyze_typed, compile_screen_ir, Effect, Signature};
use std::io::{self, Read};
fn main() -> io::Result<()> {
    let mut source = String::new();
    io::stdin().read_to_string(&mut source)?;
    if std::env::args().nth(1).as_deref() == Some("--flow-ir") {
        let ir = screen_model::flow::Machine::compile(&source)
            .and_then(|m| m.to_ir())
            .map_err(|e| {
                io::Error::new(io::ErrorKind::InvalidData, format!("{} {}", e.code, e.line))
            })?;
        println!("{ir}");
        return Ok(());
    }
    let contract = |path: &str| {
        let (effect, arguments, result): (Effect, &'static [&'static str], _) = match path {
            "Store.createOrder" => (Effect::Change, &["string"], "Receipt"),
            "Store.quote" => (Effect::Read, &["CartItem[]", "Coupon?"], "Quote"),
            "Store.validateCoupon" => (Effect::Read, &["string"], "Coupon"),
            "Store.stock" => (Effect::Read, &["string"], "int"),
            "Lab.setPower" => (Effect::Change, &["bool"], "bool"),
            "Lab.read" => (Effect::Read, &[], "Reading"),
            _ => return None,
        };
        Some(Signature {
            effect,
            arguments,
            result,
        })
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
    match analyze_typed(&source, contract) {
        Ok(screen) => println!("accept {}", screen.name),
        Err(e) => println!("{} {} {} {}", e.code, e.byte, e.line, e.character),
    }
    Ok(())
}
