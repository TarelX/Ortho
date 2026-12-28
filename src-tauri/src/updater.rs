use crate::platform;
use semver::Version;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::{Update, UpdaterExt};

static PENDING_UPDATE: OnceLock<Mutex<Option<Update>>> = OnceLock::new();

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub has_update: bool,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub notes: Option<String>,
    pub pub_date: Option<String>,
    pub force_update: bool,
    pub download_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateProgressPayload {
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    percent: Option<u8>,
    phase: String,
}

#[derive(Debug, Default)]
struct ExtraUpdateMeta {
    force_update: bool,
    min_supported_version: Option<String>,
    download_url: Option<String>,
    pub_date: Option<String>,
}

fn fetch_extra_meta(api_base: &str) -> ExtraUpdateMeta {
    let url = format!("{}/c/o/ortho/update/info", api_base);
    let Ok(client) = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
    else {
        return ExtraUpdateMeta::default();
    };
    let Ok(resp) = client.get(&url).send() else {
        return ExtraUpdateMeta::default();
    };
    let Ok(parsed) = resp.json::<Value>() else {
        return ExtraUpdateMeta::default();
    };
    let Some(data) = parsed.get("data").filter(|d| d.is_object()) else {
        return ExtraUpdateMeta::default();
    };
    ExtraUpdateMeta {
        force_update: data
            .get("forceUpdate")
            .and_then(|v| v.as_bool())
            .unwrap_or(false),
        min_supported_version: data
            .get("minSupportedVersion")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        download_url: data
            .get("downloadUrl")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        pub_date: data
            .get("pubDate")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
    }
}

fn is_below_min_version(current: &str, min_supported: Option<&str>) -> bool {
    let Some(min_s) = min_supported else {
        return false;
    };
    match (Version::parse(current.trim()), Version::parse(min_s.trim())) {
        (Ok(cur), Ok(min_v)) => cur < min_v,
        _ => false,
    }
}

#[tauri::command]
pub fn ortho_get_app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

/// 检查构面桌面端是否有新版本（动态适配当前 api_base，支持测试服与正式服）
#[tauri::command]
pub async fn ortho_check_update(app: AppHandle) -> Result<UpdateCheckResult, String> {
    let current_version = app.package_info().version.to_string();
    let api_base = platform::resolve_runtime_api_base();
    let manifest_url_str = format!("{}/c/o/ortho/update/manifest", api_base);
    let manifest_url = manifest_url_str
        .parse::<tauri::Url>()
        .map_err(|e| format!("更新清单地址解析失败: {}", e))?;

    let updater = app
        .updater_builder()
        .endpoints(vec![manifest_url])
        .map_err(|e| format!("初始化更新器失败: {}", e))?
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("构建更新器失败: {}", e))?;

    let maybe_update = updater
        .check()
        .await
        .map_err(|e| format!("检查更新失败: {}", e))?;

    let api_base_clone = api_base.clone();
    let meta = tauri::async_runtime::spawn_blocking(move || fetch_extra_meta(&api_base_clone))
        .await
        .unwrap_or_default();

    let Some(update) = maybe_update else {
        if let Some(lock) = PENDING_UPDATE.get() {
            if let Ok(mut g) = lock.lock() {
                *g = None;
            }
        }
        return Ok(UpdateCheckResult {
            has_update: false,
            current_version,
            latest_version: None,
            notes: None,
            pub_date: None,
            force_update: false,
            download_url: meta.download_url,
        });
    };

    let latest_version = update.version.clone();
    let notes = update.body.clone();
    let force_update = meta.force_update
        || is_below_min_version(&current_version, meta.min_supported_version.as_deref());

    let lock = PENDING_UPDATE.get_or_init(|| Mutex::new(None));
    if let Ok(mut guard) = lock.lock() {
        *guard = Some(update);
    }

    Ok(UpdateCheckResult {
        has_update: true,
        current_version,
        latest_version: Some(latest_version),
        notes,
        pub_date: meta.pub_date,
        force_update,
        download_url: meta.download_url,
    })
}

/// 下载校验签名并静默安装更新包，完成后自动重启应用
#[tauri::command]
pub async fn ortho_install_update(app: AppHandle) -> Result<(), String> {
    let cached = PENDING_UPDATE
        .get()
        .and_then(|l| l.lock().ok())
        .and_then(|mut g| g.take());

    let update = match cached {
        Some(u) => u,
        None => {
            let api_base = platform::resolve_runtime_api_base();
            let manifest_url = format!("{}/c/o/ortho/update/manifest", api_base)
                .parse::<tauri::Url>()
                .map_err(|e| format!("更新清单地址解析失败: {}", e))?;
            let updater = app
                .updater_builder()
                .endpoints(vec![manifest_url])
                .map_err(|e| format!("初始化更新器失败: {}", e))?
                .build()
                .map_err(|e| format!("构建更新器失败: {}", e))?;
            updater
                .check()
                .await
                .map_err(|e| format!("重新获取更新信息失败: {}", e))?
                .ok_or_else(|| "当前已是最新版本".to_string())?
        }
    };

    let app_for_chunk = app.clone();
    let app_for_finish = app.clone();
    let mut downloaded: u64 = 0;

    update
        .download_and_install(
            move |chunk_len, content_len| {
                downloaded = downloaded.saturating_add(chunk_len as u64);
                let pct = content_len
                    .filter(|&total| total > 0)
                    .map(|total| ((downloaded.saturating_mul(100)) / total).min(100) as u8);
                let _ = app_for_chunk.emit(
                    "ortho-update-progress",
                    UpdateProgressPayload {
                        downloaded_bytes: downloaded,
                        total_bytes: content_len,
                        percent: pct,
                        phase: "downloading".to_string(),
                    },
                );
            },
            move || {
                let _ = app_for_finish.emit(
                    "ortho-update-progress",
                    UpdateProgressPayload {
                        downloaded_bytes: 0,
                        total_bytes: None,
                        percent: Some(100),
                        phase: "installing".to_string(),
                    },
                );
            },
        )
        .await
        .map_err(|e| format!("下载或安装更新失败: {}", e))?;

    app.restart();
}
