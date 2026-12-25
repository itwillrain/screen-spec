use screen_model::flow::{
    Expected, Machine, Message, Rejection, Request, Scalar, Scalar::*, Snapshot, Surface,
};

#[test]
fn missing_edit_parameter_points_to_the_transition() {
    let source = "screen users list edit
field userId text? null
page list
page edit userId
input open from list -> edit
  copy userId";
    let err = Machine::compile(source).err().expect("missing userId");
    assert_eq!((err.code, err.line, err.detail.as_str()), ("missing-parameter", 5, "userId"));
}

const USERS: &str = include_str!("../examples/users.screen");

fn text(s: &str) -> Scalar {
    Text(s.into())
}

fn input(name: &str) -> Message {
    Message::input(name, [])
}

fn open() -> Message {
    Message::input("open", [("userId", text("42")), ("draft", text("Ada"))])
}

fn after(state: &str, id: Scalar, draft: Scalar) -> Snapshot {
    Snapshot::new(state, [("filter", text("active")), ("userId", id), ("draft", draft)])
}

#[test]
fn modal_cancel_keeps_changes_but_abandon_discards_them() {
    let machine = Machine::compile(USERS).unwrap();
    let list = after("list", Null, Null);
    let edit = after("edit", text("42"), text("Grace"));
    machine.verify(&[
        Expected(Message::input("search", [("filter", text("active"))]), list.clone(), Ok(None)),
        Expected(open(), after("edit", text("42"), text("Ada")), Ok(None)),
        Expected(Message::input("change", [("draft", text("Grace"))]), edit.clone(), Ok(None)),
        Expected(input("review"), after("confirm", text("42"), text("Grace")), Ok(None)),
        Expected(input("dismiss"), edit, Ok(None)),
        Expected(input("abandon"), list, Ok(None)),
    ]).unwrap();
}

#[test]
fn only_saved_clears_the_draft_and_returns_to_filtered_list() {
    let machine = Machine::compile(USERS).unwrap();
    let mut session = machine.start();
    session.dispatch(&Message::input("search", [("filter", text("active"))])).unwrap();
    session.dispatch(&open()).unwrap();
    let edit = session.destination().unwrap();
    assert_eq!(edit.name, "edit");
    assert_eq!(edit.surface, Surface::Page);
    assert_eq!(edit.parameters, [("userId".into(), text("42"))].into());
    for (id, outcome) in [(1, "failed"), (2, "saved")] {
        session.dispatch(&input("review")).unwrap();
        let modal = session.destination().unwrap();
        assert_eq!(modal.name, "confirm");
        assert_eq!(modal.surface, Surface::Modal);
        assert_eq!(modal.parameters, [("userId".into(), text("42")), ("draft".into(), text("Ada"))].into());
        let request = session.dispatch(&input("save")).unwrap().unwrap();
        assert_eq!(request, Request { id: Some(id), name: "saveUser".into(), arguments: [("userId".into(), text("42")), ("draft".into(), text("Ada"))].into() });
        assert_eq!(session.dispatch(&input("dismiss")), Err(Rejection::Denied));
        session.dispatch(&Message::outcome(outcome, id, [])).unwrap();
        if id == 1 {
            assert_eq!(session.snapshot(), &after("edit", text("42"), text("Ada")));
        }
    }
    assert_eq!(session.snapshot(), &after("list", Null, Null));
    assert_eq!(session.destination().unwrap().parameters, [("filter".into(), text("active"))].into());
}

#[test]
fn malformed_destinations_fail_at_compile_time() {
    for (before, replacement, code) in [
        ("edit(userId)", "absent(userId)", "unknown-state"),
        ("edit(userId)", "edit(userId,draft)", "unknown-parameter"),
        ("edit(userId)", "edit(userId,userId)", "duplicate-parameter"),
        ("page edit userId", "page edit typo", "unknown-field"),
        ("page edit userId", "page list", "duplicate-destination"),
        ("page list filter", "page list draft", "null-parameter"),
    ] {
        let source = USERS.replacen(before, replacement, 1);
        let err = Machine::compile(&source).err().expect("invalid destination");
        assert_eq!(err.code, code, "{err:?}");
        assert_eq!(err.line, USERS.lines().position(|s| s.contains(before)).unwrap() + 1);
    }
}

#[test]
fn null_destination_argument_rolls_back_writes() {
    let source = USERS.replace("  copy userId", "  set userId null");
    let machine = Machine::compile(&source).unwrap();
    let mut session = machine.start();
    let initial = session.snapshot().clone();
    assert_eq!(session.dispatch(&open()), Err(Rejection::InvalidValue("userId".into())));
    assert_eq!(session.snapshot(), &initial);
}
