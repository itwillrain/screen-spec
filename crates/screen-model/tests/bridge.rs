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

#[test]
fn external_contracts_are_required_and_checked() {
    let dir = std::env::temp_dir().join(format!("screen-contract-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    let md = include_str!("../../../docs/domain/action-grammar.md").replace("\r\n", "\n");
    let room = md
        .split("```screen\n")
        .nth(2)
        .unwrap()
        .split("\n```")
        .next()
        .unwrap();
    let source = dir.join("Room.screen");
    let contracts = dir.join("api.tsv");
    std::fs::write(&source, room).unwrap();
    let run = |rows: &str| {
        std::fs::write(&contracts, rows).unwrap();
        std::process::Command::new(env!("CARGO_BIN_EXE_screen-check"))
            .arg(&source)
            .args(["--ir", "--contracts"])
            .arg(&contracts)
            .output()
            .unwrap()
    };
    let valid = "Lab.read\tread\tReading\r\nLab.setPower\tchange\tbool\tbool\r\n";
    let ok = run(valid);
    assert!(ok.status.success(), "{ok:?}");
    assert_eq!(
        String::from_utf8(ok.stdout).unwrap().trim(),
        include_str!("room.generated.json").trim()
    );
    for (rows, status) in [
        (String::new(), 1),
        (valid.replace("bool", "int"), 1),
        (valid.repeat(2), 64),
        (valid.replace("change", "write"), 64),
        (valid.replace("Reading", "Reading?[]"), 64),
        (valid.replace("Lab.", "Lab.."), 64),
    ] {
        let out = run(&rows);
        assert_eq!(out.status.code(), Some(status), "{out:?}");
        assert!(out.stdout.is_empty());
        assert!(!out.stderr.is_empty());
    }
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn host_result_types_are_checked_once_before_serialization() {
    use screen_model::screen::{compile_screen_ir, Contracts, Signature};
    let md = include_str!("../../../docs/domain/action-grammar.md").replace("\r\n", "\n");
    let room = md
        .split("```screen\n")
        .nth(2)
        .unwrap()
        .split("\n```")
        .next()
        .unwrap();
    let table = Contracts::parse(include_str!("../examples/contracts.tsv")).unwrap();
    let calls = std::cell::Cell::new(0);
    let ir = compile_screen_ir(room, |api| {
        calls.set(calls.get() + 1);
        table.get(api)
    })
    .unwrap();
    assert_eq!(calls.get(), 2);
    assert!(ir.contains(r#""resultType":"bool""#));
    let err = compile_screen_ir(room, |api| {
        Some(Signature {
            result: "invalid\"",
            ..table.get(api)?
        })
    })
    .unwrap_err();
    assert_eq!(err.code, "type");
}
