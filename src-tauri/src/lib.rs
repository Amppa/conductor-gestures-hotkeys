pub mod commands;
pub mod config;
pub mod generator;
mod runtime;
pub mod tray;

use std::{
    process::Child,
    sync::{atomic::AtomicBool, Mutex},
};
use tauri::WindowEvent;
use tauri_plugin_autostart::MacosLauncher;

const BACKGROUND_ARG: &str = "--background";

fn has_background_arg<I, S>(args: I) -> bool
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter().any(|arg| arg.as_ref() == BACKGROUND_ARG)
}

pub struct AppState {
    pub paused: AtomicBool,
    pub config_load_failed: AtomicBool,
    pub engine_apply_failed: AtomicBool,
    pub engine_process: Mutex<Option<Child>>,
    pub apply_lock: Mutex<()>,
    pub pause_item: Mutex<Option<tauri::menu::MenuItem<tauri::Wry>>>,
}

pub fn run() {
    tauri::Builder::default()
        .manage(AppState {
            paused: AtomicBool::new(false),
            config_load_failed: AtomicBool::new(false),
            engine_apply_failed: AtomicBool::new(false),
            engine_process: Mutex::new(None),
            apply_lock: Mutex::new(()),
            pause_item: Mutex::new(None),
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![BACKGROUND_ARG]),
        ))
        .setup(|app| {
            // A pause or recording flag from a previous session must not start the engine paused.
            commands::write_pause_flag(app.handle(), false).map_err(std::io::Error::other)?;
            commands::write_recording_flag(app.handle(), false).map_err(std::io::Error::other)?;
            tray::setup_tray(app.handle())?;

            // Main window starts hidden in tauri.conf.json to prevent startup flicker.
            if !has_background_arg(std::env::args().skip(1)) {
                tray::show_main_window(app.handle());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                // Minimize to tray instead of exiting
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::load_config,
            commands::validate_imported_config,
            commands::save_config,
            commands::apply_config,
            commands::recover_config,
            commands::get_runtime_status,
            commands::get_running_processes,
            commands::autostart_enabled,
            commands::set_autostart,
            commands::is_engine_paused,
            commands::set_engine_paused,
            commands::set_recording_pause,
            commands::export_config_dialog,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Conductor");
}

#[cfg(test)]
mod tests {
    use super::{has_background_arg, BACKGROUND_ARG};

    #[test]
    fn detects_background_launch_arg() {
        assert!(has_background_arg([BACKGROUND_ARG]));
        assert!(has_background_arg(["--other", BACKGROUND_ARG]));
    }

    #[test]
    fn ignores_non_background_args() {
        assert!(!has_background_arg(Vec::<&str>::new()));
        assert!(!has_background_arg(["--minimized", "--background=false"]));
    }
}
