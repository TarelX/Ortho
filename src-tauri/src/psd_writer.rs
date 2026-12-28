use image::{Rgba, RgbaImage};
use std::fs::File;
use std::io::{BufWriter, Write};

pub struct PsdLayer {
    pub name: String,
    pub left: i32,
    pub top: i32,
    pub image: RgbaImage,
}

/// 纯 Rust 写出标准 Adobe Photoshop 分层 8-bit RGB PSD 文件（PackBits RLE 压缩）
/// 可直接在 Adobe Photoshop / Photopea / Affinity Photo 中无损分层打开与精修
pub fn write_layered_psd(
    path: &str,
    merged: &RgbaImage,
    bg_color: [u8; 3],
    layers: &[PsdLayer],
) -> Result<(), String> {
    let w = merged.width();
    let h = merged.height();
    if w > 30000 || h > 30000 {
        return Err("PSD 格式最大支持 30000x30000 像素".to_string());
    }

    let file = File::create(path).map_err(|e| format!("创建 PSD 文件失败: {}", e))?;
    let mut out = BufWriter::new(file);

    // 1. File Header (26 bytes)
    out.write_all(b"8BPS").map_err(io_err)?;
    write_u16(&mut out, 1)?; // Version 1 (PSD)
    out.write_all(&[0u8; 6]).map_err(io_err)?; // Reserved
    write_u16(&mut out, 3)?; // Channels: 3 (RGB merged)
    write_u32(&mut out, h)?;
    write_u32(&mut out, w)?;
    write_u16(&mut out, 8)?; // Depth: 8-bit
    write_u16(&mut out, 3)?; // Color Mode: RGB

    // 2. Color Mode Data Section (empty for RGB)
    write_u32(&mut out, 0)?;

    // 3. Image Resources Section (empty)
    write_u32(&mut out, 0)?;

    // 4. Layer and Mask Information Section
    let bg_img = RgbaImage::from_pixel(w, h, Rgba([bg_color[0], bg_color[1], bg_color[2], 255]));
    let bg_layer = PsdLayer {
        name: "Background".to_string(),
        left: 0,
        top: 0,
        image: bg_img,
    };

    let mut all_layers: Vec<&PsdLayer> = Vec::with_capacity(layers.len() + 1);
    all_layers.push(&bg_layer);
    for l in layers {
        all_layers.push(l);
    }

    let layer_info_bytes = build_layer_info(&all_layers);
    // Layer and Mask section = [4-byte layer_info_len + layer_info] + [4-byte global_mask_len = 0]
    let section_len = 4u32 + layer_info_bytes.len() as u32 + 4u32;
    write_u32(&mut out, section_len)?;
    write_u32(&mut out, layer_info_bytes.len() as u32)?;
    out.write_all(&layer_info_bytes).map_err(io_err)?;
    write_u32(&mut out, 0)?; // Global layer mask info = empty

    // 5. Merged Image Data Section (Compression = 1 PackBits RLE, 3 channels R, G, B)
    write_u16(&mut out, 1)?; // RLE
    let mut row_counts: Vec<u16> = Vec::with_capacity((h * 3) as usize);
    let mut rle_body: Vec<u8> = Vec::new();
    let mut scanline = vec![0u8; w as usize];

    for ch in 0..3usize {
        for y in 0..h {
            for x in 0..w {
                scanline[x as usize] = merged.get_pixel(x, y)[ch];
            }
            let start = rle_body.len();
            packbits_encode(&scanline, &mut rle_body);
            row_counts.push((rle_body.len() - start) as u16);
        }
    }

    for count in row_counts {
        write_u16(&mut out, count)?;
    }
    out.write_all(&rle_body).map_err(io_err)?;
    out.flush().map_err(io_err)?;
    Ok(())
}

fn build_layer_info(layers: &[&PsdLayer]) -> Vec<u8> {
    let mut channel_blobs: Vec<Vec<(i16, Vec<u8>)>> = Vec::with_capacity(layers.len());

    // 先压缩每个图层的 4 个通道 (A=-1, R=0, G=1, B=2)
    for layer in layers {
        let lw = layer.image.width();
        let lh = layer.image.height();
        let mut chs = Vec::with_capacity(4);
        for (ch_id, idx) in [(-1i16, 3usize), (0, 0), (1, 1), (2, 2)] {
            let blob = encode_channel_rle(&layer.image, lw, lh, idx);
            chs.push((ch_id, blob));
        }
        channel_blobs.push(chs);
    }

    let mut buf = Vec::new();
    // Layer count (i16)
    buf.extend_from_slice(&(layers.len() as i16).to_be_bytes());

    // Layer records
    for (i, layer) in layers.iter().enumerate() {
        let lw = layer.image.width() as i32;
        let lh = layer.image.height() as i32;
        let top = layer.top;
        let left = layer.left;
        let bottom = top + lh;
        let right = left + lw;

        buf.extend_from_slice(&top.to_be_bytes());
        buf.extend_from_slice(&left.to_be_bytes());
        buf.extend_from_slice(&bottom.to_be_bytes());
        buf.extend_from_slice(&right.to_be_bytes());

        // Number of channels = 4 (A, R, G, B)
        buf.extend_from_slice(&4u16.to_be_bytes());
        for (ch_id, blob) in &channel_blobs[i] {
            buf.extend_from_slice(&ch_id.to_be_bytes());
            buf.extend_from_slice(&(blob.len() as u32).to_be_bytes());
        }

        // Blend mode signature & key
        buf.extend_from_slice(b"8BIM");
        buf.extend_from_slice(b"norm");
        buf.push(255); // Opacity
        buf.push(0); // Clipping
        buf.push(0); // Flags (visible)
        buf.push(0); // Filler

        // Extra data field: mask(4) + blending ranges(4) + pascal name + unicode name(luni)
        let mut extra = Vec::new();
        extra.extend_from_slice(&0u32.to_be_bytes()); // Layer mask data = 0
        extra.extend_from_slice(&0u32.to_be_bytes()); // Blending ranges = 0

        // Pascal string (ASCII fallback, padded to multiple of 4 bytes)
        let pascal_start = extra.len();
        let ascii_name: String = layer
            .name
            .chars()
            .map(|c| if c.is_ascii_graphic() || c == ' ' { c } else { '_' })
            .take(60)
            .collect();
        let name_bytes = ascii_name.as_bytes();
        extra.push(name_bytes.len() as u8);
        extra.extend_from_slice(name_bytes);
        while (extra.len() - pascal_start) % 4 != 0 {
            extra.push(0);
        }

        // Additional Layer Info: Unicode layer name ('luni')，完美显示中文图层名
        let utf16: Vec<u16> = layer.name.encode_utf16().collect();
        let mut luni = Vec::new();
        luni.extend_from_slice(&(utf16.len() as u32).to_be_bytes());
        for u in &utf16 {
            luni.extend_from_slice(&u.to_be_bytes());
        }
        while luni.len() % 4 != 0 {
            luni.push(0);
        }
        extra.extend_from_slice(b"8BIM");
        extra.extend_from_slice(b"luni");
        extra.extend_from_slice(&(luni.len() as u32).to_be_bytes());
        extra.extend_from_slice(&luni);

        buf.extend_from_slice(&(extra.len() as u32).to_be_bytes());
        buf.extend_from_slice(&extra);
    }

    // Channel image data for each layer
    for chs in channel_blobs {
        for (_, blob) in chs {
            buf.extend_from_slice(&blob);
        }
    }

    // Layer info length must be even
    if buf.len() % 2 != 0 {
        buf.push(0);
    }
    buf
}

fn encode_channel_rle(img: &RgbaImage, w: u32, h: u32, channel_idx: usize) -> Vec<u8> {
    let mut row_counts: Vec<u16> = Vec::with_capacity(h as usize);
    let mut body: Vec<u8> = Vec::new();
    let mut line = vec![0u8; w as usize];

    for y in 0..h {
        for x in 0..w {
            line[x as usize] = img.get_pixel(x, y)[channel_idx];
        }
        let start = body.len();
        packbits_encode(&line, &mut body);
        row_counts.push((body.len() - start) as u16);
    }

    let mut out = Vec::with_capacity(2 + row_counts.len() * 2 + body.len());
    out.extend_from_slice(&1u16.to_be_bytes()); // RLE compression
    for c in row_counts {
        out.extend_from_slice(&c.to_be_bytes());
    }
    out.extend_from_slice(&body);
    out
}

/// 标准 Apple/Adobe PackBits RLE 编码
fn packbits_encode(src: &[u8], dst: &mut Vec<u8>) {
    let n = src.len();
    let mut i = 0;
    while i < n {
        // 检查连续重复字节（至少 3 个才值得 RLE）
        let mut run = 1;
        while i + run < n && run < 128 && src[i + run] == src[i] {
            run += 1;
        }
        if run >= 3 {
            dst.push((257 - run) as u8);
            dst.push(src[i]);
            i += run;
        } else {
            let lit_start = i;
            i += 1;
            while i < n && (i - lit_start) < 128 {
                if i + 2 < n && src[i] == src[i + 1] && src[i] == src[i + 2] {
                    break;
                }
                i += 1;
            }
            let lit_len = i - lit_start;
            dst.push((lit_len - 1) as u8);
            dst.extend_from_slice(&src[lit_start..i]);
        }
    }
}

fn write_u16<W: Write>(w: &mut W, v: u16) -> Result<(), String> {
    w.write_all(&v.to_be_bytes()).map_err(io_err)
}

fn write_u32<W: Write>(w: &mut W, v: u32) -> Result<(), String> {
    w.write_all(&v.to_be_bytes()).map_err(io_err)
}

fn io_err(e: std::io::Error) -> String {
    format!("写入 PSD 失败: {}", e)
}
