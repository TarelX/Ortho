import { AspectRatioPreset, CanvasSettings, SheetTemplate } from "../types";

export const SHEET_TEMPLATES: SheetTemplate[] = [
  {
    id: "sheet-9-square",
    name: "九格角色设定",
    description: "双侧全身 · 四视角特写",
    badge: "默认 1:1",
    aspectRatio: [1, 1],
    defaultWidth: 3600,
    defaultHeight: 3600,
    defaultBgHex: "#F7F7F7",
    slots: [
      {
        id: "main_closeup",
        label: "正面大特写",
        shortHint: "正面胸像",
        role: "closeup",
        expectedView: "front",
        rect: { left: 0.0, top: 0.0, width: 0.43, height: 0.64 },
        defaultFit: "cover",
        defaultBlurFace: false,
      },
      {
        id: "body_front",
        label: "全身·正面",
        shortHint: "全身正面",
        role: "fullbody",
        expectedView: "front",
        rect: { left: 0.43, top: 0.0, width: 0.1425, height: 0.64 },
        defaultFit: "contain",
        defaultBlurFace: true,
      },
      {
        id: "body_right",
        label: "全身·右90°",
        shortHint: "全身右侧",
        role: "fullbody",
        expectedView: "right_90",
        rect: { left: 0.5725, top: 0.0, width: 0.1425, height: 0.64 },
        defaultFit: "contain",
        defaultBlurFace: true,
      },
      {
        id: "body_left",
        label: "全身·左90°",
        shortHint: "全身左侧",
        role: "fullbody",
        expectedView: "left_90",
        rect: { left: 0.715, top: 0.0, width: 0.1425, height: 0.64 },
        defaultFit: "contain",
        defaultBlurFace: true,
      },
      {
        id: "body_back",
        label: "全身·背面",
        shortHint: "全身背面",
        role: "fullbody",
        expectedView: "back",
        rect: { left: 0.8575, top: 0.0, width: 0.1425, height: 0.64 },
        defaultFit: "contain",
        defaultBlurFace: false,
        isBackView: true,
      },
      {
        id: "cu_r45",
        label: "特写·右45°",
        shortHint: "右45°微侧",
        role: "closeup",
        expectedView: "right_45",
        rect: { left: 0.0, top: 0.64, width: 0.25, height: 0.36 },
        defaultFit: "cover",
        defaultBlurFace: false,
      },
      {
        id: "cu_l45",
        label: "特写·左45°",
        shortHint: "左45°微侧",
        role: "closeup",
        expectedView: "left_45",
        rect: { left: 0.25, top: 0.64, width: 0.25, height: 0.36 },
        defaultFit: "cover",
        defaultBlurFace: false,
      },
      {
        id: "cu_l90",
        label: "特写·左90°",
        shortHint: "左90°正侧",
        role: "closeup",
        expectedView: "left_90",
        rect: { left: 0.5, top: 0.64, width: 0.25, height: 0.36 },
        defaultFit: "cover",
        defaultBlurFace: false,
      },
      {
        id: "cu_r90",
        label: "特写·右90°",
        shortHint: "右90°正侧",
        role: "closeup",
        expectedView: "right_90",
        rect: { left: 0.75, top: 0.64, width: 0.25, height: 0.36 },
        defaultFit: "cover",
        defaultBlurFace: false,
      },
    ],
  },
  {
    id: "sheet-10-landscape",
    name: "十格全视角",
    description: "含 45° 全身 · 含后脑特写",
    badge: "默认 4:3",
    aspectRatio: [4, 3],
    defaultWidth: 4000,
    defaultHeight: 3000,
    defaultBgHex: "#F7F7F7",
    slots: [
      {
        id: "main_closeup",
        label: "正面大特写",
        shortHint: "正面胸像",
        role: "closeup",
        expectedView: "front",
        rect: { left: 0.0, top: 0.0, width: 0.38, height: 0.65 },
        defaultFit: "cover",
        defaultBlurFace: false,
      },
      {
        id: "body_front",
        label: "全身·正面",
        shortHint: "全身正面",
        role: "fullbody",
        expectedView: "front",
        rect: { left: 0.38, top: 0.0, width: 0.155, height: 0.65 },
        defaultFit: "contain",
        defaultBlurFace: true,
      },
      {
        id: "body_side45",
        label: "全身·45°侧",
        shortHint: "全身45°侧",
        role: "fullbody",
        expectedView: "side_45_any",
        rect: { left: 0.535, top: 0.0, width: 0.155, height: 0.65 },
        defaultFit: "contain",
        defaultBlurFace: true,
      },
      {
        id: "body_side90",
        label: "全身·90°正侧",
        shortHint: "全身90°侧",
        role: "fullbody",
        expectedView: "side_90_any",
        rect: { left: 0.69, top: 0.0, width: 0.155, height: 0.65 },
        defaultFit: "contain",
        defaultBlurFace: true,
      },
      {
        id: "body_back",
        label: "全身·背面",
        shortHint: "全身背面",
        role: "fullbody",
        expectedView: "back",
        rect: { left: 0.845, top: 0.0, width: 0.155, height: 0.65 },
        defaultFit: "contain",
        defaultBlurFace: false,
        isBackView: true,
      },
      {
        id: "cu_r45",
        label: "特写·右45°",
        shortHint: "右45°",
        role: "closeup",
        expectedView: "right_45",
        rect: { left: 0.0, top: 0.65, width: 0.2, height: 0.35 },
        defaultFit: "cover",
        defaultBlurFace: false,
      },
      {
        id: "cu_l45",
        label: "特写·左45°",
        shortHint: "左45°",
        role: "closeup",
        expectedView: "left_45",
        rect: { left: 0.2, top: 0.65, width: 0.2, height: 0.35 },
        defaultFit: "cover",
        defaultBlurFace: false,
      },
      {
        id: "cu_r90",
        label: "特写·右90°",
        shortHint: "右90°",
        role: "closeup",
        expectedView: "right_90",
        rect: { left: 0.4, top: 0.65, width: 0.2, height: 0.35 },
        defaultFit: "cover",
        defaultBlurFace: false,
      },
      {
        id: "cu_l90",
        label: "特写·左90°",
        shortHint: "左90°",
        role: "closeup",
        expectedView: "left_90",
        rect: { left: 0.6, top: 0.65, width: 0.2, height: 0.35 },
        defaultFit: "cover",
        defaultBlurFace: false,
      },
      {
        id: "cu_back",
        label: "特写·背面后脑",
        shortHint: "后脑特写",
        role: "closeup",
        expectedView: "back",
        rect: { left: 0.8, top: 0.65, width: 0.2, height: 0.35 },
        defaultFit: "cover",
        defaultBlurFace: false,
        isBackView: true,
      },
    ],
  },
  {
    id: "tri-view-pro",
    name: "三视图＋特写",
    description: "正、侧、背全身＋正面大特写",
    badge: "默认 16:9",
    aspectRatio: [16, 9],
    defaultWidth: 4096,
    defaultHeight: 2304,
    defaultBgHex: "#F7F7F7",
    slots: [
      {
        id: "main_closeup",
        label: "正面大特写",
        shortHint: "高清胸像",
        role: "closeup",
        expectedView: "front",
        rect: { left: 0.0, top: 0.0, width: 0.37, height: 1.0 },
        defaultFit: "cover",
        defaultBlurFace: false,
      },
      {
        id: "body_front",
        label: "全身·正面",
        shortHint: "全身正面",
        role: "fullbody",
        expectedView: "front",
        rect: { left: 0.37, top: 0.0, width: 0.21, height: 1.0 },
        defaultFit: "contain",
        defaultBlurFace: true,
      },
      {
        id: "body_side",
        label: "全身·侧面90°",
        shortHint: "全身侧面",
        role: "fullbody",
        expectedView: "side_90_any",
        rect: { left: 0.58, top: 0.0, width: 0.21, height: 1.0 },
        defaultFit: "contain",
        defaultBlurFace: true,
      },
      {
        id: "body_back",
        label: "全身·背面",
        shortHint: "全身背面",
        role: "fullbody",
        expectedView: "back",
        rect: { left: 0.79, top: 0.0, width: 0.21, height: 1.0 },
        defaultFit: "contain",
        defaultBlurFace: false,
        isBackView: true,
      },
    ],
  },
  {
    id: "tri-view-classic",
    name: "全身三视图",
    description: "正、侧、背等高排列",
    badge: "默认 3:2",
    aspectRatio: [3, 2],
    defaultWidth: 3600,
    defaultHeight: 2400,
    defaultBgHex: "#FFFFFF",
    slots: [
      {
        id: "body_front",
        label: "全身·正面",
        shortHint: "全身正面",
        role: "fullbody",
        expectedView: "front",
        rect: { left: 0.0, top: 0.0, width: 0.3333, height: 1.0 },
        defaultFit: "contain",
        defaultBlurFace: true,
      },
      {
        id: "body_side",
        label: "全身·侧面",
        shortHint: "全身侧面",
        role: "fullbody",
        expectedView: "side_90_any",
        rect: { left: 0.3333, top: 0.0, width: 0.3334, height: 1.0 },
        defaultFit: "contain",
        defaultBlurFace: true,
      },
      {
        id: "body_back",
        label: "全身·背面",
        shortHint: "全身背面",
        role: "fullbody",
        expectedView: "back",
        rect: { left: 0.6667, top: 0.0, width: 0.3333, height: 1.0 },
        defaultFit: "contain",
        defaultBlurFace: false,
        isBackView: true,
      },
    ],
  },
  {
    id: "sheet-6-compact",
    name: "六格精简设定",
    description: "三视图＋正面、45°、90° 特写",
    badge: "默认 4:3",
    aspectRatio: [4, 3],
    defaultWidth: 3600,
    defaultHeight: 2700,
    defaultBgHex: "#F7F7F7",
    slots: [
      {
        id: "main_closeup",
        label: "正面大特写",
        shortHint: "正面胸像",
        role: "closeup",
        expectedView: "front",
        rect: { left: 0.0, top: 0.0, width: 0.42, height: 0.62 },
        defaultFit: "cover",
        defaultBlurFace: false,
      },
      {
        id: "body_front",
        label: "全身·正面",
        shortHint: "全身正面",
        role: "fullbody",
        expectedView: "front",
        rect: { left: 0.42, top: 0.0, width: 0.1933, height: 0.62 },
        defaultFit: "contain",
        defaultBlurFace: true,
      },
      {
        id: "body_side",
        label: "全身·侧面",
        shortHint: "全身侧面",
        role: "fullbody",
        expectedView: "side_90_any",
        rect: { left: 0.6133, top: 0.0, width: 0.1934, height: 0.62 },
        defaultFit: "contain",
        defaultBlurFace: true,
      },
      {
        id: "body_back",
        label: "全身·背面",
        shortHint: "全身背面",
        role: "fullbody",
        expectedView: "back",
        rect: { left: 0.8067, top: 0.0, width: 0.1933, height: 0.62 },
        defaultFit: "contain",
        defaultBlurFace: false,
        isBackView: true,
      },
      {
        id: "cu_45",
        label: "特写·45°侧脸",
        shortHint: "45°侧脸",
        role: "closeup",
        expectedView: "side_45_any",
        rect: { left: 0.0, top: 0.62, width: 0.5, height: 0.38 },
        defaultFit: "cover",
        defaultBlurFace: false,
      },
      {
        id: "cu_90",
        label: "特写·90°正侧脸",
        shortHint: "90°正侧脸",
        role: "closeup",
        expectedView: "side_90_any",
        rect: { left: 0.5, top: 0.62, width: 0.5, height: 0.38 },
        defaultFit: "cover",
        defaultBlurFace: false,
      },
    ],
  },
];

export const ASPECT_RATIO_PRESETS: Array<{
  id: AspectRatioPreset;
  label: string;
  ratio?: [number, number];
}> = [
  { id: "template", label: "跟随版式" },
  { id: "1:1", label: "1:1", ratio: [1, 1] },
  { id: "4:3", label: "4:3", ratio: [4, 3] },
  { id: "3:2", label: "3:2", ratio: [3, 2] },
  { id: "16:9", label: "16:9", ratio: [16, 9] },
  { id: "3:4", label: "3:4", ratio: [3, 4] },
  { id: "custom", label: "自定义" },
];

export function resolveAspectRatio(
  template: SheetTemplate,
  settings: Pick<CanvasSettings, "aspectRatioPreset" | "customAspectW" | "customAspectH">
): [number, number] {
  if (settings.aspectRatioPreset === "template") {
    return template.aspectRatio;
  }
  if (settings.aspectRatioPreset === "custom") {
    const w = Math.max(1, Math.min(32, Number(settings.customAspectW) || 4));
    const h = Math.max(1, Math.min(32, Number(settings.customAspectH) || 3));
    return [w, h];
  }
  const found = ASPECT_RATIO_PRESETS.find((p) => p.id === settings.aspectRatioPreset);
  return found?.ratio ?? template.aspectRatio;
}

export function computeOutputDimensions(
  template: SheetTemplate,
  longEdgePx: number,
  aspectOverride?: [number, number]
): { width: number; height: number } {
  const [aw, ah] = aspectOverride ?? template.aspectRatio;
  if (aw >= ah) {
    const width = Math.round(longEdgePx);
    const height = Math.round((longEdgePx * ah) / aw);
    return { width, height };
  } else {
    const height = Math.round(longEdgePx);
    const width = Math.round((longEdgePx * aw) / ah);
    return { width, height };
  }
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || 247,
      parseInt(clean.slice(2, 4), 16) || 247,
      parseInt(clean.slice(4, 6), 16) || 247,
    ];
  }
  return [247, 247, 247];
}
