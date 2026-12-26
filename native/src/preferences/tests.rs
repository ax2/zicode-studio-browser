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
