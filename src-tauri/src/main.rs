mod commands;
mod database;
mod duplicate_finder;
mod file_metadata;
mod file_operations;
mod forget_score;
mod history;
mod preview;
mod project_detector;
mod recommendations;
mod scanner;
mod security;
mod settings;
mod similarity;
mod statistics;
mod thumbnail_generator;
mod trash_manager;
#[cfg(feature = "desktop")]
fn main() {
    let state = commands::App::new(settings::Paths::system().expect("XDG")).expect("SQLite");
    tauri::Builder::default()
        .manage(std::sync::Arc::new(state))
        .invoke_handler(tauri::generate_handler![commands::request])
        .run(tauri::generate_context!())
        .expect("ForgetMe");
}
#[cfg(not(feature = "desktop"))]
fn main() {}
#[cfg(test)]
mod tests;
