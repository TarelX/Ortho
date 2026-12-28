import React from "react";

interface IconProps {
  className?: string;
}

/** 品牌专属高精度几何徽标（与方案 C 桌面图标 100% 同源：正脸 + 90° 侧脸 + 眼位暖琥珀焦线） */
export const BrandMark: React.FC<IconProps> = ({ className = "w-6 h-6" }) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <rect x="1.5" y="1.5" width="25" height="25" rx="6" fill="#1D1D21" stroke="#3F3F47" strokeWidth="1.2" />
    {/* 极细正交参考线 */}
    <path d="M14 4.5v19M4.5 7.5h19M4.5 21.5h19" stroke="#36363D" strokeWidth="0.75" />
    {/* 左侧：正面人物胸像剪影 */}
    <path
      d="M9.1 7.6c1.65 0 2.75 1.25 2.75 3.1 0 1.45-.68 2.6-1.55 3.1v1.25c0 .55.45.95 1.25 1.25l1.65.65v4.3H5v-4.3l1.65-.65c.8-.3 1.25-.7 1.25-1.25V13.8c-.87-.5-1.55-1.65-1.55-3.1 0-1.85 1.1-3.1 2.75-3.1Z"
      fill="#F4F4F5"
    />
    {/* 右侧：90° 侧脸人物胸像剪影 */}
    <path
      d="M18.45 7.6c1.75 0 2.85 1.15 2.95 2.8l.08.95.87 1.35c.15.22.02.52-.24.58l-.56.12-.12 1.25c-.08.75-.55 1.2-1.35 1.25h-.58v1.05c0 .75.6 1.2 1.45 1.75l1.35.85v1.7H15v-2.1c1.1-.85 1.75-1.7 1.75-2.75v-.95c-.9-.68-1.55-1.95-1.55-3.35 0-2.1 1.3-3.5 3.25-3.5Z"
      fill="#A1A1AA"
    />
    {/* 贯穿眼位的暖琥珀对齐水平线与中心焦标圆点 */}
    <line x1="4.2" y1="11.2" x2="23.8" y2="11.2" stroke="#E59A3C" strokeWidth="1.25" strokeLinecap="round" />
    <circle cx="14" cy="11.2" r="1.45" fill="#E59A3C" />
  </svg>
);

export const IconFolderImport: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M2.75 5.5A1.75 1.75 0 0 1 4.5 3.75h3.1l1.55 1.75h6.35a1.75 1.75 0 0 1 1.75 1.75v7a1.75 1.75 0 0 1-1.75 1.75h-11A1.75 1.75 0 0 1 2.75 14.25v-8.75Z" />
    <path d="M10 8.5v4.5M8 10.5l2-2 2 2" />
  </svg>
);

export const IconMultiFolder: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M2.5 6.5A1.5 1.5 0 0 1 4 5h3l1.3 1.5h6.2A1.5 1.5 0 0 1 16 8v6.5A1.5 1.5 0 0 1 14.5 16H4a1.5 1.5 0 0 1-1.5-1.5v-8Z" />
    <path d="M6 3.5h3.2l1.2 1.3h5.6A1.5 1.5 0 0 1 17.5 6.3v5.7" />
  </svg>
);

export const IconAutoSort: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <rect x="2.75" y="3" width="6.25" height="7.5" rx="1.2" />
    <rect x="11" y="3" width="6.25" height="4.5" rx="1.2" />
    <rect x="11" y="9.5" width="6.25" height="7.5" rx="1.2" />
    <rect x="2.75" y="12.5" width="6.25" height="4.5" rx="1.2" />
  </svg>
);

export const IconHeightAlign: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M3 3.25h14M3 16.75h14" />
    <rect x="5.5" y="6.25" width="3.2" height="7.5" rx="0.9" />
    <rect x="11.3" y="6.25" width="3.2" height="7.5" rx="0.9" />
  </svg>
);

export const IconFaceBlur: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <ellipse cx="10" cy="10" rx="5.5" ry="6.75" strokeDasharray="2.2 2" />
    <circle cx="10" cy="10" r="2.6" fill="currentColor" fillOpacity="0.22" stroke="none" />
    <circle cx="10" cy="10" r="1.2" fill="currentColor" stroke="none" />
  </svg>
);

export const IconGuides: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <rect x="3" y="3" width="14" height="14" rx="1.5" />
    <path d="M8.25 3v14M3 11.75h14" strokeDasharray="2 2" />
  </svg>
);

export const IconTemplateGrid: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <rect x="2.75" y="3.25" width="14.5" height="13.5" rx="1.75" />
    <path d="M9.25 3.25v8.25M13.25 3.25v8.25M2.75 11.5h14.5" />
  </svg>
);

export const IconPhotoTray: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <rect x="2.75" y="3.75" width="14.5" height="12.5" rx="1.75" />
    <circle cx="7.2" cy="7.8" r="1.25" />
    <path d="M3.2 14l4.1-3.8a1 1 0 0 1 1.4.05l2.2 2.25 1.85-1.7a1 1 0 0 1 1.38.03l2.67 2.82" />
  </svg>
);

export const IconRotateCCW: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M4.25 7.5A6.25 6.25 0 1 1 5.6 14.3" />
    <path d="M4.25 3.75v3.75H8" />
  </svg>
);

export const IconRotateCW: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M15.75 7.5A6.25 6.25 0 1 0 14.4 14.3" />
    <path d="M15.75 3.75v3.75H12" />
  </svg>
);

export const IconFlipX: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M10 3v14" strokeDasharray="2 2" />
    <path d="M7.25 6.25 3.25 14h4V6.25Z" />
    <path d="M12.75 6.25 16.75 14h-4V6.25Z" fill="currentColor" fillOpacity="0.2" />
  </svg>
);

export const IconReset: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M4.2 8.2a6 6 0 1 1 1.1 5.8" />
    <path d="M4 4.5v3.8h3.8" />
  </svg>
);

export const IconTrash: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M3.75 5.5h12.5M7.75 5.5V4.25a1 1 0 0 1 1-1h2.5a1 1 0 0 1 1 1V5.5" />
    <path d="M5.5 5.5l.7 10.2a1.4 1.4 0 0 0 1.4 1.3h4.8a1.4 1.4 0 0 0 1.4-1.3l.7-10.2" />
  </svg>
);

export const IconPlus: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className={className} aria-hidden="true">
    <path d="M10 4.5v11M4.5 10h11" />
  </svg>
);

export const IconClose: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className={className} aria-hidden="true">
    <path d="M5.5 5.5l9 9M14.5 5.5l-9 9" />
  </svg>
);

export const IconExport: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M10 3.25v9.25M6.75 9.25 10 12.5l3.25-3.25" />
    <path d="M3.75 13.75v1.5a1.5 1.5 0 0 0 1.5 1.5h9.5a1.5 1.5 0 0 0 1.5-1.5v-1.5" />
  </svg>
);

export const IconBatchLayers: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M10 3.25 2.75 7.25 10 11.25l7.25-4L10 3.25Z" />
    <path d="M2.75 10.75 10 14.75l7.25-4M2.75 14l7.25 4 7.25-4" />
  </svg>
);

export const IconPerson: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <circle cx="10" cy="6.75" r="2.75" />
    <path d="M4.5 16.25c.6-2.9 2.7-4.5 5.5-4.5s4.9 1.6 5.5 4.5" />
  </svg>
);

export const IconZoomOut: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className={className} aria-hidden="true">
    <path d="M5 10h10" />
  </svg>
);

export const IconZoomIn: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className={className} aria-hidden="true">
    <path d="M10 5v10M5 10h10" />
  </svg>
);

export const IconFitView: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M3.5 7V4.5A1 1 0 0 1 4.5 3.5H7M13 3.5h2.5a1 1 0 0 1 1 1V7M16.5 13v2.5a1 1 0 0 1-1 1H13M7 16.5H4.5a1 1 0 0 1-1-1V13" />
  </svg>
);

export const IconCheckCircle: React.FC<IconProps> = ({ className = "w-5 h-5" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <circle cx="10" cy="10" r="7.5" />
    <path d="M6.8 10.2 9.1 12.5 13.5 7.8" />
  </svg>
);

export const IconReplace: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M4 7.5h11.5M12.5 4.5l3 3-3 3" />
    <path d="M16 12.5H4.5M7.5 9.5l-3 3 3 3" />
  </svg>
);

export const IconUndo: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M7.25 5.5 3.75 9l3.5 3.5" />
    <path d="M4.25 9h7.5a4.25 4.25 0 0 1 0 8.5H9.5" />
  </svg>
);

export const IconRedo: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="m12.75 5.5 3.5 3.5-3.5 3.5" />
    <path d="M15.75 9h-7.5a4.25 4.25 0 0 0 0 8.5h2.25" />
  </svg>
);

export const IconChevronDown: React.FC<IconProps> = ({ className = "w-3.5 h-3.5" }) => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="m4.25 6.25 3.75 3.75 3.75-3.75" />
  </svg>
);

export const IconCheck: React.FC<IconProps> = ({ className = "w-3.5 h-3.5" }) => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="m3.5 8.25 3 3 6-6.5" />
  </svg>
);

export const IconPanelLeft: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <rect x="2.75" y="3.5" width="14.5" height="13" rx="1.75" />
    <path d="M7.5 3.5v13" />
  </svg>
);

export const IconPanelRight: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <rect x="2.75" y="3.5" width="14.5" height="13" rx="1.75" />
    <path d="M12.5 3.5v13" />
  </svg>
);

export const IconAlert: React.FC<IconProps> = ({ className = "w-5 h-5" }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M10 3.25 2.5 16.25h15L10 3.25Z" />
    <path d="M10 8v3.75M10 14.25h.01" />
  </svg>
);

export const IconSpinner: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 20 20" fill="none" className={`${className} animate-studio-spin`} aria-hidden="true">
    <circle cx="10" cy="10" r="7.25" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" />
    <path
      d="M17.25 10A7.25 7.25 0 0 0 10 2.75"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);
