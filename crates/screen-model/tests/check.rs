use std::process::Command;

fn check(source: &str, code: i32, expected: &str) {
    let path = std::env::temp_dir().join(format!("screen-{}-{:?}.screen", std::process::id(), std::thread::current().id()));
    std::fs::write(&path, source).unwrap();
    let result = Command::new(env!("CARGO_BIN_EXE_screen-check")).arg(&path).output().unwrap();
    std::fs::remove_file(&path).unwrap();
    let output = String::from_utf8(result.stdout).unwrap();
    assert_eq!(result.status.code(), Some(code), "{output}");
    assert!(output.contains(&format!("{}:{expected}", path.display())), "{output}");
}

#[test]
fn reports_reference_and_type_conflicts_at_the_original_line() {
    check("screen a one\n\ninput go from one -> missing", 1, "3: unknown-state missing");
    check("screen a one\nfield n count 0\ninput go from one -> one\n  copy n\n  request send n:text", 1, "5: type n");
    check("array a key u w\nfield f boolean\ndraft d percent?\neditable typo", 1, "4: unknown-name typo");
}

#[test]
fn separates_blocked_operations_from_external_outcomes() {
    check("screen a one two\nfield n count 0\ninput go from one -> two\n when n > 0", 1, "3: unreachable-event go");
    check("screen a one two\ninput go from two -> two", 1, "1: unreachable-state two");
    check("screen a one two\noutcome done from one -> two", 1, "2: unreachable-event done");
    check("screen a one two\ninput go from one -> one\n start fetch reject\noutcome done from one -> two", 2, "4: unknown-event done");
}

#[test]
fn accepts_deterministic_examples() {
    check("screen a one two\ninput go from one -> two", 0, "1: ok");
    check(include_str!("../../../examples/yabane/weekly.screen"), 0, "1: ok");
    check(include_str!("../examples/users.screen"), 2, "29: unknown-event failed");
}
