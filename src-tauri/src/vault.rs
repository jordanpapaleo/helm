use notify::{recommended_watcher, Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_store::StoreExt;

fn validate_path(file_path: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(file_path);
    // Reject relative paths
    if path.is_relative() {
        return Err(format!("Path must be absolute: {}", file_path));
    }
    // Reject paths with .. components
    if path
        .components()
        .any(|c| c == std::path::Component::ParentDir)
    {
        return Err(format!("Path traversal not allowed: {}", file_path));
    }
    Ok(path)
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct NoteFile {
    pub path: String,
    pub file_name: String,
    pub content: String,
}

fn default_true() -> bool {
    true
}

/// Per-vault remote-sync preferences. Missing on configs saved before sync
/// existed; `Default` keeps those vaults disconnected.
#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct VaultSyncPrefs {
    /// Remote sync is off until the user connects a remote.
    #[serde(default)]
    pub enabled: bool,
    /// Pull when the app opens, once sync is enabled.
    #[serde(default = "default_true")]
    pub pull_on_startup: bool,
    /// Push after a local checkpoint, once sync is enabled.
    #[serde(default = "default_true")]
    pub auto_push: bool,
}

impl Default for VaultSyncPrefs {
    fn default() -> Self {
        Self {
            enabled: false,
            pull_on_startup: true,
            auto_push: true,
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct VaultConfig {
    pub id: String,
    pub name: String,
    pub path: String,
    /// Optional Git remote sync. Absent in older config files.
    #[serde(default)]
    pub sync: VaultSyncPrefs,
}

#[tauri::command]
pub async fn get_vaults(app: AppHandle) -> Result<Vec<VaultConfig>, String> {
    let store = app.store("config.json").map_err(|e| e.to_string())?;
    if let Some(v) = store.get("vaults") {
        let vaults: Vec<VaultConfig> = serde_json::from_value(v).map_err(|e| e.to_string())?;
        Ok(vaults)
    } else {
        Ok(vec![])
    }
}

#[tauri::command]
pub async fn set_vaults(app: AppHandle, vaults: Vec<VaultConfig>) -> Result<(), String> {
    let store = app.store("config.json").map_err(|e| e.to_string())?;
    let val = serde_json::to_value(&vaults).map_err(|e| e.to_string())?;
    store.set("vaults", val);
    store.save().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_vault_path(app: AppHandle) -> Result<Option<String>, String> {
    let store = app.store("config.json").map_err(|e| e.to_string())?;
    Ok(store
        .get("vault_path")
        .and_then(|v| v.as_str().map(|s| s.to_string())))
}

#[tauri::command]
pub async fn set_vault_path(app: AppHandle, path: String) -> Result<(), String> {
    let store = app.store("config.json").map_err(|e| e.to_string())?;
    store.set("vault_path", path);
    store.save().map_err(|e| e.to_string())
}

fn collect_folders(dir: &PathBuf, folders: &mut Vec<String>) -> Result<(), String> {
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if path.is_dir() {
            let name = entry.file_name();
            let name_str = name.to_string_lossy();
            if name_str.starts_with('.') || name_str == "assets" {
                continue; // skip hidden dirs and the assets directory
            }
            folders.push(path.to_string_lossy().to_string());
            collect_folders(&path, folders)?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn list_folders(vault_path: String) -> Result<Vec<String>, String> {
    let path = validate_path(&vault_path)?;
    if !path.exists() {
        return Ok(vec![]);
    }
    let mut folders = Vec::new();
    collect_folders(&path, &mut folders)?;
    Ok(folders)
}

/// KEEP IN SYNC with src/lib/projects.ts PROJECT_META_FILENAME.
const PROJECT_META_FILENAME: &str = "helm-project.json";

#[derive(Debug, Serialize, Clone)]
pub struct ProjectFile {
    pub path: String,
    pub content: String,
}

fn collect_project_files(dir: &PathBuf, out: &mut Vec<ProjectFile>) -> Result<(), String> {
    let marker = dir.join(PROJECT_META_FILENAME);
    if marker.is_file() {
        let content = fs::read_to_string(&marker).map_err(|e| e.to_string())?;
        out.push(ProjectFile {
            path: marker.to_string_lossy().to_string(),
            content,
        });
    }
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        // Hidden dirs (.git, .helm-history) are not part of the vault.
        if name_str.starts_with('.') || name_str == "assets" {
            continue;
        }
        collect_project_files(&path, out)?;
    }
    Ok(())
}

fn list_project_files_impl(vault_path: &str) -> Result<Vec<ProjectFile>, String> {
    let path = validate_path(vault_path)?;
    if !path.exists() {
        return Ok(vec![]);
    }
    let mut files = Vec::new();
    collect_project_files(&path, &mut files)?;
    Ok(files)
}

#[tauri::command]
pub async fn list_project_files(vault_path: String) -> Result<Vec<ProjectFile>, String> {
    list_project_files_impl(&vault_path)
}

fn collect_notes(dir: &PathBuf, notes: &mut Vec<NoteFile>) -> Result<(), String> {
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let file_path = entry.path();
        if file_path.is_dir() {
            // Skip hidden dirs (.git, .helm-history, .obsidian, …) — their .md
            // files are not vault notes.
            if entry.file_name().to_string_lossy().starts_with('.') {
                continue;
            }
            collect_notes(&file_path, notes)?;
        } else if file_path.extension().and_then(|e| e.to_str()) == Some("md") {
            let content = fs::read_to_string(&file_path).map_err(|e| e.to_string())?;
            notes.push(NoteFile {
                path: file_path.to_string_lossy().to_string(),
                file_name: entry.file_name().to_string_lossy().to_string(),
                content,
            });
        }
    }
    Ok(())
}

fn list_notes_impl(vault_path: &str) -> Result<Vec<NoteFile>, String> {
    let path = validate_path(vault_path)?;
    if !path.exists() {
        fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    }

    let mut notes = Vec::new();
    collect_notes(&path, &mut notes)?;
    Ok(notes)
}

#[tauri::command]
pub async fn list_notes(vault_path: String) -> Result<Vec<NoteFile>, String> {
    list_notes_impl(&vault_path)
}

#[tauri::command]
pub async fn read_note(file_path: String) -> Result<String, String> {
    let path = validate_path(&file_path)?;
    fs::read_to_string(&path).map_err(|e| e.to_string())
}

// Crash-safe write: write to a temp file in the same directory, then rename
// over the target. Rename is atomic on POSIX, so a crash mid-write can never
// leave the note truncated — the old content survives until the rename lands.
fn atomic_write(path: &std::path::Path, content: &[u8]) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| format!("Path has no parent directory: {}", path.display()))?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;

    let file_name = path
        .file_name()
        .ok_or_else(|| format!("Path has no file name: {}", path.display()))?;
    let tmp = parent.join(format!(
        ".{}.tmp-{}",
        file_name.to_string_lossy(),
        std::process::id()
    ));

    fs::write(&tmp, content).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        e.to_string()
    })
}

#[tauri::command]
pub async fn write_note(file_path: String, content: String) -> Result<(), String> {
    let path = validate_path(&file_path)?;
    atomic_write(&path, content.as_bytes())
}

fn write_asset_impl(vault_path: &str, filename: &str, data: &[u8]) -> Result<String, String> {
    let vault = validate_path(vault_path)?;
    let assets_dir = vault.join("assets");
    fs::create_dir_all(&assets_dir).map_err(|e| e.to_string())?;

    // Drop any directory components, then sanitize what remains:
    // allow only alphanumeric, dash, underscore, dot.
    let base_name = std::path::Path::new(filename)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    let safe_name: String = base_name
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' || c == '.' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let safe_name = safe_name.trim_matches('.').to_string();
    if safe_name.is_empty() {
        return Err(format!("Invalid asset filename: {}", filename));
    }

    let dest = assets_dir.join(&safe_name);
    atomic_write(&dest, data)?;
    Ok(dest.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn write_asset(
    vault_path: String,
    filename: String,
    data: Vec<u8>,
) -> Result<String, String> {
    write_asset_impl(&vault_path, &filename, &data)
}

/// True when any path component is a dot-directory/file (".helm-history", ".git", …).
fn is_hidden_path(path: &std::path::Path) -> bool {
    path.components().any(|c| match c {
        std::path::Component::Normal(name) => name.to_string_lossy().starts_with('.'),
        _ => false,
    })
}

/// A working-tree change worth checkpointing. Git metadata and dot-directories
/// (including `.helm-history` and `.helm-sync-backups`) are not user edits.
fn is_user_vault_change(vault: &std::path::Path, path: &std::path::Path) -> bool {
    match path.strip_prefix(vault) {
        Ok(rel) => !rel.as_os_str().is_empty() && !is_hidden_path(rel),
        Err(_) => false,
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct HistoryEntry {
    /// Snapshot time as unix epoch milliseconds (also the filename stem)
    pub ts_ms: u64,
    pub path: String,
}

fn history_dir(vault: &std::path::Path, note_id: &str) -> Result<PathBuf, String> {
    // Note ids are ULIDs (alphanumeric); reject anything else so an id can
    // never become a path traversal vector.
    if note_id.is_empty() || !note_id.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(format!("Invalid note id: {}", note_id));
    }
    Ok(vault.join(".helm-history").join(note_id))
}

fn list_note_history_impl(vault_path: &str, note_id: &str) -> Result<Vec<HistoryEntry>, String> {
    let vault = validate_path(vault_path)?;
    let dir = history_dir(&vault, note_id)?;
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut entries = Vec::new();
    for entry in fs::read_dir(&dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("md") {
            continue;
        }
        if let Some(ts_ms) = path
            .file_stem()
            .and_then(|s| s.to_str())
            .and_then(|s| s.parse::<u64>().ok())
        {
            entries.push(HistoryEntry {
                ts_ms,
                path: path.to_string_lossy().to_string(),
            });
        }
    }
    entries.sort_by(|a, b| b.ts_ms.cmp(&a.ts_ms));
    Ok(entries)
}

/// Snapshot the note's current on-disk content into the vault's history dir.
/// Skips when the newest snapshot is younger than `min_age_secs` (coalescing
/// rapid autosaves) and prunes the history to the `max_keep` newest entries.
fn snapshot_note_impl(
    vault_path: &str,
    note_id: &str,
    file_path: &str,
    min_age_secs: u64,
    max_keep: usize,
) -> Result<(), String> {
    validate_path(vault_path)?;
    let src = validate_path(file_path)?;
    if !src.exists() {
        return Ok(()); // nothing to snapshot (new note)
    }
    write_snapshot(vault_path, note_id, min_age_secs, max_keep, || {
        fs::read(&src).map_err(|e| e.to_string())
    })
}

/// Snapshot content Helm already holds for a note. Used when another process
/// changed or deleted the file, so the previous version is no longer on disk.
/// Same naming, coalescing, and pruning rules as `snapshot_note_impl`.
fn snapshot_note_content_impl(
    vault_path: &str,
    note_id: &str,
    content: &str,
    min_age_secs: u64,
    max_keep: usize,
) -> Result<(), String> {
    write_snapshot(vault_path, note_id, min_age_secs, max_keep, || {
        Ok(content.as_bytes().to_vec())
    })
}

/// Shared snapshot rules. `content` is only read once the coalescing window
/// allows a snapshot. KEEP IN SYNC with mcp-server/history.ts.
fn write_snapshot<F>(
    vault_path: &str,
    note_id: &str,
    min_age_secs: u64,
    max_keep: usize,
    content: F,
) -> Result<(), String>
where
    F: FnOnce() -> Result<Vec<u8>, String>,
{
    let vault = validate_path(vault_path)?;
    let dir = history_dir(&vault, note_id)?;

    let existing = list_note_history_impl(vault_path, note_id)?;
    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_millis() as u64;
    if let Some(newest) = existing.first() {
        if now_ms.saturating_sub(newest.ts_ms) < min_age_secs * 1000 {
            return Ok(());
        }
    }

    let content = content()?;
    // Never older than the newest snapshot. A same-millisecond bump can sit
    // ahead of the clock; after prune frees that earlier name, reusing it
    // would make the newest file hold an older body. KEEP IN SYNC with
    // mcp-server/history.ts.
    let mut ts = now_ms;
    if let Some(newest) = existing.first() {
        if ts <= newest.ts_ms {
            ts = newest.ts_ms + 1;
        }
    }
    while dir.join(format!("{}.md", ts)).exists() {
        ts += 1;
    }
    atomic_write(&dir.join(format!("{}.md", ts)), &content)?;

    let mut entries = list_note_history_impl(vault_path, note_id)?;
    if entries.len() > max_keep {
        for old in entries.split_off(max_keep) {
            let _ = fs::remove_file(&old.path);
        }
    }
    Ok(())
}

/// How long a snapshot must age before a newer one is taken (coalesces autosaves).
const HISTORY_MIN_AGE_SECS: u64 = 300;
/// Maximum snapshots kept per note.
const HISTORY_MAX_KEEP: usize = 50;

/// Snapshot the note's current on-disk content.
///
/// `min_age_secs` defaults to `HISTORY_MIN_AGE_SECS` (300) when omitted, so
/// ordinary edits still coalesce at 5 minutes. Pass `0` to force a snapshot.
/// Editor restore does that before replacing the file; MCP restore uses the same rule.
#[tauri::command]
pub async fn snapshot_note(
    vault_path: String,
    note_id: String,
    file_path: String,
    min_age_secs: Option<u64>,
) -> Result<(), String> {
    snapshot_note_impl(
        &vault_path,
        &note_id,
        &file_path,
        min_age_secs.unwrap_or(HISTORY_MIN_AGE_SECS),
        HISTORY_MAX_KEEP,
    )
}

/// Snapshot content Helm last knew for a note whose file another process
/// changed or deleted. Same defaults as `snapshot_note`: `min_age_secs`
/// falls back to 300; pass `0` to force (external delete).
#[tauri::command]
pub async fn snapshot_note_content(
    vault_path: String,
    note_id: String,
    content: String,
    min_age_secs: Option<u64>,
) -> Result<(), String> {
    snapshot_note_content_impl(
        &vault_path,
        &note_id,
        &content,
        min_age_secs.unwrap_or(HISTORY_MIN_AGE_SECS),
        HISTORY_MAX_KEEP,
    )
}

#[tauri::command]
pub async fn list_note_history(
    vault_path: String,
    note_id: String,
) -> Result<Vec<HistoryEntry>, String> {
    list_note_history_impl(&vault_path, &note_id)
}

fn outside_assets(file_path: &str) -> String {
    format!(
        "Refusing to delete a file outside the vault assets directory: {}",
        file_path
    )
}

fn is_markdown(path: &std::path::Path) -> bool {
    path.extension().and_then(|ext| ext.to_str()) == Some("md")
}

/// The file `delete_asset` is allowed to remove: a non-markdown file whose
/// lexical path and canonical path are both strictly inside `<vault>/assets`.
fn vault_asset_file(vault_path: &str, file_path: &str) -> Result<PathBuf, String> {
    let vault = validate_path(vault_path)?;
    let path = validate_path(file_path)?;
    let relative = path
        .strip_prefix(vault.join("assets"))
        .map_err(|_| outside_assets(file_path))?;
    if relative.as_os_str().is_empty()
        || relative
            .components()
            .any(|component| !matches!(component, std::path::Component::Normal(_)))
    {
        return Err(outside_assets(file_path));
    }
    if is_markdown(&path) {
        return Err(format!(
            "Refusing to delete a note file as an asset: {}",
            file_path
        ));
    }

    // `assets` itself must be a real directory. A symlink there would make a
    // lexical prefix check delete files in the link target.
    let canonical_vault = fs::canonicalize(&vault).map_err(|_| outside_assets(file_path))?;
    let assets_dir = canonical_vault.join("assets");
    let assets_meta = fs::symlink_metadata(&assets_dir).map_err(|_| outside_assets(file_path))?;
    if !assets_meta.file_type().is_dir() {
        return Err(outside_assets(file_path));
    }

    let canonical_file = fs::canonicalize(&path).map_err(|err| err.to_string())?;
    if !canonical_file.starts_with(&assets_dir) || canonical_file == assets_dir {
        return Err(outside_assets(file_path));
    }
    if is_markdown(&canonical_file) {
        return Err(format!(
            "Refusing to delete a note file as an asset: {}",
            file_path
        ));
    }
    Ok(path)
}

fn delete_asset_impl(vault_path: &str, file_path: &str) -> Result<(), String> {
    let path = vault_asset_file(vault_path, file_path)?;
    fs::remove_file(&path).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_asset(vault_path: String, file_path: String) -> Result<(), String> {
    delete_asset_impl(&vault_path, &file_path)
}

#[tauri::command]
pub async fn delete_note(file_path: String) -> Result<(), String> {
    let path = validate_path(&file_path)?;
    fs::remove_file(&path).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn rename_note(old_path: String, new_path: String) -> Result<(), String> {
    let old = validate_path(&old_path)?;
    let new = validate_path(&new_path)?;
    fs::rename(&old, &new).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn create_folder(path: String) -> Result<(), String> {
    let p = validate_path(&path)?;
    fs::create_dir_all(&p).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_folder(path: String) -> Result<(), String> {
    let p = validate_path(&path)?;
    fs::remove_dir_all(&p).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn rename_folder(old_path: String, new_path: String) -> Result<(), String> {
    let old = validate_path(&old_path)?;
    let new_p = validate_path(&new_path)?;
    fs::rename(&old, &new_p).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("helm-vault-test-{}", name));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn atomic_write_creates_file_with_content() {
        let dir = temp_dir("atomic-create");
        let path = dir.join("note.md");
        atomic_write(&path, b"hello").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "hello");
    }

    #[test]
    fn atomic_write_overwrites_existing_file() {
        let dir = temp_dir("atomic-overwrite");
        let path = dir.join("note.md");
        fs::write(&path, "old").unwrap();
        atomic_write(&path, b"new").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "new");
    }

    #[test]
    fn atomic_write_leaves_no_temp_files() {
        let dir = temp_dir("atomic-clean");
        let path = dir.join("note.md");
        atomic_write(&path, b"content").unwrap();
        let entries: Vec<_> = fs::read_dir(&dir).unwrap().collect();
        assert_eq!(entries.len(), 1, "only the target file should remain");
    }

    #[test]
    fn list_notes_impl_rejects_relative_path() {
        assert!(list_notes_impl("relative/path").is_err());
    }

    #[test]
    fn list_notes_impl_rejects_parent_traversal() {
        assert!(list_notes_impl("/tmp/../etc").is_err());
    }

    #[test]
    fn write_asset_impl_rejects_relative_vault_path() {
        assert!(write_asset_impl("relative/vault", "img.png", &[1, 2, 3]).is_err());
    }

    #[test]
    fn write_asset_impl_strips_path_components_from_filename() {
        let dir = temp_dir("asset-sanitize");
        let dest = write_asset_impl(dir.to_str().unwrap(), "../../evil.png", &[1]).unwrap();
        let dest_path = PathBuf::from(&dest);
        // Must land inside <vault>/assets, regardless of traversal attempts
        assert!(dest_path.starts_with(dir.join("assets")));
        assert!(dest_path.exists());
    }

    #[test]
    fn list_notes_impl_skips_hidden_directories() {
        let dir = temp_dir("skip-hidden");
        fs::write(dir.join("real.md"), "real note").unwrap();
        let hidden = dir.join(".helm-history").join("01ABC");
        fs::create_dir_all(&hidden).unwrap();
        fs::write(hidden.join("123.md"), "old snapshot").unwrap();

        let notes = list_notes_impl(dir.to_str().unwrap()).unwrap();
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].file_name, "real.md");
    }

    #[test]
    fn snapshot_note_copies_current_content_into_history() {
        let dir = temp_dir("snap-basic");
        let note = dir.join("note.md");
        fs::write(&note, "version one").unwrap();

        snapshot_note_impl(
            dir.to_str().unwrap(),
            "01ABC",
            note.to_str().unwrap(),
            0,
            50,
        )
        .unwrap();

        let entries = list_note_history_impl(dir.to_str().unwrap(), "01ABC").unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(fs::read_to_string(&entries[0].path).unwrap(), "version one");
    }

    #[test]
    fn snapshot_note_content_writes_the_given_content_without_a_file() {
        // An external tool already replaced (or deleted) the file; Helm hands
        // over the content it last knew.
        let dir = temp_dir("snap-content-basic");
        snapshot_note_content_impl(dir.to_str().unwrap(), "01ABC", "last known", 0, 50).unwrap();

        let entries = list_note_history_impl(dir.to_str().unwrap(), "01ABC").unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(fs::read_to_string(&entries[0].path).unwrap(), "last known");
    }

    #[test]
    fn snapshot_note_content_shares_the_coalescing_window_with_snapshot_note() {
        let dir = temp_dir("snap-content-coalesce");
        let note = dir.join("note.md");
        fs::write(&note, "v1").unwrap();
        snapshot_note_impl(
            dir.to_str().unwrap(),
            "01ABC",
            note.to_str().unwrap(),
            HISTORY_MIN_AGE_SECS,
            50,
        )
        .unwrap();
        snapshot_note_content_impl(
            dir.to_str().unwrap(),
            "01ABC",
            "v2",
            HISTORY_MIN_AGE_SECS,
            50,
        )
        .unwrap();

        let entries = list_note_history_impl(dir.to_str().unwrap(), "01ABC").unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(fs::read_to_string(&entries[0].path).unwrap(), "v1");
    }

    #[test]
    fn snapshot_note_content_min_age_zero_forces_and_stays_newest() {
        let dir = temp_dir("snap-content-force");
        snapshot_note_content_impl(dir.to_str().unwrap(), "01ABC", "v1", 0, 50).unwrap();
        snapshot_note_content_impl(dir.to_str().unwrap(), "01ABC", "v2", 0, 50).unwrap();

        let entries = list_note_history_impl(dir.to_str().unwrap(), "01ABC").unwrap();
        assert_eq!(entries.len(), 2);
        assert!(entries[0].ts_ms > entries[1].ts_ms);
        assert_eq!(fs::read_to_string(&entries[0].path).unwrap(), "v2");
    }

    #[test]
    fn snapshot_note_content_prunes_to_max_keep() {
        let dir = temp_dir("snap-content-prune");
        for i in 0..5 {
            snapshot_note_content_impl(dir.to_str().unwrap(), "01ABC", &format!("v{}", i), 0, 3)
                .unwrap();
        }
        let entries = list_note_history_impl(dir.to_str().unwrap(), "01ABC").unwrap();
        assert_eq!(entries.len(), 3);
        assert_eq!(fs::read_to_string(&entries[0].path).unwrap(), "v4");
    }

    #[test]
    fn helm_save_then_agent_edits_keep_the_helm_version_and_coalesce_agents() {
        // Helm save: pre-write snapshot of v0. Agent edit 10s later: Helm
        // forces the text it saved (min age 0). A second agent edit uses the
        // default window and is coalesced away.
        let dir = temp_dir("snap-content-scenario");
        let note = dir.join("note.md");
        fs::write(&note, "v0").unwrap();
        let vault = dir.to_str().unwrap();
        snapshot_note_impl(
            vault,
            "01ABC",
            note.to_str().unwrap(),
            HISTORY_MIN_AGE_SECS,
            50,
        )
        .unwrap();
        snapshot_note_content_impl(vault, "01ABC", "v1 helm", 0, 50).unwrap();
        snapshot_note_content_impl(vault, "01ABC", "agent one", HISTORY_MIN_AGE_SECS, 50).unwrap();

        let entries = list_note_history_impl(vault, "01ABC").unwrap();
        assert_eq!(entries.len(), 2);
        assert_eq!(fs::read_to_string(&entries[0].path).unwrap(), "v1 helm");
        assert_eq!(fs::read_to_string(&entries[1].path).unwrap(), "v0");
    }

    #[test]
    fn snapshot_note_content_rejects_invalid_ids() {
        let dir = temp_dir("snap-content-id");
        assert!(snapshot_note_content_impl(dir.to_str().unwrap(), "../x", "c", 0, 50).is_err());
        assert!(snapshot_note_content_impl(dir.to_str().unwrap(), "", "c", 0, 50).is_err());
    }

    #[test]
    fn snapshot_note_is_a_noop_when_the_file_does_not_exist() {
        let dir = temp_dir("snap-missing");
        let note = dir.join("nope.md");
        snapshot_note_impl(
            dir.to_str().unwrap(),
            "01ABC",
            note.to_str().unwrap(),
            0,
            50,
        )
        .unwrap();
        let entries = list_note_history_impl(dir.to_str().unwrap(), "01ABC").unwrap();
        assert_eq!(entries.len(), 0);
    }

    #[test]
    fn snapshot_note_coalesces_snapshots_younger_than_min_age() {
        let dir = temp_dir("snap-coalesce");
        let note = dir.join("note.md");
        fs::write(&note, "v1").unwrap();
        snapshot_note_impl(
            dir.to_str().unwrap(),
            "01ABC",
            note.to_str().unwrap(),
            300,
            50,
        )
        .unwrap();
        fs::write(&note, "v2").unwrap();
        // Second snapshot within the 300s window is skipped
        snapshot_note_impl(
            dir.to_str().unwrap(),
            "01ABC",
            note.to_str().unwrap(),
            300,
            50,
        )
        .unwrap();

        let entries = list_note_history_impl(dir.to_str().unwrap(), "01ABC").unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(fs::read_to_string(&entries[0].path).unwrap(), "v1");
    }

    #[test]
    fn snapshot_note_min_age_zero_snapshots_inside_the_coalesce_window() {
        let dir = temp_dir("snap-force");
        let note = dir.join("note.md");
        fs::write(&note, "v1").unwrap();
        snapshot_note_impl(
            dir.to_str().unwrap(),
            "01ABC",
            note.to_str().unwrap(),
            HISTORY_MIN_AGE_SECS,
            50,
        )
        .unwrap();
        fs::write(&note, "current text").unwrap();
        // A restore passes 0 so the text about to be replaced is kept even
        // when the newest snapshot is younger than 5 minutes.
        snapshot_note_impl(
            dir.to_str().unwrap(),
            "01ABC",
            note.to_str().unwrap(),
            0,
            50,
        )
        .unwrap();

        let entries = list_note_history_impl(dir.to_str().unwrap(), "01ABC").unwrap();
        assert_eq!(entries.len(), 2);
        assert_eq!(
            fs::read_to_string(&entries[0].path).unwrap(),
            "current text"
        );
        assert_eq!(fs::read_to_string(&entries[1].path).unwrap(), "v1");
    }

    #[test]
    fn snapshot_note_prunes_to_max_keep_oldest_first() {
        let dir = temp_dir("snap-prune");
        let note = dir.join("note.md");
        for i in 0..5 {
            fs::write(&note, format!("v{}", i)).unwrap();
            snapshot_note_impl(dir.to_str().unwrap(), "01ABC", note.to_str().unwrap(), 0, 3)
                .unwrap();
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        let entries = list_note_history_impl(dir.to_str().unwrap(), "01ABC").unwrap();
        assert_eq!(entries.len(), 3);
        // Newest first; the newest snapshot holds the most recent pre-save content
        assert_eq!(fs::read_to_string(&entries[0].path).unwrap(), "v4");
    }

    #[test]
    fn list_note_history_returns_newest_first() {
        let dir = temp_dir("snap-order");
        let note = dir.join("note.md");
        fs::write(&note, "a").unwrap();
        snapshot_note_impl(
            dir.to_str().unwrap(),
            "01ABC",
            note.to_str().unwrap(),
            0,
            50,
        )
        .unwrap();
        std::thread::sleep(std::time::Duration::from_millis(5));
        fs::write(&note, "b").unwrap();
        snapshot_note_impl(
            dir.to_str().unwrap(),
            "01ABC",
            note.to_str().unwrap(),
            0,
            50,
        )
        .unwrap();

        let entries = list_note_history_impl(dir.to_str().unwrap(), "01ABC").unwrap();
        assert_eq!(entries.len(), 2);
        assert!(entries[0].ts_ms > entries[1].ts_ms);
        assert_eq!(fs::read_to_string(&entries[0].path).unwrap(), "b");
    }

    #[test]
    fn hidden_paths_are_detected() {
        assert!(is_hidden_path(std::path::Path::new(
            "/v/.helm-history/01A/1.md"
        )));
        assert!(is_hidden_path(std::path::Path::new("/v/.git/x.md")));
        assert!(!is_hidden_path(std::path::Path::new("/v/notes/real.md")));
    }

    #[test]
    fn user_vault_changes_ignore_git_and_history() {
        let vault = std::path::Path::new("/vault");
        assert!(is_user_vault_change(
            vault,
            std::path::Path::new("/vault/note.md")
        ));
        assert!(is_user_vault_change(
            vault,
            std::path::Path::new("/vault/assets/pic.png")
        ));
        assert!(!is_user_vault_change(
            vault,
            std::path::Path::new("/vault/.git/index")
        ));
        assert!(!is_user_vault_change(
            vault,
            std::path::Path::new("/vault/.helm-history/01/1.md")
        ));
        assert!(!is_user_vault_change(
            vault,
            std::path::Path::new("/vault/.helm-sync-backups/1/note.md"),
        ));
        assert!(!is_user_vault_change(
            vault,
            std::path::Path::new("/other/note.md")
        ));
    }

    #[test]
    fn delete_asset_impl_refuses_markdown_files() {
        let dir = temp_dir("asset-refuse-md");
        let assets = dir.join("assets");
        fs::create_dir(&assets).unwrap();
        let md = assets.join("note.md");
        fs::write(&md, "content").unwrap();
        assert!(delete_asset_impl(dir.to_str().unwrap(), md.to_str().unwrap()).is_err());
        assert!(md.exists(), "markdown file must not be deleted");
    }

    #[test]
    fn vault_config_without_sync_stays_disconnected() {
        let raw = r#"{"id":"v1","name":"Vault","path":"/tmp/vault"}"#;
        let cfg: VaultConfig = serde_json::from_str(raw).unwrap();
        assert!(!cfg.sync.enabled);
        assert!(cfg.sync.pull_on_startup);
        assert!(cfg.sync.auto_push);
        assert_eq!(cfg.id, "v1");
    }

    #[test]
    fn vault_config_preserves_explicit_sync_prefs() {
        let raw = r#"{"id":"v1","name":"Vault","path":"/tmp/vault","sync":{"enabled":true,"pullOnStartup":false,"autoPush":false}}"#;
        let cfg: VaultConfig = serde_json::from_str(raw).unwrap();
        assert!(cfg.sync.enabled);
        assert!(!cfg.sync.pull_on_startup);
        assert!(!cfg.sync.auto_push);
    }

    #[test]
    fn list_project_files_impl_finds_project_metadata_and_skips_hidden_dirs() {
        let dir = temp_dir("project-files");
        fs::write(
            dir.join("helm-project.json"),
            r#"{"id":"p1","name":"Vault Root","mainPageId":"m1"}"#,
        )
        .unwrap();
        let nested = dir.join("kitchen");
        fs::create_dir(&nested).unwrap();
        fs::write(nested.join("helm-project.json"), "{\"id\":\"p2\"}").unwrap();
        let hidden = dir.join(".git");
        fs::create_dir(&hidden).unwrap();
        fs::write(hidden.join("helm-project.json"), "{\"id\":\"hidden\"}").unwrap();

        let found = list_project_files_impl(dir.to_str().unwrap()).unwrap();
        let paths: Vec<String> = found.iter().map(|file| file.path.clone()).collect();
        assert!(paths
            .iter()
            .any(|path| path.ends_with("kitchen/helm-project.json")));
        assert!(paths
            .iter()
            .any(|path| path.ends_with(&format!("{}/helm-project.json", dir.to_string_lossy()))));
        assert!(found.iter().all(|file| !file.path.contains("/.git/")));
    }

    #[test]
    fn delete_asset_impl_deletes_file_inside_vault_assets() {
        let dir = temp_dir("asset-delete");
        let assets = dir.join("assets");
        fs::create_dir(&assets).unwrap();
        let img = assets.join("img.png");
        fs::write(&img, [1, 2, 3]).unwrap();
        delete_asset_impl(dir.to_str().unwrap(), img.to_str().unwrap()).unwrap();
        assert!(!img.exists());
    }

    #[test]
    fn delete_asset_impl_refuses_files_outside_vault_assets() {
        let dir = temp_dir("asset-outside");
        let vault = dir.to_str().unwrap();
        let assets = dir.join("assets");
        fs::create_dir(&assets).unwrap();

        let outside = dir.join("secret.png");
        fs::write(&outside, [1]).unwrap();
        assert!(delete_asset_impl(vault, outside.to_str().unwrap()).is_err());
        assert!(outside.exists());

        let sibling = dir.join("assets-evil");
        fs::create_dir(&sibling).unwrap();
        let sibling_file = sibling.join("pic.png");
        fs::write(&sibling_file, [1]).unwrap();
        assert!(delete_asset_impl(vault, sibling_file.to_str().unwrap()).is_err());
        assert!(sibling_file.exists());

        assert!(delete_asset_impl(vault, assets.to_str().unwrap()).is_err());
        assert!(assets.exists());

        let traversal = assets.join("..").join("secret.png");
        assert!(delete_asset_impl(vault, traversal.to_str().unwrap()).is_err());
        assert!(outside.exists());
    }

    #[test]
    #[cfg(unix)]
    fn delete_asset_impl_refuses_symlink_escape() {
        let dir = temp_dir("asset-symlink");
        let vault = dir.to_str().unwrap();
        let outside = dir.join("outside");
        fs::create_dir(&outside).unwrap();
        let secret = outside.join("secret.png");
        fs::write(&secret, [9]).unwrap();

        let assets = dir.join("assets");
        fs::create_dir(&assets).unwrap();
        let link = assets.join("secret.png");
        std::os::unix::fs::symlink(&secret, &link).unwrap();
        assert!(delete_asset_impl(vault, link.to_str().unwrap()).is_err());
        assert!(secret.exists(), "symlink target must stay");
        assert!(link.symlink_metadata().unwrap().file_type().is_symlink());

        // Replace the real assets directory with a symlink to somewhere else.
        let linked_root = temp_dir("asset-symlink-root");
        let relocated = linked_root.join("secret.png");
        fs::write(&relocated, [9]).unwrap();
        fs::remove_dir_all(&assets).unwrap();
        std::os::unix::fs::symlink(&linked_root, &assets).unwrap();
        let via_assets = assets.join("secret.png");
        assert!(delete_asset_impl(vault, via_assets.to_str().unwrap()).is_err());
        assert!(
            relocated.exists(),
            "symlinked assets directory must not be followed"
        );
    }

    #[test]
    fn ensure_watcher_twice_for_same_path_keeps_one_watcher() {
        let dir = temp_dir("watch-twice");
        let path = dir.to_str().unwrap().to_string();
        let watchers = VaultWatchers::default();
        let mut created = 0;
        let mut ensure = || {
            watchers.ensure(&path, || {
                created += 1;
                start_watcher(&path, |_| {})
            })
        };

        assert!(ensure().unwrap());
        assert!(!ensure().unwrap());
        // Same vault via a non-canonical spelling must also reuse it.
        let alias = format!("{}/.", path);
        assert!(!watchers
            .ensure(&alias, || start_watcher(&alias, |_| {}))
            .unwrap());

        assert_eq!(created, 1);
        assert_eq!(watchers.len(), 1);
    }

    #[test]
    #[cfg(unix)]
    fn remove_keeps_watcher_while_another_vault_resolves_to_same_dir() {
        let dir = temp_dir("watch-shared");
        let path = dir.to_str().unwrap().to_string();
        let link = std::env::temp_dir().join("helm-vault-test-watch-shared-link");
        let _ = fs::remove_file(&link);
        std::os::unix::fs::symlink(&dir, &link).unwrap();
        let link_path = link.to_str().unwrap().to_string();
        let spelled = format!("{}/.", path);

        let watchers = VaultWatchers::default();
        assert!(watchers
            .ensure(&path, || start_watcher(&path, |_| {}))
            .unwrap());
        assert!(!watchers
            .ensure(&link_path, || start_watcher(&link_path, |_| {}))
            .unwrap());

        // Removing one spelling while the symlink or another spelling remains keeps it.
        assert!(!watchers
            .remove_unless_shared(&path, [link_path.as_str()])
            .unwrap());
        assert!(!watchers
            .remove_unless_shared(&link_path, [spelled.as_str()])
            .unwrap());
        assert_eq!(watchers.len(), 1);

        // Unrelated or invalid remaining paths do not pin it.
        assert!(watchers
            .remove_unless_shared(&link_path, ["/definitely/not/this/vault", "relative"])
            .unwrap());
        assert_eq!(watchers.len(), 0);
        let _ = fs::remove_file(&link);
    }

    #[test]
    fn remove_watcher_allows_a_fresh_one() {
        let dir = temp_dir("watch-remove");
        let path = dir.to_str().unwrap().to_string();
        let watchers = VaultWatchers::default();
        assert!(watchers
            .ensure(&path, || start_watcher(&path, |_| {}))
            .unwrap());
        assert!(watchers.remove_unless_shared(&path, []).unwrap());
        assert_eq!(watchers.len(), 0);
        assert!(!watchers.remove_unless_shared(&path, []).unwrap());
        assert!(watchers
            .ensure(&path, || start_watcher(&path, |_| {}))
            .unwrap());
        assert_eq!(watchers.len(), 1);
    }
}

/// One live watcher per canonical vault path. Owned by Rust so a webview
/// reload (which wipes all JS state) cannot start a second watcher.
#[derive(Default)]
pub struct VaultWatchers {
    inner: Mutex<HashMap<PathBuf, RecommendedWatcher>>,
}

impl VaultWatchers {
    /// Starts a watcher for `vault_path` unless one already exists.
    /// Returns `true` when a new watcher was created.
    fn ensure<F>(&self, vault_path: &str, make: F) -> Result<bool, String>
    where
        F: FnOnce() -> Result<RecommendedWatcher, String>,
    {
        let key = canonical_key(vault_path)?;
        let mut map = self.inner.lock().map_err(|e| e.to_string())?;
        if map.contains_key(&key) {
            return Ok(false);
        }
        map.insert(key, make()?);
        Ok(true)
    }

    /// Drops the watcher for `vault_path` unless a still-configured vault
    /// resolves to the same canonical directory. Returns `true` when removed.
    fn remove_unless_shared<'a, I>(
        &self,
        vault_path: &str,
        still_configured: I,
    ) -> Result<bool, String>
    where
        I: IntoIterator<Item = &'a str>,
    {
        let key = canonical_key(vault_path)?;
        let shared = still_configured
            .into_iter()
            .filter_map(|p| canonical_key(p).ok())
            .any(|other| other == key);
        if shared {
            return Ok(false);
        }
        let mut map = self.inner.lock().map_err(|e| e.to_string())?;
        Ok(map.remove(&key).is_some())
    }

    #[cfg(test)]
    fn len(&self) -> usize {
        self.inner.lock().unwrap().len()
    }
}

fn canonical_key(vault_path: &str) -> Result<PathBuf, String> {
    let path = validate_path(vault_path)?;
    Ok(fs::canonicalize(&path).unwrap_or(path))
}

fn start_watcher<F>(vault_path: &str, on_event: F) -> Result<RecommendedWatcher, String>
where
    F: Fn(Event) + Send + 'static,
{
    let mut watcher = recommended_watcher(move |result: Result<Event, notify::Error>| {
        if let Ok(event) = result {
            on_event(event);
        }
    })
    .map_err(|e| format!("Failed to create watcher: {}", e))?;
    watcher
        .watch(std::path::Path::new(vault_path), RecursiveMode::Recursive)
        .map_err(|e| format!("Failed to watch vault: {}", e))?;
    Ok(watcher)
}

fn emit_vault_event(app: &AppHandle, vault_path: &str, event: &Event) {
    let md_paths: Vec<String> = event
        .paths
        .iter()
        .filter(|p| p.extension().and_then(|e| e.to_str()) == Some("md"))
        // Ignore .md files under hidden dirs (history snapshots, .git, …)
        .filter(|p| {
            !p.strip_prefix(vault_path)
                .map(is_hidden_path)
                .unwrap_or(false)
        })
        .map(|p| p.to_string_lossy().to_string())
        .collect();
    if !md_paths.is_empty() {
        // Treat Remove and Rename-from as deletions. On macOS, a
        // file rename emits Modify(Name(From)) for the old path and
        // Modify(Name(To)) for the new path — neither is EventKind::Remove.
        let is_deletion = matches!(event.kind, notify::EventKind::Remove(_))
            || matches!(
                event.kind,
                notify::EventKind::Modify(notify::event::ModifyKind::Name(
                    notify::event::RenameMode::From
                ))
            );
        if is_deletion {
            let _ = app.emit("vault-note-deleted", &md_paths);
        } else {
            let _ = app.emit("vault-changed", &md_paths);
        }
    }

    // Emit for directory create/remove so the frontend refreshes its folder list
    let has_dir_event = event.paths.iter().any(|p| p.is_dir())
        || matches!(
            event.kind,
            notify::EventKind::Create(notify::event::CreateKind::Folder)
                | notify::EventKind::Remove(notify::event::RemoveKind::Folder)
        );
    if has_dir_event {
        let _ = app.emit("vault-dirs-changed", vault_path);
    }

    // Notes, assets, and external/MCP edits. Hidden paths (.git,
    // .helm-history) are ignored so a checkpoint cannot loop on
    // its own metadata.
    let vault = std::path::Path::new(vault_path);
    let mutated = event.paths.iter().any(|p| is_user_vault_change(vault, p));
    if mutated {
        let _ = app.emit("vault-mutated", vault_path);
    }
}

/// Idempotent: a second call for the same vault reuses the running watcher.
#[tauri::command]
pub async fn watch_vault(
    app: AppHandle,
    watchers: State<'_, VaultWatchers>,
    vault_path: String,
) -> Result<(), String> {
    watchers.ensure(&vault_path, || {
        let path = vault_path.clone();
        start_watcher(&vault_path, move |event| {
            emit_vault_event(&app, &path, &event)
        })
    })?;
    Ok(())
}

/// Call after the vault has been dropped from the saved config: any vault still
/// configured for the same directory (another spelling, a symlink) keeps the watcher.
#[tauri::command]
pub async fn unwatch_vault(
    app: AppHandle,
    watchers: State<'_, VaultWatchers>,
    vault_path: String,
) -> Result<(), String> {
    let remaining = get_vaults(app).await?;
    watchers.remove_unless_shared(&vault_path, remaining.iter().map(|v| v.path.as_str()))?;
    Ok(())
}
