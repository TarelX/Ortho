export interface RectNorm {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface FaceBlurRegion {
  id: string;
  /** 归一化中心 X (0..1, 相对扶正后的图片宽度) */
  cx: number;
  /** 归一化中心 Y (0..1, 相对扶正后的图片高度) */
  cy: number;
  /** 归一化水平半径 (0..1, 相对扶正后的图片宽度) */
  rx: number;
  /** 归一化垂直半径 (0..1, 相对扶正后的图片高度) */
  ry: number;
  /** 高斯模糊强度系数（相对椭圆宽度，推荐 0.14~0.35） */
  sigma: number;
  /** 羽化边缘比例 (0.05~0.95) */
  feather: number;
}

export type ShotType = "fullbody" | "closeup";
export type ViewAngle = "front" | "right_45" | "left_45" | "right_90" | "left_90" | "back";
export type ExpectedView = ViewAngle | "side_any" | "side_45_any" | "side_90_any";

export interface BodyAnalysis {
  bgColor: [number, number, number];
  bgUniformity: number;
  subjectBbox: RectNorm | null;
  faceRegion: FaceBlurRegion | null;
  isBackViewLikely: boolean;
  /** AI 自动扶正顺时针旋转角度：0 | 90 | 180 | 270 */
  autoRotationDeg: number;
  shotType: ShotType;
  viewAngle: ViewAngle;
  /** 0=正, +45/+90=朝右, -45/-90=朝左, 180=背 */
  yawDeg: number;
  shoulderWidthNorm: number;
  poseConfidence: number;
}

export interface AnalyzedImage {
  path: string;
  name: string;
  /** 已经过 EXIF 与 AI 自动扶正后的宽 */
  width: number;
  /** 已经过 EXIF 与 AI 自动扶正后的高 */
  height: number;
  previewDataUrl: string;
  analysis: BodyAnalysis;
}

export type SlotRole = "closeup" | "fullbody";
export type FitMode = "cover" | "contain";
export type ExportFormat = "png" | "jpg" | "psd";

export interface TemplateSlot {
  id: string;
  label: string;
  shortHint: string;
  role: SlotRole;
  expectedView: ExpectedView;
  rect: RectNorm;
  defaultFit: FitMode;
  defaultBlurFace: boolean;
  isBackView?: boolean;
}

export interface SheetTemplate {
  id: string;
  name: string;
  description: string;
  badge: string;
  aspectRatio: [number, number];
  defaultWidth: number;
  defaultHeight: number;
  defaultBgHex: string;
  slots: TemplateSlot[];
}

export interface SlotState {
  slotId: string;
  assetPath: string | null;
  /** 用户在 AI 自动扶正基础上额外手动旋转的角度：0 | 90 | 180 | 270 */
  extraRotationDeg: number;
  fitMode: FitMode;
  zoom: number;
  offsetX: number;
  offsetY: number;
  flipX: boolean;
  blurEnabled: boolean;
  blurRegions: FaceBlurRegion[];
  unifyBg: boolean;
  edgeFeather: number;
}

export type AspectRatioPreset =
  | "template"
  | "1:1"
  | "4:3"
  | "3:2"
  | "16:9"
  | "3:4"
  | "custom";

export interface CanvasSettings {
  aspectRatioPreset: AspectRatioPreset;
  customAspectW: number;
  customAspectH: number;
  resolutionPreset: "2k" | "4k" | "6k" | "custom";
  longEdgePx: number;
  backgroundColorHex: string;
  gapPx: number;
  globalUnifyBg: boolean;
  globalEdgeFeather: number;
  exportFormat: ExportFormat;
  jpgQuality: number;
  showGuides: boolean;
}

export interface SlotRenderConfig {
  slotId: string;
  slotLabel: string;
  slotRect: RectNorm;
  imagePath: string;
  /** 顺时针总旋转角度 = (autoRotationDeg + extraRotationDeg) % 360 */
  rotationDeg: number;
  fitMode: FitMode;
  zoom: number;
  offsetX: number;
  offsetY: number;
  flipX: boolean;
  blurEnabled: boolean;
  blurRegions: FaceBlurRegion[];
  unifyBg: boolean;
  edgeFeather: number;
}

export interface ExportRequest {
  width: number;
  height: number;
  backgroundColor: [number, number, number];
  gapPx: number;
  format: ExportFormat;
  jpgQuality: number;
  outputPath: string;
  slots: SlotRenderConfig[];
}

export interface ExportResult {
  outputPath: string;
  width: number;
  height: number;
  fileSizeBytes: number;
  elapsedMs: number;
}

export interface CharacterWorkspace {
  id: string;
  name: string;
  sourceDir: string | null;
  templateId: string;
  aspectRatioPreset: AspectRatioPreset;
  customAspectW: number;
  customAspectH: number;
  assetsMap: Record<string, AnalyzedImage>;
  slots: Record<string, SlotState>;
  /** 按版式 ID 自动记忆各模板下的手动微调（位置、缩放、旋转、镜像、面部模糊），切换版式来回预览不丢失 */
  templateLayouts: Record<string, Record<string, SlotState>>;
  selectedSlotId: string | null;
  selectedBlurId: string | null;
}

export interface BatchExportSummary {
  outputDir: string;
  items: Array<{
    characterName: string;
    result: ExportResult;
  }>;
  totalElapsedMs: number;
  pointsCharged?: number;
  balanceAfter?: number;
}

// ==================== MovFlow 平台账号与计费类型 ====================

export interface PlatformConfig {
  hasToken: boolean;
}

export interface CaptchaImageRes {
  imageCodeId: string;
  image: string;
}

export interface PlatformUserProfile {
  userId: string;
  phone: string | null;
  email: string | null;
  nickName: string;
  avatar: string | null;
  isMember: number;
  levelName: string | null;
  pointsBalance: number;
}

export interface OrthoClientConfig {
  watermarkEnabled: boolean;
  watermarkText: string;
}

export interface TemplatePriceItem {
  id: string;
  templateId: string;
  templateName: string;
  description: string | null;
  points: number;
  sortOrder: number;
  isDefault?: number;
  status: number;
}

export interface RechargeTier {
  id: string;
  amount: number;
  points: number;
  bonusPoints: number;
  tag: string | null;
  sortOrder: number | null;
  status: number | null;
}

export interface RechargeListRes {
  configList: RechargeTier[];
  customPrice: number | null;
  customPoints: number | null;
}

export interface RechargeOrderRes {
  orderNo: string;
  payAmount: number;
  counterUrl: string;
  tradeNo: string | null;
  expireTime: number | null;
}

export interface OrderStatusRes {
  orderNo: string;
  payStatus: number;
  payAmount: number | null;
  points: number | null;
  bonusPoints: number | null;
}

export interface BilledExportResult {
  result: ExportResult;
  pointsCharged: number;
  balanceAfter: number;
  requestId: string;
}

export interface BatchExportItemInput {
  characterName: string;
  templateId: string;
  request: ExportRequest;
}

export interface BilledBatchExportResult {
  items: Array<{
    characterName: string;
    result: ExportResult;
  }>;
  totalElapsedMs: number;
  pointsCharged: number;
  balanceAfter: number;
  requestId: string;
}

// ==================== 在线更新类型 ====================

export interface UpdateCheckResult {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string | null;
  notes: string | null;
  pubDate: string | null;
  forceUpdate: boolean;
  downloadUrl: string | null;
}

export interface UpdateProgressEvent {
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  phase: "downloading" | "installing";
}
