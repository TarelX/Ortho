import React, { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  AlertCircle,
  ArrowRight,
  Download,
  ExternalLink,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import { UpdateCheckResult, UpdateProgressEvent } from "../types";
import { orthoInstallUpdateRust } from "../lib/tauriBridge";
import { BrandMark, IconSpinner } from "./Icons";

interface Props {
  open: boolean;
  updateInfo: UpdateCheckResult | null;
  onClose: () => void;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const UpdateModal: React.FC<Props> = ({ open, updateInfo, onClose }) => {
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<UpdateProgressEvent | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setInstalling(false);
      setProgress(null);
      setErrorMsg(null);
      return;
    }
    let unlisten: (() => void) | null = null;
    void listen<UpdateProgressEvent>("ortho-update-progress", (e) => {
      setProgress(e.payload);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, [open]);

  if (!open || !updateInfo || !updateInfo.hasUpdate) return null;

  const isForce = Boolean(updateInfo.forceUpdate);
  const canDismiss = !isForce && !installing;

  const handleInstall = async () => {
    setErrorMsg(null);
    setInstalling(true);
    setProgress({
      downloadedBytes: 0,
      totalBytes: null,
      percent: 0,
      phase: "downloading",
    });
    try {
      await orthoInstallUpdateRust();
    } catch (err) {
      setErrorMsg(String(err));
      setInstalling(false);
    }
  };

  const handleFallbackDownload = async () => {
    if (!updateInfo.downloadUrl) return;
    try {
      await openUrl(updateInfo.downloadUrl);
    } catch (err) {
      setErrorMsg(`无法打开下载链接：${String(err)}`);
    }
  };

  const noteLines = (updateInfo.notes || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/78 backdrop-blur-[6px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && canDismiss) onClose();
      }}
    >
      <div className="relative w-full max-w-[440px] rounded-[20px] studio-modal-card overflow-hidden">
        <div
          className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 w-64 h-40 rounded-full blur-3xl opacity-20"
          style={{ background: "radial-gradient(circle, #E59A3C 0%, transparent 72%)" }}
        />

        {canDismiss && (
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭更新弹窗"
            className="absolute right-4 top-4 z-10 w-8 h-8 rounded-full bg-white/[0.04] hover:bg-white/[0.1] text-[#8e8e96] hover:text-white flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        <div className="relative px-6 pt-7 pb-6 space-y-5">
          {/* 头部品牌与版本演进徽标 */}
          <div className="flex flex-col items-center text-center">
            <div className="w-12 h-12 rounded-[14px] bg-gradient-to-b from-[#26262b] to-[#17171a] border border-white/[0.12] shadow-[0_10px_24px_rgba(0,0,0,0.5)] flex items-center justify-center mb-3">
              <BrandMark className="w-8 h-8" />
            </div>

            <div className="flex items-center gap-2">
              <h2 className="text-[18px] font-semibold text-white tracking-tight">发现新版本</h2>
              {isForce && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#e56b6f]/18 border border-[#e56b6f]/40 text-[#fca5a5] text-[10.5px] font-medium">
                  <ShieldAlert className="w-3 h-3" />
                  必须更新
                </span>
              )}
            </div>

            <div className="mt-2 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.045] border border-white/[0.08] text-[12px] tabular-nums">
              <span className="text-[#8e8e96]">v{updateInfo.currentVersion}</span>
              <ArrowRight className="w-3 h-3 text-[#E59A3C]" />
              <span className="text-[#f5c27b] font-semibold">v{updateInfo.latestVersion}</span>
            </div>
          </div>

          {/* 更新日志卡片 */}
          <div className="rounded-[13px] bg-white/[0.035] border border-white/[0.07] p-4">
            <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#d4d4d8] mb-2">
              <Sparkles className="w-3.5 h-3.5 text-[#E59A3C]" />
              <span>本次更新内容</span>
            </div>
            <div className="max-h-40 overflow-y-auto space-y-1.5 text-[12.5px] text-[#a1a1aa] leading-relaxed">
              {noteLines.length > 0 ? (
                noteLines.map((line, i) => <p key={i}>{line}</p>)
              ) : (
                <p>性能优化与体验改进，建议升级至最新版本。</p>
              )}
            </div>
          </div>

          {/* 错误提示 */}
          {errorMsg && (
            <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-[11px] bg-[#e56b6f]/14 border border-[#e56b6f]/35 text-[12px] text-[#fca5a5] break-all">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#f87171]" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* 下载/安装进度条 */}
          {installing && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[12px] tabular-nums">
                <span className="text-[#d4d4d8]">
                  {progress?.phase === "installing"
                    ? "签名校验通过，正在安装并重启..."
                    : "正在高速下载更新包..."}
                </span>
                <span className="text-[#f5c27b] font-medium">
                  {progress?.percent !== null && progress?.percent !== undefined
                    ? `${progress.percent}%`
                    : ""}
                </span>
              </div>
              <div className="h-2 rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#d9892a] to-[#f5c27b] transition-[width] duration-150"
                  style={{ width: `${progress?.percent ?? 15}%` }}
                />
              </div>
              {progress && progress.downloadedBytes > 0 && (
                <div className="text-[11px] text-[#7c7c85] text-right tabular-nums">
                  {formatMb(progress.downloadedBytes)}
                  {progress.totalBytes ? ` / ${formatMb(progress.totalBytes)}` : ""}
                </div>
              )}
            </div>
          )}

          {/* 底部按钮 */}
          <div className="space-y-2">
            <div className="flex gap-2.5">
              {!isForce && (
                <button
                  type="button"
                  disabled={installing}
                  onClick={onClose}
                  className="h-10 px-4 rounded-[11px] bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-45 border border-white/[0.08] text-[13px] text-[#d4d4d8] transition-colors"
                >
                  稍后再说
                </button>
              )}
              <button
                type="button"
                disabled={installing}
                onClick={handleInstall}
                className="flex-1 h-10 rounded-[11px] bg-gradient-to-b from-[#f3b256] to-[#dc8d2c] hover:from-[#f7bd68] hover:to-[#e59736] active:scale-[0.99] disabled:opacity-50 text-[#121214] text-[13.5px] font-semibold shadow-[0_8px_24px_rgba(229,154,60,0.3),inset_0_1px_0_rgba(255,255,255,0.35)] flex items-center justify-center gap-2 transition-all"
              >
                {installing ? (
                  <IconSpinner className="w-4 h-4 text-[#121214]" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                <span>
                  {installing
                    ? progress?.phase === "installing"
                      ? "正在安装重启..."
                      : "下载更新中..."
                    : isForce
                      ? "立即更新（必须）"
                      : "立即更新并重启"}
                </span>
              </button>
            </div>

            {errorMsg && updateInfo.downloadUrl && (
              <button
                type="button"
                onClick={handleFallbackDownload}
                className="w-full py-1.5 text-[12px] text-[#a1a1aa] hover:text-[#f5c27b] flex items-center justify-center gap-1.5 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>自动更新受阻？点击用浏览器手动下载安装包</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
