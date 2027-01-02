use crate::pet_validate::{fingerprint, generate_id, validate_pet_text, validate_pet_value, PET_FILE_MAX_BYTES};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use zip::write::SimpleFileOptions;

pub const MAX_USER_PETS: usize = 200;
pub const MAX_HISTORY_VERSIONS: usize = 5;
pub const LIBRARY_VERSION: u32 = 1;

static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default)]
    pub start_with_computer: bool,
    #[serde(default)]
    pub autostart_asked: bool,
    #[serde(default)]
    pub sound: bool,
    #[serde(default = "default_hotkey")]
    pub hotkey: String,
    #[serde(default = "default_true")]
    pub hide_in_fullscreen: bool,
    #[serde(default)]
    pub hide_while_typing: bool,
    #[serde(default)]
    pub show_in_screenshots: bool,
    #[serde(default = "default_lang")]
    pub language: String,
    #[serde(default = "default_active_pet")]
    pub active_pet_id: String,
    #[serde(default = "default_active_pet")]
    pub last_allowed_pet_id: String,
    #[serde(default)]
    pub first_run_done: bool,
    /// "Rest while I work": it lies in the corner and leaves the pointer alone.
    #[serde(default)]
    pub resting: bool,
    #[serde(default = "default_toy")]
    pub toy: String,
    /// It reacts to loudness, playing sound, a busy processor and the battery.
    #[serde(default = "default_true")]
    pub reacts: bool,
    /// Quiet time ends at this moment, in milliseconds since 1970. 0: none.
    #[serde(default)]
    pub focus_until: u64,
    /// Minutes of use after which it brings its laptop and asks for a break. 0: never.
    #[serde(default)]
    pub break_every: u32,
    /// Minutes until it asks again when nobody answered.
    #[serde(default = "default_later")]
    pub break_later: u32,
    /// What it calls you when it asks for a break. Empty: it does not.
    #[serde(default)]
    pub call_me: String,
    /// The same name as rows of strokes, drawn by the settings page: the stage has no letters.
    #[serde(default)]
    pub call_ink: String,
    /// How the ready animals are drawn. Empty: ink, from the side. "above": a soft model from above.
    #[serde(default)]
    pub style: String,
}

fn default_hotkey() -> String {
    "Ctrl+Alt+H".to_string()
}
fn default_later() -> u32 {
    10
}
fn default_toy() -> String {
    "none".to_string()
}
fn default_true() -> bool {
    true
}
fn default_lang() -> String {
    "en".to_string()
}
fn default_active_pet() -> String {
    "ready:cat".to_string()
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            start_with_computer: false,
            autostart_asked: false,
            sound: false,
            hotkey: default_hotkey(),
            hide_in_fullscreen: true,
            hide_while_typing: false,
            show_in_screenshots: false,
            language: default_lang(),
            active_pet_id: default_active_pet(),
            last_allowed_pet_id: default_active_pet(),
            first_run_done: false,
            resting: false,
            toy: default_toy(),
            reacts: true,
            focus_until: 0,
            break_every: 0,
            break_later: default_later(),
            call_me: String::new(),
            call_ink: String::new(),
            style: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PetSummary {
    pub id: String,
    pub name: String,
    pub animal: String,
    pub fingerprint: String,
    pub signed: bool,
    pub changed_after_sign: bool,
    pub file: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryIndex {
    pub version: u32,
    pub pet_ids: Vec<String>,
    #[serde(default)]
    pub updated_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub status: String, // "imported" | "same" | "conflict" | "replaced" | "kept_both" | "error"
    pub ok: bool,
    pub error: String,
    pub id: String,
    pub existing_name: String,
    #[serde(default)]
    pub file: Option<Value>,
}

/// Atomic write: write temp file in same directory, flush + sync_all, then replace destination.
pub fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create_dir_all failed: {e}"))?;
    }
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let fname = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let tmp_name = format!(".{fname}.{}.{}.tmp", std::process::id(), seq);
    let tmp_path = path.with_file_name(tmp_name);

    {
        let mut f = File::create(&tmp_path).map_err(|e| format!("create tmp failed: {e}"))?;
        f.write_all(bytes).map_err(|e| format!("write tmp failed: {e}"))?;
        f.flush().map_err(|e| format!("flush tmp failed: {e}"))?;
        f.sync_all().map_err(|e| format!("sync tmp failed: {e}"))?;
    }

    replace_file(&tmp_path, path)
}

#[cfg(windows)]
fn replace_file(from: &Path, to: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{
        MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
    };

    let src: Vec<u16> = from.as_os_str().encode_wide().chain(Some(0)).collect();
    let dst: Vec<u16> = to.as_os_str().encode_wide().chain(Some(0)).collect();
    let ok = unsafe {
        MoveFileExW(
            src.as_ptr(),
            dst.as_ptr(),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
    };
    if ok == 0 {
        let err = std::io::Error::last_os_error();
        let _ = fs::remove_file(from);
        return Err(format!("MoveFileExW failed: {err}"));
    }
    Ok(())
}

#[cfg(not(windows))]
fn replace_file(from: &Path, to: &Path) -> Result<(), String> {
    fs::rename(from, to).map_err(|e| {
        let _ = fs::remove_file(from);
        format!("rename failed: {e}")
    })
}

pub fn pets_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("pets")
}

pub fn history_dir(data_dir: &Path, id: &str) -> PathBuf {
    data_dir.join("history").join(id)
}

pub fn pet_path(data_dir: &Path, id: &str) -> PathBuf {
    pets_dir(data_dir).join(format!("{id}.smudgel"))
}

pub fn library_path(data_dir: &Path) -> PathBuf {
    data_dir.join("library.json")
}

pub fn settings_path(data_dir: &Path) -> PathBuf {
    data_dir.join("settings.json")
}

pub fn receipt_path(data_dir: &Path) -> PathBuf {
    data_dir.join("receipt.json")
}

fn safe_pet_id(id: &str) -> bool {
    id.len() == 22
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn backup_whole_folder(data_dir: &Path, label: &str) -> Result<PathBuf, String> {
    let ts = now_millis();
    let backup_root = data_dir.join("backups").join(format!("{label}-{ts}"));
    fs::create_dir_all(&backup_root).map_err(|e| format!("backup mkdir failed: {e}"))?;
    copy_dir_skip_backups(data_dir, &backup_root)?;
    Ok(backup_root)
}

fn copy_dir_skip_backups(src: &Path, dst: &Path) -> Result<(), String> {
    if !src.exists() {
        return Ok(());
    }
    for entry in fs::read_dir(src).map_err(|e| format!("read_dir failed: {e}"))? {
        let entry = entry.map_err(|e| format!("dir entry failed: {e}"))?;
        let name = entry.file_name();
        if name == "backups" {
            continue;
        }
        let s = entry.path();
        let d = dst.join(&name);
        let ft = entry.file_type().map_err(|e| format!("file_type failed: {e}"))?;
        if ft.is_dir() {
            fs::create_dir_all(&d).map_err(|e| format!("mkdir failed: {e}"))?;
            copy_dir_skip_backups(&s, &d)?;
        } else if ft.is_file() {
            fs::copy(&s, &d).map_err(|e| format!("copy failed: {e}"))?;
        }
    }
    Ok(())
}

/// Ensures directories exist and migrates legacy v0 layouts safely after backing up.
pub fn init_storage(data_dir: &Path) -> Result<(), String> {
    fs::create_dir_all(pets_dir(data_dir)).map_err(|e| format!("mkdir pets failed: {e}"))?;
    fs::create_dir_all(data_dir.join("history")).map_err(|e| format!("mkdir history failed: {e}"))?;

    // Check for legacy v0 library (library.json with version == 0 or pets.json array)
    let lib_p = library_path(data_dir);
    let legacy_pets_p = data_dir.join("pets.json");
    let mut needs_migrate = false;

    if lib_p.exists() {
        if let Ok(raw) = fs::read_to_string(&lib_p) {
            if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                let ver = val.get("version").and_then(|v| v.as_u64()).unwrap_or(0);
                if ver < LIBRARY_VERSION as u64 {
                    needs_migrate = true;
                }
            }
        }
    }
    if legacy_pets_p.exists() {
        needs_migrate = true;
    }

    if needs_migrate {
        let _ = backup_whole_folder(data_dir, "v0")?;
        migrate_legacy(data_dir)?;
    }

    // Rebuild index cleanly if library.json is missing or corrupt.
    let _ = load_library_index(data_dir);
    Ok(())
}

fn migrate_legacy(data_dir: &Path) -> Result<(), String> {
    // 1. Legacy pets.json containing array of pet objects (v0 or v1)
    let legacy_pets_p = data_dir.join("pets.json");
    if legacy_pets_p.exists() {
        if let Ok(raw) = fs::read_to_string(&legacy_pets_p) {
            if let Ok(Value::Array(items)) = serde_json::from_str::<Value>(&raw) {
                for item in items {
                    if let Ok(valid) = validate_pet_value(item) {
                        if let Some(id) = valid.get("id").and_then(|v| v.as_str()) {
                            let target = pet_path(data_dir, id);
                            if !target.exists() {
                                let json = serde_json::to_string(&valid)
                                    .map_err(|e| e.to_string())?;
                                atomic_write(&target, json.as_bytes())?;
                            }
                        }
                    }
                }
            }
        }
        let _ = fs::remove_file(&legacy_pets_p);
    }

    // 2. Legacy library.json with version 0 possibly embedding `pets` array
    let lib_p = library_path(data_dir);
    if lib_p.exists() {
        if let Ok(raw) = fs::read_to_string(&lib_p) {
            if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                if let Some(arr) = val.get("pets").and_then(|v| v.as_array()) {
                    for item in arr {
                        if let Ok(valid) = validate_pet_value(item.clone()) {
                            if let Some(id) = valid.get("id").and_then(|v| v.as_str()) {
                                let target = pet_path(data_dir, id);
                                if !target.exists() {
                                    let json = serde_json::to_string(&valid)
                                        .map_err(|e| e.to_string())?;
                                    atomic_write(&target, json.as_bytes())?;
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // 3. Upgrade any v0 .smudgel files inside pets/
    let pd = pets_dir(data_dir);
    if let Ok(entries) = fs::read_dir(&pd) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.extension().and_then(|s| s.to_str()) != Some("smudgel") {
                continue;
            }
            if let Ok(raw) = fs::read_to_string(&p) {
                if let Ok(valid) = validate_pet_text(&raw) {
                    let json = serde_json::to_string(&valid).map_err(|e| e.to_string())?;
                    if json != raw {
                        let _ = atomic_write(&p, json.as_bytes());
                    }
                }
            }
        }
    }

    let ids = scan_valid_pet_ids(data_dir);
    let idx = LibraryIndex {
        version: LIBRARY_VERSION,
        pet_ids: ids,
        updated_at: now_millis(),
    };
    save_library_index(data_dir, &idx)?;
    Ok(())
}

fn scan_valid_pet_ids(data_dir: &Path) -> Vec<String> {
    let mut ids = Vec::new();
    let pd = pets_dir(data_dir);
    if let Ok(entries) = fs::read_dir(pd) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.extension().and_then(|s| s.to_str()) != Some("smudgel") {
                continue;
            }
            let stem = match p.file_stem().and_then(|s| s.to_str()) {
                Some(s) if safe_pet_id(s) => s.to_string(),
                _ => continue,
            };
            if load_pet_file_with_fallback(data_dir, &stem).is_some() {
                ids.push(stem);
            }
        }
    }
    ids.sort();
    ids.dedup();
    ids
}

pub fn load_library_index(data_dir: &Path) -> LibraryIndex {
    let p = library_path(data_dir);
    if let Ok(raw) = fs::read_to_string(&p) {
        if let Ok(idx) = serde_json::from_str::<LibraryIndex>(&raw) {
            if idx.version == LIBRARY_VERSION {
                return idx;
            }
        }
    }
    let ids = scan_valid_pet_ids(data_dir);
    let idx = LibraryIndex {
        version: LIBRARY_VERSION,
        pet_ids: ids,
        updated_at: now_millis(),
    };
    let _ = save_library_index(data_dir, &idx);
    idx
}

pub fn save_library_index(data_dir: &Path, idx: &LibraryIndex) -> Result<(), String> {
    let json = serde_json::to_string_pretty(idx).map_err(|e| e.to_string())?;
    atomic_write(&library_path(data_dir), json.as_bytes())
}

fn push_history(data_dir: &Path, id: &str, old_bytes: &[u8]) {
    let hd = history_dir(data_dir, id);
    if fs::create_dir_all(&hd).is_err() {
        return;
    }
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let fname = format!("{}-{}.smudgel", now_millis(), seq);
    let _ = atomic_write(&hd.join(fname), old_bytes);

    let mut files: Vec<PathBuf> = fs::read_dir(&hd)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().and_then(|s| s.to_str()) == Some("smudgel"))
        .collect();
    files.sort();
    while files.len() > MAX_HISTORY_VERSIONS {
        let oldest = files.remove(0);
        let _ = fs::remove_file(oldest);
    }
}

fn load_pet_file_with_fallback(data_dir: &Path, id: &str) -> Option<(Value, bool)> {
    let p = pet_path(data_dir, id);
    if let Ok(meta) = fs::metadata(&p) {
        if meta.len() <= PET_FILE_MAX_BYTES as u64 {
            if let Ok(raw) = fs::read_to_string(&p) {
                if let Ok(valid) = validate_pet_text(&raw) {
                    return Some((valid, false));
                }
            }
        }
    }
    // Fallback to newest valid history version
    let hd = history_dir(data_dir, id);
    let mut files: Vec<PathBuf> = fs::read_dir(&hd)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().and_then(|s| s.to_str()) == Some("smudgel"))
        .collect();
    files.sort();
    files.reverse();
    for hp in files {
        if let Ok(raw) = fs::read_to_string(&hp) {
            if let Ok(valid) = validate_pet_text(&raw) {
                return Some((valid, true));
            }
        }
    }
    None
}

fn summarize_pet(file: Value) -> PetSummary {
    let id = file.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let body = file.get("body").cloned().unwrap_or(json!({}));
    let name = body.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let animal = body.get("animal").and_then(|v| v.as_str()).unwrap_or("cat").to_string();
    let fp = fingerprint(&body);
    let signed = file.get("proof").and_then(|v| v.as_object()).is_some();
    let changed_after_sign = !signed && file.get("parent").and_then(|v| v.as_str()).is_some();
    PetSummary {
        id,
        name,
        animal,
        fingerprint: fp,
        signed,
        changed_after_sign,
        file,
    }
}

pub fn list_pets(data_dir: &Path) -> Vec<PetSummary> {
    let idx = load_library_index(data_dir);
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();

    for id in idx.pet_ids {
        if !safe_pet_id(&id) || !seen.insert(id.clone()) {
            continue;
        }
        if let Some((file, _restored)) = load_pet_file_with_fallback(data_dir, &id) {
            out.push(summarize_pet(file));
        }
    }

    // Also include any valid pet files on disk missing from a damaged/stale index
    for id in scan_valid_pet_ids(data_dir) {
        if seen.insert(id.clone()) {
            if let Some((file, _restored)) = load_pet_file_with_fallback(data_dir, &id) {
                out.push(summarize_pet(file));
            }
        }
    }

    out
}

pub fn save_pet(data_dir: &Path, val: Value) -> Result<PetSummary, String> {
    let valid = validate_pet_value(val).map_err(|e| e.to_string())?;
    let id = valid
        .get("id")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "broken".to_string())?
        .to_string();

    let target = pet_path(data_dir, &id);
    if !target.exists() {
        let count = list_pets(data_dir).len();
        if count >= MAX_USER_PETS {
            return Err("limit".to_string());
        }
    } else if let Ok(old_bytes) = fs::read(&target) {
        push_history(data_dir, &id, &old_bytes);
    }

    let bytes = serde_json::to_vec(&valid).map_err(|e| e.to_string())?;
    atomic_write(&target, &bytes)?;

    let mut idx = load_library_index(data_dir);
    if !idx.pet_ids.contains(&id) {
        idx.pet_ids.push(id.clone());
    }
    idx.updated_at = now_millis();
    save_library_index(data_dir, &idx)?;

    Ok(summarize_pet(valid))
}

pub fn delete_pet(data_dir: &Path, id: &str) -> Result<(), String> {
    if !safe_pet_id(id) {
        return Err("broken".to_string());
    }
    let target = pet_path(data_dir, id);
    if target.exists() {
        if let Ok(old_bytes) = fs::read(&target) {
            push_history(data_dir, id, &old_bytes);
        }
        fs::remove_file(&target).map_err(|e| e.to_string())?;
    }
    let mut idx = load_library_index(data_dir);
    idx.pet_ids.retain(|x| x != id);
    idx.updated_at = now_millis();
    save_library_index(data_dir, &idx)?;
    Ok(())
}

/// Validates and imports a pet file. Checks file size BEFORE reading bytes.
/// `mode`: None (detect conflict), Some("replace"), Some("keep_both").
pub fn import_pet_path(data_dir: &Path, path: &Path, mode: Option<&str>) -> ImportResult {
    let meta = match fs::metadata(path) {
        Ok(m) => m,
        Err(_) => {
            return ImportResult {
                status: "error".to_string(),
                ok: false,
                error: "read".to_string(),
                id: String::new(),
                existing_name: String::new(),
                file: None,
            }
        }
    };
    if meta.len() > PET_FILE_MAX_BYTES as u64 {
        return ImportResult {
            status: "error".to_string(),
            ok: false,
            error: "size".to_string(),
            id: String::new(),
            existing_name: String::new(),
            file: None,
        };
    }
    let text = match fs::read_to_string(path) {
        Ok(s) => s,
        Err(_) => {
            return ImportResult {
                status: "error".to_string(),
                ok: false,
                error: "broken".to_string(),
                id: String::new(),
                existing_name: String::new(),
                file: None,
            }
        }
    };
    import_pet_text(data_dir, &text, mode)
}

pub fn import_pet_text(data_dir: &Path, text: &str, mode: Option<&str>) -> ImportResult {
    let mut valid = match validate_pet_text(text) {
        Ok(v) => v,
        Err(code) => {
            return ImportResult {
                status: "error".to_string(),
                ok: false,
                error: code.to_string(),
                id: String::new(),
                existing_name: String::new(),
                file: None,
            }
        }
    };

    let incoming_id = valid.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let incoming_fp = fingerprint(valid.get("body").unwrap_or(&json!({})));

    if let Some((existing, _)) = load_pet_file_with_fallback(data_dir, &incoming_id) {
        let existing_fp = fingerprint(existing.get("body").unwrap_or(&json!({})));
        let existing_name = existing
            .get("body")
            .and_then(|b| b.get("name"))
            .and_then(|n| n.as_str())
            .filter(|s| !s.is_empty())
            .or_else(|| {
                existing
                    .get("body")
                    .and_then(|b| b.get("animal"))
                    .and_then(|a| a.as_str())
            })
            .unwrap_or("animal")
            .to_string();

        if existing_fp == incoming_fp {
            return ImportResult {
                status: "same".to_string(),
                ok: true,
                error: String::new(),
                id: incoming_id,
                existing_name,
                file: Some(existing),
            };
        }

        match mode {
            Some("replace") => match save_pet(data_dir, valid.clone()) {
                Ok(sum) => {
                    return ImportResult {
                        status: "replaced".to_string(),
                        ok: true,
                        error: String::new(),
                        id: sum.id,
                        existing_name,
                        file: Some(sum.file),
                    }
                }
                Err(code) => {
                    return ImportResult {
                        status: "error".to_string(),
                        ok: false,
                        error: code,
                        id: String::new(),
                        existing_name,
                        file: None,
                    }
                }
            },
            Some("keep_both") => {
                let mut new_id = generate_id();
                while pet_path(data_dir, &new_id).exists() {
                    new_id = generate_id();
                }
                if let Some(obj) = valid.as_object_mut() {
                    obj.insert("id".to_string(), Value::String(new_id.clone()));
                }
                match save_pet(data_dir, valid) {
                    Ok(sum) => {
                        return ImportResult {
                            status: "kept_both".to_string(),
                            ok: true,
                            error: String::new(),
                            id: sum.id,
                            existing_name,
                            file: Some(sum.file),
                        }
                    }
                    Err(code) => {
                        return ImportResult {
                            status: "error".to_string(),
                            ok: false,
                            error: code,
                            id: String::new(),
                            existing_name,
                            file: None,
                        }
                    }
                }
            }
            _ => {
                return ImportResult {
                    status: "conflict".to_string(),
                    ok: false,
                    error: "conflict".to_string(),
                    id: incoming_id,
                    existing_name,
                    file: Some(valid),
                }
            }
        }
    }

    match save_pet(data_dir, valid) {
        Ok(sum) => ImportResult {
            status: "imported".to_string(),
            ok: true,
            error: String::new(),
            id: sum.id,
            existing_name: String::new(),
            file: Some(sum.file),
        },
        Err(code) => ImportResult {
            status: "error".to_string(),
            ok: false,
            error: code,
            id: String::new(),
            existing_name: String::new(),
            file: None,
        },
    }
}

pub fn load_settings(data_dir: &Path) -> AppSettings {
    let p = settings_path(data_dir);
    if let Ok(raw) = fs::read_to_string(p) {
        if let Ok(s) = serde_json::from_str::<AppSettings>(&raw) {
            return s;
        }
    }
    AppSettings::default()
}

pub fn save_settings(data_dir: &Path, settings: &AppSettings) -> Result<(), String> {
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    atomic_write(&settings_path(data_dir), json.as_bytes())
}

pub fn export_pet(data_dir: &Path, id: &str, out_path: &Path) -> Result<(), String> {
    if !safe_pet_id(id) {
        return Err("broken".to_string());
    }
    let (file, _) =
        load_pet_file_with_fallback(data_dir, id).ok_or_else(|| "read".to_string())?;
    let json = serde_json::to_vec(&file).map_err(|e| e.to_string())?;
    atomic_write(out_path, &json)
}

pub fn export_all_zip(data_dir: &Path, out_path: &Path) -> Result<usize, String> {
    let pets = list_pets(data_dir);
    let tmp_path = out_path.with_extension("zip.tmp");
    let count = pets.len();
    {
        let file = File::create(&tmp_path).map_err(|e| format!("create zip failed: {e}"))?;
        let mut zip_writer = zip::ZipWriter::new(file);
        let opts = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

        let mut used_names = std::collections::HashSet::new();
        for p in &pets {
            let safe_base: String = p
                .name
                .chars()
                .filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_' || *c == ' ')
                .collect();
            let base = if safe_base.trim().is_empty() {
                p.animal.clone()
            } else {
                safe_base.trim().to_string()
            };
            let mut entry_name = format!("{base}.smudgel");
            if !used_names.insert(entry_name.clone()) {
                entry_name = format!("{base}-{}.smudgel", &p.id[..6]);
                used_names.insert(entry_name.clone());
            }
            zip_writer
                .start_file(&entry_name, opts)
                .map_err(|e| e.to_string())?;
            let bytes = serde_json::to_vec(&p.file).map_err(|e| e.to_string())?;
            zip_writer.write_all(&bytes).map_err(|e| e.to_string())?;
        }
        zip_writer.finish().map_err(|e| e.to_string())?;
    }
    replace_file(&tmp_path, out_path)?;
    Ok(count)
}
