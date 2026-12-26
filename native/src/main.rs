//! Isolated debug store. No desktop profile paths or network engine.
#![allow(dead_code)]
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    io::{self, BufRead},
    path::Path,
};

#[path = "../../src-tauri/src/browser/bookmarks.rs"]
mod bookmarks;
#[path = "../../src-tauri/src/browser/history.rs"]
mod history;
mod preferences;

struct Store(Connection);
const OWNER: &str = "sandbox";

#[derive(Serialize, Deserialize, Default, PartialEq, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Session {
    revision: i64,
    tabs: Vec<Value>,
    active_tab: Option<String>,
    #[serde(default)]
    closed_tabs: Vec<ClosedTab>,
}
#[derive(Serialize, Deserialize, PartialEq, Debug)]
struct ClosedTab {
    tab: Value,
    index: usize,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct State {
    profile_id: String,
    session: Session,
    #[serde(flatten)]
    preferences: preferences::Preferences,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum Request {
    State {},
    SetStartupMode {
        mode: String,
    },
    SetSearchEngine {
        engine: String,
    },
    SetCustomSearchTemplate {
        template: String,
    },
    RemoveCustomSearchTemplate {},
    SetVerticalTabs {
        vertical: bool,
    },
    Save {
        #[serde(rename = "expectedRevision")]
        expected_revision: i64,
        tabs: Vec<Value>,
        #[serde(rename = "activeTab")]
        active_tab: Option<String>,
    },
    History {
        request: history::Request,
    },
    Bookmarks {
        request: bookmarks::Request,
    },
    Visit {
        url: String,
        title: String,
    },
}
fn session(db: &Connection, owner: &str) -> Result<Session, String> {
    let data: Option<String> = db
        .query_row(
            "SELECT data FROM dev_session WHERE owner=?1",
            [owner],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    data.map(|s| serde_json::from_str(&s).map_err(|e| e.to_string()))
        .transpose()
        .map(Option::unwrap_or_default)
}
impl Store {
    fn open(root: &Path) -> Result<Self, Box<dyn std::error::Error>> {
        std::fs::create_dir_all(root)?;
        let db = Connection::open(root.join("metadata.sqlite3"))?;
        db.execute_batch("CREATE TABLE IF NOT EXISTS browser_bookmarks (owner TEXT PRIMARY KEY, revision INTEGER NOT NULL, payload TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS browser_bookmark_order (owner TEXT PRIMARY KEY, payload TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS browser_history (id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, url TEXT NOT NULL, title TEXT NOT NULL, visited_at TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS dev_by_owner ON browser_history(owner,id DESC);
        CREATE TABLE IF NOT EXISTS dev_session(owner TEXT PRIMARY KEY,data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS dev_preferences(owner TEXT NOT NULL, name TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(owner,name));
        PRAGMA user_version=6;")?;
        Ok(Self(db))
    }
    fn state(&self, owner: &str) -> Result<State, String> {
        Ok(State {
            profile_id: owner.into(),
            session: session(&self.0, owner)?,
            preferences: preferences::load(&self.0, owner)?,
        })
    }
    fn handle(&mut self, request: Request) -> Result<Value, String> {
        Ok(match request {
            Request::State {} => json!(self.state(OWNER)?),
            Request::SetStartupMode { mode } => {
                preferences::set_startup_mode(&self.0, OWNER, mode)?
            }
            Request::SetSearchEngine { engine } => preferences::set_engine(&self.0, OWNER, engine)?,
            Request::SetCustomSearchTemplate { template } => {
                preferences::set_template(&self.0, OWNER, template)?
            }
            Request::RemoveCustomSearchTemplate {} => preferences::remove_template(&self.0, OWNER)?,
            Request::SetVerticalTabs { vertical } => {
                preferences::set_vertical(&self.0, OWNER, vertical)?
            }
            Request::Bookmarks { request } => json!(self.bookmarks(OWNER, request)?),
            Request::History { request } => json!(self.history(OWNER, request)?),
            Request::Visit { url, title } => {
                #[cfg(windows)]
                let id =
                    self.record_visit(OWNER, &url, &title, &chrono::Utc::now().to_rfc3339())?;
                #[cfg(not(windows))]
                let id = {
                    bookmarks::validate_url(&url)?;
                    self.0.execute("INSERT INTO browser_history(owner,url,title,visited_at) VALUES(?1,?2,?3,?4)",
                        params![OWNER,url,title.chars().take(512).collect::<String>(),chrono::Utc::now().to_rfc3339()]).map_err(|e|e.to_string())?;
                    self.0.last_insert_rowid()
                };
                json!(id)
            }
            Request::Save {
                expected_revision,
                tabs,
                active_tab,
            } => {
                let tx = self
                    .0
                    .transaction_with_behavior(TransactionBehavior::Immediate)
                    .map_err(|e| e.to_string())?;
                let old = session(&tx, OWNER)?;
                if old.revision != expected_revision {
                    return Err("stale_session".into());
                }
                let live: HashSet<_> = tabs.iter().filter_map(|t| t["id"].as_str()).collect();
                if tabs.len() > 256
                    || live.len() != tabs.len()
                    || tabs.iter().any(|t| {
                        t["id"]
                            .as_str()
                            .and_then(|s| uuid::Uuid::parse_str(s).ok())
                            .is_none()
                            || !matches!(t["url"].as_str(), Some("about:blank"))
                                && bookmarks::validate_url(t["url"].as_str().unwrap_or_default())
                                    .is_err()
                    })
                    || active_tab.as_deref().is_some_and(|id| !live.contains(id))
                {
                    return Err("invalid_tab".into());
                }
                // A restored page emits its title again. Keep other windows' revisions
                // valid when that event replays an already persisted session.
                if old.revision > 0 && old.active_tab == active_tab && old.tabs == tabs {
                    tx.commit().map_err(|e| e.to_string())?;
                    return Ok(json!(old));
                }
                // Keep the desktop's 50 most recent closes, including their original positions.
                let is_live = |tab: &Value| tab["id"].as_str().is_some_and(|id| live.contains(id));
                let mut closed_tabs = old.closed_tabs;
                closed_tabs.retain(|entry| !is_live(&entry.tab));
                for (index, tab) in old.tabs.into_iter().enumerate() {
                    if !is_live(&tab) {
                        closed_tabs.push(ClosedTab { tab, index });
                    }
                }
                closed_tabs.drain(..closed_tabs.len().saturating_sub(50));
                let next = Session {
                    revision: old.revision + 1,
                    tabs,
                    active_tab,
                    closed_tabs,
                };
                tx.execute(
                    "INSERT OR REPLACE INTO dev_session VALUES(?1,?2)",
                    params![OWNER, json!(next).to_string()],
                )
                .map_err(|e| e.to_string())?;
                tx.commit().map_err(|e| e.to_string())?;
                json!(next)
            }
        })
    }
}
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let dir = std::env::var_os("STUDIO_BROWSER_DEV_DIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| ".cache/dev".into())
        .join("browser-sandbox");
    let mut store = Store::open(&dir)?;
    for line in io::stdin().lock().lines() {
        let reply = match serde_json::from_str(&line?)
            .map_err(|_| "invalid_request".to_string())
            .and_then(|r| store.handle(r))
        {
            Ok(data) => json!({"data":data}),
            Err(error) => json!({"error":error}),
        };
        println!("{}", reply);
    }
    Ok(())
}

#[cfg(test)]
mod session_tests;
