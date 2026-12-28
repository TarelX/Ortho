import { AnalyzedImage, FitMode, RectNorm, SlotState } from "../types";

export interface SlotPixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DrawGeometry {
  drawX: number;
  drawY: number;
  drawW: number;
  drawH: number;
  baseScale: number;
}

/** 计算槽位在画布像素中的精确边界（与 Rust composer.rs 保持 100% 同步） */
export function computeSlotPixelRect(
  slotRect: RectNorm,
  canvasW: number,
  canvasH: number,
  gapPx: number
): SlotPixelRect {
  const halfGap = gapPx * 0.5;
  const rawX0 = slotRect.left * canvasW;
  const rawY0 = slotRect.top * canvasH;
  const rawX1 = (slotRect.left + slotRect.width) * canvasW;
  const rawY1 = (slotRect.top + slotRect.height) * canvasH;

  const padL = slotRect.left > 0.001 ? halfGap : gapPx;
  const padT = slotRect.top > 0.001 ? halfGap : gapPx;
  const padR = slotRect.left + slotRect.width < 0.999 ? halfGap : gapPx;
  const padB = slotRect.top + slotRect.height < 0.999 ? halfGap : gapPx;

  const x = Math.max(0, Math.round(rawX0 + padL));
  const y = Math.max(0, Math.round(rawY0 + padT));
  const w = Math.max(1, Math.round(rawX1 - padR) - x);
  const h = Math.max(1, Math.round(rawY1 - padB) - y);
  return { x, y, w, h };
}

/** 计算图片在槽位局部坐标系内的精确绘制区域（与 Rust composer.rs 100% 同步） */
export function computeDrawGeometry(
  slotW: number,
  slotH: number,
  imgW: number,
  imgH: number,
  fitMode: FitMode,
  zoom: number,
  offsetX: number,
  offsetY: number
): DrawGeometry {
  const baseScale =
    fitMode === "contain"
      ? Math.min(slotW / imgW, slotH / imgH)
      : Math.max(slotW / imgW, slotH / imgH);

  const clampedZoom = Math.min(10, Math.max(0.1, zoom));
  const drawW = imgW * baseScale * clampedZoom;
  const drawH = imgH * baseScale * clampedZoom;

  const centerX = slotW * 0.5 + offsetX * slotW;
  const centerY = slotH * 0.5 + offsetY * slotH;

  return {
    drawX: centerX - drawW * 0.5,
    drawY: centerY - drawH * 0.5,
    drawW,
    drawH,
    baseScale,
  };
}

/** 计算单张全身照在给定槽位尺寸下“绝不裁切左右手臂/袖子”的最大安全身高占比 */
export function computeMaxSafeFullBodyHeightRatio(
  slotW: number,
  slotH: number,
  asset: AnalyzedImage,
  maxWidthFill = 0.94
): number {
  const bbox = asset.analysis.subjectBbox;
  if (!bbox || bbox.height < 0.15 || bbox.width < 0.05) {
    return 0.91;
  }
  const bodyPxW = bbox.width * asset.width;
  const bodyPxH = bbox.height * asset.height;
  const bodyAspect = bodyPxW / Math.max(1, bodyPxH);
  const maxBodyH = (slotW * maxWidthFill) / Math.max(0.05, bodyAspect);
  return Math.min(0.91, Math.max(0.45, maxBodyH / Math.max(1, slotH)));
}

/** 计算整组全身照的统一安全身高占比：既 100% 不切手臂，又保证所有全身照头顶/脚底等高齐平 */
export function computeSharedFullBodyHeightRatio(
  items: Array<{ slotW: number; slotH: number; asset: AnalyzedImage }>
): number {
  if (items.length === 0) return 0.91;
  let shared = 0.91;
  for (const item of items) {
    const safe = computeMaxSafeFullBodyHeightRatio(item.slotW, item.slotH, item.asset, 0.94);
    if (safe < shared) shared = safe;
  }
  return Number(shared.toFixed(4));
}

/**
 * 智能全身等身高 + 脚底齐平 + 左右防裁切双约束对齐算法
 * 同时保证人物宽度不超过槽位宽度的 94%（绝不裁切手臂/袖子）且脚底齐平在基准线上
 */
export function computeSmartFullBodyTransform(
  slotW: number,
  slotH: number,
  asset: AnalyzedImage,
  flipX: boolean,
  sharedHeightRatio?: number
): Pick<SlotState, "fitMode" | "zoom" | "offsetX" | "offsetY"> {
  const bbox = asset.analysis.subjectBbox;
  if (!bbox || bbox.height < 0.15) {
    return { fitMode: "contain", zoom: 1.0, offsetX: 0, offsetY: 0 };
  }

  const maxSafeRatio = computeMaxSafeFullBodyHeightRatio(slotW, slotH, asset, 0.94);
  const targetBodyHeightRatio =
    sharedHeightRatio !== undefined ? Math.min(sharedHeightRatio, maxSafeRatio) : maxSafeRatio;

  // 若整体因格子偏瘦稍微缩小了身高，垂直居中略偏下，保留协调上下呼吸感
  const targetFootBottomNorm = Math.min(0.96, 0.5 + targetBodyHeightRatio * 0.5 + 0.015);

  const fitMode: FitMode = "contain";
  const baseScale = Math.min(slotW / asset.width, slotH / asset.height);
  const desiredDrawH = (slotH * targetBodyHeightRatio) / bbox.height;
  const zoom = Math.min(3.5, Math.max(0.35, desiredDrawH / (asset.height * baseScale)));

  const drawH = asset.height * baseScale * zoom;
  const drawW = asset.width * baseScale * zoom;

  const rawCenterX = bbox.left + bbox.width * 0.5;
  const subjectCenterX = flipX ? 1.0 - rawCenterX : rawCenterX;
  const subjectBottomY = bbox.top + bbox.height;

  const offsetX = ((0.5 - subjectCenterX) * drawW) / slotW;
  const desiredDrawY = targetFootBottomNorm * slotH - subjectBottomY * drawH;
  const offsetY = (desiredDrawY + drawH * 0.5 - slotH * 0.5) / slotH;

  return {
    fitMode,
    zoom: Number(zoom.toFixed(4)),
    offsetX: Number(offsetX.toFixed(4)),
    offsetY: Number(offsetY.toFixed(4)),
  };
}

/**
 * 智能特写眼位/人脸对齐 + 头部大小归一化 + 头顶防裁切算法
 */
export function computeSmartCloseupTransform(
  slotW: number,
  slotH: number,
  asset: AnalyzedImage,
  flipX: boolean
): Pick<SlotState, "fitMode" | "zoom" | "offsetX" | "offsetY"> {
  const fitMode: FitMode = "cover";
  const baseScale = Math.max(slotW / asset.width, slotH / asset.height);

  const face = asset.analysis.faceRegion;
  const bbox = asset.analysis.subjectBbox;

  // 如果特写里人脸拍得偏小，温和放大使脸部高度(2*ry)至少占槽位高度的 32%（上限 1.5x）
  let zoom = 1.0;
  if (face && face.ry > 0.03) {
    const faceHAtBase = face.ry * 2.0 * asset.height * baseScale;
    const curRatio = faceHAtBase / slotH;
    const minTargetRatio = 0.32;
    if (curRatio < minTargetRatio) {
      zoom = Math.min(1.5, Math.max(1.0, minTargetRatio / curRatio));
    }
  } else if (bbox && bbox.width > 0.2 && bbox.width < 0.65) {
    zoom = Math.min(1.4, Math.max(1.0, 0.7 / bbox.width));
  }

  const drawW = asset.width * baseScale * zoom;
  const drawH = asset.height * baseScale * zoom;

  let targetX = 0.5;
  let targetY = 0.36;

  if (face) {
    targetX = flipX ? 1.0 - face.cx : face.cx;
    targetY = face.cy;
  } else if (bbox) {
    const rawCx = bbox.left + bbox.width * 0.5;
    targetX = flipX ? 1.0 - rawCx : rawCx;
    targetY = bbox.top + bbox.height * 0.26;
  }

  // 把脸部放在槽位垂直约 38% 黄金位置，同时保证头顶不被裁切
  const desiredFaceYInSlot = 0.38;
  let offsetX = ((0.5 - targetX) * drawW) / slotW;
  let offsetY = (desiredFaceYInSlot * slotH - targetY * drawH + drawH * 0.5 - slotH * 0.5) / slotH;

  // 保护头顶留白（若检测框头顶被顶出上边缘，往下微调）
  if (bbox) {
    const curDrawY = slotH * 0.5 + offsetY * slotH - drawH * 0.5;
    const headTopPx = curDrawY + bbox.top * drawH;
    const minTopMargin = slotH * 0.04;
    if (headTopPx < minTopMargin) {
      offsetY += (minTopMargin - headTopPx) / slotH;
    }
  }

  const maxOffX = Math.max(0, (drawW - slotW) * 0.5) / slotW;
  const maxOffY = Math.max(0, (drawH - slotH) * 0.5) / slotH;
  offsetX = Math.min(maxOffX, Math.max(-maxOffX, offsetX));
  offsetY = Math.min(maxOffY, Math.max(-maxOffY, offsetY));

  return {
    fitMode,
    zoom: Number(zoom.toFixed(4)),
    offsetX: Number(offsetX.toFixed(4)),
    offsetY: Number(offsetY.toFixed(4)),
  };
}
