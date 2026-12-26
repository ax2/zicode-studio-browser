use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::{json, Value};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Preferences {
    search_engine: String,
}

fn valid_engine(engine: &str) -> bool {
    matches!(engine, "bing" | "baidu" | "google" | "duckDuckGo")
}

fn read(db: &Connection, owner: &str, name: &str) -> Result<Option<String>, String> {
    db.query_row(
        "SELECT value FROM dev_preferences WHERE owner=?1 AND name=?2",
        [owner, name],
        |row| row.get(0),
    )
    .optional()
    .map_err(|e| e.to_string())
}

// A stale window can change one preference without replacing the session or other keys.
fn write(db: &Connection, owner: &str, name: &str, value: &str) -> Result<(), String> {
    db.execute(
        "INSERT INTO dev_preferences(owner,name,value) VALUES(?1,?2,?3)
         ON CONFLICT(owner,name) DO UPDATE SET value=excluded.value",
        params![owner, name, value],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub(super) fn load(db: &Connection, owner: &str) -> Result<Preferences, String> {
    Ok(Preferences {
        search_engine: read(db, owner, "searchEngine")?
            .filter(|value| valid_engine(value))
            .unwrap_or_else(|| "bing".into()),
    })
}

pub(super) fn set_engine(db: &Connection, owner: &str, engine: String) -> Result<Value, String> {
    if !valid_engine(&engine) {
        return Err("invalid_preference".into());
    }
    write(db, owner, "searchEngine", &engine)?;
    Ok(json!(engine))
}

#[cfg(test)]
mod tests;
