use std::process::Command;
const CSV: &str = include_str!("../../../examples/yabane/exchange.screen");

fn check(source: &str, args: &[&str], code: i32, parts: &[&str]) {
    let path = std::env::temp_dir().join(format!(
        "paths-{}-{:?}.screen",
        std::process::id(),
        std::thread::current().id()
    ));
    std::fs::write(&path, source).unwrap();
    let result = Command::new(env!("CARGO_BIN_EXE_screen-check"))
        .arg(&path)
        .args(args)
        .output()
        .unwrap();
    std::fs::remove_file(path).unwrap();
    let out = String::from_utf8(result.stdout).unwrap();
    assert_eq!(result.status.code(), Some(code), "{out}");
    for part in parts {
        assert!(out.contains(part), "missing {part} in {out}");
    }
}
#[test]
fn retry_is_a_path_not_a_promise() {
    check(
        CSV,
        &["recover", "failed", "preview,idle"],
        0,
        &[
            "\"verified\"",
            "\"failure\"",
            "\"read\"",
            "\"outcome\"",
            "\"line\":21",
        ],
    );
    let broken = CSV.replace("idle preview failed reading", "idle preview reading");
    check(
        &broken,
        &["recover", "failed", "preview,idle"],
        1,
        &["\"dead-end\"", "\"failure\"", "\"counterexample\""],
    );
}
#[test]
fn zero_and_positive_must_both_recover() {
    let src="screen a idle failed done\nfield n count 0\ninput fail from idle -> failed\n copy n\ninput retry from failed -> done\n when n > 0";
    check(src, &["reach", "done"], 0, &["\"reached\"", "\"n\":1"]);
    check(
        src,
        &["recover", "failed", "done"],
        1,
        &["\"n\":0", "\"dead-end\""],
    );
    check(
        &format!("{src}\ninput loop from failed -> failed"),
        &["recover", "failed", "done"],
        1,
        &["\"no-path\""],
    );
}
#[test]
fn no_false_proofs() {
    check(
        CSV,
        &["recover", "failed", "preview", "1"],
        2,
        &["\"budget\""],
    );
    check(CSV, &["reach", "applied", "1"], 2, &["\"inconclusive\""]);
    check(CSV, &["reach", "typo"], 64, &["\"unknown-state\""]);
    let src = "screen x idle waiting done\ninput go from idle -> waiting\n start load reject";
    check(src, &["reach", "done"], 1, &["\"unreachable\""]);
    check(src, &["recover", "waiting", "done"], 1, &["\"waiting\""]);
    check(
        src,
        &["recover", "done", "idle"],
        2,
        &["\"source-unreachable\""],
    );
    check(src, &["reach", "idle"], 0, &["\"trace\":[]"]);
}

#[test]
fn only_a_failed_reread_strands_the_user() {
    // The first read cannot fail in this fixture. A reread can, and the
    // resulting failure must not leave the previous candidate applicable.
    let model=CSV.replace("failed applied","failed applied rereading")
        .replace("idle preview failed reading","idle failed reading")
        .replace("outcome failure from reading", "input again from preview -> rereading\n  set candidate null\n  set count 0\n  start parseCsv reject csv:text\noutcome failure from rereading");
    let broken = model.replace("idle failed reading", "idle reading");
    let query = ["recover", "failed", "preview"];
    check(&broken, &query, 1, &["\"dead-end\"", "\"event\":\"again\""]);
    check(
        &model,
        &query,
        0,
        &["\"verified\"", "\"event\":\"success\""],
    );
    use screen_model::flow::{Machine, Message, Rejection, Scalar::*};
    for source in [&broken, &model] {
        let machine = Machine::compile(source).unwrap();
        let report = machine.paths(Some("failed"), &["preview"], 100);
        let names: Vec<_> = report.trace.iter().map(|s| s.event.as_str()).collect();
        assert_eq!(names, ["read", "success", "again", "failure"]);
        let mut s = machine.start();
        for action in [
            Message::input("read", [("csv", Text("first".into()))]),
            Message::outcome(
                "success",
                1,
                [("count", Count(1)), ("candidate", Text("old".into()))],
            ),
            Message::input("again", [("csv", Text("next".into()))]),
            Message::outcome("failure", 2, [("error", Text("invalid".into()))]),
        ] {
            s.dispatch(&action).unwrap();
        }
        assert_eq!(s.snapshot().values["candidate"], Null);
        assert_eq!(
            s.dispatch(&Message::input("apply", [("replace", Bool(false))])),
            Err(Rejection::Denied)
        );
    }
}

#[test]
fn external_results_and_terminals_are_distinct() {
    let src="screen x idle waiting done\ninput go from idle -> waiting\n start load reject\noutcome finish from waiting -> done";
    check(
        src,
        &["recover", "waiting", "done"],
        0,
        &["\"kind\":\"outcome\"", "\"trace\""],
    );
    check(src, &["recover", "done", "done"], 0, &["\"recovery\":[]"]);
    check(
        src,
        &["recover", "idle", "done", "1"],
        2,
        &["\"complete\":false"],
    );
    let invalid =
        "screen x idle done\nfield k text? null\ninput go from idle -> done\n request send k";
    check(invalid, &["reach", "done"], 2, &["\"invalid-transition\""]);
}

#[test]
fn viewer_sample_is_the_recovery_report_from_the_cli() {
    check(
        CSV,
        &["recover", "failed", "preview"],
        0,
        &[include_str!("../../../examples/yabane/exchange.recovery.json").trim()],
    );
}
