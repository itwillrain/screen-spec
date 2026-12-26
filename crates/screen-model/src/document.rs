//! The source header selects the compiler. Never retry a different schema after a diagnostic.
use crate::{
    compile_array_ir,
    flow::Machine,
    screen::{compile_screen_ir, Signature},
    Diagnostic,
};

pub fn compile_ir<'a>(
    source: &str,
    contract: impl Fn(&str) -> Option<Signature<'a>>,
) -> Result<String, Diagnostic> {
    if let Some(result) =
        standalone(source).or_else(|| crate::screen::try_compile(source, &contract))
    {
        return result;
    }
    compile_screen_ir(source, contract).map_err(|finding| Diagnostic {
        line: finding.line + 1,
        code: finding.code,
        detail: format!("column {}", finding.character + 1),
    })
}

/// None delegates the document to the structured screen analyzer.
pub fn compile_array_or_flow(source: &str) -> Option<Result<String, Diagnostic>> {
    standalone(source).or_else(|| crate::screen::try_compile(source, &|_| None))
}
fn standalone(source: &str) -> Option<Result<String, Diagnostic>> {
    let mut header = source.lines().flat_map(|line| {
        line.split("//")
            .next()
            .unwrap_or_default()
            .split_whitespace()
    });
    match (header.next(), header.next(), header.next()) {
        (Some("array"), _, _) => Some(compile_array_ir(source)),
        (Some("screen"), Some(_), Some(state)) if crate::compiler::identifier(state) => {
            Some(Machine::compile(source).and_then(|machine| machine.to_ir()))
        }
        _ => None,
    }
}
