use crate::models::{FaceBlurRegion, RectNorm};
use fast_image_resize::images::Image as FirImage;
use fast_image_resize::{FilterType, PixelType, ResizeAlg, ResizeOptions, Resizer};
use image::RgbaImage;
use ort::inputs;
use ort::session::builder::GraphOptimizationLevel;
use ort::session::Session;
use ort::value::Tensor;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

const INPUT_SIZE: u32 = 640;

static POSE_SESSION: OnceLock<Result<(ort::environment::Environment, Mutex<Session>), String>> =
    OnceLock::new();

fn resolve_model_path() -> Result<PathBuf, String> {
    let mut candidates = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            // Windows NSIS / 同级目录部署
            candidates.push(dir.join("models").join("yolov8n-pose.onnx"));
            candidates.push(dir.join("resources").join("models").join("yolov8n-pose.onnx"));
            // macOS .app/Contents/MacOS/<bin> -> .app/Contents/Resources/models/
            if let Some(contents_dir) = dir.parent() {
                candidates.push(
                    contents_dir
                        .join("Resources")
                        .join("models")
                        .join("yolov8n-pose.onnx"),
                );
                candidates.push(contents_dir.join("Resources").join("yolov8n-pose.onnx"));
            }
        }
    }
    candidates.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("models").join("yolov8n-pose.onnx"));
    candidates.push(PathBuf::from("models/yolov8n-pose.onnx"));

    for path in &candidates {
        if path.exists() {
            return Ok(path.clone());
        }
    }
    Err(format!(
        "未找到模型文件 yolov8n-pose.onnx，已查找路径：{:?}",
        candidates
    ))
}

fn get_session() -> Result<&'static Mutex<Session>, String> {
    let res = POSE_SESSION.get_or_init(|| {
        let model_path = resolve_model_path()?;
        let env = ort::init()
            .with_name("ps-sst")
            .build()
            .map_err(|e| format!("初始化 ONNX Runtime 环境失败: {}", e))?;
        let session = Session::builder(&env)
            .map_err(|e| format!("创建 ONNX SessionBuilder 失败: {}", e))?
            .with_optimization_level(GraphOptimizationLevel::Level3)
            .map_err(|e| format!("设置优化级别失败: {}", e))?
            .with_intra_threads(4)
            .map_err(|e| format!("设置线程数失败: {}", e))?
            .commit_from_file(&model_path)
            .map_err(|e| format!("加载 {:?} 失败: {}", model_path, e))?;
        Ok((env, Mutex::new(session)))
    });
    match res {
        Ok((_, m)) => Ok(m),
        Err(e) => Err(e.clone()),
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Keypoint {
    pub x: f32, // 0..1 归一化
    pub y: f32, // 0..1 归一化
    pub conf: f32,
}

#[derive(Debug, Clone)]
pub struct PoseDetection {
    pub conf: f32,
    pub bbox: RectNorm,
    /// COCO 17 关键点:
    /// 0:nose, 1:leye, 2:reye, 3:lear, 4:rear, 5:lsh, 6:rsh,
    /// 7:lelb, 8:relb, 9:lwri, 10:rwri, 11:lhip, 12:rhip,
    /// 13:lknee, 14:rknee, 15:lank, 16:rank
    pub kpts: [Keypoint; 17],
}

#[derive(Debug, Clone)]
pub struct PoseInsight {
    pub auto_rotation_deg: u16,
    pub shot_type: String,
    pub view_angle: String,
    pub yaw_deg: f32,
    pub shoulder_width_norm: f32,
    pub pose_confidence: f32,
    pub subject_bbox: Option<RectNorm>,
    pub face_region: Option<FaceBlurRegion>,
    pub is_back_view_likely: bool,
}

/// 顺时针旋转图像 0/90/180/270 度
pub fn rotate_cw(img: &RgbaImage, deg: u16) -> RgbaImage {
    match deg % 360 {
        90 => image::imageops::rotate90(img),
        180 => image::imageops::rotate180(img),
        270 => image::imageops::rotate270(img),
        _ => img.clone(),
    }
}

/// 对图像执行一次 YOLOv8n-Pose 推理，返回最主要人物的 17 关键点
pub fn run_pose_inference(img: &RgbaImage) -> Result<Option<PoseDetection>, String> {
    let (w, h) = img.dimensions();
    if w < 16 || h < 16 {
        return Ok(None);
    }

    // 1. Letterbox 等比缩放到 640x640
    let scale = (INPUT_SIZE as f32 / w as f32).min(INPUT_SIZE as f32 / h as f32);
    let nw = ((w as f32 * scale).round() as u32).clamp(1, INPUT_SIZE);
    let nh = ((h as f32 * scale).round() as u32).clamp(1, INPUT_SIZE);
    let pad_x = (INPUT_SIZE - nw) / 2;
    let pad_y = (INPUT_SIZE - nh) / 2;

    let src_fir = FirImage::from_vec_u8(w, h, img.as_raw().clone(), PixelType::U8x4)
        .map_err(|e| format!("pose fir src err: {}", e))?;
    let mut dst_fir = FirImage::new(nw, nh, PixelType::U8x4);
    let mut resizer = Resizer::new();
    let opts = ResizeOptions::new().resize_alg(ResizeAlg::Convolution(FilterType::Bilinear));
    resizer
        .resize(&src_fir, &mut dst_fir, &opts)
        .map_err(|e| format!("pose resize err: {}", e))?;
    let resized_raw = dst_fir.into_vec();

    let plane = (INPUT_SIZE * INPUT_SIZE) as usize;
    let fill = 114.0f32 / 255.0;
    let mut input_data = vec![fill; 3 * plane];
    let inv255 = 1.0f32 / 255.0;

    for y in 0..nh as usize {
        let dy = y + pad_y as usize;
        let dst_row = dy * INPUT_SIZE as usize;
        let src_row = y * nw as usize;
        for x in 0..nw as usize {
            let s_idx = (src_row + x) * 4;
            let d_idx = dst_row + x + pad_x as usize;
            input_data[d_idx] = resized_raw[s_idx] as f32 * inv255;
            input_data[plane + d_idx] = resized_raw[s_idx + 1] as f32 * inv255;
            input_data[2 * plane + d_idx] = resized_raw[s_idx + 2] as f32 * inv255;
        }
    }

    // 2. ONNX 推理
    let tensor = Tensor::from_array(([1usize, 3, INPUT_SIZE as usize, INPUT_SIZE as usize], input_data))
        .map_err(|e| format!("创建输入张量失败: {}", e))?;

    let session_mutex = get_session()?;
    let mut session = session_mutex
        .lock()
        .map_err(|_| "ONNX Session 锁异常".to_string())?;
    let outputs = session
        .run(inputs![tensor])
        .map_err(|e| format!("YOLOv8-Pose 推理失败: {}", e))?;

    let (shape, data) = outputs[0]
        .try_extract_tensor::<f32>()
        .map_err(|e| format!("解析输出张量失败: {}", e))?;

    if shape.len() != 3 {
        return Err(format!("非预期输出维度: {:?}", shape));
    }
    let d1 = shape[1] as usize;
    let d2 = shape[2] as usize;
    // 标准 YOLOv8-pose 输出为 [1, 56, 8400]；兼容 [1, 8400, 56]
    let (num_preds, transposed) = if d1 == 56 {
        (d2, false)
    } else if d2 == 56 {
        (d1, true)
    } else {
        return Err(format!("非 YOLOv8-Pose 56 通道输出: {:?}", shape));
    };

    let read_val = |feat: usize, pred: usize| -> f32 {
        if !transposed {
            data[feat * num_preds + pred]
        } else {
            data[pred * 56 + feat]
        }
    };

    // 3. 选出置信度高且为主角的人物
    let mut best_score = 0.0f32;
    let mut best_idx: Option<usize> = None;

    for i in 0..num_preds {
        let conf = read_val(4, i);
        if conf < 0.30 {
            continue;
        }
        let bw = read_val(2, i).max(1.0);
        let bh = read_val(3, i).max(1.0);
        let area_frac = ((bw * bh) / ((INPUT_SIZE * INPUT_SIZE) as f32)).clamp(0.001, 1.0);
        let rank = conf * area_frac.powf(0.18);
        if rank > best_score {
            best_score = rank;
            best_idx = Some(i);
        }
    }

    let Some(idx) = best_idx else {
        return Ok(None);
    };

    let conf = read_val(4, idx);
    let cx = read_val(0, idx);
    let cy = read_val(1, idx);
    let bw = read_val(2, idx);
    let bh = read_val(3, idx);

    let to_norm_x = |px: f32| -> f32 { ((px - pad_x as f32) / scale / w as f32).clamp(0.0, 1.0) };
    let to_norm_y = |py: f32| -> f32 { ((py - pad_y as f32) / scale / h as f32).clamp(0.0, 1.0) };

    let left = to_norm_x(cx - bw * 0.5);
    let right = to_norm_x(cx + bw * 0.5);
    let top = to_norm_y(cy - bh * 0.5);
    let bottom = to_norm_y(cy + bh * 0.5);

    let mut kpts = [Keypoint {
        x: 0.0,
        y: 0.0,
        conf: 0.0,
    }; 17];
    for k in 0..17 {
        let kx = read_val(5 + k * 3, idx);
        let ky = read_val(5 + k * 3 + 1, idx);
        let kc = read_val(5 + k * 3 + 2, idx);
        kpts[k] = Keypoint {
            x: to_norm_x(kx),
            y: to_norm_y(ky),
            conf: kc,
        };
    }

    Ok(Some(PoseDetection {
        conf,
        bbox: RectNorm {
            left,
            top,
            width: (right - left).max(0.01),
            height: (bottom - top).max(0.01),
        },
        kpts,
    }))
}

/// 计算人物“正立健康分”：只有头在上、眼在鼻上、肩在头下、髋和腿在肩下时才得高分
fn upright_health_score(det: &PoseDetection, img_w: u32, img_h: u32) -> (f32, bool) {
    let wf = img_w as f32;
    let hf = img_h as f32;
    let k = &det.kpts;

    let avg_pt = |indices: &[usize], min_c: f32| -> Option<(f32, f32)> {
        let mut sx = 0.0f32;
        let mut sy = 0.0f32;
        let mut sw = 0.0f32;
        for &i in indices {
            if k[i].conf >= min_c {
                sx += k[i].x * wf * k[i].conf;
                sy += k[i].y * hf * k[i].conf;
                sw += k[i].conf;
            }
        }
        if sw > 0.0 {
            Some((sx / sw, sy / sw))
        } else {
            None
        }
    };

    let head = avg_pt(&[0, 1, 2, 3, 4], 0.30);
    let eyes = avg_pt(&[1, 2], 0.35);
    let shoulders = avg_pt(&[5, 6], 0.30);
    let hips = avg_pt(&[11, 12], 0.30);
    let legs = avg_pt(&[13, 14, 15, 16], 0.30);

    let mut score = det.conf * 1.4;
    let mut head_above_shoulder = false;

    if let (Some((hx, hy)), Some((sx, sy))) = (head, shoulders) {
        let dy = sy - hy;
        let dx = (sx - hx).abs();
        if dy > 0.0 && dy > dx * 1.15 {
            score += 1.8;
            head_above_shoulder = true;
        } else if dy > 0.0 {
            score += 0.3;
        } else {
            score -= 2.2;
        }
    }

    if let Some((_, ey)) = eyes {
        if k[0].conf >= 0.35 {
            let ny = k[0].y * hf;
            if ny > ey {
                score += 0.55;
            } else {
                score -= 0.7;
            }
        }
    }

    if let (Some((sx, sy)), Some((px, py))) = (shoulders, hips) {
        let dy = py - sy;
        let dx = (px - sx).abs();
        if dy > 0.0 && dy > dx * 1.2 {
            score += 1.2;
        } else if dy < 0.0 {
            score -= 1.5;
        }
    }

    if let (Some((_, py)), Some((_, ly))) = (hips, legs) {
        if ly > py {
            score += 1.0;
        } else {
            score -= 1.2;
        }
    }

    // 奖励有效高置信度关键点数量
    let valid_kpts = k.iter().filter(|p| p.conf >= 0.45).count() as f32;
    score += valid_kpts * 0.04;

    let clearly_upright = det.conf >= 0.72 && head_above_shoulder && score >= 3.0;
    (score, clearly_upright)
}

/// 无视 EXIF_Orientation=1，自动检测最佳正立方向（0 / 90 / 270 / 180）并输出完整视角与人脸分析
pub fn detect_upright_and_classify(img: &RgbaImage) -> Result<PoseInsight, String> {
    // 1. 先测试 0°（如果本身已经站得很笔直且高置信度，零额外开销）
    let det0 = run_pose_inference(img)?;
    let mut best_deg = 0u16;
    let mut best_score = -999.0f32;
    let mut best_det: Option<PoseDetection> = None;
    let mut best_dims = img.dimensions();

    if let Some(d0) = det0 {
        let (s0, clearly_upright) = upright_health_score(&d0, img.width(), img.height());
        best_score = s0;
        best_det = Some(d0);
        if clearly_upright {
            return Ok(build_insight(0, best_det.as_ref().unwrap(), best_dims.0, best_dims.1));
        }
    }

    // 2. 依次试探顺时针 90°、逆时针 270°、倒置 180°
    for deg in [90u16, 270u16, 180u16] {
        let rotated = rotate_cw(img, deg);
        let (rw, rh) = rotated.dimensions();
        if let Some(det) = run_pose_inference(&rotated)? {
            let (sc, _) = upright_health_score(&det, rw, rh);
            // 优先避免对已正立照片无意义旋转（加一点点 0° 滞后偏好）
            let adjusted = if deg == 0 { sc + 0.15 } else { sc };
            if adjusted > best_score + 0.25 {
                best_score = adjusted;
                best_deg = deg;
                best_det = Some(det);
                best_dims = (rw, rh);
            }
        }
    }

    if let Some(det) = best_det {
        Ok(build_insight(best_deg, &det, best_dims.0, best_dims.1))
    } else {
        Ok(PoseInsight {
            auto_rotation_deg: 0,
            shot_type: "closeup".to_string(),
            view_angle: "front".to_string(),
            yaw_deg: 0.0,
            shoulder_width_norm: 0.0,
            pose_confidence: 0.0,
            subject_bbox: None,
            face_region: None,
            is_back_view_likely: false,
        })
    }
}

fn build_insight(deg: u16, det: &PoseDetection, img_w: u32, img_h: u32) -> PoseInsight {
    let wf = img_w as f32;
    let hf = img_h as f32;
    let k = &det.kpts;

    let nose = k[0];
    let leye = k[1];
    let reye = k[2];
    let lear = k[3];
    let rear = k[4];
    let lsh = k[5];
    let rsh = k[6];
    let lhip = k[11];
    let rhip = k[12];

    // 1. 全身照 vs 特写照判定
    let lower_body_visible = [13, 14, 15, 16].iter().any(|&i| k[i].conf >= 0.35);
    let ankles_visible = k[15].conf >= 0.30 || k[16].conf >= 0.30;
    let hips_visible = lhip.conf >= 0.40 || rhip.conf >= 0.40;

    let shoulder_y = average_y(&[lsh, rsh], 0.30);
    let head_y = average_y(&[nose, leye, reye, lear, rear], 0.30);
    let head_to_shoulder_norm = match (head_y, shoulder_y) {
        (Some(hy), Some(sy)) if sy > hy => sy - hy,
        _ => det.bbox.height * 0.16,
    };

    // 全身照：看到膝盖或脚踝，且头到肩只占整图高度较小比例（一般 < 0.16），或者脚踝可见
    let is_fullbody = ankles_visible
        || (lower_body_visible && head_to_shoulder_norm < 0.22)
        || (hips_visible && det.bbox.height > 0.60 && head_to_shoulder_norm < 0.17);
    let shot_type = if is_fullbody { "fullbody" } else { "closeup" }.to_string();

    // 2. 估算归一化双肩水平跨度（相对于像素纵高，方便跨图比较）
    let shoulder_width_px = if lsh.conf >= 0.35 && rsh.conf >= 0.35 {
        ((lsh.x - rsh.x) * wf).abs()
    } else {
        0.0
    };
    let head_h_px = (head_to_shoulder_norm * hf).max(16.0);
    let shoulder_to_head_ratio = shoulder_width_px / head_h_px;
    let shoulder_width_norm = if lsh.conf >= 0.35 && rsh.conf >= 0.35 {
        (lsh.x - rsh.x).abs() / det.bbox.height.max(0.1)
    } else {
        0.0
    };

    // 3. 精准视角与偏航角估算（0=正, +45/+90=朝右, -45/-90=朝左, 180=背）
    // 重要解剖铁律：
    //   正面面对镜头：人的左肩(lsh)在画面右侧，右肩(rsh)在画面左侧 -> lsh.x > rsh.x
    //   背面背对镜头：人的左肩(lsh)在画面左侧，右肩(rsh)在画面右侧 -> lsh.x < rsh.x
    let max_face_conf = nose.conf.max(leye.conf).max(reye.conf);
    let shoulders_back = lsh.conf >= 0.42
        && rsh.conf >= 0.42
        && (rsh.x - lsh.x) * wf > head_h_px * 0.45;
    let ears_back = lear.conf >= 0.38
        && rear.conf >= 0.38
        && (rear.x - lear.x) * wf > head_h_px * 0.15;

    let is_back = max_face_conf < 0.34
        || (shoulders_back && nose.conf < 0.48 && leye.conf < 0.45 && reye.conf < 0.45)
        || (ears_back && nose.conf < 0.38);

    let (view_angle, yaw_deg) = if is_back {
        ("back".to_string(), 180.0f32)
    } else {
        // 判断朝左还是朝右以及偏转幅度
        let has_nose = nose.conf >= 0.30;
        let has_lear = lear.conf >= 0.35;
        let has_rear = rear.conf >= 0.35;
        let has_leye = leye.conf >= 0.38;
        let has_reye = reye.conf >= 0.38;

        let mut yaw = 0.0f32;

        if has_nose && has_lear && has_rear {
            // 双耳可见：直接看鼻子在双耳线段上的偏移
            let ear_mid = (lear.x + rear.x) * 0.5;
            let ear_half = ((lear.x - rear.x).abs() * 0.5).max(0.005);
            let rel = ((nose.x - ear_mid) / ear_half).clamp(-1.4, 1.4);
            yaw = (rel * 62.0).clamp(-90.0, 90.0);
        } else if has_nose && (has_lear || has_rear) {
            // 单耳可见：典型的 45° ~ 90° 侧脸！
            // 物理铁律：无论哪只耳，鼻子在耳朵左边 -> 朝画面左(yaw < 0)；鼻子在耳朵右边 -> 朝画面右(yaw > 0)
            let (ear_x, far_eye_conf) = if has_lear && (!has_rear || lear.conf >= rear.conf) {
                (lear.x, reye.conf)
            } else {
                (rear.x, leye.conf)
            };
            let dir = if nose.x < ear_x { -1.0f32 } else { 1.0f32 };

            // 结合远端眼可见性 + 鼻眼相对位置 + 肩宽综合区分 45° vs 90°
            let far_eye_hidden = far_eye_conf < 0.45;
            let narrow_shoulders = lsh.conf >= 0.35 && rsh.conf >= 0.35 && shoulder_to_head_ratio < 1.15;

            let mag = if far_eye_hidden && narrow_shoulders {
                88.0
            } else if far_eye_hidden {
                82.0
            } else if narrow_shoulders {
                68.0
            } else {
                // 双眼仍清晰可见，根据鼻子相对双眼的偏移程度平滑估计 35° ~ 62°
                if has_leye && has_reye {
                    let eye_mid = (leye.x + reye.x) * 0.5;
                    let eye_half = ((leye.x - reye.x).abs() * 0.5).max(0.003);
                    let eye_rel = ((nose.x - eye_mid).abs() / eye_half).clamp(0.0, 2.0);
                    (34.0 + eye_rel * 22.0).clamp(32.0, 74.0)
                } else {
                    52.0
                }
            };
            yaw = dir * mag;
        } else if has_nose && has_leye && has_reye {
            let eye_mid = (leye.x + reye.x) * 0.5;
            let eye_half = ((leye.x - reye.x).abs() * 0.5).max(0.004);
            let rel = ((nose.x - eye_mid) / eye_half).clamp(-1.5, 1.5);
            yaw = (rel * 45.0).clamp(-85.0, 85.0);
        } else if has_nose && (has_leye || has_reye) {
            let eye_x = if leye.conf >= reye.conf { leye.x } else { reye.x };
            let dir = if nose.x < eye_x { -1.0f32 } else { 1.0f32 };
            yaw = dir * 82.0;
        }

        // 若双肩非常宽且双眼+双耳几乎对称，收敛到正面
        if has_leye && has_reye && yaw.abs() < 20.0 {
            yaw *= 0.8;
        }

        let angle = if yaw.abs() < 22.0 {
            "front"
        } else if yaw >= 65.0 {
            "right_90"
        } else if yaw > 0.0 {
            "right_45"
        } else if yaw <= -65.0 {
            "left_90"
        } else {
            "left_45"
        };
        (angle.to_string(), yaw)
    };

    // 4. 基于头部 5 个关键点构建精准人脸模糊椭圆（正面/45°/90°全精准，背面为 None）
    let face_region = if is_back {
        None
    } else {
        build_face_blur_from_kpts(det, wf, hf, yaw_deg)
    };

    // 5. 优化全身精准包围框（融合 bbox 与关键点，保证脚底与头顶对齐极准）
    let refined_bbox = refine_subject_bbox(det, wf, hf, is_fullbody);

    PoseInsight {
        auto_rotation_deg: deg,
        shot_type,
        view_angle,
        yaw_deg,
        shoulder_width_norm,
        pose_confidence: det.conf,
        subject_bbox: Some(refined_bbox),
        face_region,
        is_back_view_likely: is_back,
    }
}

fn build_face_blur_from_kpts(
    det: &PoseDetection,
    wf: f32,
    hf: f32,
    yaw_deg: f32,
) -> Option<FaceBlurRegion> {
    let k = &det.kpts;
    let nose = k[0];
    let leye = k[1];
    let reye = k[2];
    let lear = k[3];
    let rear = k[4];
    let lsh = k[5];
    let rsh = k[6];

    // 至少要有鼻子或一只眼睛
    if nose.conf < 0.25 && leye.conf < 0.30 && reye.conf < 0.30 {
        return None;
    }

    // 估算面部高度（像素）
    let shoulder_y_px = average_y(&[lsh, rsh], 0.30).map(|y| y * hf);
    let eye_y_px = average_y(&[leye, reye], 0.35).map(|y| y * hf);
    let nose_y_px = if nose.conf >= 0.25 {
        Some(nose.y * hf)
    } else {
        None
    };

    let head_ref_y = eye_y_px.or(nose_y_px)?;
    let face_h_px = if let Some(sy) = shoulder_y_px {
        ((sy - head_ref_y) * 0.78).clamp(det.bbox.height * hf * 0.06, det.bbox.height * hf * 0.45)
    } else {
        det.bbox.height * hf * 0.14
    };

    // 计算面部的精准中心（五官核心，避免偏到耳朵后面糊到头发）
    let mut fx_px;
    let mut fy_px;
    if nose.conf >= 0.30 && leye.conf >= 0.35 && reye.conf >= 0.35 && yaw_deg.abs() < 55.0 {
        // 正面 / 45° 微侧：取双眼中点与鼻尖加权中心（略偏下覆盖嘴唇与下巴，额头向上延展）
        let emx = (leye.x + reye.x) * 0.5 * wf;
        let emy = (leye.y + reye.y) * 0.5 * hf;
        fx_px = emx * 0.45 + nose.x * wf * 0.55;
        fy_px = emy * 0.45 + nose.y * hf * 0.55;
    } else if nose.conf >= 0.30 {
        // 90° 正侧脸：中心取在“鼻尖与可见眼/耳之间偏鼻尖一侧”，绝不糊到脑后长发
        let side_anchor_x = if yaw_deg > 0.0 {
            if reye.conf >= 0.30 {
                reye.x * wf
            } else if rear.conf >= 0.30 {
                rear.x * wf
            } else {
                nose.x * wf - face_h_px * 0.25
            }
        } else if leye.conf >= 0.30 {
            leye.x * wf
        } else if lear.conf >= 0.30 {
            lear.x * wf
        } else {
            nose.x * wf + face_h_px * 0.25
        };
        fx_px = nose.x * wf * 0.62 + side_anchor_x * 0.38;
        fy_px = if let Some(ey) = eye_y_px {
            ey * 0.42 + nose.y * hf * 0.58
        } else {
            nose.y * hf
        };
    } else {
        fx_px = average_x(&[leye, reye, lear, rear], 0.30)? * wf;
        fy_px = head_ref_y + face_h_px * 0.12;
    }

    // 轻微下移 4% 覆盖鼻子和嘴唇，同时不盖头顶发际线
    fy_px += face_h_px * 0.04;

    let ry_px = (face_h_px * 0.52).max(10.0);
    // 正面脸较圆润，90° 侧脸水平收窄以免盖住耳朵后头发
    let aspect = if yaw_deg.abs() >= 65.0 {
        0.64
    } else if yaw_deg.abs() >= 25.0 {
        0.72
    } else {
        0.78
    };
    let rx_px = (ry_px * aspect).max(8.0);

    // 如果是 90° 侧脸且耳朵可见，稍微收缩 rx 确保不越过耳朵后方发际
    if yaw_deg.abs() >= 65.0 {
        let ear_opt = if yaw_deg > 0.0 && rear.conf >= 0.35 {
            Some(rear.x * wf)
        } else if yaw_deg < 0.0 && lear.conf >= 0.35 {
            Some(lear.x * wf)
        } else {
            None
        };
        if let Some(ex) = ear_opt {
            let max_rx = (fx_px - ex).abs().max(ry_px * 0.45);
            let clamped_rx = rx_px.min(max_rx * 0.95);
            fx_px = fx_px.clamp(0.0, wf);
            return Some(FaceBlurRegion {
                id: "ai-face".to_string(),
                cx: (fx_px / wf).clamp(0.02, 0.98),
                cy: (fy_px / hf).clamp(0.02, 0.98),
                rx: (clamped_rx / wf).clamp(0.015, 0.30),
                ry: (ry_px / hf).clamp(0.015, 0.30),
                sigma: 0.24,
                feather: 0.55,
            });
        }
    }

    Some(FaceBlurRegion {
        id: "ai-face".to_string(),
        cx: (fx_px / wf).clamp(0.02, 0.98),
        cy: (fy_px / hf).clamp(0.02, 0.98),
        rx: (rx_px / wf).clamp(0.015, 0.30),
        ry: (ry_px / hf).clamp(0.015, 0.30),
        sigma: 0.24,
        feather: 0.55,
    })
}

fn refine_subject_bbox(det: &PoseDetection, wf: f32, hf: f32, is_fullbody: bool) -> RectNorm {
    let mut b = det.bbox.clone();
    if !is_fullbody {
        return b;
    }
    let k = &det.kpts;
    // 用左右脚踝的最低点估算鞋底位置（脚踝往下加约 4.5% 身高），防止检测框底部偏移
    let ankle_y = [k[15], k[16]]
        .iter()
        .filter(|p| p.conf >= 0.35)
        .map(|p| p.y)
        .fold(0.0f32, f32::max);

    if ankle_y > 0.5 {
        let est_sole = (ankle_y + b.height * 0.045).min(0.995);
        let cur_bottom = b.top + b.height;
        // 仅当检测框底边和脚踝估算相差合理范围时取更稳的贴底值
        let refined_bottom = if (cur_bottom - est_sole).abs() < 0.08 {
            cur_bottom.max(est_sole)
        } else {
            cur_bottom
        };
        b.height = (refined_bottom - b.top).max(0.1);
    }

    // 用肩/髋中心稳定水平中心，避免单只手甩出导致人物视觉偏心
    let mut core_xs = Vec::new();
    for idx in [0, 5, 6, 11, 12] {
        if k[idx].conf >= 0.40 {
            core_xs.push(k[idx].x);
        }
    }
    if core_xs.len() >= 2 {
        let cx = core_xs.iter().sum::<f32>() / core_xs.len() as f32;
        let half_w = b.width * 0.5;
        b.left = (cx - half_w).clamp(0.0, 1.0 - b.width);
    }
    let _ = (wf, hf);
    b
}

fn average_y(pts: &[Keypoint], min_c: f32) -> Option<f32> {
    let mut sum = 0.0f32;
    let mut w = 0.0f32;
    for p in pts {
        if p.conf >= min_c {
            sum += p.y * p.conf;
            w += p.conf;
        }
    }
    if w > 0.0 {
        Some(sum / w)
    } else {
        None
    }
}

fn average_x(pts: &[Keypoint], min_c: f32) -> Option<f32> {
    let mut sum = 0.0f32;
    let mut w = 0.0f32;
    for p in pts {
        if p.conf >= min_c {
            sum += p.x * p.conf;
            w += p.conf;
        }
    }
    if w > 0.0 {
        Some(sum / w)
    } else {
        None
    }
}
