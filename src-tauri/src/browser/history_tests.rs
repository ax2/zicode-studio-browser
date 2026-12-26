use super::*;
fn root() -> std::path::PathBuf {
    std::env::temp_dir().join(format!("browser-history-{}", uuid::Uuid::new_v4()))
}
fn list(store: &mut Store, owner: &str, query: &str, before: Option<i64>) -> Page {
    store
        .history(
            owner,
            Request::List {
                filters: None,
                query: query.into(),
                before,
            },
        )
        .unwrap()
}
fn add(store: &mut Store, owner: &str, title: &str) {
    store
        .record_visit(
            owner,
            "https://example.org/docs",
            title,
            "2026-11-05T01:00:00Z",
        )
        .unwrap();
}

fn remove_selected(ids: &[i64]) -> Request {
    serde_json::from_value(serde_json::json!({"kind":"removeSelected", "ids":ids})).unwrap()
}

#[test]
fn remove_selected_preserves_other_visits_and_newer_writes_after_restart() {
    let root = tempfile::tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    for _ in 0..53 {
        add(&mut store, "one", "Same page");
    }
    let first = list(&mut store, "one", "", None);
    let tail = list(&mut store, "one", "", first.next_before);
    let selected = [first.entries[0].id, tail.entries[1].id];
    add(&mut store, "two", "Different profile");
    add(&mut store, "one", "Newer");
    let receipt = store.history("one", remove_selected(&selected)).unwrap();
    assert_eq!(receipt.entries[0].title, "Newer");
    assert_eq!(receipt.latest_id, receipt.entries[0].id);
    drop(store);
    let mut store = Store::open(root.path()).unwrap();
    let restored = list(&mut store, "one", "", None);
    assert_eq!(restored.entries, receipt.entries);
    let remaining = list(&mut store, "one", "", restored.next_before);
    let mut expected = first.entries[1..].to_vec();
    expected.extend([tail.entries[0].clone(), tail.entries[2].clone()]);
    let mut actual = restored.entries[1..].to_vec();
    actual.extend(remaining.entries);
    assert_eq!(actual, expected);
    assert_eq!(list(&mut store, "two", "", None).entries.len(), 1);
}

#[test]
fn remove_selected_rolls_back_the_whole_request_on_a_missing_or_foreign_visit() {
    let root = tempfile::tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    add(&mut store, "a", "Retained");
    add(&mut store, "b", "Other owner");
    let before = list(&mut store, "a", "", None);
    let own = before.latest_id;
    let foreign = list(&mut store, "b", "", None).latest_id;
    add(&mut store, "a", "Removed elsewhere");
    let stale = list(&mut store, "a", "", None).latest_id;
    let mut peer = Store::open(root.path()).unwrap();
    peer.history("a", Request::Remove { id: stale }).unwrap();
    for ids in [
        vec![],
        vec![own, own],
        vec![own, 0],
        vec![own, -1],
        vec![own, foreign],
        vec![own, stale],
    ] {
        assert!(store.history("a", remove_selected(&ids)).is_err());
        assert_eq!(list(&mut peer, "a", "", None).entries, before.entries);
        assert_eq!(list(&mut peer, "b", "", None).latest_id, foreign);
    }
    assert!(serde_json::from_value::<Request>(serde_json::json!({
        "kind": "removeSelected", "ids": [own], "owner": "b"
    }))
    .is_err());
}
#[test]
fn late_title_is_scoped_to_one_visit_and_never_restores_deleted_history() {
    let dir = tempfile::tempdir().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    add(&mut store, "a", "old");
    let id = list(&mut store, "a", "", None).entries[0].id;
    add(&mut store, "a", "other tab");
    store.update_visit_title("b", id, "wrong owner").unwrap();
    assert_eq!(list(&mut store, "a", "", None).entries[1].title, "old");
    store.update_visit_title("a", id, "正确标题").unwrap();
    drop(store);
    let mut store = Store::open(dir.path()).unwrap();
    let visits = list(&mut store, "a", "", None).entries;
    assert_eq!(visits.len(), 2);
    assert_eq!(visits[0].title, "other tab");
    assert_eq!(visits[1].title, "正确标题");
    store.history("a", Request::Remove { id }).unwrap();
    store.update_visit_title("a", id, "late").unwrap();
    assert_eq!(list(&mut store, "a", "", None).entries.len(), 1);
}

#[test]
fn restart_search_pagination_and_owner_isolation() {
    let root = root();
    let mut store = Store::open(&root).unwrap();
    for i in 0..53 {
        add(&mut store, "a", &format!("资料 {i}"));
    }
    add(&mut store, "b", "private");
    add(&mut store, "a", "literal %_\\ <script>");
    drop(store);
    let mut store = Store::open(&root).unwrap();
    let page = list(&mut store, "a", "", None);
    assert_eq!(page.entries.len(), 50);
    assert_eq!(page.entries[0].title, "literal %_\\ <script>");
    let rest = list(&mut store, "a", "", page.next_before);
    assert_eq!(rest.entries.len(), 4);
    assert!(rest.next_before.is_none());
    assert!(page
        .entries
        .iter()
        .all(|a| rest.entries.iter().all(|b| a.id != b.id)));
    assert_eq!(list(&mut store, "a", "%_\\", None).entries.len(), 1);
    assert_eq!(list(&mut store, "a", "资料", None).entries.len(), 50);
    assert_eq!(list(&mut store, "b", "", None).entries.len(), 1);
}
#[test]
fn clear_watermark_preserves_new_visits_other_owner_and_session() {
    let root = root();
    let mut store = Store::open(&root).unwrap();
    add(&mut store, "a", "old");
    add(&mut store, "b", "other");
    let watermark = list(&mut store, "a", "", None).latest_id;
    let initial = store.state("a").unwrap();
    add(&mut store, "a", "new");
    store
        .history(
            "a",
            Request::Clear {
                through_id: watermark,
            },
        )
        .unwrap();
    let remaining = list(&mut store, "a", "", None);
    assert_eq!(remaining.entries.len(), 1);
    assert_eq!(remaining.entries[0].title, "new");
    store
        .history(
            "b",
            Request::Remove {
                id: remaining.entries[0].id,
            },
        )
        .unwrap();
    assert_eq!(list(&mut store, "a", "", None).entries.len(), 1);
    store
        .history(
            "a",
            Request::Remove {
                id: remaining.entries[0].id,
            },
        )
        .unwrap();
    assert!(list(&mut store, "a", "", None).entries.is_empty());
    assert_eq!(list(&mut store, "b", "", None).entries.len(), 1);
    assert_eq!(store.state("a").unwrap().profile_id, initial.profile_id);
    assert_eq!(store.state("a").unwrap().session, initial.session);
}
#[test]
fn invalid_urls_and_requests_never_mutate_history() {
    let mut store = Store::open(&root()).unwrap();
    add(&mut store, "a", "baseline");
    for url in [
        "about:blank",
        "file:///C:/private",
        "javascript:alert(1)",
        "https://a:secret@example.org/",
    ] {
        assert!(store
            .record_visit("a", url, "bad", "2026-11-05T00:00:00Z")
            .is_err());
    }
    assert!(store
        .history("a", Request::Clear { through_id: -1 })
        .is_err());
    assert!(store
        .history(
            "a",
            Request::List {
                filters: None,
                query: "x".repeat(1025),
                before: None
            }
        )
        .is_err());
    assert_eq!(list(&mut store, "a", "", None).entries.len(), 1);
}
#[test]
fn readable_paths_preserve_escapes_and_never_decode_other_components() {
    let root = tempfile::tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    let base = "https://docs.example";
    let path = "/%e8%ae%be%E8%AE%A1/Guide%2F%25_!";
    let mut record = |suffix: &str| {
        store
            .record_visit(
                "a",
                &format!("{base}{suffix}"),
                "Page",
                "2026-12-26T10:00:00Z",
            )
            .unwrap()
    };
    let exact = record(path);
    let mixed = record("/设%E8%AE%A1/Guide");
    let reversed = record("/%E8%AE%BE计/Guide");
    let raw = record("/设计/Guide");
    record(&format!("/?q={path}"));
    record(&format!("/#{path}"));
    record("/%FF%E2%80%AE%C2%A0");
    let broken = record("/%ZZ%E4%B8%AD%80%C3%A9%BF/%F0%9F%97%82");
    let mut ids = |q| {
        list(&mut store, "a", q, None)
            .entries
            .iter()
            .map(|v| v.id)
            .collect::<Vec<_>>()
    };
    assert_eq!(ids("设计/GUIDE"), [raw, reversed, mixed, exact]);
    assert_eq!(ids("DOCS.example/设计/guide%2f%25_!"), [exact]);
    assert_eq!(ids("%ZZ中%80é%BF/🗂"), [broken]);
    for term in ["设计/Guide/", "\u{202e}", "\u{a0}", "É", "🗂!"] {
        assert!(ids(term).is_empty(), "{term}");
    }
    assert_eq!(ids("%E8%AE%BE").len(), 4);
    assert_eq!(
        list(&mut store, "a", "设计", None).entries[3].url,
        format!("{base}{path}")
    );
}

#[test]
fn decoded_matches_are_scoped_and_filtered_before_lookahead_after_restart() {
    let root = tempfile::tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    let mut ids = Vec::new();
    let url = "https://docs.example/%E4%B8%AD";
    let at = "2026-12-26T10:00:00Z";
    for _ in 0..53 {
        ids.push(store.record_visit("a", url, "Doc", at).unwrap());
        for other in [
            "https://other.example/%E4%B8%AD",
            "https://docs.example/?q=%E4%B8%AD",
        ] {
            store.record_visit("a", other, "Doc", at).unwrap();
        }
        store.record_visit("b", url, "Doc", at).unwrap();
    }
    ids.reverse();
    let latest = store
        .record_visit("a", url, "Doc", "2020-01-01T10:00:00Z")
        .unwrap();
    drop(store);
    let mut store = Store::open(root.path()).unwrap();
    let page = |before| Request::List {
        query: "中".into(),
        filters: Some(Filters {
            host: Some("DOCS.example".into()),
            from: Some("2026-12-25".into()),
            to: Some("2026-12-27".into()),
        }),
        before,
    };
    let first = store.history("a", page(None)).unwrap();
    let last = store.history("a", page(first.next_before)).unwrap();
    assert_eq!(first.entries.len(), 50);
    assert_eq!(first.next_before, Some(ids[49]));
    assert!(last.next_before.is_none());
    assert_eq!(last.latest_id, latest);
    let found: Vec<_> = first
        .entries
        .iter()
        .chain(&last.entries)
        .map(|v| v.id)
        .collect();
    assert_eq!(found, ids);
}

#[test]
fn history_filters_match_local_days_and_exact_hosts_before_paging() {
    use chrono::TimeZone;
    let dir = tempfile::tempdir().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    let midnight = chrono::Local
        .with_ymd_and_hms(2026, 2, 3, 0, 0, 0)
        .single()
        .unwrap();
    let next = chrono::Local
        .with_ymd_and_hms(2026, 2, 4, 0, 0, 0)
        .single()
        .unwrap();
    let stamp = |at: chrono::DateTime<chrono::Local>| at.to_utc().to_rfc3339();
    let url = "https://docs.example:8443/a";
    let at = stamp(midnight);
    for _ in 0..50 {
        store.record_visit("a", url, "Guide", &at).unwrap();
    }
    let last = store
        .record_visit(
            "a",
            url,
            "Guide",
            &stamp(next - chrono::Duration::milliseconds(1)),
        )
        .unwrap();
    for other in [
        "https://sub.docs.example/",
        "https://docs.example.org/",
        "https://else.example/?to=https://docs.example/",
    ] {
        store.record_visit("a", other, "Guide", &at).unwrap();
    }
    store.record_visit("b", url, "Guide", &at).unwrap();
    store.record_visit("a", url, "Other", &at).unwrap();
    store.record_visit("a", url, "Guide", &stamp(next)).unwrap();
    store
        .record_visit(
            "a",
            url,
            "Guide",
            &stamp(midnight - chrono::Duration::seconds(1)),
        )
        .unwrap();
    let request = |before: Option<i64>| {
        serde_json::from_value::<Request>(serde_json::json!({
            "kind":"list","query":"guide","before":before,
            "filters":{"from":"2026-02-03","to":"2026-02-03","host":"DOCS.example"}
        }))
        .unwrap()
    };
    let page = store.history("a", request(None)).unwrap();
    assert_eq!(page.entries.len(), 50);
    assert_eq!(page.entries[0].id, last);
    let tail = store.history("a", request(page.next_before)).unwrap();
    assert_eq!(tail.entries.len(), 1);
    assert!(tail.next_before.is_none());
    assert_eq!(store.history("b", request(None)).unwrap().entries.len(), 1);
    assert_eq!(list(&mut store, "a", "", None).latest_id, page.latest_id);
    for from in ["2026-02-04", "2026-02-30"] {
        let bad = serde_json::from_value::<Request>(serde_json::json!({
            "kind":"list","query":"","filters":{"from":from,"to":"2026-02-03"}
        }))
        .unwrap();
        assert!(store.history("a", bad).is_err());
    }
}
