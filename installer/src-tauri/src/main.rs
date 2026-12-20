#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod cli;
mod consts;
mod download;
mod events;
mod extract;
mod flows;
mod integration;
mod logging;
mod manifest;
mod native_host;
mod paths;
mod process;
mod swap;
mod verify;

use cli::{CliArgs, Mode};
use flows::{AppState, FlowOutcome, InstallOpts, StateInfo, UninstallOpts};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::{AppHandle, Manager, RunEvent, State};

#[tauri::command]
async fn get_state(state: State<'_, Arc<AppState>>) -> Result<StateInfo, String> {
    flows::get_state_info(&state.args)
        .await
        .map_err(|error| format!("{error:#}"))
}

#[tauri::command]
async fn start_install(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    opts: InstallOpts,
) -> Result<FlowOutcome, String> {
    let state = state.inner().clone();
    flows::run_install(state, Some(app), opts)
        .await
        .map_err(|error| format!("{error:#}"))
}

#[tauri::command]
async fn start_update(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<FlowOutcome, String> {
    let state = state.inner().clone();
    flows::run_update(state, Some(app))
        .await
        .map_err(|error| format!("{error:#}"))
}

#[tauri::command]
async fn start_uninstall(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    opts: UninstallOpts,
) -> Result<FlowOutcome, String> {
    let state = state.inner().clone();
    flows::run_uninstall(state, Some(app), Some(opts))
        .await
        .map_err(|error| format!("{error:#}"))
}

#[tauri::command]
fn cancel(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    state.cancel.store(true, Ordering::SeqCst);
    logging::write_line("Cancel requested");
    Ok(())
}

#[tauri::command]
fn launch_app() -> Result<(), String> {
    let exe = paths::app_exe(&paths::install_dir());
    if !exe.exists() {
        return Err("Velox Downloader is not installed".to_string());
    }
    integration::launch_app(&exe).map_err(|error| format!("{error:#}"))
}

#[tauri::command]
fn get_logs() -> Vec<String> {
    flows::get_logs()
}

#[cfg(target_os = "windows")]
fn schedule_cleanup(args: &CliArgs) {
    if let Some(dir) = &args.cleanup_dir {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let command = format!(
            "ping -n 3 127.0.0.1 > nul & rmdir /s /q \"{}\"",
            dir.display()
        );
        let _ = std::process::Command::new("cmd")
            .args(["/C", &command])
            .current_dir(std::env::temp_dir())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
    }
}

#[cfg(not(target_os = "windows"))]
fn schedule_cleanup(_args: &CliArgs) {}

#[cfg(target_os = "windows")]
fn relocate_if_needed(args: &CliArgs) -> anyhow::Result<Option<i32>> {
    use std::os::windows::process::CommandExt;
    if args.relocated || (!args.update && !args.uninstall) {
        return Ok(None);
    }
    let exe = std::env::current_exe()?;
    let install_dir = paths::install_dir();
    if !process::path_is_inside(&exe, &install_dir) {
        return Ok(None);
    }

    let temp_dir = std::env::temp_dir().join(format!("velox-setup-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&temp_dir);
    std::fs::create_dir_all(&temp_dir)?;
    let target = temp_dir.join(exe.file_name().unwrap_or_default());
    std::fs::copy(&exe, &target)?;

    let mut command = std::process::Command::new(&target);
    command.args(std::env::args().skip(1));
    command.arg("--relocated");
    command.arg("--cleanup-dir").arg(&temp_dir);
    // Never inherit a working directory inside the install folder: Windows keeps
    // a handle on it and blocks renaming the folder during the update swap.
    command.current_dir(&temp_dir);

    if args.silent {
        let status = command.status()?;
        Ok(Some(status.code().unwrap_or(1)))
    } else {
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        command.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
        command.spawn()?;
        Ok(Some(0))
    }
}

#[cfg(not(target_os = "windows"))]
fn relocate_if_needed(_args: &CliArgs) -> anyhow::Result<Option<i32>> {
    Ok(None)
}

fn ensure_cwd_outside_install_dir() {
    let Ok(cwd) = std::env::current_dir() else {
        return;
    };
    if process::path_is_inside(&cwd, &paths::install_dir()) {
        let _ = std::env::set_current_dir(std::env::temp_dir());
    }
}

fn run_silent(state: Arc<AppState>, args: &CliArgs) -> i32 {
    let runtime = match tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
    {
        Ok(runtime) => runtime,
        Err(error) => {
            eprintln!("Cannot start runtime: {error}");
            return 1;
        }
    };
    let result = runtime.block_on(async {
        match args.mode() {
            Mode::Uninstall => flows::run_uninstall(state.clone(), None, None).await,
            Mode::Update => flows::run_update(state.clone(), None).await,
            Mode::Default => {
                let opts = InstallOpts {
                    create_desktop_shortcut: true,
                    launch_after: args.launch,
                };
                flows::run_install(state.clone(), None, opts).await
            }
        }
    });
    match result {
        Ok(_) => 0,
        Err(error) => {
            let message = format!("{error:#}");
            logging::write_line(format!("ERROR: {message}"));
            eprintln!("{message}");
            1
        }
    }
}

fn main() {
    ensure_cwd_outside_install_dir();
    let args = CliArgs::parse(std::env::args().skip(1));
    logging::init(&paths::log_file());

    // Restore an interrupted swap before touching anything.
    match swap::recover_orphan(&paths::install_dir()) {
        Ok(true) => logging::write_line("Recovered previous installation from backup"),
        Ok(false) => {}
        Err(error) => logging::write_line(format!("Could not recover backup: {error:#}")),
    }

    match relocate_if_needed(&args) {
        Ok(Some(code)) => {
            schedule_cleanup(&args);
            std::process::exit(code);
        }
        Ok(None) => {}
        Err(error) => {
            let message = format!("{error:#}");
            logging::write_line(format!("Relocation failed: {message}"));
            eprintln!("{message}");
            std::process::exit(1);
        }
    }

    if args.silent {
        let state = AppState::new(args.clone());
        let code = run_silent(state, &args);
        schedule_cleanup(&args);
        std::process::exit(code);
    }

    #[cfg(target_os = "windows")]
    {
        if let Err(error) = integration::windows::ensure_webview2() {
            let message = format!(
                "Velox Setup requires Microsoft Edge WebView2.\n\n{error}\n\nInstall it from https://developer.microsoft.com/microsoft-edge/webview2/ and run Setup again."
            );
            logging::write_line(&message);
            integration::windows::show_native_error(&message);
            std::process::exit(1);
        }
    }

    let cleanup_args = args.clone();
    let state = AppState::new(args);

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            get_state,
            start_install,
            start_update,
            start_uninstall,
            cancel,
            launch_app,
            get_logs
        ])
        .build(tauri::generate_context!())
        .expect("error while building Velox Setup");

    app.run(move |_app_handle, event| {
        if let RunEvent::Exit = event {
            schedule_cleanup(&cleanup_args);
        }
    });
}
