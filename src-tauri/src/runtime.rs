#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::{
    env, fs,
    path::{Path, PathBuf},
    process::{Child, Command},
    time::Duration,
};

use crate::AppState;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub(crate) fn hide_console_window(cmd: &mut Command) {
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(any(not(debug_assertions), test))]
fn packaged_resource_root(executable: &Path) -> Result<PathBuf, String> {
    executable
        .parent()
        .map(|dir| dir.join("resources"))
        .ok_or_else(|| "無法取得 Conductor 執行檔所在目錄".to_string())
}

#[cfg(debug_assertions)]
fn resource_root() -> Result<PathBuf, String> {
    Ok(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(".."))
}

#[cfg(not(debug_assertions))]
fn resource_root() -> Result<PathBuf, String> {
    let executable = env::current_exe().map_err(|e| e.to_string())?;
    packaged_resource_root(&executable)
}

fn resource_path(root: &Path, relative_path: &str, missing: &str) -> Result<PathBuf, String> {
    let path = root.join(relative_path);
    if path.is_file() {
        return Ok(path);
    }
    Err(missing.into())
}

pub(crate) fn autohotkey_exe_path() -> Result<PathBuf, String> {
    resource_path(
        &resource_root()?,
        "vendor/autohotkey/AutoHotkey64.exe",
        "隨附的 AutoHotkey64.exe 不存在",
    )
}

pub(crate) fn gesture_engine_template_path() -> Result<PathBuf, String> {
    resource_path(
        &resource_root()?,
        "engine/GestureEngine.ahk",
        "隨附的 GestureEngine.ahk 不存在",
    )
}

pub(crate) fn stop_active_engine(state: &AppState) -> Result<(), String> {
    let mut active_engine = state
        .engine_process
        .lock()
        .map_err(|_| "無法取得手勢引擎行程控制權".to_string())?;
    let Some(process) = active_engine.as_mut() else {
        return Ok(());
    };

    if process
        .try_wait()
        .map_err(|error| error.to_string())?
        .is_none()
    {
        process
            .kill()
            .map_err(|error| format!("無法停止舊的手勢引擎: {error}"))?;
        process.wait().map_err(|error| error.to_string())?;
    }
    *active_engine = None;
    Ok(())
}

const RUNTIME_ENGINE_NAME: &str = "GestureEngine.ahk";
pub(crate) const RUNTIME_SCRIPT_NAME: &str = "ActiveGestures.ahk";

pub(crate) fn replace_file(prepared: &Path, target: &Path) -> Result<(), String> {
    fs::rename(prepared, target).map_err(|e| format!("無法替換 {}: {e}", target.display()))
}

pub(crate) fn deploy_runtime_pair(
    runtime_dir: &Path,
    source_engine: &Path,
    script_content: &str,
) -> Result<(), String> {
    let manifest = runtime_dir.join("rollback.json");
    if manifest.exists() {
        fs::remove_file(&manifest).map_err(|e| e.to_string())?;
    }
    let engine = runtime_dir.join(RUNTIME_ENGINE_NAME);
    let script = runtime_dir.join(RUNTIME_SCRIPT_NAME);
    let prepared_engine = runtime_dir.join("GestureEngine.ahk.new");
    let prepared_script = runtime_dir.join("ActiveGestures.ahk.new");

    for stale in [&prepared_engine, &prepared_script] {
        if stale.exists() {
            fs::remove_file(stale).map_err(|e| e.to_string())?;
        }
    }

    fs::copy(source_engine, &prepared_engine).map_err(|e| e.to_string())?;
    fs::write(&prepared_script, script_content).map_err(|e| e.to_string())?;

    let previous = [engine.exists(), script.exists()];
    for (current, backup) in [
        (&engine, runtime_dir.join("GestureEngine.ahk.bak")),
        (&script, runtime_dir.join("ActiveGestures.ahk.bak")),
    ] {
        if current.exists() {
            fs::copy(current, &backup).map_err(|e| e.to_string())?;
        }
    }
    fs::write(
        &manifest,
        serde_json::to_vec(&previous).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;

    replace_file(&prepared_engine, &engine)?;
    replace_file(&prepared_script, &script)
}

fn restore_runtime_pair(runtime_dir: &Path) -> Result<bool, String> {
    let manifest = runtime_dir.join("rollback.json");
    if !manifest.exists() {
        return Ok(false);
    }
    let previous: [bool; 2] =
        serde_json::from_slice(&fs::read(&manifest).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
    let files = [
        (RUNTIME_ENGINE_NAME, "GestureEngine.ahk.bak"),
        (RUNTIME_SCRIPT_NAME, "ActiveGestures.ahk.bak"),
    ];
    for (index, (_, backup)) in files.iter().enumerate() {
        if previous[index] && !runtime_dir.join(backup).is_file() {
            return Err(format!("回滾備份不完整：{backup}"));
        }
    }
    for (index, (name, backup_name)) in files.iter().enumerate() {
        let backup = runtime_dir.join(backup_name);
        if previous[index] {
            fs::copy(&backup, runtime_dir.join(name)).map_err(|e| e.to_string())?;
        } else if runtime_dir.join(name).exists() {
            fs::remove_file(runtime_dir.join(name)).map_err(|e| e.to_string())?;
        }
    }
    Ok(previous.iter().all(|exists| *exists))
}

pub(crate) fn start_engine(
    ahk_exe: &Path,
    runtime_dir: &Path,
    script_path: &Path,
) -> Result<Child, String> {
    let mut cmd = Command::new(ahk_exe);
    hide_console_window(&mut cmd);
    let mut process = cmd
        .current_dir(runtime_dir)
        .arg(script_path)
        .spawn()
        .map_err(|e| format!("啟動手勢引擎失敗: {e}"))?;

    // A successful spawn is not proof the script kept running; the engine can
    // exit immediately on a runtime error, so confirm it survives startup.
    std::thread::sleep(Duration::from_millis(400));
    match process.try_wait() {
        Ok(None) => Ok(process),
        Ok(Some(status)) => Err(format!("手勢引擎啟動後立即結束（{status}）")),
        Err(error) => {
            let _ = process.kill();
            let _ = process.wait();
            Err(format!("無法確認手勢引擎狀態: {error}"))
        }
    }
}

pub(crate) fn try_restart_previous_engine(
    ahk_exe: &Path,
    runtime_dir: &Path,
    script_path: &Path,
) -> Result<Option<Child>, String> {
    if !restore_runtime_pair(runtime_dir)? {
        return Ok(None);
    }
    start_engine(ahk_exe, runtime_dir, script_path).map(Some)
}

/// Runs AutoHotkey in validation mode and reports any syntax diagnostics.
fn validate_script(ahk_exe: &Path, script_path: &Path) -> Result<(), String> {
    let mut cmd = Command::new(ahk_exe);
    hide_console_window(&mut cmd);
    let output = cmd
        .arg("/ErrorStdOut")
        .arg("/validate")
        .arg(script_path)
        .output()
        .map_err(|e| format!("無法啟動 AutoHotkey 進行語法檢查: {e}"))?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    let diagnostics = format!("{}{}", stdout.trim(), stderr.trim());

    if output.status.success() && diagnostics.is_empty() {
        return Ok(());
    }
    Err(format!("產生的 AHK 腳本語法錯誤:\n{}", diagnostics))
}

/// Validates a paired engine and generated script in a temporary directory so a
/// failed validation never reaches the live config or runtime files.
pub(crate) fn stage_and_validate_script(
    ahk_exe: &Path,
    source_engine: &Path,
    script_content: &str,
    revision: u64,
) -> Result<(), String> {
    let staging_dir =
        env::temp_dir().join(format!("conductor-apply-{}-{revision}", std::process::id()));
    if staging_dir.exists() {
        fs::remove_dir_all(&staging_dir).map_err(|e| e.to_string())?;
    }
    fs::create_dir_all(&staging_dir).map_err(|e| e.to_string())?;

    let staged_engine = staging_dir.join("GestureEngine.ahk");
    let staged_script = staging_dir.join("ActiveGestures.ahk");

    let result = fs::copy(source_engine, &staged_engine)
        .map_err(|e| e.to_string())
        .and_then(|_| fs::write(&staged_script, script_content).map_err(|e| e.to_string()))
        .and_then(|_| validate_script(ahk_exe, &staged_script));

    let _ = fs::remove_dir_all(&staging_dir);
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn packaged_resources_resolve_only_inside_resources_beside_the_executable() {
        let timestamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let portable = env::temp_dir().join(format!("conductor-resources-{timestamp}"));
        let root = packaged_resource_root(&portable.join("Conductor.exe")).unwrap();
        assert_eq!(root, portable.join("resources"));

        for relative in [
            "vendor/autohotkey/AutoHotkey64.exe",
            "engine/GestureEngine.ahk",
        ] {
            let wrong_path = portable.join(relative);
            fs::create_dir_all(wrong_path.parent().unwrap()).unwrap();
            fs::write(wrong_path, "").unwrap();
            assert_eq!(
                resource_path(&root, relative, "missing"),
                Err("missing".into())
            );

            let bundled = root.join(relative);
            fs::create_dir_all(bundled.parent().unwrap()).unwrap();
            fs::write(&bundled, "").unwrap();
            assert_eq!(resource_path(&root, relative, "missing"), Ok(bundled));
        }

        fs::remove_dir_all(portable).unwrap();
    }

    #[cfg(debug_assertions)]
    #[test]
    fn debug_resource_paths_use_the_repository() {
        let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
        assert_eq!(
            autohotkey_exe_path().unwrap(),
            source.join("vendor/autohotkey/AutoHotkey64.exe")
        );
        assert_eq!(
            gesture_engine_template_path().unwrap(),
            source.join("engine/GestureEngine.ahk")
        );
    }

    #[cfg(not(debug_assertions))]
    #[test]
    fn release_resource_root_uses_the_running_executable() {
        let executable = env::current_exe().unwrap();
        assert_eq!(
            resource_root().unwrap(),
            executable.parent().unwrap().join("resources")
        );
    }

    #[test]
    fn staging_directory_is_removed_when_validation_cannot_start() {
        let revision = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock should be after Unix epoch")
            .as_nanos() as u64;
        let engine_path = env::temp_dir().join(format!("conductor-staging-engine-{revision}.ahk"));
        fs::write(&engine_path, "; engine stub").expect("engine stub should be written");
        let missing_exe = env::temp_dir().join(format!("conductor-missing-ahk-{revision}.exe"));

        let result =
            stage_and_validate_script(&missing_exe, &engine_path, "; script stub", revision);

        assert!(result.is_err());
        assert!(!env::temp_dir()
            .join(format!("conductor-apply-{}-{revision}", std::process::id()))
            .exists());
        fs::remove_file(engine_path).expect("engine stub should be removed");
    }

    #[test]
    fn replace_file_overwrites_an_existing_target() {
        let revision = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock should be after Unix epoch")
            .as_nanos();
        let dir = env::temp_dir().join(format!("conductor-replace-test-{revision}"));
        fs::create_dir_all(&dir).expect("test directory should be created");
        let prepared = dir.join("prepared.txt");
        let target = dir.join("target.txt");
        fs::write(&prepared, "new").expect("prepared file should be written");
        fs::write(&target, "old").expect("target file should be written");

        replace_file(&prepared, &target).expect("replace should succeed");

        assert_eq!(fs::read_to_string(&target).unwrap(), "new");
        assert!(!prepared.exists());
        fs::remove_dir_all(dir).expect("test directory should be removed");
    }

    #[test]
    fn deploy_keeps_backups_and_restore_brings_the_previous_pair_back() {
        let revision = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock should be after Unix epoch")
            .as_nanos();
        let dir = env::temp_dir().join(format!("conductor-deploy-test-{revision}"));
        let runtime = dir.join("runtime");
        fs::create_dir_all(&runtime).expect("runtime directory should be created");
        let source_engine = dir.join("source-engine.ahk");
        fs::write(&source_engine, "new-engine").expect("source engine should be written");
        fs::write(runtime.join("GestureEngine.ahk"), "old-engine")
            .expect("old engine should be written");
        fs::write(runtime.join("ActiveGestures.ahk"), "old-script")
            .expect("old script should be written");

        deploy_runtime_pair(&runtime, &source_engine, "new-script").expect("deploy should succeed");

        assert_eq!(
            fs::read_to_string(runtime.join("GestureEngine.ahk")).unwrap(),
            "new-engine"
        );
        assert_eq!(
            fs::read_to_string(runtime.join("ActiveGestures.ahk")).unwrap(),
            "new-script"
        );
        assert!(runtime.join("GestureEngine.ahk.bak").exists());
        assert!(runtime.join("ActiveGestures.ahk.bak").exists());

        assert!(restore_runtime_pair(&runtime).expect("restore should succeed"));

        assert_eq!(
            fs::read_to_string(runtime.join("GestureEngine.ahk")).unwrap(),
            "old-engine"
        );
        assert_eq!(
            fs::read_to_string(runtime.join("ActiveGestures.ahk")).unwrap(),
            "old-script"
        );
        fs::remove_dir_all(dir).expect("test directory should be removed");
    }

    #[test]
    fn restore_reports_when_no_previous_pair_exists() {
        let revision = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock should be after Unix epoch")
            .as_nanos();
        let dir = env::temp_dir().join(format!("conductor-restore-test-{revision}"));
        fs::create_dir_all(&dir).expect("test directory should be created");

        assert!(!restore_runtime_pair(&dir).expect("restore should succeed"));

        fs::remove_dir_all(dir).expect("test directory should be removed");
    }

    #[test]
    fn restore_rejects_incomplete_backup_before_changing_live_files() {
        let dir = env::temp_dir().join(format!(
            "conductor-incomplete-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("rollback.json"), "[true,true]").unwrap();
        fs::write(dir.join("GestureEngine.ahk.bak"), "old-engine").unwrap();
        fs::write(dir.join("GestureEngine.ahk"), "live-engine").unwrap();
        assert!(restore_runtime_pair(&dir).is_err());
        assert_eq!(
            fs::read_to_string(dir.join("GestureEngine.ahk")).unwrap(),
            "live-engine"
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn failed_backup_does_not_deploy_or_restore_stale_files() {
        let dir = env::temp_dir().join(format!(
            "conductor-backup-fail-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("GestureEngine.ahk"), "live-engine").unwrap();
        fs::write(dir.join("ActiveGestures.ahk"), "live-script").unwrap();
        fs::write(dir.join("rollback.json"), "[true,true]").unwrap();
        fs::create_dir(dir.join("ActiveGestures.ahk.bak")).unwrap();
        let source = dir.join("source.ahk");
        fs::write(&source, "new-engine").unwrap();
        assert!(deploy_runtime_pair(&dir, &source, "new-script").is_err());
        assert!(!restore_runtime_pair(&dir).unwrap());
        assert_eq!(
            fs::read_to_string(dir.join("GestureEngine.ahk")).unwrap(),
            "live-engine"
        );
        assert_eq!(
            fs::read_to_string(dir.join("ActiveGestures.ahk")).unwrap(),
            "live-script"
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn first_deployment_rollback_removes_new_files_without_claiming_previous_engine() {
        let dir = env::temp_dir().join(format!(
            "conductor-first-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        let source = dir.join("source.ahk");
        fs::write(&source, "new-engine").unwrap();
        deploy_runtime_pair(&dir, &source, "new-script").unwrap();
        assert!(!restore_runtime_pair(&dir).unwrap());
        assert!(!dir.join("GestureEngine.ahk").exists());
        assert!(!dir.join("ActiveGestures.ahk").exists());
        fs::remove_dir_all(dir).unwrap();
    }
}
