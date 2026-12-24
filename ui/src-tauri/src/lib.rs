mod awai_apps;
fn journal_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    use tauri::Manager;
    Ok(app.path().app_data_dir().map_err(|_| "journal-io-failed")?.join("journal"))
}
#[tauri::command]
async fn awai_journal_read(app: tauri::AppHandle) -> Result<Option<String>, String> {
    awai_journal::read(&journal_dir(&app)?)
}
/// Returns only after the journal is on disk (AWAI-4391).
#[tauri::command]
async fn awai_journal_write(app: tauri::AppHandle, journal: String) -> Result<(), String> {
    awai_journal::write(&journal_dir(&app)?, &journal)
}
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .runtime(tauri_runtime_wry::Wry::default())
        .plugin(tauri::plugin::Builder::<tauri::DynRuntime, ()>::new("awai-shell").setup(|_app, _api| {
            #[cfg(target_os = "android")]
            {
                use tauri::Manager;
                let apps = _api.register_android_plugin("network.awai.shell", "AwaiAppsPlugin")?;
                _app.manage(awai_apps::AwaiApps(apps));
            }
            Ok(())
        }).build())
        .invoke_handler(tauri::generate_handler![awai_apps::awai_open_object, awai_apps::awai_pick_person, awai_apps::awai_incoming_object, awai_journal_read, awai_journal_write])
        .run(tauri::generate_context!())
        .expect("Yoro initialization failed");
}
