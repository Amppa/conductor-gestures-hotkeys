use std::{
    collections::HashSet,
    env, fs,
    path::{Path, PathBuf},
    process::Command,
    sync::atomic::Ordering,
    time::{SystemTime, UNIX_EPOCH},
};

use tauri::{Manager, State};
use tauri_plugin_autostart::ManagerExt;

use crate::config::{
    default_app_config, normalize_config_triggers, normalize_trigger, AppConfig, ApplyResult,
    ProcessItem, RuntimeErrorReason, RuntimeStatus, CURRENT_CONFIG_VERSION,
};
use crate::generator::generate_ahk_script;
use crate::runtime::{
    autohotkey_exe_path, deploy_runtime_pair, gesture_engine_template_path, hide_console_window,
    replace_file, stage_and_validate_script, start_engine, stop_active_engine,
    try_restart_previous_engine, RUNTIME_SCRIPT_NAME,
};
use crate::AppState;

// -----------------------------------------------------------------------------
// Path Resolution Helpers
// -----------------------------------------------------------------------------
fn portable_data_dir_for_executable(executable: &Path) -> Option<PathBuf> {
    let root = executable.parent()?;
    root.join("portable.flag")
        .is_file()
        .then(|| root.join("data"))
}

fn app_data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Ok(executable) = env::current_exe() {
        if let Some(portable_dir) = portable_data_dir_for_executable(&executable) {
            return Ok(portable_dir);
        }
    }
    app.path().app_config_dir().map_err(|e| e.to_string())
}

pub fn config_file_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app_data_dir(app)?.join("config.json"))
}

pub fn runtime_dir_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app_data_dir(app)?.join("runtime");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

pub fn write_pause_flag(app: &tauri::AppHandle, paused: bool) -> Result<(), String> {
    let flag = runtime_dir_path(app)?.join("paused.flag");
    if paused {
        fs::write(&flag, b"1").map_err(|e| e.to_string())
    } else if flag.exists() {
        fs::remove_file(&flag).map_err(|e| e.to_string())
    } else {
        Ok(())
    }
}

pub fn write_recording_flag(app: &tauri::AppHandle, active: bool) -> Result<(), String> {
    let flag = runtime_dir_path(app)?.join("recording.flag");
    if active {
        fs::write(&flag, b"1").map_err(|e| e.to_string())
    } else if flag.exists() {
        fs::remove_file(&flag).map_err(|e| e.to_string())
    } else {
        Ok(())
    }
}

#[tauri::command]
pub fn set_recording_pause(app: tauri::AppHandle, active: bool) -> Result<(), String> {
    write_recording_flag(&app, active)
}

fn screen_edge_slots(trigger: &str) -> u8 {
    match trigger {
        "EdgeTop" => 3,
        "EdgeTopLeftHalf" => 1,
        "EdgeTopRightHalf" => 2,
        "EdgeBottom" => 12,
        "EdgeBottomLeftHalf" => 4,
        "EdgeBottomRightHalf" => 8,
        "EdgeLeft" => 48,
        "EdgeLeftTopHalf" => 16,
        "EdgeLeftBottomHalf" => 32,
        "EdgeRight" => 192,
        "EdgeRightTopHalf" => 64,
        "EdgeRightBottomHalf" => 128,
        _ => 0,
    }
}

fn validate_enabled_binding_duplicates(config: &AppConfig) -> Result<(), String> {
    for target in config
        .targets
        .iter()
        .filter(|target| target.enabled && target.kind != "disabled")
    {
        let mut seen = HashSet::new();
        let mut occupied_by_steps: std::collections::HashMap<String, u8> =
            std::collections::HashMap::new();
        for binding in target.bindings.iter().filter(|binding| binding.enabled) {
            let mouse_trigger = normalize_trigger(binding.gesture.trigger.trim());
            let normalized_steps = binding
                .gesture
                .steps
                .iter()
                .map(|step| step.trim().to_ascii_uppercase())
                .collect::<Vec<_>>();
            if !crate::config::supported_mouse_trigger(&mouse_trigger, &normalized_steps) {
                return Err(format!("Scope「{}」規則「{}」的滑鼠觸發不完整：左鍵或中鍵不能單獨使用，單獨右鍵需加入移動或滾輪操作。", target.name, binding.id));
            }
            let steps = normalized_steps.join(",");
            let slots = screen_edge_slots(&mouse_trigger);
            if slots != 0 {
                let occupied = occupied_by_steps.get(&steps).copied().unwrap_or(0);
                if (occupied & slots) != 0 {
                    return Err(format!("無法套用設定：Scope「{}」的螢幕邊緣「{}」已被其他啟用規則佔用。請先停用或修改衝突規則。", target.name, mouse_trigger));
                }
                *occupied_by_steps.entry(steps.clone()).or_insert(0) |= slots;
            }
            let trigger = mouse_trigger.to_ascii_lowercase();
            let signature = format!("{trigger}:{steps}");
            if !seen.insert(signature.clone()) {
                return Err(format!(
                    "無法套用設定：Scope「{}」含有重複啟用的 Trigger「{}」。請先停用或修改其中一筆規則。",
                    target.name, signature
                ));
            }
        }
    }
    Ok(())
}

// -----------------------------------------------------------------------------
// IPC Commands
// -----------------------------------------------------------------------------
#[derive(Debug, serde::Serialize)]
pub struct ConfigLoadError {
    kind: ConfigLoadErrorKind,
    path: Option<PathBuf>,
    detail: String,
}

#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
enum ConfigLoadErrorKind {
    Path,
    Read,
    Parse,
}

fn read_config_file(path: &Path) -> Result<AppConfig, ConfigLoadError> {
    let content = match fs::read_to_string(path) {
        Ok(content) => content,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(default_app_config());
        }
        Err(error) => {
            return Err(ConfigLoadError {
                kind: ConfigLoadErrorKind::Read,
                path: Some(path.to_path_buf()),
                detail: error.to_string(),
            });
        }
    };
    let mut config = serde_json::from_str(&content).map_err(|error| ConfigLoadError {
        kind: ConfigLoadErrorKind::Parse,
        path: Some(path.to_path_buf()),
        detail: error.to_string(),
    })?;
    normalize_config_triggers(&mut config);
    Ok(config)
}

#[tauri::command]
pub fn load_config(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<AppConfig, ConfigLoadError> {
    let _guard = state.apply_lock.lock().map_err(|error| ConfigLoadError {
        kind: ConfigLoadErrorKind::Read,
        path: config_file_path(&app).ok(),
        detail: error.to_string(),
    })?;
    let result = config_file_path(&app)
        .map_err(|detail| ConfigLoadError {
            kind: ConfigLoadErrorKind::Path,
            path: None,
            detail,
        })
        .and_then(|path| read_config_file(&path));
    state
        .config_load_failed
        .store(result.is_err(), Ordering::SeqCst);
    result
}

fn require_writable_config(app: &tauri::AppHandle, state: &AppState) -> Result<(), String> {
    if state.config_load_failed.load(Ordering::SeqCst) {
        return Err("請先重新讀取設定或從備份復原。".into());
    }
    if let Err(error) = read_config_file(&config_file_path(app)?) {
        state.config_load_failed.store(true, Ordering::SeqCst);
        return Err(format!("請先重新讀取設定或從備份復原。{}", error.detail));
    }
    Ok(())
}

/// Parses and validates an imported backup without touching the persisted config.
#[tauri::command]
pub fn validate_imported_config(content: String) -> Result<AppConfig, String> {
    let value: serde_json::Value =
        serde_json::from_str(&content).map_err(|e| format!("檔案不是有效的 JSON：{e}"))?;

    // Backups wrap the config in an export envelope; bare configs are also accepted.
    let config_value = match value {
        serde_json::Value::Object(mut object) if object.contains_key("config") => object
            .remove("config")
            .expect("checked above that the config key exists"),
        other => other,
    };

    let mut config: AppConfig =
        serde_json::from_value(config_value).map_err(|e| format!("設定檔結構不符：{e}"))?;

    if config.version > CURRENT_CONFIG_VERSION {
        return Err(format!(
            "設定檔版本 {} 高於目前支援的版本 {}，請先更新 Conductor。",
            config.version, CURRENT_CONFIG_VERSION
        ));
    }

    normalize_config_triggers(&mut config);
    Ok(config)
}

#[tauri::command]
pub fn save_config(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    config: AppConfig,
) -> Result<(), String> {
    let _guard = state.apply_lock.lock().map_err(|e| e.to_string())?;
    require_writable_config(&app, &state)?;
    write_config_file(&app, &config)
}

fn write_config_file(app: &tauri::AppHandle, config: &AppConfig) -> Result<(), String> {
    let path = config_file_path(app)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let content = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
    let prepared = path.with_extension("json.new");
    fs::write(&prepared, content).map_err(|e| e.to_string())?;
    if path.exists() {
        fs::copy(&path, path.with_extension("json.bak")).map_err(|e| e.to_string())?;
    }
    replace_file(&prepared, &path)
}

fn restore_config_file(app: &tauri::AppHandle, had_prev_config: bool) -> Result<(), String> {
    let path = config_file_path(app)?;
    let backup = path.with_extension("json.bak");
    if had_prev_config && backup.exists() {
        fs::copy(&backup, &path).map_err(|e| format!("無法還原 config.json: {e}"))?;
    } else if !had_prev_config && path.exists() {
        fs::remove_file(&path).map_err(|e| format!("無法清除新建立的 config.json: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn apply_config(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    config: AppConfig,
) -> Result<ApplyResult, String> {
    let _guard = state.apply_lock.lock().map_err(|e| e.to_string())?;
    require_writable_config(&app, &state)?;
    let result = apply_config_to_engine(&app, &state, &config, false);
    state
        .engine_apply_failed
        .store(result.is_err(), Ordering::SeqCst);
    result
}

#[tauri::command]
pub fn recover_config(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    config: AppConfig,
) -> Result<ApplyResult, String> {
    let _guard = state.apply_lock.lock().map_err(|e| e.to_string())?;
    if !state.config_load_failed.load(Ordering::SeqCst) {
        return Err("設定未處於復原狀態。".into());
    }
    if config.version > CURRENT_CONFIG_VERSION {
        return Err("備份版本高於目前支援的版本。".into());
    }
    let result = apply_config_to_engine(&app, &state, &config, true);
    state
        .engine_apply_failed
        .store(result.is_err(), Ordering::SeqCst);
    if result.is_ok() {
        state.config_load_failed.store(false, Ordering::SeqCst);
    }
    result
}

fn apply_config_to_engine(
    app: &tauri::AppHandle,
    state: &AppState,
    config: &AppConfig,
    recovering: bool,
) -> Result<ApplyResult, String> {
    // 0. Validate enabled rules before writing any runtime or configuration files.
    validate_enabled_binding_duplicates(config)?;

    // 1. Pre-flight check: ensure AutoHotkey executable exists
    let ahk_exe = autohotkey_exe_path()?;

    // 2. Generate the script once and validate a staged engine + script pair.
    let revision = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_millis() as u64;

    let source_engine_path = gesture_engine_template_path()?;
    let script_content = generate_ahk_script(config, revision);

    stage_and_validate_script(&ahk_exe, &source_engine_path, &script_content, revision)?;

    // 3. Persist the configuration only after the staged pair validates.
    let had_prev_config = config_file_path(app)?.exists();
    if !recovering {
        write_config_file(app, config)?;
    }

    // 4. Stop the active engine before swapping runtime files to avoid Windows file locks.
    let runtime_dir = runtime_dir_path(app)?;
    let script_path = runtime_dir.join(RUNTIME_SCRIPT_NAME);
    if let Err(stop_error) = stop_active_engine(state) {
        if !recovering {
            let _ = restore_config_file(app, had_prev_config);
        }
        return Err(stop_error);
    }

    // 5. Deploy the validated pair, keeping the previous files as backups.
    if let Err(deploy_error) =
        deploy_runtime_pair(&runtime_dir, &source_engine_path, &script_content)
    {
        if !recovering {
            let _ = restore_config_file(app, had_prev_config);
        }
        let rollback =
            try_restart_previous_engine(&ahk_exe, &runtime_dir, &script_path).and_then(|process| {
                let Some(process) = process else {
                    return Ok(false);
                };
                *state
                    .engine_process
                    .lock()
                    .map_err(|_| "無法記錄手勢引擎行程".to_string())? = Some(process);
                Ok(true)
            });
        let outcome = match rollback {
            Ok(true) => "已還原上一版設定與引擎並重新啟動。".to_string(),
            Ok(false) => "沒有可還原的上一版檔案。".to_string(),
            Err(error) => format!("回滾失敗：{error}"),
        };
        return Err(format!("{deploy_error} {outcome}"));
    }

    let engine_process = match start_engine(&ahk_exe, &runtime_dir, &script_path) {
        Ok(process) => process,
        Err(start_error) => {
            if !recovering {
                let _ = restore_config_file(app, had_prev_config);
            }
            let rollback = try_restart_previous_engine(&ahk_exe, &runtime_dir, &script_path)
                .and_then(|process| process.ok_or_else(|| "沒有完整的上一版引擎可重新啟動".into()));
            let outcome = match rollback {
                Ok(process) => {
                    *state
                        .engine_process
                        .lock()
                        .map_err(|_| "無法記錄手勢引擎行程".to_string())? = Some(process);
                    "已還原上一版設定與引擎並重新啟動。".to_string()
                }
                Err(rollback_error) => format!("無法還原並重新啟動：{rollback_error}"),
            };
            return Err(format!("{start_error} {outcome}"));
        }
    };

    *state
        .engine_process
        .lock()
        .map_err(|_| "無法記錄新的手勢引擎行程".to_string())? = Some(engine_process);

    // A recovery must leave the original file in place until the engine starts.
    if recovering {
        if let Err(write_error) = write_config_file(app, config) {
            let rollback = stop_active_engine(state).and_then(|()| {
                let previous = try_restart_previous_engine(&ahk_exe, &runtime_dir, &script_path)?;
                *state.engine_process.lock().map_err(|e| e.to_string())? = previous;
                Ok(())
            });
            return Err(match rollback {
                Ok(()) => write_error,
                Err(error) => format!("{write_error} 回滾失敗：{error}"),
            });
        }
    }

    Ok(ApplyResult {
        success: true,
        revision,
        msg: "手勢引擎已成功校驗並套用！".into(),
    })
}

#[tauri::command]
pub fn get_running_processes() -> Vec<ProcessItem> {
    let mut items = Vec::new();
    let mut seen = HashSet::new();

    let mut cmd = Command::new("tasklist");
    hide_console_window(&mut cmd);
    let output = cmd.args(["/fo", "csv", "/nh"]).output();

    if let Ok(out) = output {
        let text = String::from_utf8_lossy(&out.stdout);
        for line in text.lines() {
            let parts: Vec<&str> = line.split(',').collect();
            if let Some(first) = parts.first() {
                let exe = first.trim_matches('"').trim().to_string();
                let lower = exe.to_ascii_lowercase();
                if lower.ends_with(".exe") && !seen.contains(&lower) {
                    seen.insert(lower);
                    items.push(ProcessItem {
                        name: exe.clone(),
                        exe,
                    });
                }
            }
        }
    }
    items.sort_by(|a, b| a.exe.to_ascii_lowercase().cmp(&b.exe.to_ascii_lowercase()));
    items
}

#[tauri::command]
pub fn get_runtime_status(state: State<'_, AppState>) -> RuntimeStatus {
    let process_status = state
        .engine_process
        .lock()
        .map(|mut guard| guard.as_mut().map(|process| process.try_wait()).transpose());
    let engine_exited = match process_status {
        Ok(Ok(Some(None))) => {
            return if state.paused.load(Ordering::SeqCst) {
                RuntimeStatus::Paused
            } else {
                RuntimeStatus::Running
            };
        }
        Ok(Ok(status)) => status.is_some(),
        _ => {
            return RuntimeStatus::Error {
                reason: RuntimeErrorReason::InspectionFailed,
            }
        }
    };

    let reason = if autohotkey_exe_path().is_err() {
        RuntimeErrorReason::AutohotkeyMissing
    } else if gesture_engine_template_path().is_err() {
        RuntimeErrorReason::EngineTemplateMissing
    } else if engine_exited {
        RuntimeErrorReason::EngineExited
    } else if state.engine_apply_failed.load(Ordering::SeqCst) {
        RuntimeErrorReason::ApplyFailed
    } else {
        return RuntimeStatus::Stopped;
    };
    RuntimeStatus::Error { reason }
}

#[tauri::command]
pub fn autostart_enabled(app: tauri::AppHandle) -> Result<bool, String> {
    app.autolaunch()
        .is_enabled()
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn set_autostart(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    let manager = app.autolaunch();
    if enabled {
        manager.enable()
    } else {
        manager.disable()
    }
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn is_engine_paused(state: State<'_, AppState>) -> bool {
    state.paused.load(Ordering::SeqCst)
}

#[tauri::command]
pub fn set_engine_paused(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    paused: bool,
) -> Result<(), String> {
    write_pause_flag(&app, paused)?;
    state.paused.store(paused, Ordering::SeqCst);
    if let Some(item) = state.pause_item.lock().map_err(|e| e.to_string())?.as_ref() {
        item.set_text(if paused {
            "繼續手勢"
        } else {
            "暫停手勢"
        })
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn export_config_dialog(
    app: tauri::AppHandle,
    content: String,
    default_file_name: String,
) -> Result<Option<String>, String> {
    let file = rfd::AsyncFileDialog::new()
        .set_file_name(&default_file_name)
        .add_filter("JSON 設定檔 (*.json)", &["json"])
        .save_file()
        .await;

    if let Some(handle) = file {
        let state = app.state::<AppState>();
        let _guard = state.apply_lock.lock().map_err(|e| e.to_string())?;
        require_writable_config(&app, &state)?;
        let path = handle.path().to_path_buf();
        fs::write(&path, content).map_err(|e| e.to_string())?;
        Ok(Some(path.to_string_lossy().to_string()))
    } else {
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn mouse_validation_rejects_left_only_and_detects_reordered_chord_duplicates() {
        let mut config = crate::config::default_app_config();
        let target = config
            .targets
            .iter_mut()
            .find(|target| target.kind == "global")
            .unwrap();
        target.bindings.retain(|binding| binding.enabled);
        target.bindings[0].gesture.trigger = "L".into();
        assert!(super::validate_enabled_binding_duplicates(&config).is_err());
        let target = config
            .targets
            .iter_mut()
            .find(|target| target.kind == "global")
            .unwrap();
        target.bindings[0].gesture.trigger = "R+X1".into();
        target.bindings[0].gesture.steps.clear();
        assert!(super::validate_enabled_binding_duplicates(&config).is_ok());
        let target = config
            .targets
            .iter_mut()
            .find(|target| target.kind == "global")
            .unwrap();
        let mut duplicate = target.bindings[0].clone();
        duplicate.id = "chord-copy".into();
        duplicate.gesture.trigger = "X1+R".into();
        target.bindings.push(duplicate);
        assert!(super::validate_enabled_binding_duplicates(&config).is_err());
    }
    use super::{
        portable_data_dir_for_executable, validate_enabled_binding_duplicates,
        validate_imported_config,
    };
    use crate::config::{default_app_config, CURRENT_CONFIG_VERSION};
    use std::{
        env, fs,
        time::{SystemTime, UNIX_EPOCH},
    };

    #[test]
    fn reports_invalid_config_with_its_path_and_preserves_the_file() {
        let timestamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = env::temp_dir().join(format!("conductor-config-test-{timestamp}.json"));
        assert_eq!(
            super::read_config_file(&path).unwrap().version,
            CURRENT_CONFIG_VERSION
        );
        let original = b"{ broken json";
        fs::write(&path, original).unwrap();
        let error = super::read_config_file(&path).unwrap_err();
        assert_eq!(error.kind, super::ConfigLoadErrorKind::Parse);
        assert_eq!(error.path.as_deref(), Some(path.as_path()));
        assert_eq!(fs::read(&path).unwrap(), original);
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn portable_marker_places_data_next_to_the_executable() {
        let timestamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock should be after Unix epoch")
            .as_nanos();
        let root = env::temp_dir().join(format!("conductor-portable-test-{timestamp}"));
        fs::create_dir_all(&root).expect("test directory should be created");
        let executable = root.join("Conductor.exe");

        assert_eq!(portable_data_dir_for_executable(&executable), None);
        fs::write(root.join("portable.flag"), "").expect("portable marker should be created");
        assert_eq!(
            portable_data_dir_for_executable(&executable),
            Some(root.join("data"))
        );

        fs::remove_dir_all(root).expect("test directory should be removed");
    }

    #[test]
    fn allows_a_duplicate_gesture_when_one_binding_is_disabled() {
        let mut config = default_app_config();
        let target = config
            .targets
            .iter_mut()
            .find(|target| target.kind == "global")
            .unwrap();
        let mut duplicate = target.bindings[0].clone();
        duplicate.enabled = false;
        target.bindings.push(duplicate);

        assert!(validate_enabled_binding_duplicates(&config).is_ok());
    }

    #[test]
    fn screen_edge_occupancy_checks_per_wheel_direction_and_ignores_disabled_rules() {
        for (whole, first, second) in [
            ("EdgeTop", "EdgeTopLeftHalf", "EdgeTopRightHalf"),
            ("EdgeBottom", "EdgeBottomLeftHalf", "EdgeBottomRightHalf"),
            ("EdgeLeft", "EdgeLeftTopHalf", "EdgeLeftBottomHalf"),
            ("EdgeRight", "EdgeRightTopHalf", "EdgeRightBottomHalf"),
        ] {
            for (a, step_a, b, step_b, conflict) in [
                (first, "WU", first, "WU", true),
                (first, "WU", first, "WD", false),
                (first, "WU", second, "WU", false),
                (whole, "WU", first, "WU", true),
                (first, "WU", whole, "WU", true),
                (whole, "WU", first, "WD", false),
                (whole, "WU", whole, "WD", false),
            ] {
                let mut config = default_app_config();
                for target in &mut config.targets {
                    target.bindings.clear();
                }
                let target = config
                    .targets
                    .iter_mut()
                    .find(|target| target.kind == "global")
                    .expect("global target should exist");
                let mut binding = default_app_config()
                    .targets
                    .iter()
                    .flat_map(|target| &target.bindings)
                    .next()
                    .unwrap()
                    .clone();
                binding.enabled = true;
                binding.gesture.trigger = a.into();
                binding.gesture.steps = vec![step_a.into()];
                let mut other = binding.clone();
                other.id = "other".into();
                other.gesture.trigger = b.into();
                other.gesture.steps = vec![step_b.into()];
                target.bindings = vec![binding, other];
                assert_eq!(
                    validate_enabled_binding_duplicates(&config).is_err(),
                    conflict,
                    "{a}:{step_a}, {b}:{step_b}"
                );
                config
                    .targets
                    .iter_mut()
                    .find(|target| target.kind == "global")
                    .expect("global target should exist")
                    .bindings[1]
                    .enabled = false;
                assert!(validate_enabled_binding_duplicates(&config).is_ok());
            }
        }
    }

    #[test]
    fn rejects_two_enabled_duplicate_gestures_in_one_scope() {
        let mut config = default_app_config();
        let target = config
            .targets
            .iter_mut()
            .find(|target| target.kind == "global")
            .unwrap();
        target.bindings.push(target.bindings[0].clone());
        let target_name = target.name.clone();

        let error = validate_enabled_binding_duplicates(&config).unwrap_err();

        assert!(error.contains("重複啟用"));
        assert!(error.contains(&target_name));
    }

    #[test]
    fn normalizes_legacy_trigger_aliases_when_validating_duplicates() {
        let mut config = default_app_config();
        let target = config
            .targets
            .iter_mut()
            .find(|target| target.kind == "global")
            .unwrap();
        let mut duplicate = target.bindings[0].clone();
        duplicate.gesture.trigger = "RB".into();
        target.bindings.push(duplicate);

        assert!(validate_enabled_binding_duplicates(&config).is_err());
    }

    #[test]
    fn imported_backup_envelope_is_unwrapped_and_normalized() {
        let mut config = default_app_config();
        let legacy_trigger = config
            .targets
            .iter_mut()
            .flat_map(|target| target.bindings.iter_mut())
            .find(|binding| binding.gesture.trigger.eq_ignore_ascii_case("R"))
            .expect("default config should contain a right-button binding");
        legacy_trigger.gesture.trigger = "RB".into();

        let envelope = serde_json::json!({
            "header": { "app": "Conductor", "schemaVersion": 1 },
            "config": config,
        });
        let imported = validate_imported_config(envelope.to_string())
            .expect("a valid envelope should be accepted");

        assert_eq!(imported.version, CURRENT_CONFIG_VERSION);
        assert_eq!(imported.targets.len(), config.targets.len());
        assert!(imported
            .targets
            .iter()
            .flat_map(|target| &target.bindings)
            .all(|binding| !binding.gesture.trigger.eq_ignore_ascii_case("RB")));
    }

    #[test]
    fn imported_bare_config_is_accepted() {
        let content =
            serde_json::to_string(&default_app_config()).expect("config should serialize");

        assert!(validate_imported_config(content).is_ok());
    }

    #[test]
    fn imported_config_rejects_malformed_or_incomplete_content() {
        assert!(validate_imported_config("not json".into()).is_err());
        assert!(validate_imported_config(r#"{"version": 1}"#.into()).is_err());
    }

    #[test]
    fn imported_config_rejects_a_newer_format_version() {
        let mut value =
            serde_json::to_value(default_app_config()).expect("config should serialize");
        value["version"] = serde_json::json!(CURRENT_CONFIG_VERSION + 1);

        let error = validate_imported_config(value.to_string()).unwrap_err();

        assert!(error.contains("版本"));
    }

    #[test]
    fn disabled_scope_does_not_block_duplicate_validation() {
        let mut config = default_app_config();
        let group = config
            .targets
            .iter_mut()
            .find(|target| target.kind == "group")
            .expect("group target should exist");
        group.enabled = false;
        let duplicate = group.bindings[0].clone();
        group.bindings.push(duplicate);

        assert!(validate_enabled_binding_duplicates(&config).is_ok());
    }

    #[test]
    fn mouse_validation_normalizes_lowercase_steps() {
        let mut config = default_app_config();
        let global = config
            .targets
            .iter_mut()
            .find(|target| target.kind == "global")
            .expect("global target should exist");
        global.bindings.retain(|binding| binding.enabled);
        global.bindings[0].gesture.trigger = "R".into();
        global.bindings[0].gesture.steps = vec![" l ".into()];

        assert!(validate_enabled_binding_duplicates(&config).is_ok());
    }
}
