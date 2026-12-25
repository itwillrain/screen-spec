use screen_model::flow::Machine;
#[test]
fn csv_contract_matches_checked_machine() {
    let ir = Machine::compile(include_str!("../../../examples/yabane/exchange.screen"))
        .unwrap()
        .to_ir()
        .unwrap();
    assert_eq!(ir.trim(), include_str!("exchange.generated.json").trim());
}
#[test]
fn room_matches_runtime_input() {
    use screen_model::screen::{compile_screen_ir, Effect, Signature};
    let md = include_str!("../../../docs/domain/action-grammar.md").replace("\r\n", "\n");
    let room = md
        .split("```screen\n")
        .nth(2)
        .unwrap()
        .split("\n```")
        .next()
        .unwrap();
    let ir = compile_screen_ir(room, |p| match p {
        "Lab.read" => Some(Signature {
            effect: Effect::Read,
            arguments: &[],
            result: "Reading",
        }),
        "Lab.setPower" => Some(Signature {
            effect: Effect::Change,
            arguments: &["bool"],
            result: "bool",
        }),
        _ => None,
    })
    .unwrap();
    assert_eq!(ir, include_str!("room.generated.json").trim());
}
#[test]
fn compile_from_one_entry() {
    for (path, expected) in [
        ("weekly", include_str!("weekly.generated.json")),
        ("exchange", include_str!("exchange.generated.json")),
    ] {
        let file = format!("../../examples/yabane/{path}.screen");
        let output = std::process::Command::new(env!("CARGO_BIN_EXE_screen-check"))
            .args([&file, "--ir"])
            .output()
            .unwrap();
        assert!(output.status.success(), "{output:?}");
        assert_eq!(
            String::from_utf8(output.stdout).unwrap().trim(),
            expected.trim()
        );
    }
}
