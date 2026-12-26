use screen_model::{
    compile_ir,
    flow::{Machine, Message, Scalar},
};

const CSV: &str = include_str!("../../../examples/yabane/screens/exchange.screen");
const WEEKLY: &str = include_str!("../../../examples/yabane/screens/weekly.screen");

#[test]
fn reset_uses_declared_defaults_and_copy_is_atomic() {
    let src = "screen Demo idle ready
n = 7
name: string?
input setValues from idle -> ready
  copy name, n
input clear from ready -> idle
  reset name, n";
    let machine = Machine::compile(src).unwrap();
    let mut session = machine.start();
    let before = session.snapshot().clone();
    assert!(session
        .dispatch(&Message::input(
            "setValues",
            [("name", Scalar::Text("x".into()))]
        ))
        .is_err());
    assert_eq!(session.snapshot(), &before);
    session
        .dispatch(&Message::input(
            "setValues",
            [("name", Scalar::Text("x".into())), ("n", Scalar::Count(0))],
        ))
        .unwrap();
    session.dispatch(&Message::input("clear", [])).unwrap();
    assert_eq!(session.snapshot(), &before);
    for bad in [
        "copy n,n",
        "copy name,",
        "reset name, unknown",
        "reset n\n set n 1",
        "copy name n",
    ] {
        assert!(
            Machine::compile(&src.replace("copy name, n", bad)).is_err(),
            "{bad}"
        );
    }
}

#[test]
fn full_examples_compile_without_external_rewriting() {
    for (source, component) in [(CSV, "flow-v1"), (WEEKLY, "array-v1")] {
        let ir = compile_ir(source, |_| None).unwrap();
        assert!(ir.contains("composition-v1") && ir.contains(component));
    }
}

#[test]
fn unresolved_bindings_do_not_fall_back_to_another_language() {
    for (text, token, bad) in [
        (CSV, "require hasTasks", "require missing"),
        (CSV, "received.count", "received.missing"),
        (CSV, "importCsv.apply(", "importCsv.cancelRead("),
        (CSV, "bind replaceExisting", "bind nope"),
        (WEEKLY, "cell.override", "cell.effective"),
        (WEEKLY, "cell.shown", "cell.inPeriod"),
        (WEEKLY, "cell.shown", "other.shown"),
        (WEEKLY, "member, week", "member, member"),
        (WEEKLY, "apply assignments", "apply missing"),
        (WEEKLY, "assignments -> applied", "assignments -> unknown"),
    ] {
        assert!(text.contains(token));
        assert!(
            compile_ir(&text.replace(token, bad), |_| None).is_err(),
            "{bad}"
        );
    }
}

#[test]
fn components_can_share_a_screen_without_leaking_names() {
    let csv = CSV.trim_end().strip_suffix('}').unwrap();
    let weekly = WEEKLY.split_once('{').unwrap().1;
    let both = format!("{csv}\n{weekly}").replace(
        "button applyButton \"計画に反映\" -> applyPlan",
        "button weeklyButton \"計画に反映\" -> applyPlan",
    );
    let ir = compile_ir(&both.replace(" display cell.shown", ""), |_| None).unwrap();
    assert!(ir.contains("flow-v1") && ir.contains("array-v1"));
    assert!(ir.contains(r#"["number","assignments","override","override"]"#));
    let bad = both.replace("cell.shown", "cell.fallback1");
    let err = compile_ir(&bad, |_| None).unwrap_err();
    assert_eq!(
        err.line,
        bad.lines()
            .position(|line| line.contains("cell.fallback1"))
            .unwrap()
            + 1
    );
}

#[test]
fn shared_screen_declarations_and_views() {
    let mixed = WEEKLY.replace(
        "group allocation when editing {",
        r#"
      draft { enabled: bool = true note: string = "" }
      rules { open = enabled && editing }
      action disable: editing { enabled = false }
      group allocation when open {
        text memo "メモ" bind note
        button off "閉じる" -> disable"#,
    );
    let ir = compile_ir(&mixed, |_| None).unwrap();
    assert!(ir.contains(r#""screen":{"version":1"#));
    assert!(compile_ir(&mixed.replace("bind note", "bind enabled"), |_| None).is_err());
    assert!(compile_ir(
        &mixed.replace("note: string", "assignments: string"),
        |_| None
    )
    .is_err());
}

#[test]
fn short_apply_preserves_the_preview_contract() {
    let short = WEEKLY;
    let explicit = short.replace(
        "{ apply assignments -> applied }",
        "require assignments.previewReady { apply assignments on success -> applied }",
    );
    assert_ne!(short, explicit);
    assert_eq!(
        compile_ir(short, |_| None).unwrap(),
        compile_ir(&explicit, |_| None).unwrap()
    );
    assert!(compile_ir(
        &explicit.replace("apply assignments on", "apply other on"),
        |_| None
    )
    .is_err());
}
