import React from "react";

export interface BusyStatus {
  title: string;
  detail: string;
  /** 0 ~ 100；若为 null 则展示纯环形转圈动画 */
  percent: number | null;
  /** 如 "6 / 14" */
  counter?: string;
}

interface Props {
  status: BusyStatus | null;
}

/** 居中暗房环形转圈加载浮卡：无横线进度条，纯光学圆环动效 */
export const LoadingOverlay: React.FC<Props> = ({ status }) => {
  if (!status) return null;

  const pct =
    status.percent !== null ? Math.min(100, Math.max(0, Math.round(status.percent))) : null;

  const r = 18;
  const circumference = 2 * Math.PI * r;
  const dashOffset = pct !== null ? circumference * (1 - pct / 100) : circumference * 0.72;

  return (
    <div
      role="status"
      aria-live="polite"
      className="absolute inset-0 z-40 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-[280px] rounded-[12px] bg-[#19191b]/96 border border-[#34343a] shadow-[0_18px_48px_rgba(0,0,0,0.65)] px-6 py-5 flex flex-col items-center text-center space-y-3">
        {/* 精密光学转圈动画（有百分比时同步环绕显示进度与读数） */}
        <div className="relative w-12 h-12 flex items-center justify-center">
          {pct !== null ? (
            <>
              <svg viewBox="0 0 44 44" className="w-12 h-12 -rotate-90" aria-hidden="true">
                <circle
                  cx="22"
                  cy="22"
                  r={r}
                  fill="none"
                  stroke="#2b2b31"
                  strokeWidth="2.5"
                />
                <circle
                  cx="22"
                  cy="22"
                  r={r}
                  fill="none"
                  stroke="#E59A3C"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className="transition-[stroke-dashoffset] duration-200 ease-out"
                />
              </svg>
              <svg
                viewBox="0 0 44 44"
                className="w-12 h-12 absolute inset-0 animate-studio-spin"
                aria-hidden="true"
              >
                <path
                  d="M22 4a18 18 0 0 1 11.2 3.9"
                  fill="none"
                  stroke="#f3b464"
                  strokeOpacity="0.65"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              </svg>
              <span className="absolute inset-0 flex items-center justify-center text-[11px] font-medium text-[#f2f2f3] leading-none tabular-nums">
                {pct}%
              </span>
            </>
          ) : (
            <svg
              viewBox="0 0 44 44"
              className="w-11 h-11 animate-studio-spin"
              aria-hidden="true"
            >
              <circle
                cx="22"
                cy="22"
                r={r}
                fill="none"
                stroke="#2b2b31"
                strokeWidth="2.6"
              />
              <path
                d="M40 22A18 18 0 0 0 22 4"
                fill="none"
                stroke="#E59A3C"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
            </svg>
          )}
        </div>

        <div className="space-y-1 w-full">
          <div className="flex items-center justify-center gap-2">
            <p className="text-[13px] font-semibold text-[#f2f2f3] truncate">{status.title}</p>
            {status.counter && (
              <span className="text-[12px] text-[#E59A3C] font-medium tabular-nums shrink-0">
                {status.counter}
              </span>
            )}
          </div>
          <p className="text-[12px] text-[#a1a1aa] truncate">{status.detail}</p>
        </div>
      </div>
    </div>
  );
};
