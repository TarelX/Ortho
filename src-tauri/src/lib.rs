mod composer;
mod models;
mod platform;
mod pose_ai;
mod psd_writer;
mod updater;
mod vision;

use models::AnalyzedImage;
use rayon::prelude::*;
use std::path::Path;

fn is_supported_image(path: &Path) -> bool {
    path.extension()
        .and_then(|s| s.to_str())
        .map(|ext| {
            matches!(
                ext.to_ascii_lowercase().as_str(),
                "png" | "jpg" | "jpeg" | "webp" | "bmp" | "tif" | "tiff"
            )
        })
        .unwrap_or(false)
}

fn collect_images_from_dir(dir: &Path, depth: u8, out: &mut Vec<String>) {
    if depth == 0 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut sub_paths: Vec<std::path::PathBuf> = entries
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .collect();
    sub_paths.sort();

    for p in sub_paths {
        let hidden = p
            .file_name()
            .and_then(|n| n.to_str())
            .map(|s| s.starts_with('.'))
            .unwrap_or(false);
        if hidden {
            continue;
        }
        if p.is_file() && is_supported_image(&p) {
            out.push(p.to_string_lossy().to_string());
        } else if p.is_dir() {
            collect_images_from_dir(&p, depth - 1, out);
        }
    }
}

/// 将用户拖入或选择的混合路径（文件 + 多个角色文件夹）展开为有序图片文件路径列表
#[tauri::command]
fn expand_image_paths(paths: Vec<String>) -> Vec<String> {
    let mut out = Vec::new();
    for raw in paths {
        let p = Path::new(&raw);
        if p.is_file() && is_supported_image(p) {
            out.push(raw);
        } else if p.is_dir() {
            collect_images_from_dir(p, 3, &mut out);
        }
    }
    out
}

#[tauri::command]
async fn analyze_images(paths: Vec<String>) -> Result<Vec<AnalyzedImage>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        paths
            .par_iter()
            .map(|p| vision::analyze_single_image(p))
            .collect::<Result<Vec<_>, String>>()
    })
    .await
    .map_err(|e| format!("后台分析任务异常: {}", e))?
}

#[tauri::command]
fn reveal_in_folder(path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(format!("/select,{}", path.replace('/', "\\")))
            .spawn()
            .map_err(|e| format!("打开文件夹失败: {}", e))?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .args(["-R", &path])
            .spawn()
            .map_err(|e| format!("打开文件夹失败: {}", e))?;
    }
    #[cfg(target_os = "linux")]
    {
        if let Some(parent) = std::path::Path::new(&path).parent() {
            std::process::Command::new("xdg-open")
                .arg(parent)
                .spawn()
                .map_err(|e| format!("打开文件夹失败: {}", e))?;
        }
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            expand_image_paths,
            analyze_images,
            reveal_in_folder,
            platform::platform_get_config,
            platform::platform_get_captcha,
            platform::platform_send_login_sms,
            platform::platform_login_sms,
            platform::platform_login_password,
            platform::platform_logout,
            platform::platform_get_profile,
            platform::platform_get_balance,
            platform::platform_get_pricing,
            platform::platform_get_recharge_list,
            platform::platform_create_recharge_order,
            platform::platform_query_order_status,
            platform::platform_open_cashier_window,
            platform::platform_close_cashier_window,
            platform::export_sheet_billed,
            platform::export_batch_billed,
            updater::ortho_get_app_version,
            updater::ortho_check_update,
            updater::ortho_install_update
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
