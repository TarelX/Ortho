import React from "react";
import { SheetTemplate } from "../types";

interface Props {
  template: SheetTemplate;
  active?: boolean;
}

/** 整行大尺寸版式预览示意图：保持真实宽高比，区分全身与特写人物剪影，一眼看清格线与视角构成 */
export const TemplateThumb: React.FC<Props> = ({ template, active }) => {
  const [aw, ah] = template.aspectRatio;
  const vbW = 160;
  const vbH = Math.round((160 * ah) / aw);

  const hasBlurSlot = template.slots.some((s) => s.defaultBlurFace);

  return (
    <div
      className="w-full h-[80px] flex items-center justify-center rounded-[5px] bg-[#121213] border border-[#2a2a2e] p-1.5 overflow-hidden"
      title={hasBlurSlot ? "橙色圆点表示该全身画格默认开启面部模糊" : undefined}
    >
      <svg
        viewBox={`0 0 ${vbW} ${vbH}`}
        className="max-w-full max-h-full"
        style={{ aspectRatio: `${aw}/${ah}` }}
        aria-hidden="true"
      >
        <rect x="0" y="0" width={vbW} height={vbH} rx="2" fill="#18181b" />
        {template.slots.map((slot) => {
          const x = slot.rect.left * vbW + 1.1;
          const y = slot.rect.top * vbH + 1.1;
          const w = Math.max(4, slot.rect.width * vbW - 2.2);
          const h = Math.max(4, slot.rect.height * vbH - 2.2);
          const cx = x + w * 0.5;
          const isBody = slot.role === "fullbody";
          const silhouetteFill = active ? "rgba(242,242,243,0.42)" : "rgba(212,212,216,0.28)";
          const headFill = slot.defaultBlurFace
            ? active
              ? "#E59A3C"
              : "rgba(229,154,60,0.72)"
            : slot.isBackView
            ? active
              ? "rgba(161,161,170,0.45)"
              : "rgba(130,130,140,0.32)"
            : silhouetteFill;

          return (
            <g key={slot.id}>
              <rect
                x={x}
                y={y}
                width={w}
                height={h}
                rx="1.2"
                fill={
                  isBody
                    ? active
                      ? "rgba(255,255,255,0.06)"
                      : "rgba(255,255,255,0.035)"
                    : active
                    ? "rgba(255,255,255,0.09)"
                    : "rgba(255,255,255,0.05)"
                }
                stroke={active ? "rgba(242,242,243,0.42)" : "rgba(255,255,255,0.22)"}
                strokeWidth="0.9"
              />

              {isBody ? (
                /* 全身人物剪影：头 + 躯干 + 双腿 */
                <g>
                  <circle cx={cx} cy={y + h * 0.16} r={Math.min(w * 0.22, h * 0.075)} fill={headFill} />
                  <rect
                    x={cx - Math.min(w * 0.28, h * 0.11)}
                    y={y + h * 0.25}
                    width={Math.min(w * 0.56, h * 0.22)}
                    height={h * 0.34}
                    rx={Math.min(w * 0.16, 2.5)}
                    fill={silhouetteFill}
                  />
                  <rect
                    x={cx - Math.min(w * 0.21, h * 0.08)}
                    y={y + h * 0.58}
                    width={Math.min(w * 0.17, h * 0.065)}
                    height={h * 0.33}
                    rx="1"
                    fill={silhouetteFill}
                  />
                  <rect
                    x={cx + Math.min(w * 0.04, h * 0.015)}
                    y={y + h * 0.58}
                    width={Math.min(w * 0.17, h * 0.065)}
                    height={h * 0.33}
                    rx="1"
                    fill={silhouetteFill}
                  />
                </g>
              ) : (
                /* 特写胸像剪影：大头 + 饱满双肩 */
                <g>
                  <circle cx={cx} cy={y + h * 0.38} r={Math.min(w * 0.22, h * 0.2)} fill={headFill} />
                  <path
                    d={`M ${cx - Math.min(w * 0.36, h * 0.34)} ${y + h - 0.8}
                        C ${cx - Math.min(w * 0.34, h * 0.32)} ${y + h * 0.62},
                          ${cx + Math.min(w * 0.34, h * 0.32)} ${y + h * 0.62},
                          ${cx + Math.min(w * 0.36, h * 0.34)} ${y + h - 0.8} Z`}
                    fill={silhouetteFill}
                  />
                </g>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};
