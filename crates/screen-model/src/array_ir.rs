//! Private interchange for keyed records. Only compiled ASCII identifiers,
//! percent thresholds and fixed tags are emitted, never input data or source text.
use crate::compiler::{Diagnostic, Expr, Model, Type};

pub fn compile_array_ir(source: &str) -> Result<String, Diagnostic> {
    Ok(encode(&Model::compile(source)?))
}

pub(crate) fn encode(model: &Model) -> String {
    let fields = model
        .fields
        .iter()
        .map(|(name, ty)| {
            let tag = match ty {
                Type::Boolean => "boolean",
                Type::Percent => "percent",
                Type::Optional => "draft",
            };
            format!(r#"["{name}","{tag}"]"#)
        })
        .collect::<Vec<_>>()
        .join(",");
    let rules = model
        .rules
        .iter()
        .map(|(name, expr)| match expr {
            Expr::Alias(a) => format!(r#"["{name}","alias","{a}"]"#),
            Expr::Fallback(a, b) => format!(r#"["{name}","fallback","{a}","{b}"]"#),
            Expr::Select(a, b, c) => format!(r#"["{name}","select","{a}","{b}","{c}"]"#),
        })
        .collect::<Vec<_>>()
        .join(",\n    ");
    let [first, second] = &model.keys;
    let array = &model.array;
    use crate::edit_guard::Condition;
    let editable = match model.editable.as_slice() {
        [Condition::Flag(name)] => format!(r#""{name}""#),
        terms => {
            let items = terms
                .iter()
                .map(|term| match term {
                    Condition::Flag(name) => format!(r#"["flag","{name}"]"#),
                    Condition::Greater(name, n) => format!(r#"["gt","{name}",{n}]"#),
                })
                .collect::<Vec<_>>()
                .join(",");
            format!("[{items}]")
        }
    };
    format!(
        r#"{{
  "format": "array-v1",
  "array": "{array}",
  "keys": ["{first}","{second}"],
  "fields": [{fields}],
  "editable": {editable},
  "rules": [
    {rules}
  ]
}}"#
    )
}
