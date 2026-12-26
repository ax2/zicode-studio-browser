//! Successful top-level visits. Explicit deletion only; no silent retention expiry.
use super::Store;
use percent_encoding::{percent_decode_str, utf8_percent_encode, CONTROLS};
use regex::Regex;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::sync::LazyLock;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Visit {
    pub id: i64,
    pub url: String,
    pub title: String,
    pub visited_at: String,
}
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    pub entries: Vec<Visit>,
    pub next_before: Option<i64>,
    pub latest_id: i64,
}
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Request {
    List {
        query: String,
        before: Option<i64>,
        filters: Option<Filters>,
    },
    Remove {
        id: i64,
    },
    RemoveSelected {
        ids: Vec<i64>,
    },
    Clear {
        #[serde(rename = "throughId")]
        through_id: i64,
    },
}
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Filters {
    from: Option<String>,
    to: Option<String>,
    host: Option<String>,
}

fn parse_day(value: Option<&str>) -> Result<Option<chrono::NaiveDate>, String> {
    value
        .map(|s| {
            s.parse::<chrono::NaiveDate>()
                .map_err(|_| "Invalid history search".to_string())
        })
        .transpose()
}

fn like_pattern(text: &str) -> String {
    let literal = text
        .replace('!', "!!")
        .replace('%', "!%")
        .replace('_', "!_");
    format!("%{literal}%")
}

// Match the display rules in browser-readable-address.js. Decoding an entire
// URL would turn escaped separators into new path components or query text.
fn matches_readable_path(url: &str, needle: &str) -> bool {
    static WEB: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?i)^https?://[^/?#@\\]+(/[^?#]*)").unwrap());
    static MULTIBYTE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(concat!(
            "(?i)%[cd][0-9a-f]%[89ab][0-9a-f]|",
            "%e[0-9a-f](?:%[89ab][0-9a-f]){2}|",
            "%f[0-4](?:%[89ab][0-9a-f]){3}"
        ))
        .unwrap()
    });
    static HIDDEN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[\p{C}\p{Z}]").unwrap());

    let Some(path) = WEB.captures(url).and_then(|parts| parts.get(1)) else {
        return false;
    };
    let mut display = String::with_capacity(url.len());
    let mut cursor = 0;
    for encoded in MULTIBYTE.find_iter(path.as_str()) {
        let Ok(value) = percent_decode_str(encoded.as_str()).decode_utf8() else {
            continue;
        };
        if !HIDDEN.is_match(&value) {
            display.push_str(&url[cursor..path.start() + encoded.start()]);
            display.push_str(&value);
            cursor = path.start() + encoded.end();
        }
    }
    if cursor == 0 {
        return false;
    }
    display.push_str(&url[cursor..]);
    display.make_ascii_lowercase();
    display.contains(needle)
}

impl Store {
    #[cfg(any(windows, test))]
    pub fn record_visit(
        &mut self,
        owner: &str,
        url: &str,
        title: &str,
        at: &str,
    ) -> Result<i64, String> {
        let parsed = reqwest::Url::parse(url).map_err(|_| "Invalid history URL")?;
        if url.len() > 16384
            || !matches!(parsed.scheme(), "http" | "https")
            || parsed.host_str().is_none()
            || !parsed.username().is_empty()
            || parsed.password().is_some()
        {
            return Err("Unsupported history URL".into());
        }
        chrono::DateTime::parse_from_rfc3339(at).map_err(|_| "Invalid visit time")?;
        let title: String = title.chars().take(512).collect();
        self.0
            .execute(
                "INSERT INTO browser_history(owner,url,title,visited_at) VALUES(?1,?2,?3,?4)",
                params![owner, url, title, at],
            )
            .map_err(|e| e.to_string())?;
        Ok(self.0.last_insert_rowid())
    }
    #[cfg(any(windows, test))]
    pub fn update_visit_title(&mut self, owner: &str, id: i64, title: &str) -> Result<(), String> {
        let title: String = title.chars().take(512).collect();
        self.0
            .execute(
                "UPDATE browser_history SET title=?1 WHERE owner=?2 AND id=?3",
                params![title, owner, id],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    pub fn history(&mut self, owner: &str, request: Request) -> Result<Page, String> {
        match request {
            Request::List {
                query,
                before,
                filters,
            } => self.history_page(owner, &query, before, filters.unwrap_or_default()),
            Request::Remove { id } => {
                if id <= 0 {
                    return Err("Invalid history entry".into());
                }
                self.0
                    .execute(
                        "DELETE FROM browser_history WHERE owner=?1 AND id=?2",
                        params![owner, id],
                    )
                    .map_err(|e| e.to_string())?;
                self.history_page(owner, "", None, Filters::default())
            }
            Request::RemoveSelected { ids } => self.remove_selected_visits(owner, ids),
            Request::Clear { through_id } => {
                if through_id < 0 {
                    return Err("Invalid history boundary".into());
                }
                self.0
                    .execute(
                        "DELETE FROM browser_history WHERE owner=?1 AND id<=?2",
                        params![owner, through_id],
                    )
                    .map_err(|e| e.to_string())?;
                self.history_page(owner, "", None, Filters::default())
            }
        }
    }
    fn remove_selected_visits(&mut self, owner: &str, ids: Vec<i64>) -> Result<Page, String> {
        let mut seen = std::collections::HashSet::new();
        if ids.is_empty() || ids.iter().any(|&id| id <= 0 || !seen.insert(id)) {
            return Err("Invalid history selection".into());
        }
        let tx = self.0.transaction().map_err(|e| e.to_string())?;
        {
            let mut remove = tx
                .prepare("DELETE FROM browser_history WHERE owner=?1 AND id=?2")
                .map_err(|e| e.to_string())?;
            for id in ids {
                // A stale or foreign ID invalidates the whole reviewed set.
                let count = remove
                    .execute(params![owner, id])
                    .map_err(|e| e.to_string())?;
                if count != 1 {
                    return Err("Selected visits changed. Cancel and refresh history.".into());
                }
            }
        }
        let page = Self::read_history_page(&tx, owner, "", None, Filters::default())?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(page)
    }
    fn history_page(
        &self,
        owner: &str,
        query: &str,
        before: Option<i64>,
        filters: Filters,
    ) -> Result<Page, String> {
        let tx = self.0.unchecked_transaction().map_err(|e| e.to_string())?;
        Self::read_history_page(&tx, owner, query, before, filters)
    }
    fn read_history_page(
        tx: &rusqlite::Transaction<'_>,
        owner: &str,
        query: &str,
        before: Option<i64>,
        filters: Filters,
    ) -> Result<Page, String> {
        let from = parse_day(filters.from.as_deref())?;
        let to = parse_day(filters.to.as_deref())?;
        if from.zip(to).is_some_and(|(a, b)| a > b)
            || filters
                .host
                .as_ref()
                .is_some_and(|host| host.is_empty() || host.len() > 16384)
            || query.len() > 1024
            || before.is_some_and(|id| id <= 0)
        {
            return Err("Invalid history search".into());
        }
        let pattern = like_pattern(query);
        // ASCII-only URLs can be prefiltered by the entire encoded term.
        // The GLOB also admits URLs with non-ASCII text (including mixed
        // escaped and literal paths). Check candidates before paging.
        let needle = (!query.is_ascii()).then(|| query.to_ascii_lowercase());
        let encoded = needle
            .as_ref()
            .map(|term| like_pattern(&utf8_percent_encode(term, CONTROLS).to_string()));
        let latest_id = tx
            .query_row(
                "SELECT COALESCE(MAX(id),0) FROM browser_history WHERE owner=?1",
                [owner],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        let mut statement = tx
            .prepare(
                "SELECT id,url,title,visited_at FROM browser_history
                 WHERE owner=?1 AND (?2 IS NULL OR id<?2)
                 AND (title LIKE ?3 ESCAPE '!' OR url LIKE ?4 ESCAPE '!'
                      OR (?5 AND url GLOB '*[^ -~]*'))
                 ORDER BY id DESC",
            )
            .map_err(|e| e.to_string())?;
        let rows = statement
            .query_map(
                params![
                    owner,
                    before,
                    pattern,
                    encoded.as_ref().unwrap_or(&pattern),
                    needle.is_some()
                ],
                |r| {
                    Ok(Visit {
                        id: r.get(0)?,
                        url: r.get(1)?,
                        title: r.get(2)?,
                        visited_at: r.get(3)?,
                    })
                },
            )
            .map_err(|e| e.to_string())?;
        // Stream the ordered cursor. Count only matches towards the page and its lookahead.
        let mut entries = Vec::new();
        for row in rows {
            let visit = row.map_err(|e| e.to_string())?;
            if let Some(needle) = &needle {
                if !visit.title.to_ascii_lowercase().contains(needle)
                    && !visit.url.to_ascii_lowercase().contains(needle)
                    && !matches_readable_path(&visit.url, needle)
                {
                    continue;
                }
            }
            if from.is_some() || to.is_some() {
                let at = chrono::DateTime::parse_from_rfc3339(&visit.visited_at)
                    .map_err(|_| "Invalid visit time")?;
                let day = at.with_timezone(&chrono::Local).date_naive();
                if from.is_some_and(|start| day < start) || to.is_some_and(|end| day > end) {
                    continue;
                }
            }
            if let Some(host) = &filters.host {
                let Ok(url) = reqwest::Url::parse(&visit.url) else {
                    continue;
                };
                if !url
                    .host_str()
                    .is_some_and(|name| name.eq_ignore_ascii_case(host))
                {
                    continue;
                }
            }
            entries.push(visit);
            if entries.len() == 51 {
                break;
            }
        }
        let next_before = if entries.len() > 50 {
            entries.truncate(50);
            entries.last().map(|v| v.id)
        } else {
            None
        };
        Ok(Page {
            entries,
            next_before,
            latest_id,
        })
    }
}

#[cfg(test)]
#[path = "history_tests.rs"]
mod tests;
