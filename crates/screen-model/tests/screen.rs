use screen_model::screen::{analyze, Effect};

#[test]
fn keys_are_ordered_and_distinct() {
    let sample="screen Grid \"表\" { state { initial ready } model Row { member string week string } data { rows Row[] } repeat row in rows key (row.member, row.week) { label title \"週\" = row.week } }";
    assert_eq!(
        analyze(sample).unwrap().keys,
        [vec!["row.member", "row.week"]]
    );
    for key in [
        "row.week, row.week",
        "row.week",
        "row.week,",
        "row.week, x.member",
        "row.week, row.missing",
    ] {
        assert!(
            analyze(&sample.replace("row.member, row.week", key)).is_err(),
            "{key}"
        );
    }
}
#[test]
fn diagnostics_use_utf16_positions() {
    let d = analyze("screen X \"表\" {\r\n state { initial ok }\r\n button go \"🪑\" -> missing }")
        .unwrap_err();
    assert_eq!((d.code, d.line, d.character), ("action", 2, 19));
}
#[test]
fn unknown_syntax_and_dead_targets_are_not_ignored() {
    for part in [
        "label a \"x",
        "action go: ok -> absent",
        "action go: ok { run absent }",
        "unhandled x",
        "label a \"x\" when true &&",
        "label a \"x\" when true garbage",
    ] {
        assert!(
            analyze(&format!(
                "screen X \"表\" {{ state {{ initial ok }} {part} }}"
            ))
            .is_err(),
            "{part}"
        );
    }
}

#[test]
fn external_effect_requires_a_known_contract_and_safe_outcomes() {
    let cart = include_str!("../../../docs/domain/action-grammar.md").replace("\r\n", "\n");
    let cart = cart
        .split("```screen\n")
        .nth(1)
        .unwrap()
        .split("\n```")
        .next()
        .unwrap();
    let source = cart.replace("\r\n", "\n");
    let cart = source.as_str();
    let inspect = |s: &str| {
        screen_model::screen::analyze_with_contract(s, |api| match api {
            "Store.createOrder" => Some(Effect::Change),
            "Store.quote" | "Store.validateCoupon" => Some(Effect::Read),
            _ => None,
        })
        .map(|doc| doc.triggers.len())
    };
    assert_eq!(inspect(cart).unwrap(), 5);
    for (from, to, code) in [
        ("unknown -> checking", "", "unknown"),
        ("Store.quote", "Store.unknown", "api"),
        (
            "concurrency reject\n      pending",
            "concurrency latest\n      pending",
            "policy",
        ),
        (
            "failure { show \"金額を再計算してください\" }",
            "failure { show \"金額を再計算してください\" } unknown -> ready",
            "unknown",
        ),
        (
            "failure PRICE_CHANGED",
            "failure PRICE_CHANGED -> ready failure PRICE_CHANGED",
            "duplicate",
        ),
    ] {
        assert_eq!(inspect(&cart.replace(from, to)).unwrap_err().code, code);
    }
}

#[test]
fn named_rules_and_synchronous_starts_must_terminate() {
    for body in [
        "rules { a = b b = a }",
        "action a: ready { run b } action b: ready { run a }",
    ] {
        assert_eq!(
            analyze(&format!(
                "screen X \"x\" {{ state {{ initial ready }} {body} }}"
            ))
            .unwrap_err()
            .code,
            "cycle"
        );
    }
}
