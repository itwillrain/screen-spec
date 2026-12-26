use screen_model::compile_ir;

fn ir(source: &str) -> String {
    compile_ir(source, |_| None).unwrap()
}

#[test]
fn flow_declarations_preserve_types_defaults_and_request_arguments() {
    let compact = "screen demo idle ready
candidate: string?
count = 0
active: bool = false
input read from idle -> ready
  start parseCsv reject csv: string
input apply from ready -> idle
  when count > 0
  request updatePlan candidate replace: bool";
    let old = "screen demo idle ready
field candidate text? null
field count count 0
field active bool false
input read from idle -> ready
  start parseCsv reject csv:text
input apply from ready -> idle
  when count > 0
  request updatePlan candidate replace:bool";
    assert_eq!(ir(compact), ir(old));
    assert_eq!(ir(compact), ir(&compact.replace("count = 0", "count:count=0")));
}

#[test]
fn array_inputs_and_draft_keep_distinct_roles() {
    assert_eq!(
        ir("array a key m w\nstandard: percent\ninPeriod: bool\ndraft override: percent?\neditable inPeriod"),
        ir("array a key m w\nfield standard percent\nfield inPeriod boolean\ndraft override percent?\neditable inPeriod")
    );
}

#[test]
fn structured_data_and_model_fields_use_the_parameter_notation() {
    let old = r#"screen Demo "例" {
      model Item { id string }
      data { items Item[] }
      draft { replaceExisting bool = false }
      state { initial ready, done }
      button go "反映" -> apply(replaceExisting)
      action apply(value: bool): ready -> done require value
    }"#;
    let compact = old.replace("id string", "id: string")
        .replace("items Item[]", "items: Item[]")
        .replace("replaceExisting bool", "replaceExisting: bool");
    assert_eq!(ir(&compact), ir(old));
}

#[test]
fn invalid_initializers_are_not_inferred_as_counts() {
    for line in ["n = null", "n = -1", "n = 4294967296", "n = 0.5", "n: bool = 0",
        "n: string", "n: count = null", "n: unknown?", "n = 0 extra"] {
        let error = compile_ir(&format!("screen demo idle\n{line}"), |_| None).unwrap_err();
        assert_eq!(error.line, 2, "{line}");
    }
}

#[test]
fn names_do_not_choose_types_and_duplicates_never_shadow() {
    let body = "screen demo idle\namount = 4294967295\ncount = false\nname = \"A B\"";
    assert_eq!(ir(body), ir("screen demo idle\namount: count = 4294967295\ncount: bool = false\nname: string = \"A B\""));
    let bad = "screen demo idle\nfield n count 0\nn = 1";
    let error = compile_ir(bad, |_| None).unwrap_err();
    assert_eq!((error.code, error.line), ("duplicate-field", 3));
}
