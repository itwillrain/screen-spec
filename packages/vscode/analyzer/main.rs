//! Private bridge. One length-prefixed UTF-8 document per request.
//! Only codes, offsets and ASCII identifiers are returned to the editor.
use screen_model::screen::{analyze_with_contract, Effect};
use std::collections::HashMap;
use std::io::{self, Read, Write};

// The array and flow compilers report a 1-based line and optional offending name.
// Keep CRLF bytes intact for the editor's UTF-8 to UTF-16 conversion.
fn diagnostic_offset(text: &str, error: &screen_model::Diagnostic) -> usize {
    let Some(line) = text.split_inclusive('\n').nth(error.line.saturating_sub(1)) else {
        return text.len();
    };
    let token = line
        .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
        .find(|word| !word.is_empty() && *word == error.detail)
        .unwrap_or_else(|| line.trim_start());
    token.as_ptr() as usize - text.as_ptr() as usize
}

fn main() -> io::Result<()> {
    let mut effects = HashMap::new();
    for arg in std::env::args().skip(1) {
        let (name, kind) = arg.split_once('=').ok_or(io::ErrorKind::InvalidInput)?;
        let effect = match kind {
            "read" => Effect::Read,
            "change" => Effect::Change,
            _ => return Err(io::ErrorKind::InvalidInput.into()),
        };
        effects.insert(name.to_owned(), effect);
    }
    let mut input = io::stdin().lock();
    let mut out = io::BufWriter::new(io::stdout().lock());
    let mut header = [0; 4];
    while input.read_exact(&mut header).is_ok() {
        let len = u32::from_le_bytes(header) as usize;
        if len > 4 * 1024 * 1024 {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        let mut bytes = vec![0; len];
        input.read_exact(&mut bytes)?;
        let text = std::str::from_utf8(&bytes).map_err(|_| io::ErrorKind::InvalidData)?;
        if let Some(result) = screen_model::compile_array_or_flow(text) {
            match result {
                Ok(_) => writeln!(out, "ok")?,
                Err(e) => writeln!(out, "{} {}", e.code, diagnostic_offset(text, &e))?,
            }
            out.flush()?;
            continue;
        }
        // The model borrows declaration and invocation identifiers from the input.
        let offset = |id: &str| id.as_ptr() as usize - text.as_ptr() as usize;
        match analyze_with_contract(text, |path| effects.get(path).copied()) {
            Ok(screen) => {
                write!(out, "ok")?;
                for id in screen.actions {
                    write!(out, " d:{}:{}", offset(id), id)?;
                }
                for (_, id) in screen.triggers {
                    write!(out, " r:{}:{}", offset(id), id)?;
                }
                writeln!(out)?;
            }
            Err(e) => writeln!(out, "{} {}", e.code, e.byte)?,
        }
        out.flush()?;
    }
    Ok(())
}
