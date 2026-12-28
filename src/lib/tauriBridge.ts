import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { AnalyzedImage, ExportFormat, ExportRequest, ExportResult } from "../types";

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

export async function exportSheetRust(request: ExportRequest): Promise<ExportResult> {
  return invoke<ExportResult>("export_sheet", { request });
}

export async function revealInFolderRust(path: string): Promise<void> {
  return invoke("reveal_in_folder", { path });
}
