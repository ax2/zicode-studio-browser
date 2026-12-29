use super::*;
use crate::{Request, Store, OWNER};

#[test]
fn startup_mode_survives_restart_without_overwriting_other_preferences() {
    let root = tempfile::tempdir().unwrap();
    let mut first = Store::open(root.path()).unwrap();
    let mut second = Store::open(root.path()).unwrap();
    let initial = first.handle(Request::State {}).unwrap();
    assert_eq!(initial["startupMode"], "browser");
    let set = |mode| {
        serde_json::from_value::<Request>(json!({"kind":"setStartupMode", "mode":mode})).unwrap()
    };
    set_engine(&second.0, OWNER, "baidu".into()).unwrap();
    assert_eq!(first.handle(set("workspace")).unwrap(), "workspace");
    set_vertical(&second.0, OWNER, true).unwrap();
    assert_eq!(
        second.handle(Request::State {}).unwrap()["startupMode"],
        "workspace"
    );
    assert!(read(&first.0, "other", "startupMode").unwrap().is_none());
    drop(first);
    drop(second);
    let mut reopened = Store::open(root.path()).unwrap();
    let saved = reopened.handle(Request::State {}).unwrap();
    assert_eq!(saved["session"], initial["session"]);
    assert_eq!(saved["searchEngine"], "baidu");
    assert_eq!(saved["verticalTabs"], true);
    assert_eq!(saved["startupMode"], "workspace");
    assert!(reopened.handle(set("Workspace")).is_err());
    assert_eq!(reopened.handle(Request::State {}).unwrap(), saved);
    assert_eq!(reopened.handle(set("browser")).unwrap(), "browser");
}

#[test]
fn bad_startup_choices_fall_back_and_failed_writes_are_not_acknowledged() {
    let root = tempfile::tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    for value in [json!(true), json!(["workspace"]), Value::Null] {
        let request = json!({"kind":"setStartupMode","mode":value});
        assert!(serde_json::from_value::<Request>(request).is_err());
    }
    write(&store.0, OWNER, "startupMode", "other").unwrap();
    assert_eq!(
        store.handle(Request::State {}).unwrap()["startupMode"],
        "browser"
    );
    write(&store.0, OWNER, "startupMode", "workspace").unwrap();
    store.0.execute_batch("PRAGMA query_only=ON;").unwrap();
    let request = json!({"kind":"setStartupMode","mode":"browser"});
    assert!(store
        .handle(serde_json::from_value(request).unwrap())
        .is_err());
    assert_eq!(
        store.handle(Request::State {}).unwrap()["startupMode"],
        "workspace"
    );
}

#[test]
fn old_sandboxes_gain_layout_storage_without_changing_existing_data() {
    let root = tempfile::tempdir().unwrap();
    let initial = json!({"revision":7,"tabs":[],"activeTab":null,"closedTabs":[]});
    let old = Connection::open(root.path().join("metadata.sqlite3")).unwrap();
    old.execute_batch("CREATE TABLE dev_session(owner TEXT PRIMARY KEY,data TEXT NOT NULL); PRAGMA user_version=6;").unwrap();
    old.execute(
        "INSERT INTO dev_session VALUES(?1,?2)",
        params![OWNER, initial.to_string()],
    )
    .unwrap();
    drop(old);
    let first = Store::open(root.path()).unwrap();
    let mut second = Store::open(root.path()).unwrap();
    assert!(!load(&second.0, OWNER).unwrap().vertical_tabs);
    let template = "https://search.example/?q={query}";
    set_engine(&first.0, OWNER, "google".into()).unwrap();
    set_template(&first.0, OWNER, template.into()).unwrap();
    assert_eq!(
        second
            .handle(Request::SetVerticalTabs { vertical: true })
            .unwrap(),
        true
    );
    assert!(load(&first.0, OWNER).unwrap().vertical_tabs);
    drop(first);
    drop(second);
    let mut reopened = Store::open(root.path()).unwrap();
    let state = reopened.handle(Request::State {}).unwrap();
    assert_eq!(state["session"], initial);
    assert_eq!(state["verticalTabs"], true);
    assert_eq!(state["searchEngine"], "google");
    assert_eq!(state["customSearchTemplate"], template);
    assert!(!load(&reopened.0, "other").unwrap().vertical_tabs);
    assert_eq!(
        reopened
            .handle(Request::SetVerticalTabs { vertical: false })
            .unwrap(),
        false
    );
    drop(reopened);
    assert!(
        !load(&Store::open(root.path()).unwrap().0, OWNER)
            .unwrap()
            .vertical_tabs
    );
}

#[test]
fn invalid_and_failed_layout_writes_are_not_acknowledged() {
    let root = tempfile::tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    for value in [json!("false"), json!(1), Value::Null] {
        let request = json!({"kind":"setVerticalTabs","vertical":value});
        assert!(serde_json::from_value::<Request>(request).is_err());
    }
    write(&store.0, OWNER, "verticalTabs", "yes").unwrap();
    assert!(!load(&store.0, OWNER).unwrap().vertical_tabs);
    set_vertical(&store.0, OWNER, true).unwrap();
    store.0.execute_batch("PRAGMA query_only=ON;").unwrap();
    assert!(store
        .handle(Request::SetVerticalTabs { vertical: false })
        .is_err());
    assert!(load(&store.0, OWNER).unwrap().vertical_tabs);
}

#[test]
fn provider_survives_restart_and_bad_writes_without_advancing_the_session() {
    let root = tempfile::tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    let initial = store.handle(Request::State {}).unwrap();
    assert_eq!(initial["searchEngine"], "bing");
    for id in ["google", "baidu", "bing", "duckDuckGo"] {
        let request = Request::SetSearchEngine { engine: id.into() };
        assert_eq!(store.handle(request).unwrap(), id);
    }
    assert!(store
        .handle(Request::SetSearchEngine {
            engine: "bad".into()
        })
        .is_err());
    assert!(
        serde_json::from_str::<Request>(r#"{"kind":"setSearchEngine","engine":null}"#).is_err()
    );
    assert_eq!(load(&store.0, "other").unwrap().search_engine, "bing");
    drop(store);

    let mut reopened = Store::open(root.path()).unwrap();
    let saved = reopened.handle(Request::State {}).unwrap();
    assert_eq!(saved["searchEngine"], "duckDuckGo");
    assert_eq!(saved["session"], initial["session"]);
    write(&reopened.0, OWNER, "searchEngine", "invalid").unwrap();
    assert_eq!(load(&reopened.0, OWNER).unwrap().search_engine, "bing");
}

#[test]
fn browser_and_sqlite_agree_on_valid_templates_and_explicit_removal() {
    let cases: Value =
        serde_json::from_str(include_str!("../../../dev/search-templates.json")).unwrap();
    let root = tempfile::tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    set_engine(&store.0, OWNER, "baidu".into()).unwrap();
    for template in cases["valid"].as_array().unwrap() {
        let request = Request::SetCustomSearchTemplate {
            template: template.as_str().unwrap().into(),
        };
        assert_eq!(store.handle(request).unwrap(), *template);
    }
    let saved = store.handle(Request::State {}).unwrap();
    assert_eq!(saved["customSearchTemplate"], cases["valid"][2]);
    for template in cases["invalid"].as_array().unwrap() {
        let value = template.as_str().unwrap();
        assert!(
            set_template(&store.0, OWNER, value.into()).is_err(),
            "{value}"
        );
    }
    let oversized = format!("https://search.example/?q={{query}}{}", "字".repeat(5500));
    assert!(set_template(&store.0, OWNER, oversized).is_err());
    for request in [
        r#"{"kind":"setCustomSearchTemplate"}"#,
        r#"{"kind":"setCustomSearchTemplate","template":null}"#,
        r#"{"kind":"removeCustomSearchTemplate","template":"invalid"}"#,
    ] {
        assert!(serde_json::from_str::<Request>(request).is_err());
    }
    drop(store);
    let mut store = Store::open(root.path()).unwrap();
    assert_eq!(store.handle(Request::State {}).unwrap(), saved);
    assert!(store
        .handle(Request::RemoveCustomSearchTemplate {})
        .unwrap()
        .is_null());
    assert_eq!(load(&store.0, OWNER).unwrap().search_engine, "baidu");
    assert!(load(&store.0, OWNER)
        .unwrap()
        .custom_search_template
        .is_none());
    write(&store.0, OWNER, "customSearchTemplate", "bad").unwrap();
    assert!(load(&store.0, OWNER)
        .unwrap()
        .custom_search_template
        .is_none());
}
