import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  AnalyzedImage,
  BatchExportItemInput,
  BilledBatchExportResult,
  BilledExportResult,
  CaptchaImageRes,
  ExportFormat,
  ExportRequest,
  OrderStatusRes,
  OrthoClientConfig,
  PlatformConfig,
  PlatformUserProfile,
  RechargeListRes,
  RechargeOrderRes,
  TemplatePriceItem,
  UpdateCheckResult,
} from "../types";

export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "bmp", "tif", "tiff"];

export function isImagePath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return IMAGE_EXTENSIONS.some((ext) => lower.endsWith("." + ext));
}

export async function pickImageFiles(multiple = true): Promise<string[]> {
  const selected = await open({
    multiple,
    title: multiple ? "选择多张角色角度照片" : "选择角色照片",
    filters: [
      {
        name: "图片文件",
        extensions: IMAGE_EXTENSIONS,
      },
    ],
  });
  if (!selected) return [];
  if (Array.isArray(selected)) return selected;
  return [selected];
}

export async function pickCharacterFolders(): Promise<string[]> {
  const selected = await open({
    directory: true,
    multiple: true,
    title: "选择一个或多个角色文件夹（每个文件夹自动建为独立角色）",
  });
  if (!selected) return [];
  if (Array.isArray(selected)) return selected;
  return [selected];
}

export async function pickExportDirectory(): Promise<string | null> {
  const selected = await open({
    directory: true,
    multiple: false,
    title: "选择批量导出保存目录",
  });
  if (!selected || Array.isArray(selected)) return null;
  return selected;
}

export async function pickExportPath(
  defaultFileName: string,
  format: ExportFormat
): Promise<string | null> {
  const filterMap: Record<ExportFormat, { name: string; extensions: string[] }> = {
    png: { name: "无损 PNG 图像", extensions: ["png"] },
    jpg: { name: "超清 JPEG 图像", extensions: ["jpg", "jpeg"] },
    psd: { name: "Photoshop 分层文档", extensions: ["psd"] },
  };
  const selected = await save({
    title: "导出无损三视图",
    defaultPath: `${defaultFileName}.${format}`,
    filters: [filterMap[format]],
  });
  return selected;
}

export async function expandImagePathsRust(paths: string[]): Promise<string[]> {
  return invoke<string[]>("expand_image_paths", { paths });
}

export async function analyzeImagesRust(paths: string[]): Promise<AnalyzedImage[]> {
  return invoke<AnalyzedImage[]>("analyze_images", { paths });
}

export async function exportSheetBilledRust(
  templateId: string,
  request: ExportRequest
): Promise<BilledExportResult> {
  return invoke<BilledExportResult>("export_sheet_billed", { templateId, request });
}

export async function exportBatchBilledRust(
  items: BatchExportItemInput[]
): Promise<BilledBatchExportResult> {
  return invoke<BilledBatchExportResult>("export_batch_billed", { items });
}

export async function revealInFolderRust(path: string): Promise<void> {
  return invoke("reveal_in_folder", { path });
}

// ==================== MovFlow 平台认证与积分接口 ====================

export async function platformGetConfigRust(): Promise<PlatformConfig> {
  return invoke<PlatformConfig>("platform_get_config");
}

export async function platformGetCaptchaRust(): Promise<CaptchaImageRes> {
  return invoke<CaptchaImageRes>("platform_get_captcha");
}

export async function platformSendLoginSmsRust(
  phone: string,
  validatorCodeId: string,
  validatorCode: string
): Promise<void> {
  return invoke("platform_send_login_sms", { phone, validatorCodeId, validatorCode });
}

export async function platformLoginSmsRust(
  phone: string,
  smsCode: string
): Promise<PlatformUserProfile> {
  return invoke<PlatformUserProfile>("platform_login_sms", { phone, smsCode });
}

export async function platformLoginPasswordRust(
  account: string,
  password: string
): Promise<PlatformUserProfile> {
  return invoke<PlatformUserProfile>("platform_login_password", { account, password });
}

export async function platformLogoutRust(): Promise<void> {
  return invoke("platform_logout");
}

export async function platformGetProfileRust(): Promise<PlatformUserProfile | null> {
  return invoke<PlatformUserProfile | null>("platform_get_profile");
}

export async function platformGetBalanceRust(): Promise<number | null> {
  return invoke<number | null>("platform_get_balance");
}

export async function platformGetPricingRust(): Promise<TemplatePriceItem[]> {
  return invoke<TemplatePriceItem[]>("platform_get_pricing");
}

export async function platformGetClientConfigRust(): Promise<OrthoClientConfig> {
  return invoke<OrthoClientConfig>("platform_get_client_config");
}

export async function platformGetRechargeListRust(): Promise<RechargeListRes> {
  return invoke<RechargeListRes>("platform_get_recharge_list");
}

export async function platformCreateRechargeOrderRust(params: {
  configId?: string;
  points?: number;
}): Promise<RechargeOrderRes> {
  return invoke<RechargeOrderRes>("platform_create_recharge_order", {
    configId: params.configId ?? null,
    points: params.points ?? null,
  });
}

export async function platformQueryOrderStatusRust(orderNo: string): Promise<OrderStatusRes> {
  return invoke<OrderStatusRes>("platform_query_order_status", { orderNo });
}

export async function platformOpenCashierWindowRust(url: string): Promise<void> {
  return invoke("platform_open_cashier_window", { url });
}

export async function platformCloseCashierWindowRust(): Promise<void> {
  return invoke("platform_close_cashier_window");
}

// ==================== 在线更新接口 ====================

export async function orthoGetAppVersionRust(): Promise<string> {
  return invoke<string>("ortho_get_app_version");
}

export async function orthoCheckUpdateRust(): Promise<UpdateCheckResult> {
  return invoke<UpdateCheckResult>("ortho_check_update");
}

export async function orthoInstallUpdateRust(): Promise<void> {
  return invoke("ortho_install_update");
}
