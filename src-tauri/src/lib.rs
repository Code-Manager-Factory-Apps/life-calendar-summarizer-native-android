use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{fs, path::PathBuf};
use tauri::{Manager, WebviewWindow};

const MAX_DATA_BYTES: usize = 1_000_000;
const MAX_RECORDS: usize = 100_000;
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Record { id: String, updated_at: String, data: Value }
fn validate_collection(value: &str) -> Result<(), String> { if value.is_empty() || value.len() > 200 || !value.starts_with("life-calendar:") || value.chars().any(char::is_control) { Err("Invalid collection.".into()) } else { Ok(()) } }
fn validate_id(value: &str) -> Result<(), String> { if value.is_empty() || value.len() > 160 || value.chars().any(char::is_control) { Err("Invalid record id.".into()) } else { Ok(()) } }
fn validate_record(record: &Record) -> Result<(), String> {
    validate_id(&record.id)?;
    let has_offset = record.updated_at.get(10..).is_some_and(|tail| tail.contains('+') || tail.rfind('-').is_some());
    if record.updated_at.len() > 64 || !record.updated_at.contains('T') || !(record.updated_at.ends_with('Z') || has_offset) { return Err("Invalid record timestamp.".into()); }
    let bytes = serde_json::to_vec(&record.data).map_err(|_| "Invalid record data.")?;
    if bytes.len() > MAX_DATA_BYTES { return Err("Record is too large.".into()); }
    Ok(())
}
fn database_path(window: &WebviewWindow) -> Result<PathBuf, String> {
    if window.label() != "main" { return Err("Command is unavailable to this window.".into()); }
    let dir = window.app_handle().path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("life-calendar.sqlite3"))
}
fn open(window: &WebviewWindow) -> Result<Connection, String> {
    let mut conn = Connection::open(database_path(window)?).map_err(|e| e.to_string())?;
    conn.pragma_update(None, "journal_mode", "WAL").map_err(|e| e.to_string())?;
    conn.pragma_update(None, "foreign_keys", "ON").map_err(|e| e.to_string())?;
    let version: u32 = conn.pragma_query_value(None, "user_version", |row| row.get(0)).map_err(|e| e.to_string())?;
    if version > 1 { return Err("This database was created by a newer app version.".into()); }
    if version == 0 {
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        tx.execute_batch("CREATE TABLE records (collection TEXT NOT NULL, id TEXT NOT NULL, updated_at TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(collection,id)); PRAGMA user_version=1;").map_err(|e| e.to_string())?;
        tx.commit().map_err(|_| "Database migration was interrupted; existing data was kept.".to_string())?;
    }
    Ok(conn)
}
#[tauri::command]
fn storage_list(window: WebviewWindow, collection: String) -> Result<Vec<Record>, String> { validate_collection(&collection)?; let conn = open(&window)?; let mut stmt = conn.prepare("SELECT id,updated_at,data FROM records WHERE collection=?1 ORDER BY id").map_err(|e| e.to_string())?; let rows = stmt.query_map([collection], |row| Ok((row.get::<_,String>(0)?,row.get::<_,String>(1)?,row.get::<_,String>(2)?))).map_err(|e| e.to_string())?; let mut records = Vec::new(); for row in rows { let (id,updated_at,data) = row.map_err(|e| e.to_string())?; let data = serde_json::from_str(&data).map_err(|_| "Stored data is corrupt.")?; let record = Record { id, updated_at, data }; validate_record(&record)?; records.push(record); } Ok(records) }
#[tauri::command]
fn storage_get(window: WebviewWindow, collection: String, id: String) -> Result<Option<Record>, String> { validate_collection(&collection)?; validate_id(&id)?; let conn = open(&window)?; let raw: Option<(String,String)> = conn.query_row("SELECT updated_at,data FROM records WHERE collection=?1 AND id=?2", params![collection,id], |row| Ok((row.get(0)?,row.get(1)?))).optional().map_err(|e| e.to_string())?; raw.map(|(updated_at,data)| { let record = Record { id, updated_at, data: serde_json::from_str(&data).map_err(|_| "Stored data is corrupt.")? }; validate_record(&record)?; Ok(record) }).transpose() }
#[tauri::command]
fn storage_upsert(window: WebviewWindow, collection: String, record: Record) -> Result<(), String> { validate_collection(&collection)?; validate_record(&record)?; let data = serde_json::to_string(&record.data).map_err(|e| e.to_string())?; let conn = open(&window)?; conn.execute("INSERT INTO records(collection,id,updated_at,data) VALUES(?1,?2,?3,?4) ON CONFLICT(collection,id) DO UPDATE SET updated_at=excluded.updated_at,data=excluded.data", params![collection,record.id,record.updated_at,data]).map_err(|e| e.to_string())?; Ok(()) }
#[tauri::command]
fn storage_remove(window: WebviewWindow, collection: String, id: String) -> Result<bool, String> { validate_collection(&collection)?; validate_id(&id)?; let conn = open(&window)?; Ok(conn.execute("DELETE FROM records WHERE collection=?1 AND id=?2",params![collection,id]).map_err(|e| e.to_string())? > 0) }
#[tauri::command]
fn storage_delete_collection(window: WebviewWindow, collection: String) -> Result<usize, String> { validate_collection(&collection)?; let conn = open(&window)?; conn.execute("DELETE FROM records WHERE collection=?1",[collection]).map_err(|e| e.to_string()) }
#[tauri::command]
fn storage_import(window: WebviewWindow, collection: String, records: Vec<Record>, replace: bool) -> Result<usize, String> { validate_collection(&collection)?; if records.len() > MAX_RECORDS { return Err("Backup has too many records.".into()); } let mut ids = std::collections::HashSet::new(); let mut total_bytes = 0usize; for record in &records { validate_record(record)?; if !ids.insert(&record.id) { return Err("Backup contains duplicate record ids.".into()); } total_bytes = total_bytes.saturating_add(serde_json::to_vec(record).map_err(|e| e.to_string())?.len()); if total_bytes > 16 * 1024 * 1024 { return Err("Backup is too large.".into()); } } let mut conn = open(&window)?; let tx = conn.transaction().map_err(|e| e.to_string())?; if replace { tx.execute("DELETE FROM records WHERE collection=?1",[&collection]).map_err(|e| e.to_string())?; } for record in &records { let data = serde_json::to_string(&record.data).map_err(|e| e.to_string())?; tx.execute("INSERT INTO records(collection,id,updated_at,data) VALUES(?1,?2,?3,?4) ON CONFLICT(collection,id) DO UPDATE SET updated_at=excluded.updated_at,data=excluded.data",params![collection,record.id,record.updated_at,data]).map_err(|e| e.to_string())?; } tx.commit().map_err(|_| "Backup import was interrupted; existing data was kept.".to_string())?; Ok(records.len()) }
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default().invoke_handler(tauri::generate_handler![storage_list,storage_get,storage_upsert,storage_remove,storage_delete_collection,storage_import]).run(tauri::generate_context!()).expect("failed to run app");
}
