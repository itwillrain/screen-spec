use screen_model::{Input, Key, Model, Record, Value, Value::*};

const WEEKLY: &str = include_str!("../../../examples/yabane/weekly.screen");
const W1: &str = "2026-12-14";
const W2: &str = "2026-12-21";

fn cell(id: &str, week: &str, rate: u8, active: bool, value: Value) -> Record {
    Record::new(Key::new(id, week), [
        ("standard", Percent(rate)), ("inPeriod", Bool(active)), ("override", value)
    ])
}

fn rows() -> Vec<Record> {
    vec![
        cell("a", W1, 80, true, Percent(0)), cell("a", W2, 80, true, Missing),
        cell("b", W1, 60, false, Percent(50)), cell("b", W2, 60, true, Percent(30)),
    ]
}

#[test]
fn identity_survives_member_and_week_reordering() {
    let model = Model::compile(WEEKLY).unwrap();
    let mut data = rows();
    for _ in 0..2 {
        let mut table = model.bind(data.clone()).unwrap();
        let a = Key::new("a", W2);
        assert_eq!(table.get(&a, "display"), Ok(Missing));
        assert_eq!(table.get(&a, "effective"), Ok(Percent(80)));
        table.edit(&a, Input::Text("50")).unwrap();
        assert_eq!(table.get(&a, "override"), Ok(Percent(50)));
        assert_eq!(table.applied(&a), Ok(Missing));
        assert_eq!(table.get(&Key::new("a", W1), "override"), Ok(Percent(0)));
        assert_eq!(table.get(&Key::new("b", W2), "override"), Ok(Percent(30)));
        data.reverse();
    }
}

#[test]
fn hidden_override_survives_a_period_change() {
    let model = Model::compile(WEEKLY).unwrap();
    let mut table = model.bind(rows()).unwrap();
    let b = Key::new("b", W1);
    assert_eq!(table.get(&b, "display"), Ok(Percent(0)));
    assert_eq!(table.get(&b, "effective"), Ok(Percent(0)));
    assert_eq!(table.edit(&b, Input::Text("0")), Err("denied"));
    table.set_field(&b, "inPeriod", Bool(true)).unwrap();
    assert_eq!(table.get(&b, "effective"), Ok(Percent(50)));
    assert_eq!(table.applied(&b), Ok(Percent(50)));
}

#[test]
fn missing_null_and_invalid_edits_leave_both_versions_intact() {
    let model = Model::compile(WEEKLY).unwrap();
    let mut table = model.bind(rows()).unwrap();
    let key = Key::new("b", W2);
    for (input, reason) in [
        (Input::Missing, "missing"), (Input::Null, "null"),
        (Input::Text("NaN"), "invalid"), (Input::Text("abc"), "invalid"),
    ] {
        assert_eq!(table.edit(&key, input), Err(reason));
        assert_eq!(table.get(&key, "override"), Ok(Percent(30)));
        assert_eq!(table.applied(&key), Ok(Percent(30)));
    }
}

#[test]
fn edits_change_only_draft_until_successful_apply() {
    let model = Model::compile(WEEKLY).unwrap();
    for (raw, draft, effective) in [
        ("", Missing, 80), ("0", Percent(0), 0), ("101", Percent(100), 100),
        ("-1", Percent(0), 0), ("49.5", Percent(50), 50),
    ] {
        let key = Key::new("a", W1);
        let mut table = model.bind(vec![cell("a", W1, 80, true, Percent(50))]).unwrap();
        table.edit(&key, Input::Text(raw)).unwrap();
        assert_eq!(table.get(&key, "override"), Ok(draft));
        assert_eq!(table.get(&key, "effective"), Ok(Percent(effective)));
        assert_eq!(table.apply(false), Err("denied"));
        assert_eq!(table.applied(&key), Ok(Percent(50)));
        table.apply(true).unwrap();
        assert_eq!(table.applied(&key), Ok(draft));
    }
}

#[test]
fn duplicate_and_unknown_keys_are_rejected() {
    let model = Model::compile(WEEKLY).unwrap();
    let mut duplicate = rows();
    duplicate.push(duplicate[0].clone());
    assert!(matches!(model.bind(duplicate), Err("duplicate-key")));
    let mut table = model.bind(rows()).unwrap();
    assert_eq!(table.edit(&Key::new("c", W1), Input::Text("10")), Err("unknown-key"));
}

#[test]
fn compiler_diagnoses_cycles_including_inactive_branches() {
    for (expr, path) in [("chosen", "chosen -> chosen"),
                         ("display", "display -> chosen -> display")] {
        let source = WEEKLY.replace("then override", "then chosen")
            .replace("override ?? standard", expr);
        let error = Model::compile(&source).err().expect("cycle");
        assert_eq!(error.code, "cycle");
        assert!(error.detail.contains(path), "{error:?}");
    }
}

#[test]
fn invalid_references_and_types_have_source_lines() {
    for (name, code) in [("unknown", "unknown-name"), ("standard", "type")] {
        let source = WEEKLY.replace("if inPeriod then chosen", &format!("if {name} then chosen"));
        let error = Model::compile(&source).err().expect("invalid reference");
        assert_eq!((error.code, error.line), (code, 6));
    }
}

#[test]
fn absent_draft_inherits_but_cannot_be_written_as_a_field() {
    let model = Model::compile(WEEKLY).unwrap();
    let key = Key::new("a", W1);
    let record = Record::new(key.clone(), [("standard", Percent(80)), ("inPeriod", Bool(true))]);
    let mut table = model.bind(vec![record]).unwrap();
    assert_eq!(table.get(&key, "effective"), Ok(Percent(80)));
    assert_eq!(table.set_field(&key, "override", Percent(10)), Err("use-edit"));
    assert_eq!(table.set_field(&key, "effective", Percent(10)), Err("unknown-field"));
    assert_eq!(table.set_field(&key, "standard", Percent(101)), Err("type"));
    assert_eq!(table.get(&key, "effective"), Ok(Percent(80)));
}

#[test]
fn a_rule_change_updates_effective_value_without_rewriting_the_adapter() {
    let source = WEEKLY.replace("then chosen else 0", "then chosen else standard");
    let model = Model::compile(&source).unwrap();
    let table = model.bind(rows()).unwrap();
    let key = Key::new("b", W1);
    assert_eq!(table.get(&key, "effective"), Ok(Percent(60)));
    assert_eq!(table.get(&key, "display"), Ok(Percent(0)));
    assert_eq!(table.applied(&key), Ok(Percent(50)));
}

#[test]
fn edit_guard_preserves_visible_override_and_rechecks_each_row() {
    let source = WEEKLY.replace("editable inPeriod", "editable inPeriod && standard > 0");
    let model = Model::compile(&source).unwrap();
    let mut table = model.bind(vec![
        cell("a", W1, 0, true, Percent(30)), cell("a", W2, 100, false, Percent(50)),
    ]).unwrap();
    let key = Key::new("a", W1);
    assert_eq!(table.edit(&key, Input::Text("")), Err("denied"));
    for field in ["display", "effective", "override"] {
        assert_eq!(table.get(&key, field), Ok(Percent(30)));
    }
    assert_eq!(table.applied(&key), Ok(Percent(30)));
    table.set_field(&key, "standard", Percent(1)).unwrap();
    assert_eq!(table.edit(&key, Input::Text("0")), Ok(()));
    assert_eq!(table.edit(&Key::new("a", W2), Input::Text("0")), Err("denied"));
    assert!(screen_model::compile_array_ir(&source).unwrap()
        .contains(r#""editable": [["flag","inPeriod"],["gt","standard",0]]"#));
}

#[test]
fn reject_invalid_edit_conditions_at_the_source_line() {
    let screen = include_str!("../../../examples/yabane/screens/weekly.screen");
    for (guard, code) in [
        ("inPeriod && absent > 0", "unknown-name"), ("standard", "type"),
        ("inPeriod > 0", "type"), ("override > 0", "type"),
        ("standard > 101", "syntax"), ("inPeriod &&", "syntax"),
        ("standard >= 0", "syntax"), ("inPeriod || inPeriod", "syntax"),
    ] {
        let source = screen.replace("editable inPeriod", &format!("editable {guard}"));
        let err = screen_model::compile_ir(&source, |_| None).unwrap_err();
        assert_eq!((err.line, err.code), (8, code), "{guard}");
    }
}
