use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::{json, Value};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Preferences {
    startup_mode: String,
    search_engine: String,
    custom_search_template: Option<String>,
    vertical_tabs: bool,
}

fn valid_startup_mode(mode: &str) -> bool {
    matches!(mode, "browser" | "workspace")
}

fn valid_engine(engine: &str) -> bool {
    matches!(engine, "bing" | "baidu" | "google" | "duckDuckGo")
}

// Mirrors formatBrowserSearchTemplate. Only a single query parameter value
// may contain the marker. Parse locally without contacting a provider.
fn valid_template(template: &str) -> bool {
    const MARKER: &str = "{query}";
    if template.len() > 16_384
        || template.contains(['#', '\\', '\u{feff}'])
        || template
            .chars()
            .any(|ch| ch.is_ascii_control() || ch.is_whitespace())
    {
        return false;
    }
    let Some((scheme, rest)) = template.split_once("://") else {
        return false;
    };
    let authority = rest.split(['/', '?']).next().unwrap_or_default();
    if !scheme.eq_ignore_ascii_case("https") || authority.is_empty() || authority.contains('@') {
        return false;
    }
    let Some((_, query)) = rest.split_once('?') else {
        return false;
    };
    if !query.split('&').any(|field| {
        field
            .split_once('=')
            .is_some_and(|(key, value)| !key.is_empty() && value.contains(MARKER))
    }) {
        return false;
    }
    let remainder = template.replacen(MARKER, "", 1).to_ascii_lowercase();
    if remainder.contains(['{', '}']) || remainder.contains("%7b") || remainder.contains("%7d") {
        return false;
    }
    reqwest::Url::parse(&template.replace(MARKER, "preview"))
        .is_ok_and(|url| url.has_host() && url.username().is_empty() && url.password().is_none())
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
        startup_mode: read(db, owner, "startupMode")?
            .filter(|value| valid_startup_mode(value))
            .unwrap_or_else(|| "browser".into()),
        search_engine: read(db, owner, "searchEngine")?
            .filter(|value| valid_engine(value))
            .unwrap_or_else(|| "bing".into()),
        custom_search_template: read(db, owner, "customSearchTemplate")?
            .filter(|value| valid_template(value)),
        vertical_tabs: read(db, owner, "verticalTabs")?.as_deref() == Some("true"),
    })
}

pub(super) fn set_startup_mode(
    db: &Connection,
    owner: &str,
    mode: String,
) -> Result<Value, String> {
    if !valid_startup_mode(&mode) {
        return Err("invalid_preference".into());
    }
    write(db, owner, "startupMode", &mode)?;
    Ok(Value::String(mode))
}

pub(super) fn set_engine(db: &Connection, owner: &str, engine: String) -> Result<Value, String> {
    if !valid_engine(&engine) {
        return Err("invalid_preference".into());
    }
    write(db, owner, "searchEngine", &engine)?;
    Ok(json!(engine))
}

pub(super) fn set_template(
    db: &Connection,
    owner: &str,
    template: String,
) -> Result<Value, String> {
    if !valid_template(&template) {
        return Err("invalid_preference".into());
    }
    write(db, owner, "customSearchTemplate", &template)?;
    Ok(Value::String(template))
}

pub(super) fn remove_template(db: &Connection, owner: &str) -> Result<Value, String> {
    db.execute(
        "DELETE FROM dev_preferences WHERE owner=?1 AND name='customSearchTemplate'",
        [owner],
    )
    .map_err(|e| e.to_string())?;
    Ok(Value::Null)
}

pub(super) fn set_vertical(db: &Connection, owner: &str, vertical: bool) -> Result<Value, String> {
    write(
        db,
        owner,
        "verticalTabs",
        if vertical { "true" } else { "false" },
    )?;
    Ok(Value::Bool(vertical))
}

#[cfg(test)]
mod tests;
