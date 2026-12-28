use crate::models::{ExportRequest, ExportResult, FaceBlurRegion, SlotRenderConfig};
use crate::psd_writer::{write_layered_psd, PsdLayer};
use crate::vision::{estimate_border_background, load_image_oriented, resize_rgba_lanczos3};
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::{CompressionType, FilterType as PngFilter, PngEncoder};
use image::{ColorType, ImageEncoder, Rgba, RgbaImage};
use rayon::prelude::*;
use std::fs::{self, File};
use std::io::BufWriter;
use std::time::Instant;

struct RenderedSlot {
    label: String,
    x: i32,
    y: i32,
    image: RgbaImage,
}

/// 主导出入口：多线程并行无损高清合成，支持 PNG / JPG / 分层 PSD
pub fn export_sheet(req: ExportRequest) -> Result<ExportResult, String> {
    let start = Instant::now();
    let canvas_w = req.width.clamp(512, 12000);
    let canvas_h = req.height.clamp(512, 12000);

    // 1. 多线程并行处理每个已填充槽位
    let rendered_slots: Vec<RenderedSlot> = req
        .slots
        .par_iter()
        .filter(|s| !s.image_path.trim().is_empty())
        .map(|slot| render_single_slot(slot, canvas_w, canvas_h, req.gap_px, req.background_color))
        .collect::<Result<Vec<_>, String>>()?;

    // 2. 创建最终高清画布并按顺序合成
    let bg_rgba = Rgba([
        req.background_color[0],
        req.background_color[1],
        req.background_color[2],
        255,
    ]);
    let mut canvas = RgbaImage::from_pixel(canvas_w, canvas_h, bg_rgba);

    for slot in &rendered_slots {
        alpha_blend_onto(&mut canvas, &slot.image, slot.x, slot.y);
    }

    // 3. 按格式无损编码写出
    let fmt = req.format.to_lowercase();
    match fmt.as_str() {
        "png" => {
            let file = File::create(&req.output_path)
                .map_err(|e| format!("创建输出文件失败: {}", e))?;
            let writer = BufWriter::new(file);
            let encoder = PngEncoder::new_with_quality(
                writer,
                CompressionType::Default,
                PngFilter::Adaptive,
            );
            // 无损 RGB PNG（体积更小且完全无损）
            let rgb = rgba_to_rgb_bytes(&canvas);
            encoder
                .write_image(&rgb, canvas_w, canvas_h, ColorType::Rgb8.into())
                .map_err(|e| format!("PNG 编码失败: {}", e))?;
        }
        "jpg" | "jpeg" => {
            let file = File::create(&req.output_path)
                .map_err(|e| format!("创建输出文件失败: {}", e))?;
            let writer = BufWriter::new(file);
            let quality = req.jpg_quality.clamp(80, 100);
            let mut encoder = JpegEncoder::new_with_quality(writer, quality);
            let rgb = rgba_to_rgb_bytes(&canvas);
            encoder
                .encode(&rgb, canvas_w, canvas_h, ColorType::Rgb8.into())
                .map_err(|e| format!("JPEG 编码失败: {}", e))?;
        }
        "psd" => {
            let psd_layers: Vec<PsdLayer> = rendered_slots
                .into_iter()
                .map(|s| PsdLayer {
                    name: s.label,
                    left: s.x,
                    top: s.y,
                    image: s.image,
                })
                .collect();
            write_layered_psd(&req.output_path, &canvas, req.background_color, &psd_layers)?;
        }
        other => return Err(format!("不支持的导出格式: {}", other)),
    }

    let file_size_bytes = fs::metadata(&req.output_path).map(|m| m.len()).unwrap_or(0);
    Ok(ExportResult {
        output_path: req.output_path,
        width: canvas_w,
        height: canvas_h,
        file_size_bytes,
        elapsed_ms: start.elapsed().as_millis(),
    })
}

fn render_single_slot(
    slot: &SlotRenderConfig,
    canvas_w: u32,
    canvas_h: u32,
    gap_px: u32,
    canvas_bg: [u8; 3],
) -> Result<RenderedSlot, String> {
    // 计算槽位在最终画布中的精确像素区域（扣除 gap）
    let half_gap = (gap_px as f32) * 0.5;
    let raw_x0 = slot.slot_rect.left * canvas_w as f32;
    let raw_y0 = slot.slot_rect.top * canvas_h as f32;
    let raw_x1 = (slot.slot_rect.left + slot.slot_rect.width) * canvas_w as f32;
    let raw_y1 = (slot.slot_rect.top + slot.slot_rect.height) * canvas_h as f32;

    let pad_l = if slot.slot_rect.left > 0.001 { half_gap } else { gap_px as f32 };
    let pad_t = if slot.slot_rect.top > 0.001 { half_gap } else { gap_px as f32 };
    let pad_r = if (slot.slot_rect.left + slot.slot_rect.width) < 0.999 { half_gap } else { gap_px as f32 };
    let pad_b = if (slot.slot_rect.top + slot.slot_rect.height) < 0.999 { half_gap } else { gap_px as f32 };

    let sx = (raw_x0 + pad_l).round().max(0.0) as i32;
    let sy = (raw_y0 + pad_t).round().max(0.0) as i32;
    let sw = ((raw_x1 - pad_r).round() as i32 - sx).max(1) as u32;
    let sh = ((raw_y1 - pad_b).round() as i32 - sy).max(1) as u32;

    // 1. 读取原始高清图（自动 EXIF 旋转 + AI扶正/用户手动旋转）
    let mut src = load_image_oriented(&slot.image_path)?;
    if slot.rotation_deg % 360 != 0 {
        src = crate::pose_ai::rotate_cw(&src, slot.rotation_deg);
    }
    if slot.flip_x {
        image::imageops::flip_horizontal_in_place(&mut src);
    }

    // 2. 可选平滑统一背景白场（消除不同棚拍图之间的轻微底色差）
    if slot.unify_bg {
        unify_slot_background(&mut src, canvas_bg);
    }

    // 3. 在原始高清图上先执行精准羽化人脸模糊（像素级无损，绝不糊到头发/衣领）
    if slot.blur_enabled {
        for region in &slot.blur_regions {
            let mut adj = region.clone();
            if slot.flip_x {
                adj.cx = 1.0 - adj.cx;
            }
            apply_feathered_face_blur(&mut src, &adj);
        }
    }

    // 4. 计算与前端 Canvas 100% 一致的等比缩放与偏移坐标
    let iw = src.width() as f32;
    let ih = src.height() as f32;
    let swf = sw as f32;
    let shf = sh as f32;

    let base_scale = if slot.fit_mode == "contain" {
        (swf / iw).min(shf / ih)
    } else {
        (swf / iw).max(shf / ih)
    };

    let zoom = slot.zoom.clamp(0.1, 10.0);
    let draw_w = (iw * base_scale * zoom).round().max(1.0) as u32;
    let draw_h = (ih * base_scale * zoom).round().max(1.0) as u32;

    // 一次性 Lanczos3 高清重采样（零二次缩放损失）
    let resized = resize_rgba_lanczos3(&src, draw_w, draw_h)?;

    let center_x = swf * 0.5 + slot.offset_x * swf;
    let center_y = shf * 0.5 + slot.offset_y * shf;
    let draw_x = (center_x - draw_w as f32 * 0.5).round() as i32;
    let draw_y = (center_y - draw_h as f32 * 0.5).round() as i32;

    // 5. 生成槽位独立图层（空白处透明，这样既无缝露出画布底色，又完美适配 PSD 分层）
    let mut slot_img = RgbaImage::from_pixel(sw, sh, Rgba([0, 0, 0, 0]));

    let dst_x0 = draw_x.max(0);
    let dst_y0 = draw_y.max(0);
    let dst_x1 = (draw_x + draw_w as i32).min(sw as i32);
    let dst_y1 = (draw_y + draw_h as i32).min(sh as i32);

    if dst_x1 > dst_x0 && dst_y1 > dst_y0 {
        for y in dst_y0..dst_y1 {
            let src_y = (y - draw_y) as u32;
            for x in dst_x0..dst_x1 {
                let src_x = (x - draw_x) as u32;
                let p = *resized.get_pixel(src_x, src_y);
                slot_img.put_pixel(x as u32, y as u32, p);
            }
        }
    }

    // 6. 可选槽位四边柔化（仅在边缘做极细过渡，彻底消除拼贴硬缝）
    if slot.edge_feather > 0.0005 {
        let feather_px = (sw.min(sh) as f32 * slot.edge_feather).clamp(2.0, 48.0);
        apply_slot_edge_feather(&mut slot_img, feather_px);
    }

    Ok(RenderedSlot {
        label: slot.slot_label.clone(),
        x: sx,
        y: sy,
        image: slot_img,
    })
}

/// 局部可分离高精度高斯模糊 + 径向三次 Smoothstep 羽化蒙版
pub fn apply_feathered_face_blur(img: &mut RgbaImage, region: &FaceBlurRegion) {
    let (w, h) = img.dimensions();
    let cx = region.cx * w as f32;
    let cy = region.cy * h as f32;
    let rx = (region.rx * w as f32).max(4.0);
    let ry = (region.ry * h as f32).max(4.0);

    // 模糊半径随人脸像素尺寸自适应，保证不同分辨率观感统一
    let sigma_px = (region.sigma.clamp(0.02, 0.8) * (rx * 2.0)).clamp(2.0, 90.0);
    let radius = (sigma_px * 2.8).ceil() as i32;
    let feather = region.feather.clamp(0.05, 0.95);

    // 仅处理椭圆外扩 radius 后的局部区域，极快且零多余计算
    let pad = radius + 4;
    let x0 = ((cx - rx).floor() as i32 - pad).max(0) as u32;
    let y0 = ((cy - ry).floor() as i32 - pad).max(0) as u32;
    let x1 = ((cx + rx).ceil() as i32 + pad).min(w as i32) as u32;
    let y1 = ((cy + ry).ceil() as i32 + pad).min(h as i32) as u32;

    if x1 <= x0 || y1 <= y0 {
        return;
    }

    let rw = (x1 - x0) as usize;
    let rh = (y1 - y0) as usize;

    // 构建 1D 高斯核
    let ksize = (radius * 2 + 1) as usize;
    let mut kernel = vec![0.0f32; ksize];
    let mut ksum = 0.0f32;
    let inv_2sig2 = 1.0 / (2.0 * sigma_px * sigma_px);
    for i in -radius..=radius {
        let v = (-(i * i) as f32 * inv_2sig2).exp();
        kernel[(i + radius) as usize] = v;
        ksum += v;
    }
    for v in &mut kernel {
        *v /= ksum;
    }

    // 拷贝局部像素到 f32 缓冲
    let mut buf = vec![[0.0f32; 4]; rw * rh];
    for ly in 0..rh {
        let gy = y0 + ly as u32;
        for lx in 0..rw {
            let p = img.get_pixel(x0 + lx as u32, gy);
            buf[ly * rw + lx] = [p[0] as f32, p[1] as f32, p[2] as f32, p[3] as f32];
        }
    }

    // 水平 1D 卷积
    let mut tmp = vec![[0.0f32; 4]; rw * rh];
    for ly in 0..rh {
        let row = ly * rw;
        for lx in 0..rw {
            let mut acc = [0.0f32; 4];
            for k in -radius..=radius {
                let sx = (lx as i32 + k).clamp(0, rw as i32 - 1) as usize;
                let wt = kernel[(k + radius) as usize];
                let px = buf[row + sx];
                acc[0] += px[0] * wt;
                acc[1] += px[1] * wt;
                acc[2] += px[2] * wt;
                acc[3] += px[3] * wt;
            }
            tmp[row + lx] = acc;
        }
    }

    // 垂直 1D 卷积 + 椭圆平滑羽化混合回原图
    let inner = (1.0 - feather).max(0.0);
    let ell_x0 = ((cx - rx).floor() as i32).max(x0 as i32) as u32;
    let ell_y0 = ((cy - ry).floor() as i32).max(y0 as i32) as u32;
    let ell_x1 = ((cx + rx).ceil() as i32).min(x1 as i32) as u32;
    let ell_y1 = ((cy + ry).ceil() as i32).min(y1 as i32) as u32;

    for gy in ell_y0..ell_y1 {
        let ly = (gy - y0) as usize;
        let dy = (gy as f32 + 0.5 - cy) / ry;
        let dy2 = dy * dy;
        for gx in ell_x0..ell_x1 {
            let dx = (gx as f32 + 0.5 - cx) / rx;
            let dist2 = dx * dx + dy2;
            if dist2 >= 1.0 {
                continue;
            }
            let dist = dist2.sqrt();
            let alpha = if dist <= inner {
                1.0
            } else {
                let t = ((dist - inner) / (1.0 - inner)).clamp(0.0, 1.0);
                // Smoothstep (3t^2 - 2t^3) 反相，边缘极度柔和自然
                1.0 - (t * t * (3.0 - 2.0 * t))
            };

            let lx = (gx - x0) as usize;
            let mut acc = [0.0f32; 4];
            for k in -radius..=radius {
                let sy = (ly as i32 + k).clamp(0, rh as i32 - 1) as usize;
                let wt = kernel[(k + radius) as usize];
                let px = tmp[sy * rw + lx];
                acc[0] += px[0] * wt;
                acc[1] += px[1] * wt;
                acc[2] += px[2] * wt;
                acc[3] += px[3] * wt;
            }

            let orig = img.get_pixel(gx, gy);
            let inv = 1.0 - alpha;
            let nr = (orig[0] as f32 * inv + acc[0] * alpha).round().clamp(0.0, 255.0) as u8;
            let ng = (orig[1] as f32 * inv + acc[1] * alpha).round().clamp(0.0, 255.0) as u8;
            let nb = (orig[2] as f32 * inv + acc[2] * alpha).round().clamp(0.0, 255.0) as u8;
            img.put_pixel(gx, gy, Rgba([nr, ng, nb, orig[3]]));
        }
    }
}

/// 轻柔背景白场对齐：仅针对接近边缘背景色的棚拍底色做柔和校正，保护人物肤色与服装
fn unify_slot_background(img: &mut RgbaImage, target_bg: [u8; 3]) {
    let (src_bg, uniformity) = estimate_border_background(img);
    if uniformity < 0.45 {
        return;
    }

    let dr_bg = target_bg[0] as f32 - src_bg[0] as f32;
    let dg_bg = target_bg[1] as f32 - src_bg[1] as f32;
    let db_bg = target_bg[2] as f32 - src_bg[2] as f32;
    if dr_bg.abs() < 1.5 && dg_bg.abs() < 1.5 && db_bg.abs() < 1.5 {
        return;
    }

    let inner_dist = 14.0f32;
    let outer_dist = 42.0f32;

    for p in img.pixels_mut() {
        let dr = p[0] as f32 - src_bg[0] as f32;
        let dg = p[1] as f32 - src_bg[1] as f32;
        let db = p[2] as f32 - src_bg[2] as f32;
        let d = (dr * dr + dg * dg + db * db).sqrt();
        if d >= outer_dist {
            continue;
        }
        let w = if d <= inner_dist {
            1.0
        } else {
            let t = (d - inner_dist) / (outer_dist - inner_dist);
            1.0 - (t * t * (3.0 - 2.0 * t))
        };
        p[0] = (p[0] as f32 + dr_bg * w).round().clamp(0.0, 255.0) as u8;
        p[1] = (p[1] as f32 + dg_bg * w).round().clamp(0.0, 255.0) as u8;
        p[2] = (p[2] as f32 + db_bg * w).round().clamp(0.0, 255.0) as u8;
    }
}

fn apply_slot_edge_feather(img: &mut RgbaImage, feather_px: f32) {
    let (w, h) = img.dimensions();
    let wf = w as f32;
    let hf = h as f32;
    for y in 0..h {
        let dy = (y as f32 + 0.5).min(hf - (y as f32 + 0.5));
        let ay = if dy < feather_px {
            let t = (dy / feather_px).clamp(0.0, 1.0);
            t * t * (3.0 - 2.0 * t)
        } else {
            1.0
        };
        for x in 0..w {
            let dx = (x as f32 + 0.5).min(wf - (x as f32 + 0.5));
            if dy >= feather_px && dx >= feather_px {
                continue;
            }
            let ax = if dx < feather_px {
                let t = (dx / feather_px).clamp(0.0, 1.0);
                t * t * (3.0 - 2.0 * t)
            } else {
                1.0
            };
            let p = img.get_pixel_mut(x, y);
            p[3] = (p[3] as f32 * ax.min(ay)).round().clamp(0.0, 255.0) as u8;
        }
    }
}

fn alpha_blend_onto(canvas: &mut RgbaImage, src: &RgbaImage, ox: i32, oy: i32) {
    let (cw, ch) = canvas.dimensions();
    let (sw, sh) = src.dimensions();
    for sy in 0..sh {
        let cy = oy + sy as i32;
        if cy < 0 || cy >= ch as i32 {
            continue;
        }
        for sx in 0..sw {
            let cx = ox + sx as i32;
            if cx < 0 || cx >= cw as i32 {
                continue;
            }
            let sp = src.get_pixel(sx, sy);
            let a = sp[3];
            if a == 0 {
                continue;
            }
            if a == 255 {
                canvas.put_pixel(cx as u32, cy as u32, *sp);
            } else {
                let dp = canvas.get_pixel(cx as u32, cy as u32);
                let af = a as f32 / 255.0;
                let inv = 1.0 - af;
                let r = (sp[0] as f32 * af + dp[0] as f32 * inv).round() as u8;
                let g = (sp[1] as f32 * af + dp[1] as f32 * inv).round() as u8;
                let b = (sp[2] as f32 * af + dp[2] as f32 * inv).round() as u8;
                canvas.put_pixel(cx as u32, cy as u32, Rgba([r, g, b, 255]));
            }
        }
    }
}

fn rgba_to_rgb_bytes(img: &RgbaImage) -> Vec<u8> {
    let mut out = Vec::with_capacity((img.width() * img.height() * 3) as usize);
    for p in img.pixels() {
        out.push(p[0]);
        out.push(p[1]);
        out.push(p[2]);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{FaceBlurRegion, RectNorm};

    #[test]
    fn test_feathered_blur_only_affects_inside_ellipse() {
        let mut img = RgbaImage::from_fn(200, 200, |x, y| {
            if (x / 4 + y / 4) % 2 == 0 {
                Rgba([220, 160, 130, 255])
            } else {
                Rgba([40, 30, 25, 255])
            }
        });
        let before_corner = *img.get_pixel(5, 5);
        let region = FaceBlurRegion {
            id: "t".to_string(),
            cx: 0.5,
            cy: 0.5,
            rx: 0.18,
            ry: 0.22,
            sigma: 0.25,
            feather: 0.5,
        };
        apply_feathered_face_blur(&mut img, &region);

        // 椭圆外区域像素必须 100% 保持锐利不变
        assert_eq!(*img.get_pixel(5, 5), before_corner);
        // 椭圆中心棋盘格被柔和平均，不再是极端 220 或 40
        let center_r = img.get_pixel(100, 100)[0];
        assert!(center_r > 80 && center_r < 190, "center_r was {}", center_r);
    }

    #[test]
    fn test_export_png_and_psd_pipeline() {
        let tmp_dir = std::env::temp_dir().join("ps_sst_unit_test");
        let _ = fs::create_dir_all(&tmp_dir);
        let src_path = tmp_dir.join("sample_src.png");

        // 构造一张带浅灰底 + 人物剪影与肤色头部的测试原图
        let src_img = RgbaImage::from_fn(400, 800, |x, y| {
            if x >= 150 && x <= 250 && y >= 60 && y <= 140 {
                Rgba([220, 175, 148, 255]) // 面部肤色
            } else if x >= 120 && x <= 280 && y >= 141 && y <= 740 {
                Rgba([35, 35, 42, 255]) // 黑色服装
            } else {
                Rgba([244, 244, 246, 255]) // 棚拍浅灰底
            }
        });
        src_img.save(&src_path).expect("save sample src");

        // 1. 测试图像分析管线不崩溃并能生成预览图
        let analyzed = crate::vision::analyze_single_image(src_path.to_str().unwrap())
            .expect("analyze image");
        assert!(analyzed.preview_data_url.starts_with("data:image/jpeg;base64,"));

        // 2. 测试无损 PNG 导出（带手动测试模糊框）
        let png_out = tmp_dir.join("out_sheet.png");
        let test_face = FaceBlurRegion {
            id: "test-face".to_string(),
            cx: 0.5,
            cy: 0.13,
            rx: 0.12,
            ry: 0.06,
            sigma: 0.24,
            feather: 0.55,
        };
        let slot = SlotRenderConfig {
            slot_id: "body_front".to_string(),
            slot_label: "全身·正面".to_string(),
            slot_rect: RectNorm {
                left: 0.0,
                top: 0.0,
                width: 0.5,
                height: 1.0,
            },
            image_path: src_path.to_string_lossy().to_string(),
            rotation_deg: 0,
            fit_mode: "contain".to_string(),
            zoom: 1.0,
            offset_x: 0.0,
            offset_y: 0.0,
            flip_x: false,
            blur_enabled: true,
            blur_regions: vec![test_face],
            unify_bg: true,
            edge_feather: 0.004,
        };
        let res_png = export_sheet(ExportRequest {
            width: 1200,
            height: 1200,
            background_color: [247, 247, 247],
            gap_px: 0,
            format: "png".to_string(),
            jpg_quality: 98,
            output_path: png_out.to_string_lossy().to_string(),
            slots: vec![slot.clone()],
        })
        .expect("export png");
        assert_eq!(res_png.width, 1200);
        assert!(res_png.file_size_bytes > 1000);

        // 3. 测试分层 PSD 导出
        let psd_out = tmp_dir.join("out_sheet.psd");
        let res_psd = export_sheet(ExportRequest {
            width: 1200,
            height: 1200,
            background_color: [247, 247, 247],
            gap_px: 0,
            format: "psd".to_string(),
            jpg_quality: 98,
            output_path: psd_out.to_string_lossy().to_string(),
            slots: vec![slot],
        })
        .expect("export psd");
        assert!(res_psd.file_size_bytes > 1000);
        let psd_bytes = fs::read(&psd_out).expect("read psd");
        assert_eq!(&psd_bytes[0..4], b"8BPS");

        let _ = fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    #[ignore]
    fn test_real_user_14_photos() {
        let dir = std::path::Path::new(r"C:\Users\S-78\Downloads\_农家乐老板（郝扬）");
        let mut paths: Vec<String> = fs::read_dir(dir)
            .expect("read user folder")
            .filter_map(|e| e.ok())
            .map(|e| e.path())
            .filter(|p| p.is_file())
            .map(|p| p.to_string_lossy().to_string())
            .collect();
        paths.sort();

        println!("=== Analyzing {} real photos ===", paths.len());
        let mut analyzed = Vec::new();
        for p in &paths {
            let a = crate::vision::analyze_single_image(p).expect("analyze real photo");
            println!(
                "{} | {}x{} | rot={} | shot={:<8} | view={:<8} | yaw={:>6.1} | shW={:.3} | conf={:.2} | back={} | face={:?}",
                a.name,
                a.width,
                a.height,
                a.analysis.auto_rotation_deg,
                a.analysis.shot_type,
                a.analysis.view_angle,
                a.analysis.yaw_deg,
                a.analysis.shoulder_width_norm,
                a.analysis.pose_confidence,
                a.analysis.is_back_view_likely,
                a.analysis.face_region.as_ref().map(|f| (f.cx, f.cy, f.rx, f.ry))
            );
            analyzed.push(a);
        }

        // 用与前端 smartAssign.ts 相同的 10 图模板打分规则自动分配并合成实测图
        let slot_defs: Vec<(&str, &str, &str, &str, RectNorm, bool)> = vec![
            ("main_closeup", "正面大特写", "closeup", "front", RectNorm { left: 0.0, top: 0.0, width: 0.38, height: 0.65 }, false),
            ("body_front", "全身·正面", "fullbody", "front", RectNorm { left: 0.38, top: 0.0, width: 0.155, height: 0.65 }, true),
            ("body_side45", "全身·45°侧", "fullbody", "side_45_any", RectNorm { left: 0.535, top: 0.0, width: 0.155, height: 0.65 }, true),
            ("body_side90", "全身·90°正侧", "fullbody", "side_90_any", RectNorm { left: 0.69, top: 0.0, width: 0.155, height: 0.65 }, true),
            ("body_back", "全身·背面", "fullbody", "back", RectNorm { left: 0.845, top: 0.0, width: 0.155, height: 0.65 }, false),
            ("cu_r45", "特写·右45°", "closeup", "right_45", RectNorm { left: 0.0, top: 0.65, width: 0.2, height: 0.35 }, false),
            ("cu_l45", "特写·左45°", "closeup", "left_45", RectNorm { left: 0.2, top: 0.65, width: 0.2, height: 0.35 }, false),
            ("cu_r90", "特写·右90°", "closeup", "right_90", RectNorm { left: 0.4, top: 0.65, width: 0.2, height: 0.35 }, false),
            ("cu_l90", "特写·左90°", "closeup", "left_90", RectNorm { left: 0.6, top: 0.65, width: 0.2, height: 0.35 }, false),
            ("cu_back", "特写·背面后脑", "closeup", "back", RectNorm { left: 0.8, top: 0.65, width: 0.2, height: 0.35 }, false),
        ];

        let score_fn = |a: &crate::models::AnalyzedImage, slot_id: &str, role: &str, expected: &str| -> f32 {
            let ana = &a.analysis;
            let mut s = if ana.shot_type == role { 120.0 } else { -120.0 };
            let is_back = ana.view_angle == "back" || ana.is_back_view_likely;
            let exp_back = expected == "back";
            if is_back && exp_back {
                s += 110.0;
            } else if is_back != exp_back {
                s -= 110.0;
            } else {
                let yaw = ana.yaw_deg;
                match expected {
                    "front" => {
                        let cw = if slot_id == "main_closeup" { 48.0 } else { 22.0 };
                        let fb = if slot_id == "main_closeup" {
                            ana.face_region.as_ref().map(|f| f.ry * 120.0).unwrap_or(0.0)
                        } else {
                            0.0
                        };
                        s += 100.0 - yaw.abs() * 1.45 + ana.shoulder_width_norm * cw + fb;
                    }
                    "right_45" => s += if yaw > 5.0 { 95.0 - (yaw - 45.0).abs() * 1.25 } else { -35.0 - (yaw - 45.0).abs() * 0.5 },
                    "left_45" => s += if yaw < -5.0 { 95.0 - (yaw + 45.0).abs() * 1.25 } else { -35.0 - (yaw + 45.0).abs() * 0.5 },
                    "right_90" => s += if yaw > 20.0 { 98.0 - (yaw - 88.0).abs() * 1.15 - ana.shoulder_width_norm * 14.0 } else { -40.0 - (yaw - 88.0).abs() * 0.5 },
                    "left_90" => s += if yaw < -20.0 { 98.0 - (yaw + 88.0).abs() * 1.15 - ana.shoulder_width_norm * 14.0 } else { -40.0 - (yaw + 88.0).abs() * 0.5 },
                    "side_45_any" => s += 92.0 - (yaw.abs() - 46.0).abs() * 1.3,
                    "side_90_any" => s += 95.0 - (yaw.abs() - 88.0).abs() * 1.2 - ana.shoulder_width_norm * 16.0,
                    _ => {}
                }
            }
            s + ana.pose_confidence * 12.0
        };

        let mut pairs: Vec<(usize, usize, f32)> = Vec::new();
        for (si, def) in slot_defs.iter().enumerate() {
            for (ai, a) in analyzed.iter().enumerate() {
                pairs.push((si, ai, score_fn(a, def.0, def.2, def.3)));
            }
        }
        pairs.sort_by(|a, b| b.2.partial_cmp(&a.2).unwrap());

        let mut assigned = vec![None; slot_defs.len()];
        let mut used = vec![false; analyzed.len()];
        for (si, ai, sc) in pairs {
            if assigned[si].is_none() && !used[ai] && sc > -30.0 {
                assigned[si] = Some(ai);
                used[ai] = true;
            }
        }

        let cw = 2000u32;
        let ch = 1500u32;
        let mut render_slots = Vec::new();
        println!("\n=== Matched 10-slot Template ===");
        for (si, def) in slot_defs.iter().enumerate() {
            if let Some(ai) = assigned[si] {
                let a = &analyzed[ai];
                println!("Slot {:<14} ({}) <- {} [{} yaw={:.1}]", def.0, def.1, a.name, a.analysis.view_angle, a.analysis.yaw_deg);
                let sw = def.4.width * cw as f32;
                let sh = def.4.height * ch as f32;

                let (fit_mode, zoom, offset_x, offset_y) = if def.2 == "fullbody" {
                    if let Some(ref b) = a.analysis.subject_bbox {
                        let base = (sw / a.width as f32).min(sh / a.height as f32);
                        let z = ((sh * 0.91 / b.height) / (a.height as f32 * base)).clamp(0.5, 3.5);
                        let dh = a.height as f32 * base * z;
                        let dw = a.width as f32 * base * z;
                        let ox = ((0.5 - (b.left + b.width * 0.5)) * dw) / sw;
                        let dy = 0.96 * sh - (b.top + b.height) * dh;
                        let oy = (dy + dh * 0.5 - sh * 0.5) / sh;
                        ("contain".to_string(), z, ox, oy)
                    } else {
                        ("contain".to_string(), 1.0, 0.0, 0.0)
                    }
                } else {
                    let base = (sw / a.width as f32).max(sh / a.height as f32);
                    let z = if let Some(ref f) = a.analysis.face_region {
                        let cur_r = (f.ry * 2.0 * a.height as f32 * base) / sh;
                        if cur_r < 0.34 { (0.34 / cur_r).clamp(1.0, 1.65) } else { 1.0 }
                    } else if let Some(ref b) = a.analysis.subject_bbox {
                        if b.width > 0.2 && b.width < 0.65 { (0.72 / b.width).clamp(1.0, 1.45) } else { 1.0 }
                    } else {
                        1.0
                    };
                    let dw = a.width as f32 * base * z;
                    let dh = a.height as f32 * base * z;
                    let (tx, ty) = if let Some(ref f) = a.analysis.face_region {
                        (f.cx, f.cy)
                    } else if let Some(ref b) = a.analysis.subject_bbox {
                        (b.left + b.width * 0.5, b.top + b.height * 0.26)
                    } else {
                        (0.5, 0.36)
                    };
                    let max_ox = ((dw - sw) * 0.5).max(0.0) / sw;
                    let max_oy = ((dh - sh) * 0.5).max(0.0) / sh;
                    let ox = (((0.5 - tx) * dw) / sw).clamp(-max_ox, max_ox);
                    let oy = ((0.34 * sh - ty * dh + dh * 0.5 - sh * 0.5) / sh).clamp(-max_oy, max_oy);
                    ("cover".to_string(), z, ox, oy)
                };

                render_slots.push(SlotRenderConfig {
                    slot_id: def.0.to_string(),
                    slot_label: def.1.to_string(),
                    slot_rect: def.4.clone(),
                    image_path: a.path.clone(),
                    rotation_deg: a.analysis.auto_rotation_deg,
                    fit_mode,
                    zoom,
                    offset_x,
                    offset_y,
                    flip_x: false,
                    blur_enabled: def.5 && !a.analysis.is_back_view_likely && a.analysis.face_region.is_some(),
                    blur_regions: if def.5 { a.analysis.face_region.clone().into_iter().collect() } else { vec![] },
                    unify_bg: true,
                    edge_feather: 0.004,
                });
            }
        }

        let out_dir = std::path::Path::new(r"C:\Users\S-78\.gemini\antigravity\brain\88a04a1b-5fa7-4ad9-b62c-c06d1da8946c\scratch");
        let _ = fs::create_dir_all(out_dir);
        let out_file = out_dir.join("real_test_sheet10.jpg");
        let res = export_sheet(ExportRequest {
            width: cw,
            height: ch,
            background_color: [247, 247, 247],
            gap_px: 0,
            format: "jpg".to_string(),
            jpg_quality: 95,
            output_path: out_file.to_string_lossy().to_string(),
            slots: render_slots,
        })
        .expect("export real test sheet");
        println!("Exported real test sheet to {} ({} ms, {} bytes)", res.output_path, res.elapsed_ms, res.file_size_bytes);
    }
}
