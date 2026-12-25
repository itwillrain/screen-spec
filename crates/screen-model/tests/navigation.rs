use screen_model::flow::Machine;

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
