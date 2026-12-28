import React, { useState } from "react";
import { AnalyzedImage, SheetTemplate, TemplatePriceItem } from "../types";
import { TemplateThumb } from "./TemplateThumb";
import { formatAssetPoseBadge } from "../lib/smartAssign";
import {
  IconAutoSort,
  IconClose,
  IconFolderImport,
  IconPhotoTray,
  IconPlus,
  IconSpinner,
  IconTemplateGrid,
  IconTrash,
} from "./Icons";

interface Props {
  width: number;
  templates: SheetTemplate[];
  currentTemplateId: string;
  pricingMap: Record<string, TemplatePriceItem>;
  assets: AnalyzedImage[];
  selectedSlotId: string | null;
  loadingAssets: boolean;
  onSelectTemplate: (templateId: string) => void;
  onImportNewBatch: () => void;
  onAppendFiles: () => void;
  onClearAssets: () => void;
  onRemoveAsset: (assetPath: string) => void;
  onAssignAssetToSelected: (assetPath: string) => void;
  onSmartMatchAll: () => void;
}

export const LeftSidebar: React.FC<Props> = ({
  width,
  templates,
  currentTemplateId,
  pricingMap,
  assets,
  selectedSlotId,
  loadingAssets,
  onSelectTemplate,
  onImportNewBatch,
  onAppendFiles,
  onClearAssets,
  onRemoveAsset,
  onAssignAssetToSelected,
  onSmartMatchAll,
}) => {
  const [tab, setTab] = useState<"templates" | "assets">("templates");

  return (
    <aside
      style={{ width }}
      className="shrink-0 h-full bg-[#19191b] border-r border-[#2a2a2e] flex flex-col overflow-hidden"
    >
      {/* 顶部一体式分段导航 */}
      <div className="p-3 border-b border-[#2a2a2e]">
        <div className="segmented-track" role="tablist">
          <button
            role="tab"
            aria-selected={tab === "templates"}
            data-active={tab === "templates"}
            onClick={() => setTab("templates")}
            className="segmented-item"
          >
            <IconTemplateGrid className="w-4 h-4" />
            <span>版式</span>
          </button>
          <button
            role="tab"
            aria-selected={tab === "assets"}
            data-active={tab === "assets"}
            onClick={() => setTab("assets")}
            className="segmented-item tabular-nums"
          >
            <IconPhotoTray className="w-4 h-4" />
            <span>素材 {assets.length > 0 ? `(${assets.length})` : ""}</span>
          </button>
        </div>
      </div>

      {tab === "templates" ? (
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {templates.length === 0 && (
            <div className="py-10 px-3 text-center text-[12px] text-[#7c7c85]">
              当前暂无可用的版式模板
            </div>
          )}
          {templates.map((tpl) => {
            const active = tpl.id === currentTemplateId;
            const priceItem = pricingMap[tpl.id];
            const priceLabel = priceItem
              ? priceItem.status !== 1
                ? "已停用"
                : priceItem.points <= 0
                  ? "免费"
                  : `${priceItem.points} 积分`
              : null;
            return (
              <button
                key={tpl.id}
                onClick={() => onSelectTemplate(tpl.id)}
                className={`w-full text-left p-2.5 rounded-[8px] border transition-[background-color,border-color] duration-150 ease-out ${active
                    ? "bg-[#222226] border-[#E59A3C]"
                    : "bg-[#161618] border-[#26262a] hover:bg-[#1e1e21] hover:border-[#36363c]"
                  }`}
              >
                <TemplateThumb template={tpl} active={active} />
                <div className="mt-2.5 flex items-baseline justify-between gap-2">
                  <span
                    className={`text-[13px] font-semibold truncate ${active ? "text-[#f2f2f3]" : "text-[#e4e4e7]"
                      }`}
                  >
                    {tpl.name}
                  </span>
                  <span className="shrink-0 text-[11px] text-[#8e8e96] tabular-nums">
                    {tpl.badge}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <p className="text-[11.5px] text-[#7c7c85] truncate">{tpl.description}</p>
                  {priceLabel && (
                    <span
                      className={`shrink-0 px-1.5 py-0.5 rounded-[5px] text-[10.5px] font-medium leading-none tabular-nums ${
                        priceItem?.status !== 1
                          ? "bg-white/[0.06] text-[#8e8e96]"
                          : (priceItem?.points ?? 0) <= 0
                            ? "bg-[#4ade80]/14 text-[#4ade80] border border-[#4ade80]/25"
                            : active
                              ? "bg-[#E59A3C]/20 text-[#f5c27b] border border-[#E59A3C]/35"
                              : "bg-[#E59A3C]/10 text-[#d89a4a] border border-[#E59A3C]/20"
                      }`}
                    >
                      {priceLabel}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="px-3 py-2.5 border-b border-[#2a2a2e] flex items-center justify-between gap-1.5">
            <button
              onClick={onImportNewBatch}
              disabled={loadingAssets}
              className="flex-1 h-8 px-2.5 rounded-[6px] bg-[#242428] hover:bg-[#2d2d33] disabled:opacity-50 text-[#f2f2f3] text-[13px] font-medium flex items-center justify-center gap-1.5 transition-[background-color] duration-150"
            >
              {loadingAssets ? (
                <IconSpinner className="w-4 h-4 text-[#E59A3C]" />
              ) : (
                <IconFolderImport className="w-4 h-4 text-[#E59A3C]" />
              )}
              <span>{loadingAssets ? "解析中..." : "导入新角色"}</span>
            </button>
            <button
              onClick={onAppendFiles}
              disabled={loadingAssets}
              className="h-8 px-2.5 rounded-[6px] text-[#d4d4d8] hover:text-[#ffffff] hover:bg-[#242428] disabled:opacity-40 text-[13px] flex items-center gap-1 transition-[background-color,color] duration-150"
              title="追加照片到当前角色"
            >
              <IconPlus className="w-4 h-4" />
              <span>追加</span>
            </button>
            {assets.length > 0 && (
              <>
                <button
                  onClick={onSmartMatchAll}
                  className="h-8 w-8 rounded-[6px] text-[#a1a1aa] hover:text-[#E59A3C] hover:bg-[#242428] flex items-center justify-center transition-[background-color,color] duration-150"
                  title="按视角自动排版"
                >
                  <IconAutoSort className="w-4 h-4" />
                </button>
                <button
                  onClick={onClearAssets}
                  className="h-8 w-8 rounded-[6px] text-[#a1a1aa] hover:text-[#e56b6f] hover:bg-[#242428] flex items-center justify-center transition-[background-color,color] duration-150"
                  title="清空当前角色素材"
                >
                  <IconTrash className="w-4 h-4" />
                </button>
              </>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-3">
            {assets.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-5">
                <IconPhotoTray className="w-7 h-7 text-[#52525b] mb-2.5" />
                <p className="text-[13px] font-medium text-[#e4e4e7]">拖入角色照片或文件夹</p>
                <p className="text-[12px] text-[#8e8e96] mt-1.5 leading-relaxed">
                  自动扶正横倒原片并按正、侧、背面视角归入对应画格
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {assets.map((asset) => {
                  const poseBadge = formatAssetPoseBadge(asset);
                  return (
                    <div
                      key={asset.path}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData("application/x-ps-sst-asset", asset.path);
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      onClick={() => onAssignAssetToSelected(asset.path)}
                      title={`${asset.name} (${asset.width}×${asset.height}) · 拖拽至画格或点击填入`}
                      className="group relative rounded-[6px] overflow-hidden bg-[#141416] border border-[#2a2a2e] hover:border-[#52525b] cursor-grab active:cursor-grabbing transition-[border-color] duration-150"
                    >
                      <div className="aspect-[3/4] bg-[#e9eaec] flex items-center justify-center overflow-hidden relative p-0.5">
                        <img
                          src={asset.previewDataUrl}
                          alt={asset.name}
                          className="w-full h-full object-contain"
                        />
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveAsset(asset.path);
                          }}
                          className="opacity-0 group-hover:opacity-100 absolute top-1 right-1 w-6 h-6 rounded-[4px] bg-black/75 hover:bg-[#e56b6f] text-white flex items-center justify-center transition-[opacity,background-color] duration-150"
                          title="移除照片"
                        >
                          <IconClose className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="px-2 py-1.5">
                        <div className="text-[12px] text-[#e4e4e7] truncate">{asset.name}</div>
                        <div className="mt-0.5 flex items-center justify-between text-[12px] text-[#a1a1aa] tabular-nums">
                          <span>{poseBadge}</span>
                          {asset.analysis.autoRotationDeg !== 0 && (
                            <span className="text-[#E59A3C]">已扶正</span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {selectedSlotId && assets.length > 0 && (
            <div className="px-3 py-2 border-t border-[#2a2a2e] text-[12px] text-[#8e8e96]">
              点击填入当前画格，或直接拖拽替换
            </div>
          )}
        </div>
      )}
    </aside>
  );
};
