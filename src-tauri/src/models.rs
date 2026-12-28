use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RectNorm {
    pub left: f32,
    pub top: f32,
    pub width: f32,
    pub height: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FaceBlurRegion {
    pub id: String,
    /// 归一化中心 X (0..1, 相对扶正后的图片宽度)
    pub cx: f32,
    /// 归一化中心 Y (0..1, 相对扶正后的图片高度)
    pub cy: f32,
    /// 归一化水平半径 (0..1, 相对扶正后的图片宽度)
    pub rx: f32,
    /// 归一化垂直半径 (0..1, 相对扶正后的图片高度)
    pub ry: f32,
    /// 高斯模糊强度系数（相对于椭圆宽度，推荐 0.14 ~ 0.35）
    pub sigma: f32,
    /// 边缘羽化比例 (0.05 ~ 0.95，推荐 0.55)
    pub feather: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BodyAnalysis {
    pub bg_color: [u8; 3],
    pub bg_uniformity: f32,
    pub subject_bbox: Option<RectNorm>,
    pub face_region: Option<FaceBlurRegion>,
    pub is_back_view_likely: bool,
    /// 自动扶正顺时针旋转角度：0 | 90 | 180 | 270（用于修复 EXIF=1 但横躺的照片）
    pub auto_rotation_deg: u16,
    /// AI 识别镜头类型："fullbody" | "closeup"
    pub shot_type: String,
    /// AI 识别视角："front" | "right_45" | "left_45" | "right_90" | "left_90" | "back"
    pub view_angle: String,
    /// 估算偏航角（0=正, +45=朝右微侧, +90=朝右正侧, -45=朝左微侧, -90=朝左正侧, 180=背）
    pub yaw_deg: f32,
    /// 归一化双肩宽度（用于同组照片横向辅助区分正面/45°/90°）
    pub shoulder_width_norm: f32,
    /// 检测置信度
    pub pose_confidence: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyzedImage {
    pub path: String,
    pub name: String,
    /// 经过 EXIF 与 AI 自动扶正后的宽
    pub width: u32,
    /// 经过 EXIF 与 AI 自动扶正后的高
    pub height: u32,
    pub preview_data_url: String,
    pub analysis: BodyAnalysis,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotRenderConfig {
    pub slot_id: String,
    pub slot_label: String,
    pub slot_rect: RectNorm,
    pub image_path: String,
    /// 顺时针旋转总角度（含 AI 自动扶正 + 用户手动微调）：0 | 90 | 180 | 270
    #[serde(default)]
    pub rotation_deg: u16,
    /// "cover" | "contain"
    pub fit_mode: String,
    pub zoom: f32,
    /// 相对槽位宽高的偏移比例
    pub offset_x: f32,
    pub offset_y: f32,
    pub flip_x: bool,
    pub blur_enabled: bool,
    pub blur_regions: Vec<FaceBlurRegion>,
    pub unify_bg: bool,
    /// 槽位边界柔化像素比例（0.0 ~ 0.04）
    pub edge_feather: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportRequest {
    pub width: u32,
    pub height: u32,
    pub background_color: [u8; 3],
    pub gap_px: u32,
    /// "png" | "jpg" | "psd"
    pub format: String,
    pub jpg_quality: u8,
    pub output_path: String,
    pub slots: Vec<SlotRenderConfig>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub output_path: String,
    pub width: u32,
    pub height: u32,
    pub file_size_bytes: u64,
    pub elapsed_ms: u128,
}
