//! Commands for the delivery gateway. Register both commands from the host
//! application's `tauri::Builder::invoke_handler` in the composition slice.
//! The UI passes only the generated report document; no source files are read.

use std::{fs, path::PathBuf, time::{SystemTime, UNIX_EPOCH}};
use tauri::{AppHandle, Manager};

fn report_path(app: &AppHandle, file_name: &str) -> Result<PathBuf, String> {
    let safe_name: String = file_name.chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        .take(100).collect();
    if safe_name.is_empty() || !safe_name.ends_with(".html") {
        return Err("The report filename is not valid".into());
    }
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("delivery");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    // Remove stale generated documents on each delivery action (24 hour TTL).
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            if entry.metadata().map(|m| m.is_file()).unwrap_or(false) {
                let stale = entry.metadata().and_then(|m| m.modified()).ok()
                    .and_then(|t| t.elapsed().ok()).map(|age| age.as_secs() > 86_400).unwrap_or(false);
                if stale { let _ = fs::remove_file(entry.path()); }
            }
        }
    }
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map_err(|e| e.to_string())?.as_millis();
    Ok(dir.join(format!("{stamp}-{safe_name}")))
}

/// Writes an app-private, temporary printable document and returns its path.
/// The host's preview adapter opens it in the platform print preview.
#[tauri::command]
pub fn delivery_preview_report(app: AppHandle, html: String, file_name: String) -> Result<String, String> {
    validate_document(&html)?;
    let path = report_path(&app, &file_name)?;
    fs::write(&path, html.as_bytes()).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

/// Writes the share artifact in the private cache and returns its path to the
/// host's native share-sheet adapter. The adapter owns cleanup after dismissal.
#[tauri::command]
pub fn delivery_share_report(app: AppHandle, html: String, file_name: String, _text: String) -> Result<String, String> {
    validate_document(&html)?;
    let path = report_path(&app, &file_name)?;
    fs::write(&path, html.as_bytes()).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

fn validate_document(html: &str) -> Result<(), String> {
    if html.len() > 8 * 1024 * 1024 { return Err("The printable report is too large".into()); }
    if !html.starts_with("<!doctype html>") || !html.contains("Year, in view") {
        return Err("The printable report is not valid".into());
    }
    Ok(())
}
