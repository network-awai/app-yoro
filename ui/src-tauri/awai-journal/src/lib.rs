//! Durable file for an Awai app's action journal (AWAI-4391).
//!
//! WebView localStorage reaches the disk seconds after `setItem`, so an app killed right after a
//! save lost it. This keeps the journal in one file of the app's private data directory: written to
//! a temporary file, synced, renamed over the old file, directory synced. It returns only after that.
//! The journal is append-only, so a write that drops or changes a stored entry is refused, and a
//! file that cannot be read is never replaced. No network, no paths from the caller.
use serde::Deserialize;
use serde_json::value::RawValue;
use std::fs::{self, File, OpenOptions};
use std::io::{ErrorKind, Read, Write};
use std::path::Path;
use std::sync::{Mutex, PoisonError};

pub const SCHEMA: &str = "awai.ontology-journal.v1";
/// Above what localStorage can hold (5 Mi UTF-16 units, at most 3 bytes each), so old data always fits.
pub const MAX_BYTES: usize = 16 * 1024 * 1024;
const FILE: &str = "ontology-journal.v1.json";
const PENDING: &str = ".ontology-journal.v1.pending";
static WRITER: Mutex<()> = Mutex::new(());

#[derive(Deserialize)]
struct Journal<'a> {
    schema: String,
    #[serde(borrow)]
    entries: Vec<&'a RawValue>,
}
#[derive(Deserialize)]
struct Entry<'a> {
    a: String,
    #[serde(borrow)]
    p: &'a RawValue,
    t: String,
}

fn entries(text: &str) -> Option<Vec<&RawValue>> {
    let journal: Journal = serde_json::from_str(text).ok()?;
    let valid = journal.schema == SCHEMA
        && journal.entries.iter().all(|raw| {
            serde_json::from_str::<Entry>(raw.get())
                .is_ok_and(|e| !e.a.is_empty() && !e.t.is_empty() && e.p.get().starts_with('{'))
        });
    valid.then_some(journal.entries)
}

fn io(_: std::io::Error) -> String {
    "journal-io-failed".into()
}

fn sync_dir(_dir: &Path) -> Result<(), String> {
    #[cfg(unix)]
    File::open(_dir).and_then(|d| d.sync_all()).map_err(io)?;
    Ok(())
}

/// The stored journal, or None when none was ever written. Anything else there is an error.
pub fn read(dir: &Path) -> Result<Option<String>, String> {
    let file = match File::open(dir.join(FILE)) {
        Ok(file) => file,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(io(e)),
    };
    let mut bytes = Vec::new();
    file.take(MAX_BYTES as u64 + 1).read_to_end(&mut bytes).map_err(io)?;
    if bytes.len() > MAX_BYTES {
        return Err("journal-unreadable".into());
    }
    let text = String::from_utf8(bytes).map_err(|_| "journal-unreadable")?;
    if entries(&text).is_none() {
        return Err("journal-unreadable".into());
    }
    Ok(Some(text))
}

/// Replaces the stored journal by a longer one; on success it is on the disk.
pub fn write(dir: &Path, text: &str) -> Result<(), String> {
    if text.len() > MAX_BYTES {
        return Err("journal-too-large".into());
    }
    let new = entries(text).ok_or("journal-invalid")?;
    let _writer = WRITER.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(stored) = read(dir)? {
        let old = entries(&stored).ok_or("journal-unreadable")?;
        if new.len() < old.len() || old.iter().zip(&new).any(|(o, n)| o.get() != n.get()) {
            return Err("journal-conflict".into());
        }
    }
    if !dir.is_dir() {
        fs::create_dir_all(dir).map_err(io)?;
        if let Some(parent) = dir.parent() {
            sync_dir(parent)?;
        }
    }
    let pending = dir.join(PENDING);
    let mut options = OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let mut file = options.open(&pending).map_err(io)?;
    file.write_all(text.as_bytes()).and_then(|()| file.sync_all()).map_err(io)?;
    drop(file);
    fs::rename(&pending, dir.join(FILE)).map_err(io)?;
    sync_dir(dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct Temp(PathBuf);
    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn temp() -> Temp {
        static COUNTER: AtomicUsize = AtomicUsize::new(0);
        let n = COUNTER.fetch_add(1, Ordering::Relaxed);
        let base = std::env::temp_dir().join(format!("awai-journal-test-{}-{n}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        Temp(base)
    }
    fn journal(titles: &[&str]) -> String {
        let entries: Vec<String> = titles
            .iter()
            .map(|t| format!(r#"{{"a":"save","p":{{"title":"{t}"}},"t":"2026-12-25T00:00:00.000Z"}}"#))
            .collect();
        format!(r#"{{"schema":"{SCHEMA}","entries":[{}]}}"#, entries.join(","))
    }

    #[test]
    fn round_trip_and_append() {
        let t = temp();
        let dir = t.0.join("journal");
        assert_eq!(read(&dir), Ok(None));
        write(&dir, &journal(&["会議"])).unwrap();
        assert_eq!(read(&dir), Ok(Some(journal(&["会議"]))));
        write(&dir, &journal(&["会議", "昼食"])).unwrap();
        assert_eq!(read(&dir), Ok(Some(journal(&["会議", "昼食"]))));
        assert!(!dir.join(PENDING).exists());
    }

    #[test]
    fn an_unfinished_write_leaves_the_stored_journal() {
        let t = temp();
        write(&t.0, &journal(&["a"])).unwrap();
        fs::write(t.0.join(PENDING), "{\"schema\":").unwrap();
        assert_eq!(read(&t.0), Ok(Some(journal(&["a"]))));
        write(&t.0, &journal(&["a", "b"])).unwrap();
        assert_eq!(read(&t.0), Ok(Some(journal(&["a", "b"]))));
    }

    #[test]
    fn a_corrupt_or_truncated_file_is_reported_and_never_replaced() {
        let whole = journal(&["a", "b"]);
        for bad in [&b""[..], b"not json", &whole.as_bytes()[..whole.len() - 5], b"\xff\xfe", br#"{"schema":"other","entries":[]}"#] {
            let t = temp();
            fs::write(t.0.join(FILE), bad).unwrap();
            assert_eq!(read(&t.0), Err("journal-unreadable".into()));
            assert_eq!(write(&t.0, &whole), Err("journal-unreadable".into()));
            assert_eq!(fs::read(t.0.join(FILE)).unwrap(), bad);
        }
    }

    #[test]
    fn an_oversize_journal_is_refused_both_ways() {
        let t = temp();
        write(&t.0, &journal(&["a"])).unwrap();
        assert_eq!(write(&t.0, &journal(&[&"x".repeat(MAX_BYTES)])), Err("journal-too-large".into()));
        assert_eq!(read(&t.0), Ok(Some(journal(&["a"]))));
        fs::write(t.0.join(FILE), journal(&[&"x".repeat(MAX_BYTES)])).unwrap();
        assert_eq!(read(&t.0), Err("journal-unreadable".into()));
    }

    #[test]
    fn an_older_or_different_journal_never_replaces_the_stored_one() {
        let t = temp();
        write(&t.0, &journal(&["a", "b"])).unwrap();
        for other in [journal(&[]), journal(&["a"]), journal(&["a", "c", "d"])] {
            assert_eq!(write(&t.0, &other), Err("journal-conflict".into()));
        }
        assert_eq!(read(&t.0), Ok(Some(journal(&["a", "b"]))));
    }

    #[test]
    fn a_malformed_journal_is_refused() {
        let t = temp();
        for bad in [
            "[]".to_string(),
            r#"{"schema":"awai.ontology-journal.v2","entries":[]}"#.into(),
            format!(r#"{{"schema":"{SCHEMA}"}}"#),
            format!(r#"{{"schema":"{SCHEMA}","entries":[{{"a":"x","p":[],"t":"t"}}]}}"#),
            format!(r#"{{"schema":"{SCHEMA}","entries":[{{"a":"","p":{{}},"t":"t"}}]}}"#),
        ] {
            assert_eq!(write(&t.0, &bad), Err("journal-invalid".into()), "{bad}");
        }
        assert_eq!(read(&t.0), Ok(None));
    }
}
