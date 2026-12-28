import React, { useEffect, useRef, useState } from "react";
import {
  AnalyzedImage,
  AspectRatioPreset,
  CanvasSettings,
  ExportFormat,
  FaceBlurRegion,
  SheetTemplate,
  SlotState,
} from "../types";
import {
  ASPECT_RATIO_PRESETS,
  computeOutputDimensions,
  resolveAspectRatio,
} from "../templates/presets";
import { formatAssetPoseBadge } from "../lib/smartAssign";
import {
  IconBatchLayers,
  IconCheck,
  IconChevronDown,
  IconExport,
  IconFlipX,
  IconHeightAlign,
  IconPlus,
  IconReplace,
  IconReset,
  IconRotateCCW,
  IconRotateCW,
  IconSpinner,
  IconTrash,
} from "./Icons";

interface Props {
  width: number;
  template: SheetTemplate;
  selectedSlotId: string | null;
  selectedBlurId: string | null;
  slotState: SlotState | null;
  slotAsset: AnalyzedImage | null;
  settings: CanvasSettings;
  filledCount: number;
  readyCharacterCount: number;
  currentTemplatePoints: number | null;
  batchTotalPoints: number | null;
  isLoggedIn: boolean;
  exporting: boolean;
  batchExportProgress: string | null;
  onBeginEditAction: () => void;
  onUpdateSettings: (patch: Partial<CanvasSettings>) => void;
  onUpdateSlot: (slotId: string, patch: Partial<SlotState>) => void;
  onUpdateBlurRegion: (slotId: string, blurId: string, patch: Partial<FaceBlurRegion>) => void;
  onAddBlurRegion: (slotId: string) => void;
  onRemoveBlurRegion: (slotId: string, blurId: string) => void;
  onRedetectFaceBlur: (slotId: string) => void;
  onAutoAlignSlot: (slotId: string) => void;
  onRotateSlot: (slotId: string, deltaDeg: 90 | 270) => void;
  onReplaceSlotImage: (slotId: string) => void;
  onClearSlot: (slotId: string) => void;
  onResetSlot: (slotId: string) => void;
  onExport: () => void;
  onBatchExportAll: () => void;
}

const BG_SWATCHES = [
  { label: "影棚浅灰", hex: "#F7F7F7" },
  { label: "纯白", hex: "#FFFFFF" },
  { label: "中性雾灰", hex: "#EFEFEF" },
  { label: "暖棚白", hex: "#FAF8F5" },
];

export const RightInspector: React.FC<Props> = ({
  width,
  template,
  selectedSlotId,
  selectedBlurId,
  slotState,
  slotAsset,
  settings,
  filledCount,
  readyCharacterCount,
  currentTemplatePoints,
  batchTotalPoints,
  isLoggedIn,
  exporting,
  batchExportProgress,
  onBeginEditAction,
  onUpdateSettings,
  onUpdateSlot,
  onUpdateBlurRegion,
  onAddBlurRegion,
  onRemoveBlurRegion,
  onRedetectFaceBlur,
  onAutoAlignSlot,
  onRotateSlot,
  onReplaceSlotImage,
  onClearSlot,
  onResetSlot,
  onExport,
  onBatchExportAll,
}) => {
  const tSlot = template.slots.find((s) => s.id === selectedSlotId) || null;
  const activeAspect = resolveAspectRatio(template, settings);
  const outputDim = computeOutputDimensions(template, settings.longEdgePx, activeAspect);
  const hasPhoto = Boolean(tSlot && slotState && slotState.assetPath && slotAsset);

  // 滑块拖动防误清重做：仅在值真实改变时提交一次撤销快照，抬手后重置
  const sliderUndoCommittedRef = useRef(false);
  const ensureSliderUndo = () => {
    if (!sliderUndoCommittedRef.current) {
      sliderUndoCommittedRef.current = true;
      onBeginEditAction();
    }
  };
  const resetSliderUndo = () => {
    sliderUndoCommittedRef.current = false;
  };

  // 四个独立折叠区块状态：空画布时展开成片设置，编辑照片时展开画格与面部模糊
  const [openSlotSection, setOpenSlotSection] = useState(true);
  const [openBlurSection, setOpenBlurSection] = useState(true);
  const [openOutputSection, setOpenOutputSection] = useState(true);

  useEffect(() => {
    if (hasPhoto) {
      setOpenSlotSection(true);
      if (slotState?.blurEnabled) {
        setOpenBlurSection(true);
      }
    } else {
      setOpenOutputSection(true);
    }
  }, [hasPhoto, selectedSlotId, slotState?.blurEnabled]);

  const activeBlurRegion: FaceBlurRegion | null =
    slotState && slotState.blurRegions.length > 0
      ? slotState.blurRegions.find((r) => r.id === selectedBlurId) || slotState.blurRegions[0]
      : null;

  return (
    <aside
      style={{ width }}
      className="shrink-0 h-full bg-[#19191b] border-l border-[#2a2a2e] flex flex-col overflow-hidden"
    >
      <div className="flex-1 overflow-y-auto divide-y divide-[#26262a]">
        {/* 分组 1：画格属性（单张照片） */}
        <section className="px-4 py-3.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setOpenSlotSection((v) => !v)}
              className="flex items-center gap-1.5 text-left min-w-0 group"
            >
              <IconChevronDown
                className={`w-3.5 h-3.5 text-[#8e8e96] transition-[transform] duration-150 ${openSlotSection ? "rotate-0" : "-rotate-90"
                  }`}
              />
              <h2 className="text-[14px] font-semibold text-[#f2f2f3] truncate">
                {tSlot ? `画格属性 · ${tSlot.label}` : "画格属性"}
              </h2>
            </button>

            {hasPhoto && tSlot && (
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  onClick={() => onReplaceSlotImage(tSlot.id)}
                  className="w-7 h-7 rounded-[5px] text-[#a1a1aa] hover:text-[#f2f2f3] hover:bg-[#26262b] flex items-center justify-center transition-[background-color,color] duration-150"
                  title="更换照片"
                >
                  <IconReplace className="w-4 h-4" />
                </button>
                <button
                  onClick={() => onResetSlot(tSlot.id)}
                  className="w-7 h-7 rounded-[5px] text-[#a1a1aa] hover:text-[#f2f2f3] hover:bg-[#26262b] flex items-center justify-center transition-[background-color,color] duration-150"
                  title="重置构图"
                >
                  <IconReset className="w-4 h-4" />
                </button>
                <button
                  onClick={() => onClearSlot(tSlot.id)}
                  className="w-7 h-7 rounded-[5px] text-[#a1a1aa] hover:text-[#e56b6f] hover:bg-[#26262b] flex items-center justify-center transition-[background-color,color] duration-150"
                  title="清空画格"
                >
                  <IconTrash className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {openSlotSection && (
            <div className="mt-3 space-y-3.5">
              {!hasPhoto || !tSlot || !slotState || !slotAsset ? (
                <p className="text-[12px] text-[#8e8e96] leading-relaxed">
                  选中画布中的任意照片，可调整缩放、旋转、适配方式与面部模糊区域
                </p>
              ) : (
                <>
                  <div className="space-y-1 text-[12px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#e4e4e7] truncate" title={slotAsset.name}>
                        {slotAsset.name}
                      </span>
                      <span className="text-[#a1a1aa] tabular-nums shrink-0">
                        {slotAsset.width}×{slotAsset.height}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[#8e8e96]">
                      <span>{formatAssetPoseBadge(slotAsset)}</span>
                      <span>
                        {slotAsset.analysis.autoRotationDeg !== 0
                          ? `已自动扶正 ${slotAsset.analysis.autoRotationDeg}°`
                          : "原始正立"}
                      </span>
                    </div>
                  </div>

                  {/* 几何工具条（每格点击区 >= 28px） */}
                  <div className="segmented-track">
                    <button
                      onClick={() => onAutoAlignSlot(tSlot.id)}
                      className="segmented-item !h-7"
                      title={tSlot.role === "fullbody" ? "等高对齐" : "眼位对齐"}
                    >
                      <IconHeightAlign className="w-4 h-4" />
                      <span>对齐</span>
                    </button>
                    <button
                      onClick={() => {
                        onBeginEditAction();
                        onUpdateSlot(tSlot.id, { flipX: !slotState.flipX });
                      }}
                      data-active={slotState.flipX}
                      className="segmented-item !h-7"
                      title="水平镜像"
                    >
                      <IconFlipX className="w-4 h-4" />
                      <span>镜像</span>
                    </button>
                    <button
                      onClick={() => onRotateSlot(tSlot.id, 270)}
                      className="segmented-item !h-7"
                      title="逆时针旋转 90°"
                    >
                      <IconRotateCCW className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => onRotateSlot(tSlot.id, 90)}
                      className="segmented-item !h-7"
                      title="顺时针旋转 90°"
                    >
                      <IconRotateCW className="w-4 h-4" />
                    </button>
                  </div>

                  {/* 适配方式 */}
                  <div className="space-y-1.5">
                    <span className="text-[12px] text-[#a1a1aa]">适配方式</span>
                    <div className="segmented-track">
                      <button
                        data-active={slotState.fitMode === "contain"}
                        onClick={() => {
                          onBeginEditAction();
                          onUpdateSlot(tSlot.id, {
                            fitMode: "contain",
                            zoom: 1,
                            offsetX: 0,
                            offsetY: 0,
                          });
                        }}
                        className="segmented-item !h-7"
                      >
                        完整显示
                      </button>
                      <button
                        data-active={slotState.fitMode === "cover"}
                        onClick={() => {
                          onBeginEditAction();
                          onUpdateSlot(tSlot.id, {
                            fitMode: "cover",
                            zoom: 1,
                            offsetX: 0,
                            offsetY: 0,
                          });
                        }}
                        className="segmented-item !h-7"
                      >
                        填满画格
                      </button>
                    </div>
                  </div>

                  {/* 缩放 */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-[12px]">
                      <span className="text-[#a1a1aa]">照片缩放</span>
                      <span className="text-[#e4e4e7] tabular-nums">
                        {Math.round(slotState.zoom * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.4}
                      max={3.0}
                      step={0.02}
                      value={slotState.zoom}
                      onPointerUp={resetSliderUndo}
                      onBlur={resetSliderUndo}
                      onChange={(e) => {
                        ensureSliderUndo();
                        onUpdateSlot(tSlot.id, { zoom: parseFloat(e.target.value) });
                      }}
                      className="studio-slider"
                    />
                  </div>
                </>
              )}
            </div>
          )}
        </section>

        {/* 分组 2：面部模糊（仅在选中照片时显示，可独立折叠） */}
        {hasPhoto && tSlot && slotState && (
          <section className="px-4 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setOpenBlurSection((v) => !v)}
                className="flex items-center gap-1.5 text-left"
              >
                <IconChevronDown
                  className={`w-3.5 h-3.5 text-[#8e8e96] transition-[transform] duration-150 ${openBlurSection ? "rotate-0" : "-rotate-90"
                    }`}
                />
                <h2 className="text-[14px] font-semibold text-[#f2f2f3]">面部模糊</h2>
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={slotState.blurEnabled}
                data-checked={slotState.blurEnabled}
                onClick={() => {
                  onBeginEditAction();
                  const next = !slotState.blurEnabled;
                  onUpdateSlot(tSlot.id, { blurEnabled: next });
                  if (next) {
                    setOpenBlurSection(true);
                    if (slotState.blurRegions.length === 0) {
                      onRedetectFaceBlur(tSlot.id);
                    }
                  }
                }}
                className="studio-switch"
              >
                <span className="studio-switch-thumb" />
              </button>
            </div>

            {openBlurSection && slotState.blurEnabled && (
              <div className="mt-3 space-y-3">
                {activeBlurRegion && (
                  <>
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-[12px]">
                        <span className="text-[#a1a1aa]">模糊强度</span>
                        <span className="text-[#e4e4e7] tabular-nums">
                          {Math.round(activeBlurRegion.sigma * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.08}
                        max={0.45}
                        step={0.01}
                        value={activeBlurRegion.sigma}
                        onPointerUp={resetSliderUndo}
                        onBlur={resetSliderUndo}
                        onChange={(e) => {
                          ensureSliderUndo();
                          onUpdateBlurRegion(tSlot.id, activeBlurRegion.id, {
                            sigma: parseFloat(e.target.value),
                          });
                        }}
                        className="studio-slider"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex justify-between text-[12px]">
                        <span className="text-[#a1a1aa]">羽化范围</span>
                        <span className="text-[#e4e4e7] tabular-nums">
                          {Math.round(activeBlurRegion.feather * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.1}
                        max={0.9}
                        step={0.02}
                        value={activeBlurRegion.feather}
                        onPointerUp={resetSliderUndo}
                        onBlur={resetSliderUndo}
                        onChange={(e) => {
                          ensureSliderUndo();
                          onUpdateBlurRegion(tSlot.id, activeBlurRegion.id, {
                            feather: parseFloat(e.target.value),
                          });
                        }}
                        className="studio-slider"
                      />
                    </div>
                  </>
                )}

                <div className="flex items-center justify-between text-[12px] pt-0.5">
                  <button
                    onClick={() => onRedetectFaceBlur(tSlot.id)}
                    className="text-[#E59A3C] hover:text-[#f3b464] transition-[color] duration-150"
                  >
                    重新检测人脸
                  </button>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => onAddBlurRegion(tSlot.id)}
                      className="text-[#d4d4d8] hover:text-[#ffffff] flex items-center gap-0.5 transition-[color] duration-150"
                    >
                      <IconPlus className="w-3.5 h-3.5" />
                      添加区域
                    </button>
                    {activeBlurRegion && slotState.blurRegions.length > 1 && (
                      <button
                        onClick={() => onRemoveBlurRegion(tSlot.id, activeBlurRegion.id)}
                        className="text-[#e56b6f] hover:underline"
                      >
                        删除
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {/* 分组 3：成片设置（整张设定板属性，独立可折叠） */}
        <section className="px-4 py-3.5">
          <button
            type="button"
            onClick={() => setOpenOutputSection((v) => !v)}
            className="w-full flex items-center justify-between text-left"
          >
            <div className="flex items-center gap-1.5">
              <IconChevronDown
                className={`w-3.5 h-3.5 text-[#8e8e96] transition-[transform] duration-150 ${openOutputSection ? "rotate-0" : "-rotate-90"
                  }`}
              />
              <h2 className="text-[14px] font-semibold text-[#f2f2f3]">成片设置</h2>
            </div>
            {!openOutputSection && (
              <span className="text-[12px] text-[#a1a1aa] tabular-nums">
                {activeAspect[0]}:{activeAspect[1]}
              </span>
            )}
          </button>

          {openOutputSection && (
            <div className="mt-3 space-y-3.5">
              {/* 成片比例：四列两行单选按钮组（跟随版式占两列） */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-[#a1a1aa]">成片比例</span>
                  <span className="text-[#f2f2f3] font-medium tabular-nums">
                    {activeAspect[0]}:{activeAspect[1]}
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="成片比例">
                  {ASPECT_RATIO_PRESETS.map((item) => {
                    const selected = settings.aspectRatioPreset === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() =>
                          onUpdateSettings({ aspectRatioPreset: item.id as AspectRatioPreset })
                        }
                        className={`h-7 px-1.5 rounded-[5px] border text-[12px] flex items-center justify-center gap-1 tabular-nums transition-[background-color,border-color,color] duration-150 ${item.id === "template" ? "col-span-2" : ""
                          } ${selected
                            ? "bg-[#24211b] border-[#E59A3C] text-[#f2f2f3] font-medium"
                            : "bg-[#131315] border-[#2a2a2e] text-[#a1a1aa] hover:text-[#e4e4e7] hover:border-[#3e3e46]"
                          }`}
                      >
                        <span className="truncate">{item.label}</span>
                        {selected && <IconCheck className="w-3 h-3 text-[#E59A3C] shrink-0" />}
                      </button>
                    );
                  })}
                </div>

                {settings.aspectRatioPreset === "custom" && (
                  <div className="flex items-center gap-2 text-[12px] pt-0.5">
                    <input
                      type="number"
                      min={1}
                      max={32}
                      step={0.5}
                      value={settings.customAspectW}
                      onChange={(e) =>
                        onUpdateSettings({
                          customAspectW: Math.max(1, parseFloat(e.target.value) || 1),
                        })
                      }
                      aria-label="自定义宽比"
                      className="w-full h-7 px-2 rounded-[5px] bg-[#131315] border border-[#2a2a2e] text-[#f2f2f3] tabular-nums outline-none focus:border-[#E59A3C]"
                    />
                    <span className="text-[#8e8e96]">:</span>
                    <input
                      type="number"
                      min={1}
                      max={32}
                      step={0.5}
                      value={settings.customAspectH}
                      onChange={(e) =>
                        onUpdateSettings({
                          customAspectH: Math.max(1, parseFloat(e.target.value) || 1),
                        })
                      }
                      aria-label="自定义高比"
                      className="w-full h-7 px-2 rounded-[5px] bg-[#131315] border border-[#2a2a2e] text-[#f2f2f3] tabular-nums outline-none focus:border-[#E59A3C]"
                    />
                  </div>
                )}
              </div>

              {/* 底色 */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-[12px]">
                  <span className="text-[#a1a1aa]">画布底色</span>
                  <span className="text-[#8e8e96] tabular-nums">{settings.backgroundColorHex}</span>
                </div>
                <div className="flex items-center gap-2">
                  {BG_SWATCHES.map((sw) => {
                    const active = settings.backgroundColorHex.toUpperCase() === sw.hex;
                    return (
                      <button
                        key={sw.hex}
                        onClick={() => onUpdateSettings({ backgroundColorHex: sw.hex })}
                        title={sw.label}
                        className={`w-6 h-6 rounded-[5px] border transition-[transform,border-color] duration-150 ${active ? "border-[#E59A3C] scale-110" : "border-[#3a3a40]"
                          }`}
                        style={{ backgroundColor: sw.hex }}
                      />
                    );
                  })}
                  <label className="ml-auto text-[12px] text-[#a1a1aa] hover:text-[#f2f2f3] flex items-center gap-1.5 cursor-pointer">
                    取色
                    <input
                      type="color"
                      value={settings.backgroundColorHex}
                      onChange={(e) =>
                        onUpdateSettings({ backgroundColorHex: e.target.value.toUpperCase() })
                      }
                      className="w-5 h-5 rounded bg-transparent border-0 cursor-pointer"
                    />
                  </label>
                </div>
              </div>

              {/* 画格间距 */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-[12px]">
                  <span className="text-[#a1a1aa]">画格间距</span>
                  <span className="text-[#e4e4e7] tabular-nums">{settings.gapPx} px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={28}
                  step={2}
                  value={settings.gapPx}
                  onChange={(e) => onUpdateSettings({ gapPx: parseInt(e.target.value, 10) })}
                  className="studio-slider"
                />
              </div>

              {/* 统一背景 */}
              <div className="flex items-center justify-between pt-0.5">
                <span className="text-[12px] text-[#e4e4e7]">统一背景</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.globalUnifyBg}
                  data-checked={settings.globalUnifyBg}
                  onClick={() => onUpdateSettings({ globalUnifyBg: !settings.globalUnifyBg })}
                  className="studio-switch"
                >
                  <span className="studio-switch-thumb" />
                </button>
              </div>

              {/* 边缘羽化 */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-[12px]">
                  <span className="text-[#a1a1aa]">边缘羽化</span>
                  <span className="text-[#e4e4e7] tabular-nums">
                    {(settings.globalEdgeFeather * 100).toFixed(1)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.025}
                  step={0.002}
                  value={settings.globalEdgeFeather}
                  onChange={(e) =>
                    onUpdateSettings({ globalEdgeFeather: parseFloat(e.target.value) })
                  }
                  className="studio-slider"
                />
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 分组 4：固定底部导出设置 */}
      <div className="p-4 border-t border-[#2a2a2e] bg-[#161618] space-y-3">
        <div className="space-y-1.5">
          <div className="flex justify-between text-[12px]">
            <span className="text-[#a1a1aa]">导出尺寸</span>
            <span className="text-[#e4e4e7] tabular-nums">
              {outputDim.width} × {outputDim.height}
            </span>
          </div>
          <div className="segmented-track">
            {(
              [
                { id: "2k", label: "2K", px: 2400 },
                { id: "4k", label: "4K", px: 4000 },
                { id: "6k", label: "6K", px: 6000 },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                data-active={settings.resolutionPreset === item.id}
                onClick={() =>
                  onUpdateSettings({ resolutionPreset: item.id, longEdgePx: item.px })
                }
                className="segmented-item tabular-nums"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="segmented-track">
          {(
            [
              { id: "png", label: "PNG 无损" },
              { id: "jpg", label: "JPG 超清" },
              { id: "psd", label: "PSD 分层" },
            ] as Array<{ id: ExportFormat; label: string }>
          ).map((fmt) => (
            <button
              key={fmt.id}
              data-active={settings.exportFormat === fmt.id}
              onClick={() => onUpdateSettings({ exportFormat: fmt.id })}
              className="segmented-item"
            >
              {fmt.label}
            </button>
          ))}
        </div>

        <button
          onClick={onExport}
          disabled={exporting || filledCount === 0}
          className="w-full h-9 px-4 rounded-[7px] bg-[#f4f4f5] hover:bg-[#ffffff] disabled:opacity-45 disabled:cursor-not-allowed text-[#111113] text-[13px] font-semibold flex items-center justify-center gap-2 transition-[background-color,opacity] duration-150 tabular-nums"
        >
          {exporting && !batchExportProgress ? (
            <IconSpinner className="w-4 h-4 text-[#111113]" />
          ) : (
            <IconExport className="w-4 h-4" />
          )}
          <span>
            {exporting && !batchExportProgress
              ? "正在合成成片..."
              : !isLoggedIn
                ? `登录后导出 (${filledCount}/${template.slots.length})`
                : currentTemplatePoints === null
                  ? `导出成片 (${filledCount}/${template.slots.length})`
                  : currentTemplatePoints === 0
                    ? `免费导出 (${filledCount}/${template.slots.length})`
                    : `导出成片 · ${currentTemplatePoints} 积分`}
          </span>
        </button>

        {readyCharacterCount >= 2 && (
          <button
            onClick={onBatchExportAll}
            disabled={exporting}
            className="w-full py-1 text-[12px] text-[#a1a1aa] hover:text-[#E59A3C] disabled:opacity-50 flex items-center justify-center gap-1.5 transition-[color] duration-150 tabular-nums"
          >
            {batchExportProgress ? (
              <IconSpinner className="w-3.5 h-3.5 text-[#E59A3C]" />
            ) : (
              <IconBatchLayers className="w-3.5 h-3.5" />
            )}
            <span>
              {batchExportProgress
                ? batchExportProgress
                : batchTotalPoints !== null && batchTotalPoints > 0
                  ? `批量导出全部 ${readyCharacterCount} 个角色 · 共 ${batchTotalPoints} 积分`
                  : `批量导出全部 ${readyCharacterCount} 个角色`}
            </span>
          </button>
        )}
      </div>
    </aside>
  );
};
