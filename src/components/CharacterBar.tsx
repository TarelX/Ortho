import React, { useState } from "react";
import { CharacterWorkspace, SheetTemplate } from "../types";
import { IconClose, IconMultiFolder, IconPerson, IconPlus, IconSpinner } from "./Icons";

interface Props {
  characters: CharacterWorkspace[];
  activeCharId: string;
  templates: SheetTemplate[];
  loadingAssets: boolean;
  onSelectCharacter: (id: string) => void;
  onCreateCharacter: () => void;
  onDeleteCharacter: (id: string) => void;
  onRenameCharacter: (id: string, name: string) => void;
  onImportFolders: () => void;
}

export const CharacterBar: React.FC<Props> = ({
  characters,
  activeCharId,
  templates,
  loadingAssets,
  onSelectCharacter,
  onCreateCharacter,
  onDeleteCharacter,
  onRenameCharacter,
  onImportFolders,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");

  const commitRename = () => {
    if (editingId) {
      const trimmed = draftName.trim();
      if (trimmed) {
        onRenameCharacter(editingId, trimmed);
      }
      setEditingId(null);
    }
  };

  return (
    <div className="h-9 shrink-0 px-3 bg-[#151517] border-b border-[#2a2a2e] flex items-center justify-between gap-3">
      <div className="flex items-center gap-0.5 flex-1 min-w-0 overflow-x-auto h-full">
        {characters.map((ch) => {
          const active = ch.id === activeCharId;
          const tpl = templates.find((t) => t.id === ch.templateId) || templates[0];
          const filled = tpl.slots.filter((s) => Boolean(ch.slots[s.id]?.assetPath)).length;
          const total = tpl.slots.length;

          const thumbPath =
            ch.slots["main_closeup"]?.assetPath ||
            Object.values(ch.slots).find((s) => s.assetPath)?.assetPath ||
            Object.keys(ch.assetsMap)[0] ||
            null;
          const thumbUrl = thumbPath ? ch.assetsMap[thumbPath]?.previewDataUrl : null;

          return (
            <div
              key={ch.id}
              onClick={() => onSelectCharacter(ch.id)}
              onDoubleClick={() => {
                setEditingId(ch.id);
                setDraftName(ch.name);
              }}
              title="单击切换角色 · 双击重命名"
              className={`group relative h-full shrink-0 flex items-center gap-2 px-3 text-[13px] cursor-pointer transition-[background-color,color] duration-150 ease-out ${
                active
                  ? "bg-[#1e1e21] text-[#f2f2f3]"
                  : "text-[#8e8e96] hover:text-[#d4d4d8] hover:bg-[#1a1a1d]"
              }`}
            >
              {active && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#E59A3C]" />
              )}

              <div className="w-4 h-4 rounded-[3px] overflow-hidden bg-[#27272b] flex items-center justify-center shrink-0">
                {thumbUrl ? (
                  <img src={thumbUrl} alt={ch.name} className="w-full h-full object-cover" />
                ) : (
                  <IconPerson className="w-3 h-3 text-[#71717a]" />
                )}
              </div>

              {editingId === ch.id ? (
                <input
                  autoFocus
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitRename();
                    if (e.key === "Escape") setEditingId(null);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="w-28 px-1.5 py-0.5 bg-[#121213] border border-[#E59A3C] rounded-[4px] text-[13px] text-[#f2f2f3] outline-none"
                />
              ) : (
                <span className="max-w-[136px] truncate font-medium">{ch.name}</span>
              )}

              <span className="text-[12px] text-[#71717a] tabular-nums">
                {filled}/{total}
              </span>

              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteCharacter(ch.id);
                }}
                className="opacity-0 group-hover:opacity-100 p-0.5 rounded-[4px] text-[#71717a] hover:text-[#f2f2f3] hover:bg-white/10 transition-[opacity,background-color,color] duration-150"
                title={characters.length > 1 ? "移除角色" : "重置画布"}
              >
                <IconClose className="w-3 h-3" />
              </button>
            </div>
          );
        })}

        <button
          onClick={onCreateCharacter}
          className="h-7 ml-1 px-2 rounded-[5px] text-[#8e8e96] hover:text-[#f2f2f3] hover:bg-[#222226] text-[12px] flex items-center gap-1 shrink-0 transition-[background-color,color] duration-150"
          title="新建角色画布"
        >
          <IconPlus className="w-3.5 h-3.5" />
          新建
        </button>
      </div>

      <button
        onClick={onImportFolders}
        disabled={loadingAssets}
        className="h-7 px-2.5 rounded-[5px] text-[#d4d4d8] hover:text-[#ffffff] hover:bg-[#25252a] disabled:opacity-50 text-[12px] font-medium flex items-center gap-1.5 shrink-0 transition-[background-color,color] duration-150"
        title="选择一个或多个角色文件夹，自动按文件夹拆分成独立角色"
      >
        {loadingAssets ? (
          <IconSpinner className="w-3.5 h-3.5 text-[#E59A3C]" />
        ) : (
          <IconMultiFolder className="w-3.5 h-3.5 text-[#E59A3C]" />
        )}
        <span>{loadingAssets ? "解析中..." : "批量导入文件夹"}</span>
      </button>
    </div>
  );
};
