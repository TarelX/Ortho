import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import {
  AnalyzedImage,
  CanvasSettings,
  FaceBlurRegion,
  SheetTemplate,
  SlotState,
} from "../types";
import { computeDrawGeometry, computeSlotPixelRect } from "../lib/align";
import { computeOutputDimensions, resolveAspectRatio } from "../templates/presets";
import {
  IconFitView,
  IconFolderImport,
  IconMultiFolder,
  IconSpinner,
  IconZoomIn,
  IconZoomOut,
} from "./Icons";

export interface CanvasEditorHandle {
  hitTestSlotAtClientPoint: (clientX: number, clientY: number) => string | null;
}

const IS_MAC =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);

interface Props {
  template: SheetTemplate;
  slots: Record<string, SlotState>;
  assets: Record<string, AnalyzedImage>;
  selectedSlotId: string | null;
  selectedBlurId: string | null;
  settings: CanvasSettings;
  isEmptyCanvas: boolean;
  loadingAssets: boolean;
  previewWatermarkEnabled?: boolean;
  previewWatermarkText?: string;
  onSelectSlot: (slotId: string | null) => void;
  onSelectBlur: (blurId: string | null) => void;
  onBeginEditAction: () => void;
  onUpdateSlot: (slotId: string, patch: Partial<SlotState>) => void;
  onUpdateBlurRegion: (slotId: string, blurId: string, patch: Partial<FaceBlurRegion>) => void;
  onDropAssetToSlot: (slotId: string, assetPath: string) => void;
  onSwapSlots: (slotA: string, slotB: string) => void;
  onClickEmptySlot: (slotId: string) => void;
  onAutoAlignSlot: (slotId: string) => void;
  onImportPhotos: () => void;
  onImportFolders: () => void;
}

type DragMode =
  | {
      type: "pan";
      slotId: string;
      startX: number;
      startY: number;
      initOffX: number;
      initOffY: number;
      committedUndo: boolean;
    }
  | { type: "swap"; fromSlotId: string; curX: number; curY: number }
  | {
      type: "blur-move";
      slotId: string;
      blurId: string;
      startX: number;
      startY: number;
      initCx: number;
      initCy: number;
      committedUndo: boolean;
    }
  | {
      type: "blur-resize";
      slotId: string;
      blurId: string;
      handle: "left" | "right" | "top" | "bottom";
      startX: number;
      startY: number;
      initRx: number;
      initRy: number;
      committedUndo: boolean;
    };

function getEffectiveImageDims(asset: AnalyzedImage, extraRotationDeg: number) {
  const swapped = extraRotationDeg % 180 === 90;
  return {
    w: swapped ? asset.height : asset.width,
    h: swapped ? asset.width : asset.height,
  };
}

function drawOrientedImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  extraRotationDeg: number,
  flipX: boolean,
  drawX: number,
  drawY: number,
  drawW: number,
  drawH: number
) {
  const deg = ((extraRotationDeg % 360) + 360) % 360;
  ctx.save();
  ctx.translate(drawX + drawW * 0.5, drawY + drawH * 0.5);
  if (flipX) {
    ctx.scale(-1, 1);
  }
  if (deg !== 0) {
    ctx.rotate((deg * Math.PI) / 180);
  }
  const swapped = deg === 90 || deg === 270;
  const rw = swapped ? drawH : drawW;
  const rh = swapped ? drawW : drawH;
  ctx.drawImage(img, -rw * 0.5, -rh * 0.5, rw, rh);
  ctx.restore();
}

export const CanvasEditor = React.forwardRef<CanvasEditorHandle, Props>(
  (
    {
      template,
      slots,
      assets,
      selectedSlotId,
      selectedBlurId,
      settings,
      isEmptyCanvas,
      loadingAssets,
      previewWatermarkEnabled = false,
      previewWatermarkText = "构面 Ortho · 预览水印",
      onSelectSlot,
      onSelectBlur,
      onBeginEditAction,
      onUpdateSlot,
      onUpdateBlurRegion,
      onDropAssetToSlot,
      onSwapSlots,
      onClickEmptySlot,
      onAutoAlignSlot,
      onImportPhotos,
      onImportFolders,
    },
    ref
  ) => {
    const scrollHostRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const blurScratchRef = useRef<HTMLCanvasElement | null>(null);
    const imgCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
    const wheelUndoTimerRef = useRef<number | null>(null);
    const [imgVersion, setImgVersion] = useState(0);
    const [viewportScale, setViewportScale] = useState(1);
    const [containerSize, setContainerSize] = useState({ w: 900, h: 720 });
    const [dragState, setDragState] = useState<DragMode | null>(null);
    const [hoverSlotId, setHoverSlotId] = useState<string | null>(null);
    const [cursorStyle, setCursorStyle] = useState<string>("default");

    const activeAspect = useMemo(
      () => resolveAspectRatio(template, settings),
      [template, settings.aspectRatioPreset, settings.customAspectW, settings.customAspectH]
    );
    const previewDim = useMemo(
      () => computeOutputDimensions(template, 1200, activeAspect),
      [template, activeAspect]
    );
    const outputDim = useMemo(
      () => computeOutputDimensions(template, settings.longEdgePx, activeAspect),
      [template, settings.longEdgePx, activeAspect]
    );
    const previewGapPx = useMemo(
      () => Math.round((settings.gapPx * previewDim.width) / Math.max(1, outputDim.width)),
      [settings.gapPx, previewDim.width, outputDim.width]
    );
    const filledCount = useMemo(
      () => template.slots.filter((s) => Boolean(slots[s.id]?.assetPath)).length,
      [template.slots, slots]
    );

    useEffect(() => {
      const el = scrollHostRef.current;
      if (!el) return;
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          setContainerSize({
            w: entry.contentRect.width,
            h: entry.contentRect.height,
          });
        }
      });
      ro.observe(el);
      return () => ro.disconnect();
    }, []);

    // 统一画布留白常量，确保 100% 适合窗口时 scrollWidth === clientWidth 零多余滚动条
    const stagePadding = useMemo(
      () => ({
        x: containerSize.w < 440 ? 20 : 44,
        top: 28,
        bottom: 64,
      }),
      [containerSize.w]
    );

    // 严格使用统一缩放因子等比计算显示尺寸，50%~250% 任意比例（含 16:9 / 3:4）均零变形
    const fitDisplaySize = useMemo(() => {
      const availW = Math.max(160, containerSize.w - stagePadding.x * 2);
      const availH = Math.max(160, containerSize.h - stagePadding.top - stagePadding.bottom);
      const baseRatio = Math.min(availW / previewDim.width, availH / previewDim.height);
      const rawScale = baseRatio * viewportScale;
      const minShortEdge = 72;
      const minScale = minShortEdge / Math.min(previewDim.width, previewDim.height);
      const effScale = Math.max(rawScale, minScale);
      const w = Math.max(1, Math.floor(previewDim.width * effScale));
      const h = Math.max(1, Math.floor(previewDim.height * effScale));
      return { w, h };
    }, [containerSize, previewDim, stagePadding, viewportScale]);

    useEffect(() => {
      const cache = imgCacheRef.current;
      Object.values(assets).forEach((asset) => {
        const cached = cache.get(asset.path);
        if (!cached || cached.src !== asset.previewDataUrl) {
          const img = new Image();
          img.onload = () => setImgVersion((v) => v + 1);
          img.src = asset.previewDataUrl;
          cache.set(asset.path, img);
        }
      });
    }, [assets]);

    const clientToCanvas = (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const x = ((clientX - rect.left) / rect.width) * previewDim.width;
      const y = ((clientY - rect.top) / rect.height) * previewDim.height;
      return { x, y, inside: x >= 0 && x <= previewDim.width && y >= 0 && y <= previewDim.height };
    };

    const findSlotAtCanvasPoint = (cx: number, cy: number): string | null => {
      for (let i = template.slots.length - 1; i >= 0; i--) {
        const s = template.slots[i];
        const r = computeSlotPixelRect(s.rect, previewDim.width, previewDim.height, previewGapPx);
        if (cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h) {
          return s.id;
        }
      }
      return null;
    };

    useImperativeHandle(ref, () => ({
      hitTestSlotAtClientPoint(clientX: number, clientY: number) {
        const pt = clientToCanvas(clientX, clientY);
        if (!pt || !pt.inside) return null;
        return findSlotAtCanvasPoint(pt.x, pt.y);
      },
    }));

    const getBlurScreenEllipse = (slotId: string, region: FaceBlurRegion) => {
      const tSlot = template.slots.find((s) => s.id === slotId);
      const st = slots[slotId];
      if (!tSlot || !st || !st.assetPath) return null;
      const asset = assets[st.assetPath];
      if (!asset) return null;

      const dims = getEffectiveImageDims(asset, st.extraRotationDeg);
      const r = computeSlotPixelRect(tSlot.rect, previewDim.width, previewDim.height, previewGapPx);
      const geom = computeDrawGeometry(
        r.w,
        r.h,
        dims.w,
        dims.h,
        st.fitMode,
        st.zoom,
        st.offsetX,
        st.offsetY
      );

      const effCx = st.flipX ? 1 - region.cx : region.cx;
      return {
        cx: r.x + geom.drawX + effCx * geom.drawW,
        cy: r.y + geom.drawY + region.cy * geom.drawH,
        rx: region.rx * geom.drawW,
        ry: region.ry * geom.drawH,
        geom,
        slotRect: r,
      };
    };

    // 绘制核心图像与精密参考线（文字标签改由上方 DOM 层按屏幕固定 11~12px 字号渲染，杜绝缩小发糊）
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(previewDim.width * dpr);
      canvas.height = Math.round(previewDim.height * dpr);

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = settings.backgroundColorHex;
      ctx.fillRect(0, 0, previewDim.width, previewDim.height);

      for (const tSlot of template.slots) {
        const st = slots[tSlot.id];
        const r = computeSlotPixelRect(
          tSlot.rect,
          previewDim.width,
          previewDim.height,
          previewGapPx
        );
        const isSelected = selectedSlotId === tSlot.id;
        const isHovered = hoverSlotId === tSlot.id;
        const isSwapTarget =
          dragState?.type === "swap" &&
          dragState.fromSlotId !== tSlot.id &&
          hoverSlotId === tSlot.id;

        ctx.save();
        ctx.beginPath();
        ctx.rect(r.x, r.y, r.w, r.h);
        ctx.clip();

        if (st?.assetPath && assets[st.assetPath]) {
          const asset = assets[st.assetPath];
          const img = imgCacheRef.current.get(asset.path);
          if (img && img.complete && img.naturalWidth > 0) {
            const dims = getEffectiveImageDims(asset, st.extraRotationDeg);
            const geom = computeDrawGeometry(
              r.w,
              r.h,
              dims.w,
              dims.h,
              st.fitMode,
              st.zoom,
              st.offsetX,
              st.offsetY
            );

            drawOrientedImage(
              ctx,
              img,
              st.extraRotationDeg,
              st.flipX,
              r.x + geom.drawX,
              r.y + geom.drawY,
              geom.drawW,
              geom.drawH
            );

            if (st.blurEnabled && st.blurRegions.length > 0) {
              if (!blurScratchRef.current) {
                blurScratchRef.current = document.createElement("canvas");
              }
              const scratch = blurScratchRef.current;
              const sctx = scratch.getContext("2d");

              if (sctx) {
                for (const region of st.blurRegions) {
                  const effCx = st.flipX ? 1 - region.cx : region.cx;
                  const ecx = r.x + geom.drawX + effCx * geom.drawW;
                  const ecy = r.y + geom.drawY + region.cy * geom.drawH;
                  const erx = Math.max(4, region.rx * geom.drawW);
                  const ery = Math.max(4, region.ry * geom.drawH);
                  const sigmaPx = Math.min(48, Math.max(1.8, region.sigma * (erx * 2)));
                  const pad = Math.ceil(sigmaPx * 3) + 6;

                  const bx = Math.floor(ecx - erx - pad);
                  const by = Math.floor(ecy - ery - pad);
                  const bw = Math.ceil((erx + pad) * 2);
                  const bh = Math.ceil((ery + pad) * 2);

                  scratch.width = Math.max(2, bw);
                  scratch.height = Math.max(2, bh);

                  sctx.save();
                  sctx.clearRect(0, 0, bw, bh);
                  sctx.filter = `blur(${sigmaPx.toFixed(1)}px)`;
                  drawOrientedImage(
                    sctx,
                    img,
                    st.extraRotationDeg,
                    st.flipX,
                    r.x + geom.drawX - bx,
                    r.y + geom.drawY - by,
                    geom.drawW,
                    geom.drawH
                  );
                  sctx.restore();

                  sctx.save();
                  sctx.globalCompositeOperation = "destination-in";
                  sctx.translate(ecx - bx, ecy - by);
                  sctx.scale(erx, ery);
                  const inner = Math.max(0.01, 1 - Math.min(0.95, Math.max(0.05, region.feather)));
                  const grad = sctx.createRadialGradient(0, 0, inner, 0, 0, 1);
                  grad.addColorStop(0, "rgba(0,0,0,1)");
                  grad.addColorStop(0.55, "rgba(0,0,0,0.52)");
                  grad.addColorStop(1, "rgba(0,0,0,0)");
                  sctx.fillStyle = grad;
                  sctx.beginPath();
                  sctx.arc(0, 0, 1, 0, Math.PI * 2);
                  sctx.fill();
                  sctx.restore();

                  ctx.drawImage(scratch, bx, by);
                }
              }
            }
          }
        } else {
          // 极简空画格底纹与中心十字标尺
          ctx.fillStyle = isHovered
            ? "rgba(229, 154, 60, 0.08)"
            : isSelected
            ? "rgba(24, 24, 27, 0.045)"
            : "rgba(24, 24, 27, 0.022)";
          ctx.fillRect(r.x, r.y, r.w, r.h);

          if (!isEmptyCanvas) {
            const cx = r.x + r.w / 2;
            const cy = r.y + r.h / 2;
            ctx.strokeStyle = isHovered ? "rgba(229, 154, 60, 0.75)" : "rgba(113, 113, 122, 0.3)";
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(cx - 10, cy);
            ctx.lineTo(cx + 10, cy);
            ctx.moveTo(cx, cy - 10);
            ctx.lineTo(cx, cy + 10);
            ctx.stroke();
          }
        }

        if (isSwapTarget) {
          ctx.fillStyle = "rgba(229, 154, 60, 0.18)";
          ctx.fillRect(r.x, r.y, r.w, r.h);
        }

        ctx.restore();

        // 精密参考线与选中框
        if (settings.showGuides || isSwapTarget) {
          ctx.save();
          ctx.strokeStyle = isSwapTarget
            ? "#E59A3C"
            : isSelected
            ? "#E59A3C"
            : isHovered
            ? "rgba(229, 154, 60, 0.55)"
            : "rgba(113, 113, 122, 0.24)";
          ctx.lineWidth = isSwapTarget || isSelected ? 2 : 1;
          ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);

          if (settings.showGuides && tSlot.role === "fullbody") {
            ctx.strokeStyle = "rgba(229, 154, 60, 0.36)";
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 4]);
            const headY = r.y + r.h * 0.05;
            const footY = r.y + r.h * 0.96;
            ctx.beginPath();
            ctx.moveTo(r.x, headY);
            ctx.lineTo(r.x + r.w, headY);
            ctx.moveTo(r.x, footY);
            ctx.lineTo(r.x + r.w, footY);
            ctx.stroke();
            ctx.setLineDash([]);
          }
          ctx.restore();
        } else if (isSelected) {
          ctx.save();
          ctx.strokeStyle = "#E59A3C";
          ctx.lineWidth = 2;
          ctx.strokeRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2);
          ctx.restore();
        }
      }

      // 极淡斜向预览水印（由管理端开关实时控制，仅绘制在预览画布上，导出成片始终无水印）
      if (previewWatermarkEnabled && !isEmptyCanvas) {
        const wmText = (previewWatermarkText || "构面 Ortho · 预览水印").trim() || "构面 Ortho · 预览水印";
        const fontSize = Math.max(15, Math.round(previewDim.width * 0.022));
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, previewDim.width, previewDim.height);
        ctx.clip();

        ctx.translate(previewDim.width / 2, previewDim.height / 2);
        ctx.rotate((-28 * Math.PI) / 180);
        ctx.font = `600 ${fontSize}px "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineJoin = "round";
        ctx.lineWidth = Math.max(1.5, fontSize * 0.08);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
        ctx.fillStyle = "rgba(20, 20, 24, 0.13)";

        const measuredW = Math.max(120, ctx.measureText(wmText).width);
        const stepX = Math.round(measuredW + fontSize * 4.2);
        const stepY = Math.round(fontSize * 5.0);
        const diag = Math.hypot(previewDim.width, previewDim.height);
        const halfExtent = Math.ceil(diag * 0.65);

        let rowIdx = 0;
        for (let y = -halfExtent; y <= halfExtent; y += stepY) {
          const offsetX = rowIdx % 2 === 1 ? Math.round(stepX * 0.5) : 0;
          for (let x = -halfExtent - stepX; x <= halfExtent + stepX; x += stepX) {
            ctx.strokeText(wmText, x + offsetX, y);
            ctx.fillText(wmText, x + offsetX, y);
          }
          rowIdx += 1;
        }
        ctx.restore();
      }

      if (dragState?.type === "swap") {
        const fromSlot = template.slots.find((s) => s.id === dragState.fromSlotId);
        if (fromSlot) {
          const fr = computeSlotPixelRect(
            fromSlot.rect,
            previewDim.width,
            previewDim.height,
            previewGapPx
          );
          ctx.save();
          ctx.strokeStyle = "#E59A3C";
          ctx.lineWidth = 2.5;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(fr.x + fr.w / 2, fr.y + fr.h / 2);
          ctx.lineTo(dragState.curX, dragState.curY);
          ctx.stroke();
          ctx.restore();
        }
      }

      if (selectedSlotId) {
        const st = slots[selectedSlotId];
        if (st?.assetPath && st.blurEnabled && st.blurRegions.length > 0) {
          for (const region of st.blurRegions) {
            const ell = getBlurScreenEllipse(selectedSlotId, region);
            if (!ell) continue;
            const activeBlur = selectedBlurId === region.id || st.blurRegions.length === 1;
            ctx.save();
            ctx.strokeStyle = activeBlur ? "#E59A3C" : "rgba(229, 154, 60, 0.5)";
            ctx.lineWidth = activeBlur ? 1.8 : 1.2;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.ellipse(ell.cx, ell.cy, Math.max(4, ell.rx), Math.max(4, ell.ry), 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);

            if (activeBlur) {
              const handles = [
                { x: ell.cx - ell.rx, y: ell.cy },
                { x: ell.cx + ell.rx, y: ell.cy },
                { x: ell.cx, y: ell.cy - ell.ry },
                { x: ell.cx, y: ell.cy + ell.ry },
              ];
              for (const h of handles) {
                ctx.fillStyle = "#ffffff";
                ctx.strokeStyle = "#b7741e";
                ctx.lineWidth = 1.8;
                ctx.beginPath();
                ctx.arc(h.x, h.y, 4.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
              }
            }
            ctx.restore();
          }
        }
      }

      ctx.restore();
    }, [
      template,
      slots,
      assets,
      selectedSlotId,
      selectedBlurId,
      hoverSlotId,
      dragState,
      settings,
      previewDim,
      previewGapPx,
      imgVersion,
      isEmptyCanvas,
      previewWatermarkEnabled,
      previewWatermarkText,
    ]);

    const hitTestBlurControl = (cx: number, cy: number) => {
      if (!selectedSlotId) return null;
      const st = slots[selectedSlotId];
      if (!st?.assetPath || !st.blurEnabled) return null;

      const handleTol = 10;
      for (let i = st.blurRegions.length - 1; i >= 0; i--) {
        const region = st.blurRegions[i];
        const ell = getBlurScreenEllipse(selectedSlotId, region);
        if (!ell) continue;

        const handles: Array<{ key: "left" | "right" | "top" | "bottom"; x: number; y: number }> = [
          { key: "left", x: ell.cx - ell.rx, y: ell.cy },
          { key: "right", x: ell.cx + ell.rx, y: ell.cy },
          { key: "top", x: ell.cx, y: ell.cy - ell.ry },
          { key: "bottom", x: ell.cx, y: ell.cy + ell.ry },
        ];
        for (const h of handles) {
          if (Math.hypot(cx - h.x, cy - h.y) <= handleTol) {
            return { kind: "handle" as const, region, handle: h.key };
          }
        }

        const dx = (cx - ell.cx) / Math.max(8, ell.rx);
        const dy = (cy - ell.cy) / Math.max(8, ell.ry);
        if (dx * dx + dy * dy <= 1.05) {
          return { kind: "inside" as const, region };
        }
      }
      return null;
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.button !== 0) return;
      const pt = clientToCanvas(e.clientX, e.clientY);
      if (!pt) return;

      if (e.shiftKey) {
        const sid = findSlotAtCanvasPoint(pt.x, pt.y);
        if (sid && slots[sid]?.assetPath) {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragState({ type: "swap", fromSlotId: sid, curX: pt.x, curY: pt.y });
          return;
        }
      }

      const blurHit = hitTestBlurControl(pt.x, pt.y);
      if (blurHit && selectedSlotId) {
        onSelectBlur(blurHit.region.id);
        e.currentTarget.setPointerCapture(e.pointerId);
        if (blurHit.kind === "handle") {
          setDragState({
            type: "blur-resize",
            slotId: selectedSlotId,
            blurId: blurHit.region.id,
            handle: blurHit.handle,
            startX: pt.x,
            startY: pt.y,
            initRx: blurHit.region.rx,
            initRy: blurHit.region.ry,
            committedUndo: false,
          });
        } else {
          setDragState({
            type: "blur-move",
            slotId: selectedSlotId,
            blurId: blurHit.region.id,
            startX: pt.x,
            startY: pt.y,
            initCx: blurHit.region.cx,
            initCy: blurHit.region.cy,
            committedUndo: false,
          });
        }
        return;
      }

      const slotId = findSlotAtCanvasPoint(pt.x, pt.y);
      onSelectSlot(slotId);
      if (!slotId) return;

      const st = slots[slotId];
      if (!st?.assetPath) {
        onClickEmptySlot(slotId);
        return;
      }

      e.currentTarget.setPointerCapture(e.pointerId);
      setDragState({
        type: "pan",
        slotId,
        startX: pt.x,
        startY: pt.y,
        initOffX: st.offsetX,
        initOffY: st.offsetY,
        committedUndo: false,
      });
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const pt = clientToCanvas(e.clientX, e.clientY);
      if (!pt) return;

      if (!dragState) {
        const blurHit = hitTestBlurControl(pt.x, pt.y);
        if (blurHit) {
          if (blurHit.kind === "handle") {
            setCursorStyle(
              blurHit.handle === "left" || blurHit.handle === "right" ? "ew-resize" : "ns-resize"
            );
          } else {
            setCursorStyle("move");
          }
          return;
        }
        const sid = findSlotAtCanvasPoint(pt.x, pt.y);
        setCursorStyle(sid && slots[sid]?.assetPath ? "grab" : "pointer");
        return;
      }

      if (dragState.type === "swap") {
        setHoverSlotId(findSlotAtCanvasPoint(pt.x, pt.y));
        setDragState({ ...dragState, curX: pt.x, curY: pt.y });
        return;
      }

      const dx = pt.x - dragState.startX;
      const dy = pt.y - dragState.startY;

      // 仅在产生真实有效位移时才提交撤销快照，单纯单击选中绝不清空重做栈
      if (!dragState.committedUndo) {
        if (Math.hypot(dx, dy) < 2) return;
        onBeginEditAction();
        setDragState({ ...dragState, committedUndo: true });
      }

      if (dragState.type === "pan") {
        const tSlot = template.slots.find((s) => s.id === dragState.slotId);
        if (!tSlot) return;
        const r = computeSlotPixelRect(
          tSlot.rect,
          previewDim.width,
          previewDim.height,
          previewGapPx
        );
        onUpdateSlot(dragState.slotId, {
          offsetX: Number((dragState.initOffX + dx / r.w).toFixed(4)),
          offsetY: Number((dragState.initOffY + dy / r.h).toFixed(4)),
        });
      } else if (dragState.type === "blur-move") {
        const st = slots[dragState.slotId];
        const region = st?.blurRegions.find((b) => b.id === dragState.blurId);
        if (!st || !region) return;
        const ell = getBlurScreenEllipse(dragState.slotId, region);
        if (!ell) return;
        const sign = st.flipX ? -1 : 1;
        const ncx = Math.min(0.98, Math.max(0.02, dragState.initCx + (sign * dx) / ell.geom.drawW));
        const ncy = Math.min(0.98, Math.max(0.02, dragState.initCy + dy / ell.geom.drawH));
        onUpdateBlurRegion(dragState.slotId, dragState.blurId, {
          cx: Number(ncx.toFixed(4)),
          cy: Number(ncy.toFixed(4)),
        });
      } else if (dragState.type === "blur-resize") {
        const st = slots[dragState.slotId];
        const region = st?.blurRegions.find((b) => b.id === dragState.blurId);
        if (!st || !region) return;
        const ell = getBlurScreenEllipse(dragState.slotId, region);
        if (!ell) return;
        if (dragState.handle === "left" || dragState.handle === "right") {
          const delta = (dragState.handle === "right" ? dx : -dx) / ell.geom.drawW;
          const nrx = Math.min(0.45, Math.max(0.015, dragState.initRx + delta));
          onUpdateBlurRegion(dragState.slotId, dragState.blurId, { rx: Number(nrx.toFixed(4)) });
        } else {
          const delta = (dragState.handle === "bottom" ? dy : -dy) / ell.geom.drawH;
          const nry = Math.min(0.45, Math.max(0.015, dragState.initRy + delta));
          onUpdateBlurRegion(dragState.slotId, dragState.blurId, { ry: Number(nry.toFixed(4)) });
        }
      }
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (dragState?.type === "swap") {
        const pt = clientToCanvas(e.clientX, e.clientY);
        const target = pt ? findSlotAtCanvasPoint(pt.x, pt.y) : null;
        if (target && target !== dragState.fromSlotId) {
          onSwapSlots(dragState.fromSlotId, target);
        }
        setHoverSlotId(null);
      }
      setDragState(null);
    };

    const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
      const pt = clientToCanvas(e.clientX, e.clientY);
      if (!pt) return;
      const slotId = findSlotAtCanvasPoint(pt.x, pt.y);
      if (slotId && slots[slotId]?.assetPath) {
        onAutoAlignSlot(slotId);
      }
    };

    const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.1 : 0.9;
        setViewportScale((s) => Math.min(2.6, Math.max(0.5, Number((s * factor).toFixed(2)))));
        return;
      }
      const pt = clientToCanvas(e.clientX, e.clientY);
      if (!pt) return;
      const slotId = findSlotAtCanvasPoint(pt.x, pt.y);
      if (!slotId) return;
      const st = slots[slotId];
      if (!st?.assetPath) return;

      // 连续滚轮缩放防抖压栈，撤销一次回到缩放前
      if (wheelUndoTimerRef.current === null) {
        onBeginEditAction();
      } else {
        window.clearTimeout(wheelUndoTimerRef.current);
      }
      wheelUndoTimerRef.current = window.setTimeout(() => {
        wheelUndoTimerRef.current = null;
      }, 400);

      onSelectSlot(slotId);
      const factor = e.deltaY < 0 ? 1.06 : 0.94;
      const nextZoom = Math.min(4.0, Math.max(0.4, Number((st.zoom * factor).toFixed(3))));
      onUpdateSlot(slotId, { zoom: nextZoom });
    };

    const handleDragOver = (e: React.DragEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      const pt = clientToCanvas(e.clientX, e.clientY);
      if (pt && pt.inside) {
        setHoverSlotId(findSlotAtCanvasPoint(pt.x, pt.y));
      }
    };

    const handleDragLeave = () => setHoverSlotId(null);

    const handleDrop = (e: React.DragEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      setHoverSlotId(null);
      const assetPath = e.dataTransfer.getData("application/x-ps-sst-asset");
      if (!assetPath) return;
      const pt = clientToCanvas(e.clientX, e.clientY);
      if (!pt) return;
      const slotId = findSlotAtCanvasPoint(pt.x, pt.y);
      if (slotId) {
        onDropAssetToSlot(slotId, assetPath);
      }
    };

    return (
      <div className="relative flex-1 min-w-0 h-full studio-stage-bg overflow-hidden">
        {/* 可滚动视口：内边距与 fitDisplaySize 完全同步，100% 适合窗口时居中且零多余横向滚动条 */}
        <div ref={scrollHostRef} className="w-full h-full overflow-auto">
          <div
            style={{
              paddingLeft: stagePadding.x,
              paddingRight: stagePadding.x,
              paddingTop: stagePadding.top,
              paddingBottom: stagePadding.bottom,
            }}
            className="min-w-full min-h-full inline-flex items-center justify-center"
          >
            <div
              className="relative shrink-0 shadow-[0_28px_72px_rgba(0,0,0,0.72)] ring-1 ring-white/10"
              style={{ width: fitDisplaySize.w, height: fitDisplaySize.h }}
            >
              <canvas
                ref={canvasRef}
                style={{ width: "100%", height: "100%", cursor: cursorStyle, display: "block" }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onDoubleClick={handleDoubleClick}
                onWheel={handleWheel}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
              />

              {/* 固定屏幕字号 11~12px 的画格视角标签层（不随画布缩放变模糊或小到看不清） */}
              {settings.showGuides && (
                <div className="pointer-events-none absolute inset-0 overflow-hidden">
                  {template.slots.map((tSlot) => {
                    const r = computeSlotPixelRect(
                      tSlot.rect,
                      previewDim.width,
                      previewDim.height,
                      previewGapPx
                    );
                    const leftPct = (r.x / previewDim.width) * 100;
                    const topPct = (r.y / previewDim.height) * 100;
                    const slotScreenW = (r.w / previewDim.width) * fitDisplaySize.w;
                    const isSelected = selectedSlotId === tSlot.id;
                    const hasPhoto = Boolean(slots[tSlot.id]?.assetPath);

                    // 窄画格自动显示精简标签，防止重叠溢格
                    const compactLabel =
                      slotScreenW < 88
                        ? tSlot.label.replace(/^全身·|^特写·/, "")
                        : tSlot.label;

                    if (isEmptyCanvas && slotScreenW < 42) return null;

                    return (
                      <div
                        key={tSlot.id}
                        style={{
                          left: `${leftPct}%`,
                          top: `${topPct}%`,
                          maxWidth: `${Math.max(24, slotScreenW - 8)}px`,
                        }}
                        className="absolute p-1"
                      >
                        <span
                          className={`block truncate px-1.5 py-0.5 rounded-[3px] text-[11px] leading-tight font-medium ${
                            hasPhoto
                              ? isSelected
                                ? "bg-[#19191b]/90 text-[#E59A3C]"
                                : "bg-[#19191b]/68 text-[#f2f2f3]"
                              : isSelected
                              ? "bg-[#19191b]/82 text-[#E59A3C]"
                              : "bg-white/75 text-[#3f3f46]"
                          }`}
                        >
                          {compactLabel}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* 空画布中央首次导入引导浮卡（收窄宽度与轻柔阴影，避免小窗口压住下排标签） */}
              {isEmptyCanvas && (
                <div className="absolute inset-0 flex items-center justify-center p-3 pointer-events-none">
                  <div className="pointer-events-auto max-w-[272px] w-full rounded-[8px] bg-[#19191b]/92 border border-[#333339] backdrop-blur-md shadow-[0_8px_24px_rgba(0,0,0,0.35)] px-4 py-4 text-center space-y-3">
                    <div className="space-y-1">
                      <h3 className="text-[14px] font-semibold text-[#f2f2f3]">
                        拖入角色照片或文件夹
                      </h3>
                      <p className="text-[12px] text-[#a1a1aa]">
                        自动识别视角 · 自动扶正 · 等高排列
                      </p>
                    </div>
                    <div className="flex items-center justify-center gap-2">
                      <button
                        onClick={onImportPhotos}
                        disabled={loadingAssets}
                        className="h-8 px-3 rounded-[6px] bg-[#f4f4f5] hover:bg-[#ffffff] disabled:opacity-45 text-[#111113] text-[12px] font-medium flex items-center gap-1.5 transition-[background-color] duration-150"
                      >
                        {loadingAssets ? (
                          <IconSpinner className="w-3.5 h-3.5 text-[#111113]" />
                        ) : (
                          <IconFolderImport className="w-3.5 h-3.5" />
                        )}
                        <span>{loadingAssets ? "解析中..." : "选择照片"}</span>
                      </button>
                      <button
                        onClick={onImportFolders}
                        disabled={loadingAssets}
                        className="h-8 px-3 rounded-[6px] bg-[#26262b] hover:bg-[#313137] disabled:opacity-45 text-[#e4e4e7] text-[12px] font-medium flex items-center gap-1.5 transition-[background-color] duration-150"
                      >
                        <IconMultiFolder className="w-3.5 h-3.5 text-[#E59A3C]" />
                        <span>导入文件夹</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 底部极简暗房状态条：画格计数 + 尺寸 + 提示 + 缩放统一收敛在画布内 */}
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 max-w-[calc(100%-24px)] h-8 px-2.5 rounded-[7px] bg-[#19191b]/95 border border-[#2d2d32] backdrop-blur-md flex items-center gap-2.5 text-[12px] text-[#a1a1aa] shadow-lg whitespace-nowrap tabular-nums">
          <span
            className={
              filledCount === template.slots.length && template.slots.length > 0
                ? "text-[#E59A3C] font-medium"
                : "text-[#e4e4e7]"
            }
            title="已填画格数 / 总画格数"
          >
            {filledCount} / {template.slots.length}
          </span>
          <span className="w-[1px] h-3 bg-[#2e2e34]" />
          {containerSize.w >= 460 && (
            <>
              <span className="text-[#e4e4e7]">
                {outputDim.width} × {outputDim.height}
              </span>
              <span className="w-[1px] h-3 bg-[#2e2e34]" />
            </>
          )}
          {containerSize.w >= 780 && (
            <>
              <span>
                滚轮缩放照片 · {IS_MAC ? "⌘" : "Ctrl"}+滚轮缩放画布 · Shift 拖动交换画格
              </span>
              <span className="w-[1px] h-3 bg-[#2e2e34]" />
            </>
          )}
          <div className="flex items-center gap-0.5">
            <button
              onClick={() => setViewportScale((s) => Math.max(0.5, Number((s - 0.15).toFixed(2))))}
              className="w-7 h-7 rounded-[4px] hover:bg-[#27272c] text-[#a1a1aa] hover:text-[#f2f2f3] flex items-center justify-center transition-[background-color,color] duration-150"
              title="缩小画布"
            >
              <IconZoomOut className="w-4 h-4" />
            </button>
            <span className="w-10 text-center text-[#e4e4e7]">{Math.round(viewportScale * 100)}%</span>
            <button
              onClick={() => setViewportScale((s) => Math.min(2.5, Number((s + 0.15).toFixed(2))))}
              className="w-7 h-7 rounded-[4px] hover:bg-[#27272c] text-[#a1a1aa] hover:text-[#f2f2f3] flex items-center justify-center transition-[background-color,color] duration-150"
              title="放大画布"
            >
              <IconZoomIn className="w-4 h-4" />
            </button>
            <button
              onClick={() => {
                setViewportScale(1);
                if (scrollHostRef.current) {
                  scrollHostRef.current.scrollTo({ left: 0, top: 0 });
                }
              }}
              className="w-7 h-7 rounded-[4px] hover:bg-[#27272c] text-[#a1a1aa] hover:text-[#f2f2f3] flex items-center justify-center transition-[background-color,color] duration-150"
              title="适合窗口"
            >
              <IconFitView className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }
);
