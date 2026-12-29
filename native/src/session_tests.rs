use super::*;

fn page() -> Value {
    json!({"id":uuid::Uuid::new_v4().to_string(), "url":"https://docs.example/", "title":"Docs", "zoom":1, "muted":false})
}

fn save(
    db: &mut Store,
    revision: i64,
    tabs: &[Value],
    active: Option<&Value>,
) -> Result<Session, String> {
    let data = db.handle(Request::Save {
        expected_revision: revision,
        tabs: tabs.to_vec(),
        active_tab: active.map(|t| t["id"].as_str().unwrap().to_owned()),
    })?;
    Ok(serde_json::from_value(data).unwrap())
}

#[test]
fn initializes_once_and_never_accepts_stale_or_invalid_replays() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Store::open(dir.path()).unwrap();
    let first = save(&mut db, 0, &[], None).unwrap();
    assert_eq!(first.revision, 1);
    let changes = db.0.total_changes();
    assert_eq!(save(&mut db, 1, &[], None).unwrap(), first);
    assert_eq!(save(&mut db, 0, &[], None).unwrap_err(), "stale_session");
    assert_eq!(
        save(&mut db, 1, &[], Some(&page())).unwrap_err(),
        "invalid_tab"
    );
    assert_eq!(db.0.total_changes(), changes);
}

#[test]
fn opening_another_store_keeps_the_first_writable_and_preserves_closed_tabs() {
    let dir = tempfile::tempdir().unwrap();
    let mut first = Store::open(dir.path()).unwrap();
    let pages = [page(), page()];
    save(&mut first, 0, &pages, Some(&pages[0])).unwrap();
    let closed = save(&mut first, 1, &pages[1..], Some(&pages[1])).unwrap();
    assert_eq!(closed.closed_tabs[0].tab, pages[0]);
    let mut second = Store::open(dir.path()).unwrap();
    let changes = second.0.total_changes();
    let replay = save(&mut second, 2, &pages[1..], Some(&pages[1])).unwrap();
    assert_eq!(replay, closed);
    assert_eq!(second.0.total_changes(), changes);
    let updated = save(&mut first, 2, &pages, Some(&pages[1])).unwrap();
    assert_eq!(updated.revision, 3);
    assert!(updated.closed_tabs.is_empty());
    assert_eq!(
        save(&mut second, 2, &pages, Some(&pages[1])).unwrap_err(),
        "stale_session"
    );
    assert_eq!(second.state(OWNER).unwrap().session, updated);
    drop(first);
    drop(second);
    assert_eq!(
        Store::open(dir.path())
            .unwrap()
            .state(OWNER)
            .unwrap()
            .session,
        updated
    );
}

#[test]
fn real_tab_edits_keep_advancing_the_revision() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Store::open(dir.path()).unwrap();
    let mut pages = [page(), page()];
    let active = pages[1].clone();
    save(&mut db, 0, &pages, Some(&pages[0])).unwrap();
    assert_eq!(save(&mut db, 1, &pages, Some(&active)).unwrap().revision, 2);
    pages.reverse();
    let mut rev = save(&mut db, 2, &pages, Some(&active)).unwrap().revision;
    assert_eq!(rev, 3);
    for (key, value) in [
        ("url", json!("https://docs.example/other")),
        ("title", json!("Next")),
        ("muted", json!(true)),
        ("zoom", json!(1.5)),
        ("group", json!({"id":"one","name":"Notes"})),
        ("group", json!({"id":"two","name":"Notes"})),
        ("group", json!({"id":"two","name":"Other"})),
    ] {
        pages[0][key] = value;
        let updated = save(&mut db, rev, &pages, Some(&active)).unwrap();
        rev += 1;
        assert_eq!(updated.revision, rev);
        assert_eq!(updated.tabs, pages);
        assert_eq!(save(&mut db, rev, &pages, Some(&active)).unwrap(), updated);
    }
}
