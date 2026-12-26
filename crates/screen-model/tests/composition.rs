use screen_model::{
    compile_ir,
    flow::{Machine, Message, Scalar},
};

fn example(index: usize) -> &'static str {
    include_str!("../../../docs/domain/composition-syntax.md")
        .split("```text")
        .nth(index)
        .unwrap()
        .split("```")
        .next()
        .unwrap()
}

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
    for (index, component) in [(1, "flow-v1"), (2, "array-v1")] {
        let ir = compile_ir(example(index), |_| None).unwrap();
        assert!(ir.contains("composition-v1") && ir.contains(component));
    }
}

#[test]
fn unresolved_bindings_do_not_fall_back_to_another_language() {
    for (i, token, bad) in [
        (1, "require hasTasks", "require missing"),
        (1, "received.count", "received.missing"),
        (1, "importCsv.apply(", "importCsv.cancelRead("),
        (1, "bind replaceExisting", "bind nope"),
        (2, "cell.override", "cell.effective"),
        (2, "cell.shown", "cell.inPeriod"),
        (2, "cell.shown", "other.shown"),
        (2, "member, week", "member, member"),
        (2, "apply assignments", "apply missing"),
        (2, "assignments -> applied", "assignments -> unknown"),
    ] {
        let text = example(i);
        assert!(text.contains(token));
        assert!(
            compile_ir(&text.replace(token, bad), |_| None).is_err(),
            "{bad}"
        );
    }
}

#[test]
fn components_can_share_a_screen_without_leaking_names() {
    let csv = example(1).trim_end().strip_suffix('}').unwrap();
    let weekly = example(2).split_once('{').unwrap().1;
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
    let mixed = example(2).replace(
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
    let short = example(2);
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
