use crate::models::{AnalyzedImage, BodyAnalysis};
use crate::pose_ai;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use fast_image_resize::images::Image as FirImage;
use fast_image_resize::{FilterType, PixelType, ResizeAlg, ResizeOptions, Resizer};
use image::codecs::jpeg::JpegEncoder;
use image::{DynamicImage, RgbaImage};
use std::fs::File;
use std::io::BufReader;
use std::path::Path;

/// 加载图片并自动按 EXIF Orientation 纠正旋转方向
pub fn load_image_oriented(path: &str) -> Result<RgbaImage, String> {
    let orientation = read_exif_orientation(path).unwrap_or(1);
    let img = image::open(path).map_err(|e| format!("无法读取图片 {}: {}", path, e))?;
    let oriented = apply_orientation(img, orientation);
    Ok(oriented.to_rgba8())
}

fn read_exif_orientation(path: &str) -> Option<u32> {
    let file = File::open(path).ok()?;
    let mut bufreader = BufReader::new(&file);
    let exifreader = exif::Reader::new();
    let exif = exifreader.read_from_container(&mut bufreader).ok()?;
    let field = exif.get_field(exif::Tag::Orientation, exif::In::PRIMARY)?;
    field.value.get_uint(0)
}

fn apply_orientation(img: DynamicImage, orientation: u32) -> DynamicImage {
    match orientation {
        2 => img.fliph(),
        3 => img.rotate180(),
        4 => img.flipv(),
        5 => img.rotate90().fliph(),
        6 => img.rotate90(),
        7 => img.rotate270().fliph(),
        8 => img.rotate270(),
        _ => img,
    }
}

/// 高速高质量 Lanczos3 缩放（SIMD 加速）
pub fn resize_rgba_lanczos3(src: &RgbaImage, dst_w: u32, dst_h: u32) -> Result<RgbaImage, String> {
    let dst_w = dst_w.max(1);
    let dst_h = dst_h.max(1);
    if src.width() == dst_w && src.height() == dst_h {
        return Ok(src.clone());
    }
    let src_fir = FirImage::from_vec_u8(src.width(), src.height(), src.as_raw().clone(), PixelType::U8x4)
        .map_err(|e| format!("创建源图像缓冲失败: {}", e))?;
    let mut dst_fir = FirImage::new(dst_w, dst_h, PixelType::U8x4);
    let mut resizer = Resizer::new();
    let options = ResizeOptions::new().resize_alg(ResizeAlg::Convolution(FilterType::Lanczos3));
    resizer
        .resize(&src_fir, &mut dst_fir, &options)
        .map_err(|e| format!("图像重采样失败: {}", e))?;
    RgbaImage::from_raw(dst_w, dst_h, dst_fir.into_vec())
        .ok_or_else(|| "重建缩放图像失败".to_string())
}

/// 生成前端扶正后的高清预览图，并运行本地 YOLOv8n-Pose 推理完成：
/// 1. 4 方向自动扶正（修复 EXIF=1 但横躺着的相机原片）
/// 2. 全身/特写区分 + 正面/±45°/±90°/背面精准识别
/// 3. 关键点驱动的人脸模糊框 + 全身头脚包围框
pub fn analyze_single_image(path: &str) -> Result<AnalyzedImage, String> {
    let raw_rgba = load_image_oriented(path)?;
    let (raw_w, raw_h) = raw_rgba.dimensions();

    // 1. 仅做一次高质量缩放（最长边 1400px），既供前端高清预览又供 AI 推理，避免二次处理原图
    let max_preview = 1400u32;
    let preview_raw = if raw_w > max_preview || raw_h > max_preview {
        let scale = max_preview as f32 / raw_w.max(raw_h) as f32;
        let pw = ((raw_w as f32 * scale).round() as u32).max(1);
        let ph = ((raw_h as f32 * scale).round() as u32).max(1);
        resize_rgba_lanczos3(&raw_rgba, pw, ph)?
    } else {
        raw_rgba
    };

    // 2. 用 640px 副本做 YOLOv8n-Pose 4 方向自动扶正与视角分类（极快）
    let max_probe = 640u32;
    let probe_rgba = if preview_raw.width() > max_probe || preview_raw.height() > max_probe {
        let scale = max_probe as f32 / preview_raw.width().max(preview_raw.height()) as f32;
        let pw = ((preview_raw.width() as f32 * scale).round() as u32).max(1);
        let ph = ((preview_raw.height() as f32 * scale).round() as u32).max(1);
        resize_rgba_lanczos3(&preview_raw, pw, ph)?
    } else {
        preview_raw.clone()
    };

    let insight = pose_ai::detect_upright_and_classify(&probe_rgba)?;

    let upright_w = if insight.auto_rotation_deg % 180 == 90 {
        raw_h
    } else {
        raw_w
    };
    let upright_h = if insight.auto_rotation_deg % 180 == 90 {
        raw_w
    } else {
        raw_h
    };

    let upright_preview = pose_ai::rotate_cw(&preview_raw, insight.auto_rotation_deg);

    let (bg_color, bg_uniformity) = estimate_border_background(&upright_preview);

    let preview_rgb = DynamicImage::ImageRgba8(upright_preview).to_rgb8();
    let mut jpg_bytes = Vec::new();
    let mut enc = JpegEncoder::new_with_quality(&mut jpg_bytes, 90);
    enc.encode_image(&preview_rgb)
        .map_err(|e| format!("预览图编码失败: {}", e))?;
    let preview_data_url = format!("data:image/jpeg;base64,{}", BASE64.encode(&jpg_bytes));

    let name = Path::new(path)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("image")
        .to_string();

    Ok(AnalyzedImage {
        path: path.to_string(),
        name,
        width: upright_w,
        height: upright_h,
        preview_data_url,
        analysis: BodyAnalysis {
            bg_color,
            bg_uniformity,
            subject_bbox: insight.subject_bbox,
            face_region: insight.face_region,
            is_back_view_likely: insight.is_back_view_likely,
            auto_rotation_deg: insight.auto_rotation_deg,
            shot_type: insight.shot_type,
            view_angle: insight.view_angle,
            yaw_deg: insight.yaw_deg,
            shoulder_width_norm: insight.shoulder_width_norm,
            pose_confidence: insight.pose_confidence,
        },
    })
}

/// 采样边缘背景色（返回主色与均匀度）
pub fn estimate_border_background(img: &RgbaImage) -> ([u8; 3], f32) {
    let (w, h) = img.dimensions();
    let mut rs = Vec::new();
    let mut gs = Vec::new();
    let mut bs = Vec::new();

    let step_x = (w / 48).max(1);
    let step_y = (h / 48).max(1);
    let border = 3u32;

    for x in (0..w).step_by(step_x as usize) {
        for y in 0..border.min(h) {
            let p = img.get_pixel(x, y);
            rs.push(p[0]);
            gs.push(p[1]);
            bs.push(p[2]);
        }
    }
    for y in (0..(h * 3 / 4).max(1)).step_by(step_y as usize) {
        for x in 0..border.min(w) {
            let p1 = img.get_pixel(x, y);
            let p2 = img.get_pixel(w - 1 - x, y);
            rs.push(p1[0]);
            gs.push(p1[1]);
            bs.push(p1[2]);
            rs.push(p2[0]);
            gs.push(p2[1]);
            bs.push(p2[2]);
        }
    }

    if rs.is_empty() {
        return ([247, 247, 247], 0.0);
    }

    rs.sort_unstable();
    gs.sort_unstable();
    bs.sort_unstable();
    let mid = rs.len() / 2;
    let bg = [rs[mid], gs[mid], bs[mid]];

    let mut diff_sum = 0.0f32;
    for i in 0..rs.len() {
        let dr = rs[i] as f32 - bg[0] as f32;
        let dg = gs[i] as f32 - bg[1] as f32;
        let db = bs[i] as f32 - bg[2] as f32;
        diff_sum += (dr * dr + dg * dg + db * db).sqrt();
    }
    let avg_diff = diff_sum / rs.len() as f32;
    let uniformity = (1.0 - avg_diff / 60.0).clamp(0.0, 1.0);
    (bg, uniformity)
}
