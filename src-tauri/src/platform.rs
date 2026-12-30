use crate::composer;
use crate::models::{ExportRequest, ExportResult};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use ed25519_dalek::{Signature, VerifyingKey};
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
use uuid::Uuid;

/// 默认 MovFlow 生产 API 地址（可在登录弹窗“服务器设置”或 ORTHO_API_BASE 环境变量覆盖）
const DEFAULT_API_BASE: &str = "https://api.movflow.tv/api";

/// 与服务端 application.yml 中 ortho.ticket.private-key-hex 配对的 Ed25519 公钥 (32 字节十六进制)
const ORTHO_TICKET_PUBKEY_HEX: &str =
    "fd24c2f17b7bb58a4da5f2cdb21cf564343f85f456c6f91153498f97a97be13d";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct PersistedAuthState {
    api_base: Option<String>,
    token: Option<String>,
    user_id: Option<i64>,
}

static AUTH_STATE: OnceLock<Mutex<Option<PersistedAuthState>>> = OnceLock::new();
static HTTP_CLIENT: OnceLock<Client> = OnceLock::new();

fn http_client() -> &'static Client {
    HTTP_CLIENT.get_or_init(|| {
        Client::builder()
            .timeout(Duration::from_secs(20))
            .connect_timeout(Duration::from_secs(10))
            .build()
            .expect("failed to build reqwest client")
    })
}

fn state_file_path(app: &AppHandle) -> PathBuf {
    if let Ok(dir) = app.path().app_data_dir() {
        let _ = fs::create_dir_all(&dir);
        return dir.join("platform_auth.json");
    }
    std::env::temp_dir().join("ortho_platform_auth.json")
}

fn normalize_api_base(raw: &str) -> String {
    raw.trim().trim_end_matches('/').to_string()
}

pub fn resolve_runtime_api_base() -> String {
    #[cfg(debug_assertions)]
    {
        let env_base = std::env::var("ORTHO_API_BASE")
            .ok()
            .filter(|s| !s.trim().is_empty());
        return normalize_api_base(env_base.as_deref().unwrap_or(DEFAULT_API_BASE));
    }
    #[cfg(not(debug_assertions))]
    {
        // Release 正式包强制锁定生产域名，防止通过环境变量将登录与定价劫持到本地伪造服务
        normalize_api_base(DEFAULT_API_BASE)
    }
}

fn load_state(app: &AppHandle) -> PersistedAuthState {
    let lock = AUTH_STATE.get_or_init(|| Mutex::new(None));
    let mut guard = lock.lock().unwrap();
    if let Some(st) = guard.as_ref() {
        return st.clone();
    }
    let runtime_base = resolve_runtime_api_base();
    let path = state_file_path(app);
    let mut loaded = fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str::<PersistedAuthState>(&s).ok())
        .unwrap_or_default();
    // 若运行期目标环境变化（例如从正式服切到测试服联调），自动忽略旧环境 token 避免串环境
    if loaded.api_base.as_deref().map(normalize_api_base).as_deref() != Some(runtime_base.as_str()) {
        loaded.token = None;
        loaded.user_id = None;
        loaded.api_base = Some(runtime_base);
    }
    *guard = Some(loaded.clone());
    loaded
}

fn save_state(app: &AppHandle, next: PersistedAuthState) {
    let lock = AUTH_STATE.get_or_init(|| Mutex::new(None));
    let mut guard = lock.lock().unwrap();
    *guard = Some(next.clone());
    let path = state_file_path(app);
    if let Ok(json_str) = serde_json::to_string_pretty(&next) {
        let _ = fs::write(path, json_str);
    }
}

fn clear_token(app: &AppHandle) {
    let mut st = load_state(app);
    st.token = None;
    st.user_id = None;
    save_state(app, st);
}

fn get_api_base(_app: &AppHandle) -> String {
    resolve_runtime_api_base()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformConfig {
    pub has_token: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptchaImageRes {
    pub image_code_id: String,
    pub image: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformUserProfile {
    pub user_id: String,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub nick_name: String,
    pub avatar: Option<String>,
    pub is_member: i32,
    pub level_name: Option<String>,
    pub points_balance: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrthoClientConfig {
    pub watermark_enabled: bool,
    pub watermark_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplatePriceItem {
    pub id: String,
    pub template_id: String,
    pub template_name: String,
    pub description: Option<String>,
    pub points: i64,
    pub sort_order: i32,
    #[serde(default)]
    pub is_default: i32,
    pub status: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RechargeTier {
    pub id: String,
    pub amount: i64,
    pub points: i64,
    pub bonus_points: i64,
    pub tag: Option<String>,
    pub sort_order: Option<i32>,
    pub status: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RechargeListRes {
    pub config_list: Vec<RechargeTier>,
    pub custom_price: Option<i64>,
    pub custom_points: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RechargeOrderRes {
    pub order_no: String,
    pub pay_amount: i64,
    pub counter_url: String,
    pub trade_no: Option<String>,
    pub expire_time: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrderStatusRes {
    pub order_no: String,
    pub pay_status: i32,
    pub pay_amount: Option<i64>,
    pub points: Option<i64>,
    pub bonus_points: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BilledExportResult {
    pub result: ExportResult,
    pub points_charged: i64,
    pub balance_after: i64,
    pub request_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchExportItemInput {
    pub character_name: String,
    pub template_id: String,
    pub request: ExportRequest,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchExportItemOutput {
    pub character_name: String,
    pub result: ExportResult,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BilledBatchExportResult {
    pub items: Vec<BatchExportItemOutput>,
    pub total_elapsed_ms: u128,
    pub points_charged: i64,
    pub balance_after: i64,
    pub request_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct BatchProgressPayload {
    current: usize,
    total: usize,
    character_name: String,
    width: u32,
    height: u32,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConsumeApiData {
    request_id: String,
    total_points: i64,
    balance_after: i64,
    ticket_payload: String,
    ticket_signature: String,
    exp: i64,
}

/// 统一调用后端 API 并解包 MovFlow ApiResult { code, msg, data }
fn api_request(
    app: &AppHandle,
    method: &str,
    path: &str,
    body: Option<Value>,
    require_auth: bool,
) -> Result<Value, String> {
    let state = load_state(app);
    let token = state.token.clone();
    if require_auth && token.as_deref().unwrap_or("").is_empty() {
        return Err("AUTH_REQUIRED:请先登录 MovFlow 账号".to_string());
    }

    let url = format!("{}{}", get_api_base(app), path);
    let client = http_client();
    let mut req = match method {
        "GET" => client.get(&url),
        "POST" => client.post(&url),
        _ => return Err(format!("不支持的 HTTP 方法: {}", method)),
    };

    req = req.header("X-Client-Type", "ortho");
    if let Some(tok) = token.as_deref().filter(|t| !t.is_empty()) {
        req = req.header("Authorization", format!("Bearer {}", tok));
    }
    if let Some(b) = body {
        req = req.json(&b);
    }

    let resp = req
        .send()
        .map_err(|_| "网络连接失败，请检查网络后重试".to_string())?;

    // 捕获后端滑动续签下发的新 token
    if let Some(refreshed) = resp
        .headers()
        .get("token")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
    {
        let mut st = load_state(app);
        if st.token.as_deref() != Some(refreshed.as_str()) {
            st.token = Some(refreshed);
            save_state(app, st);
        }
    }

    let status = resp.status();
    let text = resp
        .text()
        .map_err(|e| format!("读取服务器响应失败: {}", e))?;

    if !status.is_success() {
        if status.as_u16() == 401 {
            clear_token(app);
            return Err("AUTH_REQUIRED:登录已过期，请重新登录".to_string());
        }
        return Err(format!("服务器返回错误 ({}): {}", status.as_u16(), text));
    }

    let parsed: Value = serde_json::from_str(&text)
        .map_err(|e| format!("解析服务器 JSON 失败: {} | 原始响应: {}", e, text))?;

    let code = parsed.get("code").and_then(|v| v.as_i64()).unwrap_or(500);
    let msg = parsed
        .get("msg")
        .and_then(|v| v.as_str())
        .unwrap_or("请求失败")
        .to_string();

    if code == 200 {
        return Ok(parsed.get("data").cloned().unwrap_or(Value::Null));
    }

    if code == 401 || code == 4201 || code == 4209 {
        clear_token(app);
        return Err(format!("AUTH_REQUIRED:{}", msg));
    }
    if code == 4402 {
        return Err(format!("POINTS_NOT_ENOUGH:{}", msg));
    }

    Err(msg)
}

fn value_as_i64(v: Option<&Value>) -> Option<i64> {
    match v {
        Some(Value::Number(n)) => n.as_i64(),
        Some(Value::String(s)) => s.trim().parse::<i64>().ok(),
        _ => None,
    }
}

/// 无损提取 64 位雪花 ID 字符串，避免传给 JS Number 发生 >53bit 精度丢失
fn value_as_id_string(v: Option<&Value>) -> Option<String> {
    match v {
        Some(Value::String(s)) if !s.trim().is_empty() => Some(s.trim().to_string()),
        Some(Value::Number(n)) => Some(n.to_string()),
        _ => None,
    }
}

fn fetch_profile_inner(app: &AppHandle) -> Result<PlatformUserProfile, String> {
    let data = api_request(app, "POST", "/c/userInfo/getUserInfo", None, true)?;
    let user_id_str = value_as_id_string(data.get("userId"))
        .ok_or_else(|| "获取用户信息失败：缺少 userId".to_string())?;
    let user_id_num = user_id_str.parse::<i64>().ok();
    let phone = data.get("phone").and_then(|v| v.as_str()).map(|s| s.to_string());
    let email = data.get("email").and_then(|v| v.as_str()).map(|s| s.to_string());
    let nick_name = data
        .get("nickName")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.to_string())
        .or_else(|| phone.clone())
        .or_else(|| email.clone())
        .unwrap_or_else(|| format!("用户{}", user_id_str));
    let avatar = data.get("avatar").and_then(|v| v.as_str()).map(|s| s.to_string());
    let member_info = data.get("memberInfo");
    let is_member = value_as_i64(member_info.and_then(|m| m.get("isMember"))).unwrap_or(0) as i32;
    let level_name = member_info
        .and_then(|m| m.get("levelName"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let points_balance = value_as_i64(
        data.get("pointsInfo")
            .and_then(|p| p.get("pointsBalance")),
    )
    .unwrap_or(0);

    let mut st = load_state(app);
    st.user_id = user_id_num;
    save_state(app, st);

    Ok(PlatformUserProfile {
        user_id: user_id_str,
        phone,
        email,
        nick_name,
        avatar,
        is_member,
        level_name,
        points_balance,
    })
}

fn hex_to_bytes32(hex: &str) -> Result<[u8; 32], String> {
    let s = hex.trim();
    if s.len() != 64 {
        return Err("内置公钥长度错误".to_string());
    }
    let mut out = [0u8; 32];
    for i in 0..32 {
        out[i] = u8::from_str_radix(&s[i * 2..i * 2 + 2], 16)
            .map_err(|_| "内置公钥格式错误".to_string())?;
    }
    Ok(out)
}

fn verify_export_ticket(
    data: &ConsumeApiData,
    expected_request_id: &str,
    expected_items_canonical: &str,
) -> Result<(), String> {
    // 1. 校验 payload 结构: v1|{requestId}|{userId}|{totalPoints}|{itemsCanonical}|{expUnixSec}
    let parts: Vec<&str> = data.ticket_payload.split('|').collect();
    if parts.len() != 6 || parts[0] != "v1" {
        return Err("导出凭证格式无效".to_string());
    }
    if parts[1] != expected_request_id || data.request_id != expected_request_id {
        return Err("导出凭证请求ID不匹配".to_string());
    }
    if parts[4] != expected_items_canonical {
        return Err("导出凭证模板明细与本次导出不一致".to_string());
    }
    let payload_exp = parts[5]
        .parse::<i64>()
        .map_err(|_| "导出凭证过期时间解析失败".to_string())?;
    if payload_exp != data.exp {
        return Err("导出凭证时间戳不一致".to_string());
    }
    let now_sec = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    // 允许 30 秒客户端时钟微小偏差
    if payload_exp + 30 < now_sec {
        return Err("导出凭证已过期，请重试".to_string());
    }

    // 2. Ed25519 公钥严格验签
    let pub_bytes = hex_to_bytes32(ORTHO_TICKET_PUBKEY_HEX)?;
    let verifying_key = VerifyingKey::from_bytes(&pub_bytes)
        .map_err(|e| format!("初始化导出公钥失败: {}", e))?;
    let sig_bytes = BASE64
        .decode(data.ticket_signature.trim())
        .map_err(|_| "导出凭证签名解码失败".to_string())?;
    let sig_arr: [u8; 64] = sig_bytes
        .try_into()
        .map_err(|_| "导出凭证签名长度非法".to_string())?;
    let signature = Signature::from_bytes(&sig_arr);
    verifying_key
        .verify_strict(data.ticket_payload.as_bytes(), &signature)
        .map_err(|_| "导出凭证验签未通过，拒绝导出".to_string())?;

    Ok(())
}

fn build_canonical_items(counts: &BTreeMap<String, u32>) -> String {
    counts
        .iter()
        .map(|(k, v)| format!("{}:{}", k, v))
        .collect::<Vec<_>>()
        .join(",")
}

fn max_slots_for_template(template_id: &str) -> Option<usize> {
    match template_id.trim() {
        "tri-view-classic" => Some(3),
        "tri-view-pro" => Some(4),
        "sheet-6-compact" => Some(6),
        "sheet-9-square" => Some(9),
        "sheet-10-landscape" => Some(10),
        _ => None,
    }
}

fn validate_template_slot_limit(template_id: &str, request: &ExportRequest) -> Result<(), String> {
    let max_slots = max_slots_for_template(template_id)
        .ok_or_else(|| format!("不支持的设定板模板标识：{}", template_id))?;
    if request.slots.len() > max_slots {
        return Err(format!(
            "导出画格数（{}）超出模板「{}」允许上限（{}）",
            request.slots.len(),
            template_id,
            max_slots
        ));
    }
    Ok(())
}

fn precheck_export_request(req: &ExportRequest) -> Result<(), String> {
    if req.slots.is_empty() {
        return Err("没有可导出的照片槽位".to_string());
    }
    for s in &req.slots {
        if !s.image_path.trim().is_empty() {
            let p = Path::new(&s.image_path);
            if !p.exists() {
                return Err(format!("原图文件不存在：{}", s.image_path));
            }
            fs::File::open(p)
                .map_err(|e| format!("原图文件无法读取（{}）：{}", s.image_path, e))?;
        }
    }
    if let Some(parent) = Path::new(&req.output_path).parent() {
        if !parent.as_os_str().is_empty() {
            if !parent.exists() {
                return Err(format!("输出目录不存在：{}", parent.display()));
            }
            // 扣费前实测目标目录写入权限，最大限度避免扣费后本地写盘失败
            let probe_path = parent.join(format!(".ortho_write_probe_{}.tmp", Uuid::new_v4()));
            fs::write(&probe_path, b"1")
                .map_err(|e| format!("输出目录不可写（{}）：{}", parent.display(), e))?;
            let _ = fs::remove_file(&probe_path);
        }
    }
    Ok(())
}

fn consume_for_export(
    app: &AppHandle,
    request_id: &str,
    export_format: &str,
    counts: &BTreeMap<String, u32>,
) -> Result<ConsumeApiData, String> {
    let items_json: Vec<Value> = counts
        .iter()
        .map(|(tpl_id, cnt)| json!({ "templateId": tpl_id, "count": cnt }))
        .collect();
    let payload = json!({
        "requestId": request_id,
        "exportFormat": export_format,
        "items": items_json,
    });
    let data = api_request(app, "POST", "/c/ortho/export/consume", Some(payload), true)?;
    let parsed: ConsumeApiData = serde_json::from_value(data)
        .map_err(|e| format!("解析扣费响应失败: {}", e))?;
    let canonical = build_canonical_items(counts);
    verify_export_ticket(&parsed, request_id, &canonical)?;
    Ok(parsed)
}

fn try_refund_export(app: &AppHandle, request_id: &str, reason: &str) {
    let body = json!({
        "requestId": request_id,
        "reason": reason,
    });
    let _ = api_request(app, "POST", "/c/ortho/export/refund", Some(body), true);
}

// ==================== Tauri Commands ====================

#[tauri::command]
pub fn platform_get_config(app: AppHandle) -> PlatformConfig {
    let st = load_state(&app);
    PlatformConfig {
        has_token: st.token.as_deref().map(|t| !t.is_empty()).unwrap_or(false),
    }
}

#[tauri::command]
pub async fn platform_get_captcha(app: AppHandle) -> Result<CaptchaImageRes, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let data = api_request(&app, "GET", "/c/o/captchaImage", None, false)?;
        let image_code_id = data
            .get("imageCodeId")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "验证码响应缺少 imageCodeId".to_string())?
            .to_string();
        let image = data
            .get("image")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "验证码响应缺少图片数据".to_string())?
            .to_string();
        Ok(CaptchaImageRes {
            image_code_id,
            image,
        })
    })
    .await
    .map_err(|e| format!("获取图形验证码失败: {}", e))?
}

#[tauri::command]
pub async fn platform_send_login_sms(
    app: AppHandle,
    phone: String,
    validator_code_id: String,
    validator_code: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let body = json!({
            "phone": phone.trim(),
            "validatorCodeId": validator_code_id.trim(),
            "validatorCode": validator_code.trim(),
        });
        api_request(&app, "POST", "/c/o/sendLoginSmsCode", Some(body), false)?;
        Ok(())
    })
    .await
    .map_err(|e| format!("发送短信验证码失败: {}", e))?
}

#[tauri::command]
pub async fn platform_login_sms(
    app: AppHandle,
    phone: String,
    sms_code: String,
) -> Result<PlatformUserProfile, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let body = json!({
            "phone": phone.trim(),
            "smsCode": sms_code.trim(),
            "clientType": "ortho",
        });
        let data = api_request(&app, "POST", "/c/o/loginBySmsCode", Some(body), false)?;
        let token = data
            .get("token")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "登录成功但未返回 token".to_string())?
            .to_string();
        let mut st = load_state(&app);
        st.token = Some(token);
        st.user_id = value_as_i64(data.get("userId"));
        save_state(&app, st);
        fetch_profile_inner(&app)
    })
    .await
    .map_err(|e| format!("短信登录失败: {}", e))?
}

#[tauri::command]
pub async fn platform_login_password(
    app: AppHandle,
    account: String,
    password: String,
) -> Result<PlatformUserProfile, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let trimmed = account.trim();
        let body = if trimmed.contains('@') {
            json!({
                "email": trimmed,
                "password": password,
                "clientType": "ortho",
            })
        } else {
            json!({
                "phone": trimmed,
                "password": password,
                "clientType": "ortho",
            })
        };
        let data = api_request(&app, "POST", "/c/o/login", Some(body), false)?;
        let token = data
            .get("token")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "登录成功但未返回 token".to_string())?
            .to_string();
        let mut st = load_state(&app);
        st.token = Some(token);
        st.user_id = value_as_i64(data.get("userId"));
        save_state(&app, st);
        fetch_profile_inner(&app)
    })
    .await
    .map_err(|e| format!("密码登录失败: {}", e))?
}

#[tauri::command]
pub async fn platform_logout(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _ = api_request(&app, "POST", "/c/o/logout", None, false);
        clear_token(&app);
        Ok(())
    })
    .await
    .map_err(|e| format!("退出登录异常: {}", e))?
}

#[tauri::command]
pub async fn platform_get_profile(app: AppHandle) -> Result<Option<PlatformUserProfile>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let st = load_state(&app);
        if st.token.as_deref().unwrap_or("").is_empty() {
            return Ok(None);
        }
        match fetch_profile_inner(&app) {
            Ok(p) => Ok(Some(p)),
            Err(err) if err.starts_with("AUTH_REQUIRED:") => Ok(None),
            Err(err) => Err(err),
        }
    })
    .await
    .map_err(|e| format!("获取用户信息失败: {}", e))?
}

/// 轻量静默查余额接口（仅查单表 user_points_account，供 15s 轮询与切窗刷新用）
#[tauri::command]
pub async fn platform_get_balance(app: AppHandle) -> Result<Option<i64>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let st = load_state(&app);
        if st.token.as_deref().unwrap_or("").is_empty() {
            return Ok(None);
        }
        match api_request(&app, "GET", "/c/points/balance", None, true) {
            Ok(data) => Ok(Some(value_as_i64(data.get("balance")).unwrap_or(0))),
            Err(err) if err.starts_with("AUTH_REQUIRED:") => Err(err),
            Err(err) => Err(err),
        }
    })
    .await
    .map_err(|e| format!("查询余额失败: {}", e))?
}

#[tauri::command]
pub async fn platform_get_pricing(app: AppHandle) -> Result<Vec<TemplatePriceItem>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let data = api_request(&app, "GET", "/c/o/ortho/pricing", None, false)?;
        let arr = data
            .as_array()
            .ok_or_else(|| "模板定价数据格式错误".to_string())?;
        let mut list = Vec::with_capacity(arr.len());
        for item in arr {
            list.push(TemplatePriceItem {
                id: value_as_id_string(item.get("id")).unwrap_or_default(),
                template_id: item
                    .get("templateId")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string(),
                template_name: item
                    .get("templateName")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string(),
                description: item
                    .get("description")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string()),
                points: value_as_i64(item.get("points")).unwrap_or(0),
                sort_order: value_as_i64(item.get("sortOrder")).unwrap_or(0) as i32,
                is_default: value_as_i64(item.get("isDefault")).unwrap_or(0) as i32,
                status: value_as_i64(item.get("status")).unwrap_or(1) as i32,
            });
        }
        Ok(list)
    })
    .await
    .map_err(|e| format!("获取模板定价失败: {}", e))?
}

#[tauri::command]
pub async fn platform_get_client_config(app: AppHandle) -> Result<OrthoClientConfig, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let data = api_request(&app, "GET", "/c/o/ortho/client/config", None, false)?;
        let watermark_enabled = data
            .get("watermarkEnabled")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let watermark_text = data
            .get("watermarkText")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "构面 Ortho · 预览水印".to_string());
        Ok(OrthoClientConfig {
            watermark_enabled,
            watermark_text,
        })
    })
    .await
    .map_err(|e| format!("获取客户端配置失败: {}", e))?
}

#[tauri::command]
pub async fn platform_get_recharge_list(app: AppHandle) -> Result<RechargeListRes, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let data = api_request(&app, "GET", "/c/points/recharge/list", None, true)?;
        let mut config_list = Vec::new();
        if let Some(arr) = data.get("configList").and_then(|v| v.as_array()) {
            for item in arr {
                config_list.push(RechargeTier {
                    id: value_as_id_string(item.get("id")).unwrap_or_default(),
                    amount: value_as_i64(item.get("amount")).unwrap_or(0),
                    points: value_as_i64(item.get("points")).unwrap_or(0),
                    bonus_points: value_as_i64(item.get("bonusPoints")).unwrap_or(0),
                    tag: item.get("tag").and_then(|v| v.as_str()).map(|s| s.to_string()),
                    sort_order: value_as_i64(item.get("sortOrder")).map(|n| n as i32),
                    status: value_as_i64(item.get("status")).map(|n| n as i32),
                });
            }
        }
        Ok(RechargeListRes {
            config_list,
            custom_price: value_as_i64(data.get("customPrice")),
            custom_points: value_as_i64(data.get("customPoints")),
        })
    })
    .await
    .map_err(|e| format!("获取充值档位失败: {}", e))?
}

#[tauri::command]
pub async fn platform_create_recharge_order(
    app: AppHandle,
    config_id: Option<String>,
    points: Option<i64>,
) -> Result<RechargeOrderRes, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut map = serde_json::Map::new();
        if let Some(cid) = config_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            // 优先还原为 i64，兼顾雪花 ID 无损传输与后端 Long 反序列化
            if let Ok(cid_num) = cid.parse::<i64>() {
                map.insert("configId".to_string(), json!(cid_num));
            } else {
                map.insert("configId".to_string(), json!(cid));
            }
        }
        if let Some(pts) = points {
            map.insert("points".to_string(), json!(pts));
        }
        let data = api_request(
            &app,
            "POST",
            "/c/points/recharge",
            Some(Value::Object(map)),
            true,
        )?;
        let order_no = data
            .get("orderNo")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "下单失败：未返回订单号".to_string())?
            .to_string();
        let counter_url = data
            .get("counterUrl")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "下单失败：未返回收银台地址".to_string())?
            .to_string();
        Ok(RechargeOrderRes {
            order_no,
            pay_amount: value_as_i64(data.get("payAmount")).unwrap_or(0),
            counter_url,
            trade_no: data
                .get("tradeNo")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string()),
            expire_time: value_as_i64(data.get("expireTime")),
        })
    })
    .await
    .map_err(|e| format!("创建充值订单失败: {}", e))?
}

#[tauri::command]
pub async fn platform_query_order_status(
    app: AppHandle,
    order_no: String,
) -> Result<OrderStatusRes, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = format!("/c/pay/order/status?orderNo={}", order_no.trim());
        let data = api_request(&app, "GET", &path, None, true)?;
        Ok(OrderStatusRes {
            order_no: data
                .get("orderNo")
                .and_then(|v| v.as_str())
                .unwrap_or(&order_no)
                .to_string(),
            pay_status: value_as_i64(data.get("payStatus")).unwrap_or(0) as i32,
            pay_amount: value_as_i64(data.get("payAmount")),
            points: value_as_i64(data.get("points")),
            bonus_points: value_as_i64(data.get("bonusPoints")),
        })
    })
    .await
    .map_err(|e| format!("查询订单状态失败: {}", e))?
}

#[tauri::command]
pub async fn platform_open_cashier_window(app: AppHandle, url: String) -> Result<(), String> {
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err("无效的收银台地址".to_string());
    }
    if let Some(existing) = app.get_webview_window("ortho-cashier") {
        let _ = existing.close();
    }
    let parsed = url
        .parse::<tauri::Url>()
        .map_err(|e| format!("解析收银台 URL 失败: {}", e))?;
    // 注意：Windows WebView2 下必须在 async command（非主 UI 线程）中创建子窗口，否则会触发死锁白屏
    WebviewWindowBuilder::new(&app, "ortho-cashier", WebviewUrl::External(parsed))
        .title("MovFlow 收银台")
        .inner_size(520.0, 760.0)
        .center()
        .resizable(true)
        .build()
        .map_err(|e| format!("打开收银台窗口失败: {}", e))?;
    Ok(())
}

#[tauri::command]
pub async fn platform_close_cashier_window(app: AppHandle) {
    if let Some(existing) = app.get_webview_window("ortho-cashier") {
        let _ = existing.close();
    }
}

/// 原子扣费 + Ed25519 验签 + 单角色高清导出（失败自动退分）
#[tauri::command]
pub async fn export_sheet_billed(
    app: AppHandle,
    template_id: String,
    request: ExportRequest,
) -> Result<BilledExportResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        // 1. 扣费前先做模板槽位防套利校验 + 本地读写预检，避免无效扣分
        validate_template_slot_limit(&template_id, &request)?;
        precheck_export_request(&request)?;

        // 2. 向平台请求扣分并校验 Ed25519 签名凭证
        let request_id = Uuid::new_v4().to_string();
        let mut counts = BTreeMap::new();
        counts.insert(template_id.trim().to_string(), 1u32);
        let billed = consume_for_export(&app, &request_id, &request.format, &counts)?;

        // 3. 验签通过后再执行本地无损合成
        match composer::export_sheet(request) {
            Ok(result) => Ok(BilledExportResult {
                result,
                points_charged: billed.total_points,
                balance_after: billed.balance_after,
                request_id,
            }),
            Err(err) => {
                if billed.total_points > 0 {
                    try_refund_export(&app, &request_id, &err);
                }
                Err(format!("导出合成失败（已尝试自动退还积分）：{}", err))
            }
        }
    })
    .await
    .map_err(|e| format!("后台导出任务异常: {}", e))?
}

/// 原子批量扣费（按各角色对应模板单价求和）+ Ed25519 验签 + 批量高清导出
#[tauri::command]
pub async fn export_batch_billed(
    app: AppHandle,
    items: Vec<BatchExportItemInput>,
) -> Result<BilledBatchExportResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if items.is_empty() {
            return Err("没有可批量导出的角色".to_string());
        }
        // 1. 全部角色先做模板槽位防套利校验 + 本地读写预检
        for item in &items {
            validate_template_slot_limit(&item.template_id, &item.request)
                .map_err(|e| format!("角色「{}」校验失败：{}", item.character_name, e))?;
            precheck_export_request(&item.request)
                .map_err(|e| format!("角色「{}」预检失败：{}", item.character_name, e))?;
        }

        // 2. 按 templateId 聚合角色数（支持同批次混合不同模板）
        let mut counts = BTreeMap::new();
        for item in &items {
            *counts.entry(item.template_id.trim().to_string()).or_insert(0) += 1;
        }
        let fmt = items[0].request.format.clone();
        let request_id = Uuid::new_v4().to_string();

        // 3. 一次性向平台原子扣费 + Ed25519 验签
        let billed = consume_for_export(&app, &request_id, &fmt, &counts)?;

        // 4. 逐角色合成并向前端推送进度
        let start_all = Instant::now();
        let total = items.len();
        let mut outputs = Vec::with_capacity(total);

        for (idx, item) in items.into_iter().enumerate() {
            let _ = app.emit(
                "ortho-batch-progress",
                BatchProgressPayload {
                    current: idx + 1,
                    total,
                    character_name: item.character_name.clone(),
                    width: item.request.width,
                    height: item.request.height,
                },
            );
            match composer::export_sheet(item.request) {
                Ok(res) => outputs.push(BatchExportItemOutput {
                    character_name: item.character_name,
                    result: res,
                }),
                Err(err) => {
                    if outputs.is_empty() && billed.total_points > 0 {
                        try_refund_export(&app, &request_id, &err);
                        return Err(format!(
                            "角色「{}」导出失败（已自动退还积分）：{}",
                            item.character_name, err
                        ));
                    }
                    return Err(format!(
                        "角色「{}」导出失败（前 {} 个角色已成功导出）：{}",
                        item.character_name,
                        outputs.len(),
                        err
                    ));
                }
            }
        }

        Ok(BilledBatchExportResult {
            items: outputs,
            total_elapsed_ms: start_all.elapsed().as_millis(),
            points_charged: billed.total_points,
            balance_after: billed.balance_after,
            request_id,
        })
    })
    .await
    .map_err(|e| format!("批量导出任务异常: {}", e))?
}
