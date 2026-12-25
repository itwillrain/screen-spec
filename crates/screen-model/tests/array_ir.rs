use std::process::Command;

#[test]
fn weekly_ir_is_the_compiled_dsl() {
    let output = Command::new(env!("CARGO_BIN_EXE_screen-check"))
        .args(["../../examples/yabane/weekly.screen", "--array-ir"])
        .output()
        .unwrap();
    assert!(output.status.success(), "{output:?}");
    assert_eq!(
        String::from_utf8(output.stdout).unwrap(),
        include_str!("weekly.generated.json")
    );
}

#[test]
fn array_ir_never_silently_drops_flow_operations() {
    let output = Command::new(env!("CARGO_BIN_EXE_screen-check"))
        .args(["../../examples/yabane/exchange.screen", "--array-ir"])
        .output()
        .unwrap();
    assert!(!output.status.success());
    assert!(output.stdout.is_empty());
    assert!(String::from_utf8(output.stderr)
        .unwrap()
        .contains(":1: array"));
}

#[test]
fn weekly_values_cover_the_entire_normalized_input_domain() {
    use screen_model::{Key, Model, Record, Value::*};
    let model = Model::compile(include_str!("../../../examples/yabane/weekly.screen")).unwrap();
    let key = Key::new("a", "2026-12-14");
    for standard in 0..=100 {
        for draft in std::iter::once(Missing).chain((0..=100).map(Percent)) {
            let row = Record::new(
                key.clone(),
                [
                    ("standard", Percent(standard)),
                    ("inPeriod", Bool(false)),
                    ("override", draft),
                ],
            );
            let mut table = model.bind(vec![row]).unwrap();
            assert_eq!(table.get(&key, "display"), Ok(Percent(0)));
            assert_eq!(table.get(&key, "effective"), Ok(Percent(0)));
            table.set_field(&key, "inPeriod", Bool(true)).unwrap();
            let effective = if draft == Missing {
                Percent(standard)
            } else {
                draft
            };
            assert_eq!(table.get(&key, "display"), Ok(draft));
            assert_eq!(table.get(&key, "effective"), Ok(effective));
            assert_eq!(table.applied(&key), Ok(draft));
        }
    }
}
