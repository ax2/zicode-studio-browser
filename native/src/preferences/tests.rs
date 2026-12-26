use super::*;
use crate::{Request, Store, OWNER};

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
