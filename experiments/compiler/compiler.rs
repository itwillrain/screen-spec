use std::collections::{HashMap, HashSet};
use std::fmt::Write;

struct Statement<'a> {
    line: usize,
    words: Vec<&'a str>,
}

fn ident(s: &str) -> bool {
    s.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)
        && s.bytes().all(|b| b.is_ascii_alphanumeric())
}

fn parse(source: &str) -> Result<Vec<Statement<'_>>, String> {
    let mut ast = Vec::new();
    for (i, line) in source.split('\n').enumerate() {
        let w: Vec<_> = line.split_whitespace().collect();
        if w.is_empty() { continue; }
        let valid = if ast.is_empty() {
            w.len() >= 3 && w[0] == "screen" && w[1..].iter().all(|s| ident(s))
        } else {
            match w.as_slice() {
                ["field", id, "number" | "boolean"] => ident(id),
                ["input", id, from, "->", to, "when", field, "==" | "!=", _] =>
                    ident(id) && ident(from) && ident(to) && ident(field),
                _ => false,
            }
        };
        if !valid { return Err(format!("E_PARSE:{}", i+1)); }
        ast.push(Statement { line:i+1, words:w });
    }
    if ast.is_empty() { return Err("E_PARSE:1".into()); }
    Ok(ast)
}

fn compile(source: &str) -> String {
    let ast = match parse(source) { Ok(v) => v, Err(e) => return e };
    let mut states = HashMap::new();
    let mut fields = HashMap::new();
    let mut seen = HashSet::new();
    let mut ir = String::new();
    for node in ast {
        let fail = |code: &str| format!("{code}:{}",node.line);
        let w=node.words;
        match w[0] {
            "screen" => for (i,s) in w[2..].iter().enumerate() {
                if states.insert(*s,i).is_some() { return fail("E_DUPLICATE"); }
            },
            "field" => {
                if fields.insert(w[1],(fields.len(),w[2])).is_some() { return fail("E_DUPLICATE"); }
            },
            _ => {
                if !seen.insert(w[1]) { return fail("E_DUPLICATE"); }
                let (Some(from),Some(to))=(states.get(w[2]),states.get(w[4])) else { return fail("E_STATE") };
                let Some(&(index,kind))=fields.get(w[6]) else { return fail("E_FIELD") };
                let literal=w[8];
                let tag=match kind {
                    "number" if literal.parse::<i32>().is_ok_and(|v|v.to_string()==literal) => "n:",
                    "boolean" if matches!(literal,"true"|"false") => "b:",
                    _ => return fail("E_TYPE"),
                };
                writeln!(ir,"{} {from} {to} {index} {} {tag}{literal}",w[1],w[7]).unwrap();
            }
        }
    }
    ir
}

#[cfg(not(target_arch="wasm32"))]
fn main() {
    print!("{}",compile(&std::io::read_to_string(std::io::stdin()).unwrap()));
}

#[cfg(target_arch="wasm32")]
mod web {
    use std::cell::RefCell;
    thread_local! {
        static INPUT: RefCell<Vec<u8>> = RefCell::new(Vec::new());
        static OUTPUT: RefCell<String> = RefCell::new(String::new());
    }
    #[no_mangle]
    pub extern "C" fn reserve(len:usize)->*mut u8 {
        INPUT.with_borrow_mut(|v|{v.resize(len,0);v.as_mut_ptr()})
    }
    #[no_mangle]
    pub extern "C" fn run()->*const u8 {
        let ir=INPUT.with_borrow(|v|super::compile(std::str::from_utf8(v).unwrap()));
        OUTPUT.with_borrow_mut(|out|{*out=ir;out.as_ptr()})
    }
    #[no_mangle]
    pub extern "C" fn size()->usize {OUTPUT.with_borrow(|out|out.len())}
}
