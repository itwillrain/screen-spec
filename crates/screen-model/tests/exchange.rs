use screen_model::flow::{
    Expected, Machine, Message, Rejection::*, Request, Scalar, Scalar::*, Snapshot,
};

const SOURCE: &str = include_str!("../../../examples/yabane/exchange.screen");

fn text(s: &str) -> Scalar {
    Text(s.into())
}

fn read(csv: &str) -> Message {
    Message::input("read", [("csv", text(csv))])
}

fn success(id: u64, candidate: &str, count: u32) -> Message {
    Message::outcome("success", id, [("candidate", text(candidate)), ("count", Count(count))])
}

fn apply(replace: bool) -> Message {
    Message::input("apply", [("replace", Bool(replace))])
}

fn snapshot(state: &str, candidate: Scalar, count: u32, error: Scalar) -> Snapshot {
    Snapshot::new(state, [("candidate", candidate), ("count", Count(count)), ("error", error)])
}

fn parse(id: u64, csv: &str) -> Request {
    Request { id: Some(id), ..Request::new("parseCsv", [("csv", text(csv))]) }
}

fn trace() -> Vec<Expected> {
    let reading = snapshot("reading", Null, 0, Null);
    let failed = snapshot("failed", Null, 0, text("invalid"));
    vec![
        Expected(read("first"), reading.clone(), Ok(Some(parse(1, "first")))),
        Expected(success(1, "old", 2), snapshot("preview", text("old"), 2, Null), Ok(None)),
        Expected(read("next"), reading.clone(), Ok(Some(parse(2, "next")))),
        Expected(read("duplicate"), reading.clone(), Err(Denied)),
        Expected(Message::outcome("failure", 2, [("error", text("invalid"))]), failed.clone(), Ok(None)),
        Expected(apply(false), failed, Err(Denied)),
        Expected(read("retry"), reading, Ok(Some(parse(3, "retry")))),
    ]
}

#[test]
fn execution_and_verification_follow_the_same_trace() {
    let machine = Machine::compile(SOURCE).unwrap();
    let mut runtime = machine.start();
    for Expected(event, after, result) in trace() {
        assert_eq!(runtime.dispatch(&event), result);
        assert_eq!(runtime.snapshot(), &after);
    }
    machine.verify(&trace()).unwrap();
}

#[test]
fn removing_the_clear_reports_the_first_stale_candidate_even_when_apply_is_denied() {
    let broken = SOURCE.replace("  set candidate null\n", "");
    let machine = Machine::compile(&broken).unwrap();
    let mismatch = machine.verify(&trace()).unwrap_err();
    assert_eq!(mismatch.step, 3);
    assert_eq!(mismatch.actual, snapshot("reading", text("old"), 0, Null));
    assert_eq!(mismatch.result, Ok(Some(parse(2, "next"))));
}

#[test]
fn empty_success_does_not_enable_apply() {
    let machine = Machine::compile(SOURCE).unwrap();
    let mut runtime = machine.start();
    runtime.dispatch(&read("empty")).unwrap();
    runtime.dispatch(&success(1, "empty", 0)).unwrap();
    assert_eq!(runtime.dispatch(&apply(true)), Err(Denied));
    assert_eq!(runtime.snapshot().state, "preview");
}

#[test]
fn append_and_replace_use_only_the_new_candidate_once() {
    for replace in [false, true] {
        let machine = Machine::compile(SOURCE).unwrap();
        let mut runtime = machine.start();
        for Expected(event, _, _) in trace() {
            let _ = runtime.dispatch(&event);
        }
        runtime.dispatch(&success(3, "new", 1)).unwrap();
        let request = Request::new("updatePlan", [("candidate", text("new")), ("replace", Bool(replace))]);
        assert_eq!(runtime.dispatch(&apply(replace)), Ok(Some(request)));
        assert_eq!(runtime.dispatch(&apply(replace)), Err(Denied));
        assert_eq!(runtime.snapshot().state, "applied");
    }
}

#[test]
fn invalid_payload_never_partially_updates_or_emits() {
    let machine = Machine::compile(SOURCE).unwrap();
    let mut runtime = machine.start();
    runtime.dispatch(&read("first")).unwrap();
    let reading = runtime.snapshot().clone();
    for bad in [
        Message::outcome("success", 1, [("candidate", text("x"))]),
        Message::outcome("success", 1, [("candidate", text("x")), ("count", text("-1"))]),
        Message::outcome("success", 1, [("candidate", Null), ("count", Count(1))]),
    ] {
        assert!(matches!(runtime.dispatch(&bad), Err(InvalidValue(_))));
        assert_eq!(runtime.snapshot(), &reading);
    }
    assert_eq!(runtime.dispatch(&Message::input("success", [])), Err(InvalidMessage));
    runtime.dispatch(&success(1, "old", 1)).unwrap();
    let previous = runtime.snapshot().clone();
    assert_eq!(runtime.dispatch(&Message::input("read", [])), Err(InvalidValue("csv".into())));
    assert_eq!(runtime.snapshot(), &previous);
}

#[test]
fn altered_request_is_a_counterexample_even_if_values_match() {
    let machine = Machine::compile(&SOURCE.replace("parseCsv", "wrongParser")).unwrap();
    assert_eq!(machine.verify(&trace()).unwrap_err().step, 1);
}

#[test]
fn malformed_rules_are_rejected_at_the_source_line() {
    for (old, new, code) in [
        ("-> failed", "-> absent", "unknown-state"),
        ("set count 0", "set count -1", "type"),
        ("copy count", "copy missing", "unknown-field"),
        ("copy count", "copy candidate", "duplicate-write"),
        ("when count > 0", "when error > 0", "type"),
        ("parseCsv latest", "parseCsv unknown", "policy"),
        ("parseCsv latest", "other latest", "multiple-operations"),
        ("set count 0", "request extra", "duplicate-request"),
        ("from preview", "from preview preview", "duplicate-source"),
    ] {
        let err = Machine::compile(&SOURCE.replace(old, new)).err().expect("invalid rule");
        assert_eq!(err.code, code, "{new}: {err:?}");
        assert!(err.line > 0);
    }
}

#[test]
fn request_projects_post_transition_fields_and_only_declared_arguments() {
    let source = "screen test a b
field count count 0
input save from a -> b
  request notify count
  set count 2";
    let machine = Machine::compile(source).unwrap();
    let mut runtime = machine.start();
    let input = Message::input("save", [("private", text("ignore")), ("count", Count(9))]);
    assert_eq!(runtime.dispatch(&input), Ok(Some(Request::new("notify", [("count", Count(2))]))));
    assert_eq!(runtime.snapshot().values["count"], Count(2));
}

#[test]
fn complete_trace_includes_success_and_rejected_duplicate_application() {
    let mut steps = trace();
    let applied = snapshot("applied", text("new"), 1, Null);
    let request = Request::new("updatePlan", [("candidate", text("new")), ("replace", Bool(true))]);
    steps.extend([
        Expected(success(3, "new", 1), snapshot("preview", text("new"), 1, Null), Ok(None)),
        Expected(apply(true), applied.clone(), Ok(Some(request))),
        Expected(apply(false), applied, Err(Denied)),
    ]);
    Machine::compile(SOURCE).unwrap().verify(&steps).unwrap();
}

#[test]
fn retry_of_identical_csv_is_a_distinct_attempt() {
    let machine = Machine::compile(SOURCE).unwrap();
    let mut session = machine.start();
    let first = session.dispatch(&read("same")).unwrap().unwrap();
    session.dispatch(&Message::outcome("failure", 1, [("error", text("invalid"))])).unwrap();
    let retry = session.dispatch(&read("same")).unwrap().unwrap();
    assert_ne!(first, retry);
    assert_eq!(session.dispatch(&success(first.id.unwrap(), "old", 1)), Err(StaleRequest));
    assert_eq!(session.dispatch(&success(retry.id.unwrap(), "new", 1)), Ok(None));
}

#[test]
fn cancelled_and_duplicate_results_never_replace_the_new_preview() {
    let reading = snapshot("reading", Null, 0, Null);
    let preview = snapshot("preview", text("B"), 2, Null);
    Machine::compile(SOURCE).unwrap().verify(&[
        Expected(read("A"), reading.clone(), Ok(Some(parse(1, "A")))),
        Expected(Message::cancel("cancelRead", 1), snapshot("idle", Null, 0, Null), Ok(None)),
        Expected(read("B"), reading.clone(), Ok(Some(parse(2, "B")))),
        Expected(success(1, "A", 1), reading.clone(), Err(StaleRequest)),
        Expected(Message::cancel("cancelRead", 1), reading.clone(), Err(StaleRequest)),
        Expected(success(2, "B", 2), preview.clone(), Ok(None)),
        Expected(success(2, "duplicate", 9), preview.clone(), Err(StaleRequest)),
        Expected(success(1, "A", 1), preview, Err(StaleRequest)),
    ]).unwrap();
}

#[test]
fn only_a_valid_refresh_supersedes_the_pending_read() {
    let machine = Machine::compile(SOURCE).unwrap();
    let mut session = machine.start();
    let refresh = |csv: &str| Message::input("refresh", [("csv", text(csv))]);
    assert_eq!(session.dispatch(&read("A")), Ok(Some(parse(1, "A"))));
    assert_eq!(session.dispatch(&read("B")), Err(Denied));
    assert_eq!(session.dispatch(&Message::input("refresh", [])), Err(InvalidValue("csv".into())));
    assert_eq!(session.dispatch(&success(1, "A", 1)), Ok(None));
    assert_eq!(session.dispatch(&read("B")), Ok(Some(parse(2, "B"))));
    assert_eq!(session.dispatch(&refresh("C")), Ok(Some(parse(3, "C"))));
    let late = Message::outcome("failure", 2, [("error", text("late"))]);
    assert_eq!(session.dispatch(&late), Err(StaleRequest));
    assert_eq!(session.dispatch(&success(3, "C", 4)), Ok(None));
    assert_eq!(session.snapshot(), &snapshot("preview", text("C"), 4, Null));
}

#[test]
fn apply_matches_shared_import_cases() {
    let machine = Machine::compile(SOURCE).unwrap();
    let cases = include_str!("exchange-apply.csv");
    assert_eq!(cases.lines().count(), 9);
    for row in cases.lines().skip(1) {
        let mut columns = row.split(',');
        let count = columns.next().unwrap();
        let replace = columns.next().unwrap().parse::<bool>().unwrap();
        let expected = columns.next().unwrap();
        assert!(columns.next().is_none());
        let mut session = machine.start();
        session.dispatch(&read("file")).unwrap();
        let outcome = match count {
            "missing" => Message::outcome("success", 1, [("candidate", text("new"))]),
            n => success(1, "new", n.parse().unwrap()),
        };
        let result = session.dispatch(&outcome);
        if expected == "invalid" {
            assert_eq!(result, Err(InvalidValue("count".into())), "{row}");
            assert_eq!(session.snapshot(), &snapshot("reading", Null, 0, Null));
            assert_eq!(session.dispatch(&apply(replace)), Err(Denied));
            continue;
        }
        assert_eq!(result, Ok(None), "{row}");
        assert_eq!(session.snapshot().state, "preview");
        let request = session.dispatch(&apply(replace));
        match expected {
            "denied" => {
                assert_eq!(request, Err(Denied));
                assert_eq!(session.snapshot().state, "preview");
            }
            "append" | "replace" => {
                let update = Request::new("updatePlan", [
                    ("candidate", text("new")), ("replace", Bool(expected == "replace")),
                ]);
                assert_eq!(request, Ok(Some(update)), "{row}");
                assert_eq!(session.snapshot().state, "applied");
            }
            _ => panic!("unknown case: {row}"),
        }
    }
}
