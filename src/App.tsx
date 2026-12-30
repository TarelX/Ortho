import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  BookOpen,
  ChevronRight,
  Coins,
  Crown,
  Download,
  ExternalLink,
  LogOut,
  RefreshCw,
  User,
} from "lucide-react";
import {
  AnalyzedImage,
  BatchExportItemInput,
  BatchExportSummary,
  CanvasSettings,
  CharacterWorkspace,
  ExportResult,
  FaceBlurRegion,
  OrthoClientConfig,
  PlatformUserProfile,
  SheetTemplate,
  SlotState,
  TemplatePriceItem,
  UpdateCheckResult,
} from "./types";
import {
  SHEET_TEMPLATES,
  computeOutputDimensions,
  hexToRgb,
  resolveAspectRatio,
} from "./templates/presets";
import {
  computeSharedFullBodyHeightRatio,
  computeSlotPixelRect,
  computeSmartCloseupTransform,
  computeSmartFullBodyTransform,
} from "./lib/align";
import { smartMatchAssetsToTemplate } from "./lib/smartAssign";
import {
  analyzeImagesRust,
  expandImagePathsRust,
  exportBatchBilledRust,
  exportSheetBilledRust,
  orthoCheckUpdateRust,
  orthoGetAppVersionRust,
  pickCharacterFolders,
  pickExportDirectory,
  pickExportPath,
  pickImageFiles,
  platformGetBalanceRust,
  platformGetClientConfigRust,
  platformGetPricingRust,
  platformGetProfileRust,
  platformLogoutRust,
  revealInFolderRust,
} from "./lib/tauriBridge";
import { AuthModal } from "./components/AuthModal";
import { RechargeModal } from "./components/RechargeModal";
import { UpdateModal } from "./components/UpdateModal";
import { HelpManualModal } from "./components/HelpManualModal";
import { CharacterBar } from "./components/CharacterBar";
import { LeftSidebar } from "./components/LeftSidebar";
import { CanvasEditor, CanvasEditorHandle } from "./components/CanvasEditor";
import { RightInspector } from "./components/RightInspector";
import { BusyStatus, LoadingOverlay } from "./components/LoadingOverlay";
import {
  BrandMark,
  IconAlert,
  IconAutoSort,
  IconCheckCircle,
  IconChevronDown,
  IconClose,
  IconFaceBlur,
  IconFolderImport,
  IconGuides,
  IconHeightAlign,
  IconMultiFolder,
  IconPlus,
  IconRedo,
  IconSpinner,
  IconTrash,
  IconUndo,
} from "./components/Icons";

interface HistorySnapshot {
  characters: CharacterWorkspace[];
  activeCharId: string;
  backgroundColorHex: string;
}

interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
}

const IS_MAC =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
const MOD_KEY_LABEL = IS_MAC ? "⌘" : "Ctrl";

const MAX_HISTORY = 40;

function cloneSlotsMap(slots: Record<string, SlotState>): Record<string, SlotState> {
  return Object.fromEntries(
    Object.entries(slots).map(([k, v]) => [
      k,
      {
        ...v,
        blurRegions: v.blurRegions.map((b) => ({ ...b })),
      },
    ])
  );
}

function cloneCharacters(list: CharacterWorkspace[]): CharacterWorkspace[] {
  return list.map((ch) => ({
    ...ch,
    slots: cloneSlotsMap(ch.slots),
    templateLayouts: Object.fromEntries(
      Object.entries(ch.templateLayouts || {}).map(([tid, smap]) => [tid, cloneSlotsMap(smap)])
    ),
    assetsMap: { ...ch.assetsMap },
  }));
}

function getBaseFileName(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

function getParentDir(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  return idx >= 0 ? normalized.slice(0, idx) : "";
}

function getFolderDisplayName(dirPath: string): string {
  const cleaned = dirPath.replace(/\\/g, "/").replace(/\/+$/, "");
  const idx = cleaned.lastIndexOf("/");
  const base = idx >= 0 ? cleaned.slice(idx + 1) : cleaned;
  return base.replace(/^_+/, "").trim() || "未命名角色";
}

function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, "_").trim() || "character";
}

function createDefaultSlotsForTemplate(template: SheetTemplate): Record<string, SlotState> {
  const map: Record<string, SlotState> = {};
  for (const s of template.slots) {
    map[s.id] = {
      slotId: s.id,
      assetPath: null,
      extraRotationDeg: 0,
      fitMode: s.defaultFit,
      zoom: 1,
      offsetX: 0,
      offsetY: 0,
      flipX: false,
      blurEnabled: s.defaultBlurFace,
      blurRegions: [],
      unifyBg: true,
      edgeFeather: 0.004,
    };
  }
  return map;
}

function createEmptyCharacter(index: number, templateId = SHEET_TEMPLATES[0].id): CharacterWorkspace {
  const tpl = SHEET_TEMPLATES.find((t) => t.id === templateId) || SHEET_TEMPLATES[0];
  return {
    id: `char-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: `角色 ${index}`,
    sourceDir: null,
    templateId: tpl.id,
    aspectRatioPreset: "template",
    customAspectW: 4,
    customAspectH: 3,
    assetsMap: {},
    slots: createDefaultSlotsForTemplate(tpl),
    templateLayouts: {},
    selectedSlotId: tpl.slots[0]?.id ?? null,
    selectedBlurId: null,
  };
}

function computeTemplateSharedBodyRatio(
  curTemplate: SheetTemplate,
  aspect: [number, number],
  slotAssetLookup: (slotId: string) => AnalyzedImage | null
): number {
  const previewDim = computeOutputDimensions(curTemplate, 1200, aspect);
  const bodyItems: Array<{ slotW: number; slotH: number; asset: AnalyzedImage }> = [];
  for (const s of curTemplate.slots) {
    if (s.role !== "fullbody") continue;
    const a = slotAssetLookup(s.id);
    if (!a) continue;
    const r = computeSlotPixelRect(s.rect, previewDim.width, previewDim.height, 0);
    bodyItems.push({ slotW: r.w, slotH: r.h, asset: a });
  }
  return computeSharedFullBodyHeightRatio(bodyItems);
}

function buildSmartSlotState(
  slotId: string,
  asset: AnalyzedImage,
  curTemplate: SheetTemplate,
  activeAspect: [number, number],
  prevSlot?: SlotState,
  sharedFullBodyHeightRatio?: number
): SlotState {
  const tSlot = curTemplate.slots.find((s) => s.id === slotId)!;
  const previewDim = computeOutputDimensions(curTemplate, 1200, activeAspect);
  const r = computeSlotPixelRect(tSlot.rect, previewDim.width, previewDim.height, 0);

  const smartTransform =
    tSlot.role === "fullbody"
      ? computeSmartFullBodyTransform(r.w, r.h, asset, false, sharedFullBodyHeightRatio)
      : computeSmartCloseupTransform(r.w, r.h, asset, false);

  const shouldBlur =
    tSlot.defaultBlurFace && !tSlot.isBackView && !asset.analysis.isBackViewLikely;
  const autoBlurRegions: FaceBlurRegion[] =
    shouldBlur && asset.analysis.faceRegion
      ? [
        {
          ...asset.analysis.faceRegion,
          id: `face-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        },
      ]
      : [];

  return {
    ...(prevSlot || {
      slotId,
      unifyBg: true,
      edgeFeather: 0.004,
    }),
    slotId,
    assetPath: asset.path,
    extraRotationDeg: 0,
    fitMode: smartTransform.fitMode,
    zoom: smartTransform.zoom,
    offsetX: smartTransform.offsetX,
    offsetY: smartTransform.offsetY,
    flipX: false,
    blurEnabled: shouldBlur && autoBlurRegions.length > 0,
    blurRegions: autoBlurRegions,
  };
}

function buildMatchedSlotsForCharacter(
  assetsMap: Record<string, AnalyzedImage>,
  curTemplate: SheetTemplate,
  activeAspect: [number, number]
): { slots: Record<string, SlotState>; matchedCount: number } {
  const candidates = Object.values(assetsMap);
  const mapping = smartMatchAssetsToTemplate(candidates, curTemplate);
  const sharedRatio = computeTemplateSharedBodyRatio(curTemplate, activeAspect, (sid) =>
    mapping[sid] ? assetsMap[mapping[sid]] || null : null
  );
  const fresh = createDefaultSlotsForTemplate(curTemplate);
  let matchedCount = 0;
  for (const [slotId, path] of Object.entries(mapping)) {
    const asset = assetsMap[path];
    if (asset) {
      fresh[slotId] = buildSmartSlotState(
        slotId,
        asset,
        curTemplate,
        activeAspect,
        fresh[slotId],
        sharedRatio
      );
      matchedCount++;
    }
  }
  return { slots: fresh, matchedCount };
}

function realignSlotsMap(
  prevSlots: Record<string, SlotState>,
  assetsMap: Record<string, AnalyzedImage>,
  curTemplate: SheetTemplate,
  aspect: [number, number]
): { slots: Record<string, SlotState>; count: number } {
  const previewDim = computeOutputDimensions(curTemplate, 1200, aspect);
  const sharedRatio = computeTemplateSharedBodyRatio(curTemplate, aspect, (sid) =>
    prevSlots[sid]?.assetPath ? assetsMap[prevSlots[sid].assetPath!] || null : null
  );
  const next = { ...prevSlots };
  let count = 0;
  for (const tSlot of curTemplate.slots) {
    const st = next[tSlot.id];
    if (!st?.assetPath || !assetsMap[st.assetPath]) continue;
    const asset = assetsMap[st.assetPath];
    const r = computeSlotPixelRect(tSlot.rect, previewDim.width, previewDim.height, 0);
    const tf =
      tSlot.role === "fullbody"
        ? computeSmartFullBodyTransform(r.w, r.h, asset, st.flipX, sharedRatio)
        : computeSmartCloseupTransform(r.w, r.h, asset, st.flipX);
    next[tSlot.id] = { ...st, ...tf };
    count++;
  }
  return { slots: next, count };
}

export default function App() {
  const [characters, setCharacters] = useState<CharacterWorkspace[]>(() => [
    createEmptyCharacter(1, SHEET_TEMPLATES[0].id),
  ]);
  const [activeCharId, setActiveCharId] = useState<string>("");
  const charactersRef = useRef(characters);
  charactersRef.current = characters;

  // 全局撤销 / 重做历史栈
  const [historyPast, setHistoryPast] = useState<HistorySnapshot[]>([]);
  const [historyFuture, setHistoryFuture] = useState<HistorySnapshot[]>([]);

  // 左右侧栏自由调宽状态
  const [leftWidth, setLeftWidth] = useState(272);
  const [rightWidth, setRightWidth] = useState(300);

  // 顶部导入下拉菜单与模态对话框（含焦点锁定与焦点恢复）
  const [importMenuOpen, setImportMenuOpen] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const importMenuRef = useRef<HTMLDivElement>(null);
  const modalBoxRef = useRef<HTMLDivElement>(null);
  const lastFocusedBeforeModalRef = useRef<HTMLElement | null>(null);

  const activeChar = useMemo(
    () => characters.find((c) => c.id === activeCharId) || characters[0],
    [characters, activeCharId]
  );

  useEffect(() => {
    if (activeChar && activeChar.id !== activeCharId) {
      setActiveCharId(activeChar.id);
    }
  }, [activeChar, activeCharId]);

  // 点击外部关闭导入下拉菜单
  useEffect(() => {
    if (!importMenuOpen) return;
    const onDocPointerDown = (e: PointerEvent) => {
      if (importMenuRef.current && !importMenuRef.current.contains(e.target as Node)) {
        setImportMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDocPointerDown);
    return () => document.removeEventListener("pointerdown", onDocPointerDown);
  }, [importMenuOpen]);

  const template = useMemo(
    () => SHEET_TEMPLATES.find((t) => t.id === activeChar.templateId) || SHEET_TEMPLATES[0],
    [activeChar.templateId]
  );

  const [globalSettings, setGlobalSettings] = useState<
    Omit<CanvasSettings, "aspectRatioPreset" | "customAspectW" | "customAspectH">
  >({
    resolutionPreset: "4k",
    longEdgePx: 4000,
    backgroundColorHex: SHEET_TEMPLATES[0].defaultBgHex,
    gapPx: 0,
    globalUnifyBg: true,
    globalEdgeFeather: 0.004,
    exportFormat: "png",
    jpgQuality: 98,
    showGuides: true,
  });

  const settings: CanvasSettings = useMemo(
    () => ({
      ...globalSettings,
      aspectRatioPreset: activeChar.aspectRatioPreset,
      customAspectW: activeChar.customAspectW,
      customAspectH: activeChar.customAspectH,
    }),
    [globalSettings, activeChar.aspectRatioPreset, activeChar.customAspectW, activeChar.customAspectH]
  );

  const activeAspect = useMemo(
    () => resolveAspectRatio(template, settings),
    [template, settings]
  );

  const [loadingAssets, setLoadingAssets] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [batchExportProgress, setBatchExportProgress] = useState<string | null>(null);
  const [busyStatus, setBusyStatus] = useState<BusyStatus | null>(null);
  const [toast, setToast] = useState<{ kind: "info" | "error"; text: string } | null>(null);
  const [exportDone, setExportDone] = useState<
    (ExportResult & { pointsCharged?: number; balanceAfter?: number }) | null
  >(null);
  const [batchExportDone, setBatchExportDone] = useState<BatchExportSummary | null>(null);
  const [isDraggingOsFiles, setIsDraggingOsFiles] = useState(false);

  // MovFlow 平台登录态、积分余额与模板定价
  const [authChecked, setAuthChecked] = useState(false);
  const [userProfile, setUserProfile] = useState<PlatformUserProfile | null>(null);
  const [pricingMap, setPricingMap] = useState<Record<string, TemplatePriceItem>>({});
  const [pricingLoaded, setPricingLoaded] = useState(false);
  const [clientConfig, setClientConfig] = useState<OrthoClientConfig>({
    watermarkEnabled: false,
    watermarkText: "构面 Ortho · 预览水印",
  });
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authReasonHint, setAuthReasonHint] = useState<string | null>(null);
  const [rechargeModalOpen, setRechargeModalOpen] = useState(false);
  const [rechargeRequiredPoints, setRechargeRequiredPoints] = useState<number | null>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  // 客户端版本号、在线更新与使用手册状态
  const [appVersion, setAppVersion] = useState("1.0.0");
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [helpModalOpen, setHelpModalOpen] = useState(false);

  const canvasRef = useRef<CanvasEditorHandle>(null);

  const showToast = useCallback((text: string, kind: "info" | "error" = "info") => {
    setToast({ text, kind });
  }, []);

  const userProfileRef = useRef<PlatformUserProfile | null>(null);
  userProfileRef.current = userProfile;
  const lastSyncAtRef = useRef<number>(0);
  const syncInFlightRef = useRef<boolean>(false);

  const refreshPricing = useCallback(async () => {
    try {
      const list = await platformGetPricingRust();
      const nextMap: Record<string, TemplatePriceItem> = {};
      for (const item of list) {
        nextMap[item.templateId] = item;
      }
      setPricingMap((prev) => {
        const prevKeys = Object.keys(prev);
        const nextKeys = Object.keys(nextMap);
        if (prevKeys.length === nextKeys.length) {
          let same = true;
          for (const k of nextKeys) {
            const a = prev[k];
            const b = nextMap[k];
            if (
              !a ||
              a.points !== b.points ||
              a.status !== b.status ||
              a.sortOrder !== b.sortOrder ||
              (a.isDefault ?? 0) !== (b.isDefault ?? 0) ||
              a.templateName !== b.templateName
            ) {
              same = false;
              break;
            }
          }
          if (same) return prev;
        }
        return nextMap;
      });
      setPricingLoaded(true);
    } catch {
      // 网络离线时静默保留现有展示，导出时由后端强校验
    }
  }, []);

  const refreshClientConfig = useCallback(async () => {
    try {
      const cfg = await platformGetClientConfigRust();
      setClientConfig((prev) =>
        prev.watermarkEnabled === cfg.watermarkEnabled &&
        prev.watermarkText === cfg.watermarkText
          ? prev
          : cfg
      );
    } catch {
      // 网络离线时静默保留现有配置
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    try {
      const profile = await platformGetProfileRust();
      setUserProfile(profile);
      return profile;
    } catch {
      return null;
    }
  }, []);

  const refreshBalanceSilent = useCallback(async () => {
    if (!userProfileRef.current) return;
    try {
      const nextBalance = await platformGetBalanceRust();
      if (nextBalance === null) return;
      setUserProfile((prev) =>
        prev && prev.pointsBalance !== nextBalance
          ? { ...prev, pointsBalance: nextBalance }
          : prev
      );
    } catch (err) {
      if (String(err).startsWith("AUTH_REQUIRED:")) {
        setUserProfile(null);
      }
      // 网络偶发抖动静默忽略，不打扰编辑
    }
  }, []);

  const syncLatestSilent = useCallback(
    async (minIntervalMs = 5000) => {
      const now = Date.now();
      if (syncInFlightRef.current || now - lastSyncAtRef.current < minIntervalMs) {
        return;
      }
      syncInFlightRef.current = true;
      lastSyncAtRef.current = now;
      try {
        await Promise.all([refreshPricing(), refreshClientConfig(), refreshBalanceSilent()]);
      } finally {
        syncInFlightRef.current = false;
      }
    },
    [refreshPricing, refreshClientConfig, refreshBalanceSilent]
  );

  useEffect(() => {
    lastSyncAtRef.current = Date.now();
    void Promise.all([refreshPricing(), refreshClientConfig(), refreshProfile()]).finally(() => {
      setAuthChecked(true);
    });
    void orthoGetAppVersionRust()
      .then((v) => setAppVersion(v))
      .catch(() => {});
  }, [refreshPricing, refreshClientConfig, refreshProfile]);

  const handleCheckUpdate = useCallback(
    async (silent = false) => {
      if (checkingUpdate) return;
      setCheckingUpdate(true);
      try {
        const res = await orthoCheckUpdateRust();
        setAppVersion(res.currentVersion);
        if (res.hasUpdate) {
          setUpdateInfo(res);
          setUpdateModalOpen(true);
        } else if (!silent) {
          showToast(`当前已是最新版本 v${res.currentVersion}`);
        }
      } catch (err) {
        if (!silent) {
          showToast(`检查更新失败：${String(err)}`, "error");
        }
      } finally {
        setCheckingUpdate(false);
      }
    },
    [checkingUpdate, showToast]
  );

  // 启动 2.5 秒后静默检查一次在线更新
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void handleCheckUpdate(true);
    }, 2500);
    return () => window.clearTimeout(timer);
    // 仅启动时执行一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 无感自动同步：1) 切回窗口瞬间刷新（5s 节流） 2) 仅前台可见时每 15s 静默轮询（后台自动暂停）
  useEffect(() => {
    const onWindowActive = () => {
      if (!document.hidden) {
        void syncLatestSilent(5000);
      }
    };
    window.addEventListener("focus", onWindowActive);
    document.addEventListener("visibilitychange", onWindowActive);

    let intervalId: number | null = null;
    const jitterMs = Math.floor(Math.random() * 2000);
    const startTimer = window.setTimeout(() => {
      intervalId = window.setInterval(() => {
        if (!document.hidden) {
          void syncLatestSilent(10000);
        }
      }, 15000);
    }, jitterMs);

    return () => {
      window.removeEventListener("focus", onWindowActive);
      document.removeEventListener("visibilitychange", onWindowActive);
      window.clearTimeout(startTimer);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [syncLatestSilent]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onDocPointerDown = (e: PointerEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDocPointerDown);
    return () => document.removeEventListener("pointerdown", onDocPointerDown);
  }, [accountMenuOpen]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void listen<{
      current: number;
      total: number;
      characterName: string;
      width: number;
      height: number;
    }>("ortho-batch-progress", (event) => {
      const p = event.payload;
      setBatchExportProgress(`批量导出 ${p.current}/${p.total}`);
      setBusyStatus({
        title: "正在批量导出角色成片",
        detail: `${p.characterName} (${p.width} × ${p.height})`,
        percent: Math.round(((p.current - 1) / Math.max(1, p.total)) * 100),
        counter: `${p.current} / ${p.total}`,
      });
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // 压入当前完整状态快照到撤销栈（包含角色、激活标签与背景色）
  const pushUndoSnapshot = useCallback(() => {
    const snap: HistorySnapshot = {
      characters: cloneCharacters(charactersRef.current),
      activeCharId: activeChar.id,
      backgroundColorHex: globalSettings.backgroundColorHex,
    };
    setHistoryPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), snap]);
    setHistoryFuture([]);
  }, [activeChar.id, globalSettings.backgroundColorHex]);

  const handleUndo = useCallback(() => {
    if (historyPast.length === 0) return;
    const prevSnap = historyPast[historyPast.length - 1];
    const currentSnap: HistorySnapshot = {
      characters: cloneCharacters(charactersRef.current),
      activeCharId: activeChar.id,
      backgroundColorHex: globalSettings.backgroundColorHex,
    };
    setHistoryPast((p) => p.slice(0, -1));
    setHistoryFuture((f) => [currentSnap, ...f.slice(0, MAX_HISTORY - 1)]);
    setCharacters(prevSnap.characters);
    setActiveCharId(prevSnap.activeCharId);
    setGlobalSettings((prev) => ({ ...prev, backgroundColorHex: prevSnap.backgroundColorHex }));
    showToast("已撤销上一步操作");
  }, [activeChar.id, globalSettings.backgroundColorHex, historyPast, showToast]);

  const handleRedo = useCallback(() => {
    if (historyFuture.length === 0) return;
    const nextSnap = historyFuture[0];
    const currentSnap: HistorySnapshot = {
      characters: cloneCharacters(charactersRef.current),
      activeCharId: activeChar.id,
      backgroundColorHex: globalSettings.backgroundColorHex,
    };
    setHistoryFuture((f) => f.slice(1));
    setHistoryPast((p) => [...p.slice(-(MAX_HISTORY - 1)), currentSnap]);
    setCharacters(nextSnap.characters);
    setActiveCharId(nextSnap.activeCharId);
    setGlobalSettings((prev) => ({ ...prev, backgroundColorHex: nextSnap.backgroundColorHex }));
    showToast("已重做操作");
  }, [activeChar.id, globalSettings.backgroundColorHex, historyFuture, showToast]);

  const updateActiveChar = useCallback(
    (updater: (ch: CharacterWorkspace) => CharacterWorkspace) => {
      setCharacters((prev) => prev.map((c) => (c.id === activeChar.id ? updater(c) : c)));
    },
    [activeChar.id]
  );

  const assetsList = useMemo(() => Object.values(activeChar.assetsMap), [activeChar.assetsMap]);
  const filledCount = useMemo(
    () => template.slots.filter((s) => Boolean(activeChar.slots[s.id]?.assetPath)).length,
    [template, activeChar.slots]
  );
  const isEmptyCanvas = filledCount === 0 && assetsList.length === 0;

  const readyCharacters = useMemo(
    () =>
      characters.filter((ch) => {
        const tpl = SHEET_TEMPLATES.find((t) => t.id === ch.templateId) || SHEET_TEMPLATES[0];
        return tpl.slots.some((s) => Boolean(ch.slots[s.id]?.assetPath));
      }),
    [characters]
  );

  // 左右侧栏拖动调宽
  const startResizePanel = (side: "left" | "right", e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const initW = side === "left" ? leftWidth : rightWidth;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      if (side === "left") {
        setLeftWidth(Math.min(360, Math.max(220, initW + dx)));
      } else {
        setRightWidth(Math.min(380, Math.max(260, initW - dx)));
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const assignAssetToSlot = useCallback(
    (slotId: string, asset: AnalyzedImage) => {
      pushUndoSnapshot();
      updateActiveChar((ch) => {
        const tpl = SHEET_TEMPLATES.find((t) => t.id === ch.templateId) || SHEET_TEMPLATES[0];
        if (!tpl.slots.some((s) => s.id === slotId)) return ch;
        const aspect = resolveAspectRatio(tpl, ch);
        const sharedRatio = computeTemplateSharedBodyRatio(tpl, aspect, (sid) =>
          sid === slotId
            ? asset
            : ch.slots[sid]?.assetPath
              ? ch.assetsMap[ch.slots[sid].assetPath!] || null
              : null
        );
        const nextSlot = buildSmartSlotState(
          slotId,
          asset,
          tpl,
          aspect,
          ch.slots[slotId],
          sharedRatio
        );
        const nextSlots: Record<string, SlotState> = { ...ch.slots, [slotId]: nextSlot };
        const previewDim = computeOutputDimensions(tpl, 1200, aspect);
        for (const s of tpl.slots) {
          if (s.id === slotId || s.role !== "fullbody") continue;
          const st = nextSlots[s.id];
          if (!st?.assetPath || !ch.assetsMap[st.assetPath]) continue;
          const r = computeSlotPixelRect(s.rect, previewDim.width, previewDim.height, 0);
          const tf = computeSmartFullBodyTransform(
            r.w,
            r.h,
            ch.assetsMap[st.assetPath],
            st.flipX,
            sharedRatio
          );
          nextSlots[s.id] = { ...st, ...tf };
        }
        return {
          ...ch,
          slots: nextSlots,
          selectedSlotId: slotId,
          selectedBlurId: nextSlot.blurRegions[0]?.id ?? null,
        };
      });
    },
    [pushUndoSnapshot, updateActiveChar]
  );

  const ingestPaths = useCallback(
    async (
      rawPaths: string[],
      options?: { targetSlotId?: string | null; mode?: "auto-group" | "new-char" | "append" }
    ) => {
      const targetSlotId = options?.targetSlotId ?? null;
      const mode = options?.mode ?? "auto-group";

      setLoadingAssets(true);
      setBusyStatus({
        title: "正在扫描照片",
        detail: "读取文件列表与角色目录结构...",
        percent: null,
      });
      try {
        const expanded = await expandImagePathsRust(rawPaths);
        if (expanded.length === 0) {
          showToast("未找到支持的图片文件（PNG / JPG / WebP / BMP / TIFF）", "error");
          return;
        }

        // 分小批调用 Rust 并行推理，既保持高吞吐又实时推进真实进度条与文件名
        const total = expanded.length;
        const batchSize = total <= 3 ? total : 2;
        const analyzed: AnalyzedImage[] = [];

        for (let i = 0; i < total; i += batchSize) {
          const chunk = expanded.slice(i, i + batchSize);
          const curFile = getBaseFileName(chunk[0]);
          setBusyStatus({
            title: "正在扶正与识别视角",
            detail: `处理中：${curFile}`,
            percent: Math.round((i / total) * 100),
            counter: `${i} / ${total}`,
          });
          const chunkRes = await analyzeImagesRust(chunk);
          analyzed.push(...chunkRes);
          setBusyStatus({
            title: "正在扶正与识别视角",
            detail: `已完成：${getBaseFileName(chunk[chunk.length - 1])}`,
            percent: Math.round((analyzed.length / total) * 100),
            counter: `${analyzed.length} / ${total}`,
          });
        }

        const autoRotatedCount = analyzed.filter((a) => a.analysis.autoRotationDeg !== 0).length;

        pushUndoSnapshot();

        if (analyzed.length === 1 && targetSlotId) {
          const item = analyzed[0];
          updateActiveChar((ch) => {
            const nextAssets = { ...ch.assetsMap, [item.path]: item };
            const tpl = SHEET_TEMPLATES.find((t) => t.id === ch.templateId) || SHEET_TEMPLATES[0];
            const aspect = resolveAspectRatio(tpl, ch);
            const sharedRatio = computeTemplateSharedBodyRatio(tpl, aspect, (sid) =>
              sid === targetSlotId
                ? item
                : ch.slots[sid]?.assetPath
                  ? nextAssets[ch.slots[sid].assetPath!] || null
                  : null
            );
            const nextSlot = buildSmartSlotState(
              targetSlotId,
              item,
              tpl,
              aspect,
              ch.slots[targetSlotId],
              sharedRatio
            );
            return {
              ...ch,
              assetsMap: nextAssets,
              slots: { ...ch.slots, [targetSlotId]: nextSlot },
              selectedSlotId: targetSlotId,
              selectedBlurId: nextSlot.blurRegions[0]?.id ?? null,
            };
          });
          showToast(`已置入「${item.name}」`);
          return;
        }

        if (mode === "append") {
          const curCh = charactersRef.current.find((c) => c.id === activeChar.id) || activeChar;
          const nextAssets = { ...curCh.assetsMap };
          for (const a of analyzed) nextAssets[a.path] = a;
          const tpl = SHEET_TEMPLATES.find((t) => t.id === curCh.templateId) || SHEET_TEMPLATES[0];
          const aspect = resolveAspectRatio(tpl, curCh);
          const { slots, matchedCount } = buildMatchedSlotsForCharacter(nextAssets, tpl, aspect);
          updateActiveChar((ch) => ({
            ...ch,
            sourceDir: ch.sourceDir ?? (getParentDir(analyzed[0].path) || null),
            assetsMap: nextAssets,
            slots,
            templateLayouts: {},
          }));
          showToast(
            `已追加 ${analyzed.length} 张照片，当前已填 ${matchedCount}/${tpl.slots.length} 格`
          );
          return;
        }

        const groupsMap = new Map<string, AnalyzedImage[]>();
        for (const item of analyzed) {
          const dir = getParentDir(item.path) || "__default__";
          const list = groupsMap.get(dir) || [];
          list.push(item);
          groupsMap.set(dir, list);
        }
        const groups = Array.from(groupsMap.entries());

        // 同步基于最新角色列表一次性生成 nextChars、激活 ID 与提示摘要（避免异步状态回调外读空值）
        const nextChars = cloneCharacters(charactersRef.current);
        let firstFocusId: string | null = null;
        const summaryNames: string[] = [];

        for (const [dir, items] of groups) {
          const folderName =
            dir === "__default__" ? `角色 ${nextChars.length + 1}` : getFolderDisplayName(dir);
          const normalizedDir = dir.toLowerCase();

          let targetIdx =
            mode === "auto-group"
              ? nextChars.findIndex(
                (c) => c.sourceDir && c.sourceDir.toLowerCase() === normalizedDir
              )
              : -1;

          if (targetIdx === -1) {
            targetIdx = nextChars.findIndex((c) => Object.keys(c.assetsMap).length === 0);
          }

          if (targetIdx !== -1) {
            const target = nextChars[targetIdx];
            const isSameDir =
              target.sourceDir && target.sourceDir.toLowerCase() === normalizedDir;
            const nextAssets: Record<string, AnalyzedImage> = isSameDir
              ? { ...target.assetsMap }
              : {};
            for (const a of items) nextAssets[a.path] = a;

            const tpl =
              SHEET_TEMPLATES.find((t) => t.id === target.templateId) || SHEET_TEMPLATES[0];
            const aspect = resolveAspectRatio(tpl, target);
            const { slots } = buildMatchedSlotsForCharacter(nextAssets, tpl, aspect);

            nextChars[targetIdx] = {
              ...target,
              name: Object.keys(target.assetsMap).length === 0 ? folderName : target.name,
              sourceDir: dir === "__default__" ? target.sourceDir : dir,
              assetsMap: nextAssets,
              slots,
              templateLayouts: {},
              selectedSlotId: tpl.slots[0]?.id ?? null,
              selectedBlurId: null,
            };
            if (!firstFocusId) firstFocusId = nextChars[targetIdx].id;
            summaryNames.push(`${nextChars[targetIdx].name}(${items.length}张)`);
          } else {
            const newChar = createEmptyCharacter(nextChars.length + 1, activeChar.templateId);
            newChar.name = folderName;
            newChar.sourceDir = dir === "__default__" ? null : dir;
            newChar.aspectRatioPreset = activeChar.aspectRatioPreset;
            newChar.customAspectW = activeChar.customAspectW;
            newChar.customAspectH = activeChar.customAspectH;
            const nextAssets: Record<string, AnalyzedImage> = {};
            for (const a of items) nextAssets[a.path] = a;
            const tpl =
              SHEET_TEMPLATES.find((t) => t.id === newChar.templateId) || SHEET_TEMPLATES[0];
            const aspect = resolveAspectRatio(tpl, newChar);
            const { slots } = buildMatchedSlotsForCharacter(nextAssets, tpl, aspect);
            newChar.assetsMap = nextAssets;
            newChar.slots = slots;

            nextChars.push(newChar);
            if (!firstFocusId) firstFocusId = newChar.id;
            summaryNames.push(`${newChar.name}(${items.length}张)`);
          }
        }

        setCharacters(nextChars);
        if (firstFocusId) {
          setActiveCharId(firstFocusId);
        }

        const rotMsg = autoRotatedCount > 0 ? `，自动扶正 ${autoRotatedCount} 张` : "";
        showToast(`已导入 ${groups.length} 个角色：${summaryNames.join("、")}${rotMsg}`);
      } catch (err) {
        showToast(`导入解析失败：${String(err)}`, "error");
      } finally {
        setLoadingAssets(false);
        setBusyStatus(null);
      }
    },
    [
      activeChar.aspectRatioPreset,
      activeChar.customAspectH,
      activeChar.customAspectW,
      activeChar.name,
      activeChar.templateId,
      pushUndoSnapshot,
      showToast,
      updateActiveChar,
    ]
  );

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let active = true;

    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (!active) return;
        const payload = event.payload;
        if (payload.type === "enter" || payload.type === "over") {
          setIsDraggingOsFiles(true);
        } else if (payload.type === "leave") {
          setIsDraggingOsFiles(false);
        } else if (payload.type === "drop") {
          setIsDraggingOsFiles(false);
          const pos = payload.position;
          const dpr = window.devicePixelRatio || 1;
          const hitSlot =
            payload.paths.length === 1
              ? canvasRef.current?.hitTestSlotAtClientPoint(pos.x / dpr, pos.y / dpr) ??
              canvasRef.current?.hitTestSlotAtClientPoint(pos.x, pos.y) ??
              null
              : null;
          void ingestPaths(payload.paths, { targetSlotId: hitSlot, mode: "auto-group" });
        }
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => { });

    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, [ingestPaths]);

  const handleCreateCharacter = () => {
    pushUndoSnapshot();
    const fresh = createEmptyCharacter(characters.length + 1, activeChar.templateId);
    setCharacters((prev) => [...prev, fresh]);
    setActiveCharId(fresh.id);
    showToast(`已新建「${fresh.name}」`);
  };

  const executeDeleteCharacter = useCallback(
    (id: string) => {
      pushUndoSnapshot();
      setCharacters((prev) => {
        if (prev.length <= 1) {
          const reset = createEmptyCharacter(1, prev[0].templateId);
          setActiveCharId(reset.id);
          return [reset];
        }
        const next = prev.filter((c) => c.id !== id);
        if (id === activeChar.id) {
          setActiveCharId(next[0].id);
        }
        return next;
      });
    },
    [activeChar.id, pushUndoSnapshot]
  );

  const handleDeleteCharacter = (id: string) => {
    const target = characters.find((c) => c.id === id);
    if (!target) return;
    const assetCount = Object.keys(target.assetsMap).length;
    if (assetCount === 0) {
      executeDeleteCharacter(id);
      return;
    }
    const tpl = SHEET_TEMPLATES.find((t) => t.id === target.templateId) || SHEET_TEMPLATES[0];
    const usedSlots = tpl.slots.filter((s) => Boolean(target.slots[s.id]?.assetPath)).length;
    setConfirmDialog({
      title: characters.length > 1 ? `移除角色「${target.name}」？` : `重置角色「${target.name}」？`,
      description: `将清除该角色的 ${assetCount} 张已导入素材与 ${usedSlots} 个画格排版。确认后仍可通过 ${MOD_KEY_LABEL} + Z 撤销恢复`,
      confirmLabel: characters.length > 1 ? "确认移除" : "确认重置",
      onConfirm: () => {
        setConfirmDialog(null);
        executeDeleteCharacter(id);
      },
    });
  };

  const handleRenameCharacter = (id: string, name: string) => {
    pushUndoSnapshot();
    setCharacters((prev) => prev.map((c) => (c.id === id ? { ...c, name } : c)));
  };

  const userPickedTemplateRef = useRef(false);

  const handleSelectTemplate = (nextId: string) => {
    const nextTpl = SHEET_TEMPLATES.find((t) => t.id === nextId);
    if (!nextTpl || nextTpl.id === activeChar.templateId) return;
    userPickedTemplateRef.current = true;

    // 保留用户手动选择的底色，并按版式 ID 自动保存/恢复该模板下的所有手动排版微调
    pushUndoSnapshot();

    const nextLayouts: Record<string, Record<string, SlotState>> = {
      ...(activeChar.templateLayouts || {}),
      [activeChar.templateId]: cloneSlotsMap(activeChar.slots),
    };
    const saved = nextLayouts[nextTpl.id];
    const hasAssets = Object.keys(activeChar.assetsMap).length > 0;

    let nextSlots: Record<string, SlotState>;
    let toastMsg: string;

    if (saved && hasAssets) {
      const restored = createDefaultSlotsForTemplate(nextTpl);
      let validRestoredCount = 0;
      for (const s of nextTpl.slots) {
        const prevSt = saved[s.id];
        if (prevSt && (!prevSt.assetPath || activeChar.assetsMap[prevSt.assetPath])) {
          restored[s.id] = {
            ...prevSt,
            blurRegions: prevSt.blurRegions.map((b) => ({ ...b })),
          };
          if (prevSt.assetPath) validRestoredCount++;
        }
      }
      if (validRestoredCount > 0) {
        nextSlots = restored;
        toastMsg = `已切回「${nextTpl.name}」，已恢复上次调整的构图`;
      } else {
        const nextAspect = resolveAspectRatio(nextTpl, activeChar);
        const res = buildMatchedSlotsForCharacter(activeChar.assetsMap, nextTpl, nextAspect);
        nextSlots = res.slots;
        toastMsg = `已切换至「${nextTpl.name}」并自动排版 ${res.matchedCount} 张照片`;
      }
    } else if (hasAssets) {
      const nextAspect = resolveAspectRatio(nextTpl, activeChar);
      const res = buildMatchedSlotsForCharacter(activeChar.assetsMap, nextTpl, nextAspect);
      nextSlots = res.slots;
      toastMsg = `已切换至「${nextTpl.name}」并自动排版 ${res.matchedCount} 张照片`;
    } else {
      nextSlots = createDefaultSlotsForTemplate(nextTpl);
      toastMsg = `已切换版式：${nextTpl.name}`;
    }

    updateActiveChar((ch) => ({
      ...ch,
      templateId: nextTpl.id,
      slots: nextSlots,
      templateLayouts: nextLayouts,
      selectedSlotId: nextTpl.slots[0]?.id ?? null,
      selectedBlurId: null,
    }));
    showToast(toastMsg);
  };

  const handleUpdateSlot = useCallback(
    (slotId: string, patch: Partial<SlotState>) => {
      updateActiveChar((ch) => {
        const cur = ch.slots[slotId];
        if (!cur) return ch;
        return {
          ...ch,
          slots: { ...ch.slots, [slotId]: { ...cur, ...patch } },
        };
      });
    },
    [updateActiveChar]
  );

  const handleUpdateBlurRegion = useCallback(
    (slotId: string, blurId: string, patch: Partial<FaceBlurRegion>) => {
      updateActiveChar((ch) => {
        const cur = ch.slots[slotId];
        if (!cur) return ch;
        return {
          ...ch,
          slots: {
            ...ch.slots,
            [slotId]: {
              ...cur,
              blurRegions: cur.blurRegions.map((r) => (r.id === blurId ? { ...r, ...patch } : r)),
            },
          },
        };
      });
    },
    [updateActiveChar]
  );

  const handleSwapSlots = useCallback(
    (slotA: string, slotB: string) => {
      if (slotA === slotB) return;
      pushUndoSnapshot();
      updateActiveChar((ch) => {
        const pathA = ch.slots[slotA]?.assetPath || null;
        const pathB = ch.slots[slotB]?.assetPath || null;
        if (!pathA && !pathB) return ch;

        const tpl = SHEET_TEMPLATES.find((t) => t.id === ch.templateId) || SHEET_TEMPLATES[0];
        const aspect = resolveAspectRatio(tpl, ch);
        const sharedRatio = computeTemplateSharedBodyRatio(tpl, aspect, (sid) => {
          const p = sid === slotA ? pathB : sid === slotB ? pathA : ch.slots[sid]?.assetPath;
          return p ? ch.assetsMap[p] || null : null;
        });

        const nextSlots = { ...ch.slots };
        if (pathB && ch.assetsMap[pathB]) {
          nextSlots[slotA] = buildSmartSlotState(
            slotA,
            ch.assetsMap[pathB],
            tpl,
            aspect,
            ch.slots[slotA],
            sharedRatio
          );
        } else {
          nextSlots[slotA] = { ...ch.slots[slotA], assetPath: null, blurRegions: [] };
        }
        if (pathA && ch.assetsMap[pathA]) {
          nextSlots[slotB] = buildSmartSlotState(
            slotB,
            ch.assetsMap[pathA],
            tpl,
            aspect,
            ch.slots[slotB],
            sharedRatio
          );
        } else {
          nextSlots[slotB] = { ...ch.slots[slotB], assetPath: null, blurRegions: [] };
        }
        return { ...ch, slots: nextSlots, selectedSlotId: slotB };
      });
      showToast("已交换两个画格的照片");
    },
    [pushUndoSnapshot, showToast, updateActiveChar]
  );

  const handleRotateSlot = useCallback(
    (slotId: string, deltaDeg: 90 | 270) => {
      pushUndoSnapshot();
      updateActiveChar((ch) => {
        const cur = ch.slots[slotId];
        if (!cur) return ch;
        return {
          ...ch,
          slots: {
            ...ch.slots,
            [slotId]: {
              ...cur,
              extraRotationDeg: (cur.extraRotationDeg + deltaDeg) % 360,
              zoom: 1,
              offsetX: 0,
              offsetY: 0,
            },
          },
        };
      });
    },
    [pushUndoSnapshot, updateActiveChar]
  );

  const handleAutoAlignSlot = useCallback(
    (slotId: string) => {
      pushUndoSnapshot();
      updateActiveChar((ch) => {
        const tpl = SHEET_TEMPLATES.find((t) => t.id === ch.templateId) || SHEET_TEMPLATES[0];
        const tSlot = tpl.slots.find((s) => s.id === slotId);
        const st = ch.slots[slotId];
        if (!tSlot || !st?.assetPath || !ch.assetsMap[st.assetPath]) return ch;
        const aspect = resolveAspectRatio(tpl, ch);
        const previewDim = computeOutputDimensions(tpl, 1200, aspect);
        const r = computeSlotPixelRect(tSlot.rect, previewDim.width, previewDim.height, 0);
        const sharedRatio =
          tSlot.role === "fullbody"
            ? computeTemplateSharedBodyRatio(tpl, aspect, (sid) =>
              ch.slots[sid]?.assetPath ? ch.assetsMap[ch.slots[sid].assetPath!] || null : null
            )
            : undefined;
        const tf =
          tSlot.role === "fullbody"
            ? computeSmartFullBodyTransform(
              r.w,
              r.h,
              ch.assetsMap[st.assetPath],
              st.flipX,
              sharedRatio
            )
            : computeSmartCloseupTransform(r.w, r.h, ch.assetsMap[st.assetPath], st.flipX);
        return {
          ...ch,
          slots: { ...ch.slots, [slotId]: { ...st, ...tf } },
        };
      });
    },
    [pushUndoSnapshot, updateActiveChar]
  );

  const handleAlignAllSlots = () => {
    if (filledCount === 0) {
      showToast("请先导入照片再执行对齐");
      return;
    }
    pushUndoSnapshot();
    const res = realignSlotsMap(activeChar.slots, activeChar.assetsMap, template, activeAspect);
    updateActiveChar((ch) => ({ ...ch, slots: res.slots }));
    showToast(`已完成 ${res.count} 个画格等高对齐`);
  };

  const handleUpdateSettings = useCallback(
    (patch: Partial<CanvasSettings>) => {
      const { aspectRatioPreset, customAspectW, customAspectH, ...restGlobal } = patch;
      if (restGlobal.backgroundColorHex !== undefined) {
        pushUndoSnapshot();
      }
      if (Object.keys(restGlobal).length > 0) {
        setGlobalSettings((prev) => ({ ...prev, ...restGlobal }));
      }
      if (
        aspectRatioPreset !== undefined ||
        customAspectW !== undefined ||
        customAspectH !== undefined
      ) {
        pushUndoSnapshot();
        updateActiveChar((ch) => {
          const nextCh: CharacterWorkspace = {
            ...ch,
            aspectRatioPreset: aspectRatioPreset ?? ch.aspectRatioPreset,
            customAspectW: customAspectW ?? ch.customAspectW,
            customAspectH: customAspectH ?? ch.customAspectH,
          };
          const tpl = SHEET_TEMPLATES.find((t) => t.id === nextCh.templateId) || SHEET_TEMPLATES[0];
          const nextAspect = resolveAspectRatio(tpl, nextCh);
          const { slots } = realignSlotsMap(nextCh.slots, nextCh.assetsMap, tpl, nextAspect);
          return { ...nextCh, slots };
        });
      }
    },
    [pushUndoSnapshot, updateActiveChar]
  );

  const handleSmartMatchAll = () => {
    if (assetsList.length === 0) {
      showToast("当前角色素材为空，请先导入照片", "error");
      return;
    }
    pushUndoSnapshot();
    const res = buildMatchedSlotsForCharacter(activeChar.assetsMap, template, activeAspect);
    updateActiveChar((ch) => ({ ...ch, slots: res.slots }));
    showToast(
      `已按视角自动排版，当前已填 ${res.matchedCount}/${template.slots.length} 格（可 ${MOD_KEY_LABEL}+Z 撤销）`
    );
  };

  const handleToggleAllFullBodyBlur = (enable: boolean) => {
    pushUndoSnapshot();
    updateActiveChar((ch) => {
      const tpl = SHEET_TEMPLATES.find((t) => t.id === ch.templateId) || SHEET_TEMPLATES[0];
      const next = { ...ch.slots };
      for (const tSlot of tpl.slots) {
        if (tSlot.role !== "fullbody" || tSlot.isBackView) continue;
        const st = next[tSlot.id];
        if (!st?.assetPath) continue;
        const asset = ch.assetsMap[st.assetPath];
        if (enable && asset && !asset.analysis.isBackViewLikely) {
          const regions =
            st.blurRegions.length > 0
              ? st.blurRegions
              : asset.analysis.faceRegion
                ? [{ ...asset.analysis.faceRegion, id: `auto-${tSlot.id}` }]
                : [
                  {
                    id: `manual-${tSlot.id}`,
                    cx: 0.5,
                    cy: 0.12,
                    rx: 0.08,
                    ry: 0.05,
                    sigma: 0.24,
                    feather: 0.55,
                  },
                ];
          next[tSlot.id] = { ...st, blurEnabled: true, blurRegions: regions };
        } else if (!enable) {
          next[tSlot.id] = { ...st, blurEnabled: false };
        }
      }
      return { ...ch, slots: next };
    });
    showToast(enable ? "已开启全身照面部模糊" : "已关闭全身照面部模糊");
  };

  const handleRedetectFaceBlur = (slotId: string) => {
    const st = activeChar.slots[slotId];
    if (!st?.assetPath || !activeChar.assetsMap[st.assetPath]) return;
    pushUndoSnapshot();
    const asset = activeChar.assetsMap[st.assetPath];
    const detected = asset.analysis.faceRegion;
    const region: FaceBlurRegion = detected
      ? { ...detected, id: `face-${Date.now()}` }
      : {
        id: `manual-${Date.now()}`,
        cx: 0.5,
        cy: 0.14,
        rx: 0.085,
        ry: 0.055,
        sigma: 0.24,
        feather: 0.55,
      };
    updateActiveChar((ch) => ({
      ...ch,
      slots: {
        ...ch.slots,
        [slotId]: { ...ch.slots[slotId], blurEnabled: true, blurRegions: [region] },
      },
      selectedBlurId: region.id,
    }));
    showToast(detected ? "已重新检测人脸位置" : "未检测到面部特征，已放置可拖动区域");
  };

  const handleAddBlurRegion = (slotId: string) => {
    pushUndoSnapshot();
    const region: FaceBlurRegion = {
      id: `blur-${Date.now()}`,
      cx: 0.5,
      cy: 0.16,
      rx: 0.08,
      ry: 0.055,
      sigma: 0.24,
      feather: 0.55,
    };
    updateActiveChar((ch) => {
      const cur = ch.slots[slotId];
      if (!cur) return ch;
      return {
        ...ch,
        slots: {
          ...ch.slots,
          [slotId]: { ...cur, blurEnabled: true, blurRegions: [...cur.blurRegions, region] },
        },
        selectedBlurId: region.id,
      };
    });
  };

  const handleRemoveBlurRegion = (slotId: string, blurId: string) => {
    pushUndoSnapshot();
    updateActiveChar((ch) => {
      const cur = ch.slots[slotId];
      if (!cur) return ch;
      const rest = cur.blurRegions.filter((r) => r.id !== blurId);
      return {
        ...ch,
        slots: {
          ...ch.slots,
          [slotId]: {
            ...cur,
            blurRegions: rest,
            blurEnabled: rest.length > 0 ? cur.blurEnabled : false,
          },
        },
        selectedBlurId: rest[0]?.id ?? null,
      };
    });
  };

  const handlePickFilesForSlot = async (slotId: string) => {
    const picked = await pickImageFiles(false);
    if (picked.length > 0) {
      await ingestPaths(picked, { targetSlotId: slotId, mode: "append" });
    }
  };

  const handleImportNewCharacterFiles = async () => {
    setImportMenuOpen(false);
    const picked = await pickImageFiles(true);
    if (picked.length > 0) {
      await ingestPaths(picked, { targetSlotId: null, mode: "new-char" });
    }
  };

  const handleImportMultipleFolders = async () => {
    setImportMenuOpen(false);
    const dirs = await pickCharacterFolders();
    if (dirs.length > 0) {
      await ingestPaths(dirs, { targetSlotId: null, mode: "auto-group" });
    }
  };

  const handleAppendMultiple = async () => {
    setImportMenuOpen(false);
    const picked = await pickImageFiles(true);
    if (picked.length > 0) {
      await ingestPaths(picked, { targetSlotId: null, mode: "append" });
    }
  };

  const handleRemoveAsset = (assetPath: string) => {
    pushUndoSnapshot();
    updateActiveChar((ch) => {
      const nextAssets = { ...ch.assetsMap };
      delete nextAssets[assetPath];
      const nextSlots = { ...ch.slots };
      for (const sid of Object.keys(nextSlots)) {
        if (nextSlots[sid].assetPath === assetPath) {
          nextSlots[sid] = { ...nextSlots[sid], assetPath: null, blurRegions: [] };
        }
      }
      return { ...ch, assetsMap: nextAssets, slots: nextSlots };
    });
  };

  const executeClearCurrentCharacter = useCallback(() => {
    pushUndoSnapshot();
    updateActiveChar((ch) => {
      const tpl = SHEET_TEMPLATES.find((t) => t.id === ch.templateId) || SHEET_TEMPLATES[0];
      return {
        ...ch,
        sourceDir: null,
        assetsMap: {},
        slots: createDefaultSlotsForTemplate(tpl),
        templateLayouts: {},
        selectedBlurId: null,
      };
    });
    showToast(`已清空「${activeChar.name}」（可 ${MOD_KEY_LABEL}+Z 撤销）`);
  }, [activeChar.name, pushUndoSnapshot, showToast, updateActiveChar]);

  const handleRequestClearCurrentCharacter = () => {
    if (assetsList.length === 0 && filledCount === 0) return;
    setConfirmDialog({
      title: `清空角色「${activeChar.name}」？`,
      description: `将清空当前角色的 ${assetsList.length} 张素材与 ${filledCount} 个画格排版。确认后仍可通过 ${MOD_KEY_LABEL} + Z 撤销恢复`,
      confirmLabel: "确认清空",
      onConfirm: () => {
        setConfirmDialog(null);
        executeClearCurrentCharacter();
      },
    });
  };

  const buildExportRequestForChar = (ch: CharacterWorkspace, outputPath: string) => {
    const tpl = SHEET_TEMPLATES.find((t) => t.id === ch.templateId) || SHEET_TEMPLATES[0];
    const aspect = resolveAspectRatio(tpl, ch);
    const outputDim = computeOutputDimensions(tpl, globalSettings.longEdgePx, aspect);
    const slotConfigs = tpl.slots
      .map((tSlot) => {
        const st = ch.slots[tSlot.id];
        if (!st?.assetPath) return null;
        const asset = ch.assetsMap[st.assetPath];
        const totalRotationDeg =
          ((asset?.analysis.autoRotationDeg ?? 0) + st.extraRotationDeg) % 360;
        return {
          slotId: tSlot.id,
          slotLabel: tSlot.label,
          slotRect: tSlot.rect,
          imagePath: st.assetPath,
          rotationDeg: totalRotationDeg,
          fitMode: st.fitMode,
          zoom: st.zoom,
          offsetX: st.offsetX,
          offsetY: st.offsetY,
          flipX: st.flipX,
          blurEnabled: st.blurEnabled,
          blurRegions: st.blurRegions,
          unifyBg: globalSettings.globalUnifyBg && st.unifyBg,
          edgeFeather: globalSettings.globalEdgeFeather,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return {
      outputDim,
      request: {
        width: outputDim.width,
        height: outputDim.height,
        backgroundColor: hexToRgb(globalSettings.backgroundColorHex),
        gapPx: globalSettings.gapPx,
        format: globalSettings.exportFormat,
        jpgQuality: globalSettings.jpgQuality,
        outputPath,
        slots: slotConfigs,
      },
    };
  };

  const handleExportCurrent = async () => {
    if (filledCount === 0) {
      showToast("请至少放入 1 张照片再导出", "error");
      return;
    }
    if (!userProfile) {
      setAuthReasonHint("导出高清成片需先登录 MovFlow 账号");
      setAuthModalOpen(true);
      return;
    }
    const priceInfo = pricingMap[activeChar.templateId];
    if (priceInfo && priceInfo.status !== 1) {
      showToast(`模板「${template.name}」已在后台停用，请切换其他模板`, "error");
      return;
    }
    const estCost = priceInfo ? priceInfo.points : null;
    if (estCost !== null && estCost > 0 && userProfile.pointsBalance < estCost) {
      setRechargeRequiredPoints(estCost);
      setRechargeModalOpen(true);
      return;
    }

    const outputDim = computeOutputDimensions(template, globalSettings.longEdgePx, activeAspect);
    const defaultName = `${sanitizeFileName(activeChar.name)}_${outputDim.width}x${outputDim.height}`;
    const savePath = await pickExportPath(defaultName, globalSettings.exportFormat);
    if (!savePath) return;

    setExporting(true);
    const fmtLabel =
      globalSettings.exportFormat === "png"
        ? "PNG 无损"
        : globalSettings.exportFormat === "psd"
          ? "PSD 分层"
          : "JPG 超清";
    setBusyStatus({
      title: `正在合成「${activeChar.name}」`,
      detail: `${outputDim.width} × ${outputDim.height} · ${fmtLabel} 扣分核验与无损渲染中`,
      percent: null,
    });
    try {
      const { request } = buildExportRequestForChar(activeChar, savePath);
      const billed = await exportSheetBilledRust(activeChar.templateId, request);
      setUserProfile((prev) =>
        prev ? { ...prev, pointsBalance: billed.balanceAfter } : prev
      );
      setExportDone({
        ...billed.result,
        pointsCharged: billed.pointsCharged,
        balanceAfter: billed.balanceAfter,
      });
    } catch (err) {
      const msg = String(err);
      if (msg.startsWith("AUTH_REQUIRED:")) {
        setUserProfile(null);
        setAuthReasonHint(msg.replace(/^AUTH_REQUIRED:/, "") || "登录态已失效，请重新登录");
        setAuthModalOpen(true);
      } else if (msg.startsWith("POINTS_NOT_ENOUGH:")) {
        void Promise.all([refreshProfile(), refreshPricing()]);
        setRechargeRequiredPoints(estCost);
        setRechargeModalOpen(true);
        showToast(msg.replace(/^POINTS_NOT_ENOUGH:/, ""), "error");
      } else {
        void Promise.all([refreshProfile(), refreshPricing()]);
        showToast(`导出失败：${msg}`, "error");
      }
    } finally {
      setExporting(false);
      setBusyStatus(null);
    }
  };

  const handleBatchExportAll = async () => {
    if (readyCharacters.length === 0) {
      showToast("没有已填图的角色可导出", "error");
      return;
    }
    if (!userProfile) {
      setAuthReasonHint("批量导出高清成片需先登录 MovFlow 账号");
      setAuthModalOpen(true);
      return;
    }

    let estTotal = 0;
    let hasAllPrices = true;
    for (const ch of readyCharacters) {
      const p = pricingMap[ch.templateId];
      if (!p) {
        hasAllPrices = false;
      } else if (p.status !== 1) {
        showToast(`角色「${ch.name}」所用模板已停用，请先更换模板`, "error");
        return;
      } else {
        estTotal += p.points;
      }
    }
    if (hasAllPrices && estTotal > 0 && userProfile.pointsBalance < estTotal) {
      setRechargeRequiredPoints(estTotal);
      setRechargeModalOpen(true);
      return;
    }

    const outDir = await pickExportDirectory();
    if (!outDir) return;

    setExporting(true);
    const usedNames = new Map<string, number>();
    const batchItems: BatchExportItemInput[] = readyCharacters.map((ch) => {
      const tpl = SHEET_TEMPLATES.find((t) => t.id === ch.templateId) || SHEET_TEMPLATES[0];
      const aspect = resolveAspectRatio(tpl, ch);
      const dim = computeOutputDimensions(tpl, globalSettings.longEdgePx, aspect);
      const base = sanitizeFileName(ch.name);
      const dupCount = usedNames.get(base) || 0;
      usedNames.set(base, dupCount + 1);
      const suffix = dupCount > 0 ? `_${dupCount + 1}` : "";
      const fileName = `${base}${suffix}_${dim.width}x${dim.height}.${globalSettings.exportFormat}`;
      const sep = outDir.includes("\\") ? "\\" : "/";
      const outPath = `${outDir.replace(/[\\/]+$/, "")}${sep}${fileName}`;
      const { request } = buildExportRequestForChar(ch, outPath);
      return {
        characterName: ch.name,
        templateId: ch.templateId,
        request,
      };
    });

    setBatchExportProgress(`准备批量导出 (${batchItems.length})`);
    setBusyStatus({
      title: "正在核验积分并批量导出",
      detail: `共 ${batchItems.length} 个角色，按各自模板单价一次性计费`,
      percent: 0,
      counter: `0 / ${batchItems.length}`,
    });

    try {
      const billedBatch = await exportBatchBilledRust(batchItems);
      setUserProfile((prev) =>
        prev ? { ...prev, pointsBalance: billedBatch.balanceAfter } : prev
      );
      setBatchExportDone({
        outputDir: outDir,
        items: billedBatch.items,
        totalElapsedMs: billedBatch.totalElapsedMs,
        pointsCharged: billedBatch.pointsCharged,
        balanceAfter: billedBatch.balanceAfter,
      });
    } catch (err) {
      const msg = String(err);
      if (msg.startsWith("AUTH_REQUIRED:")) {
        setUserProfile(null);
        setAuthReasonHint(msg.replace(/^AUTH_REQUIRED:/, "") || "登录态已失效，请重新登录");
        setAuthModalOpen(true);
      } else if (msg.startsWith("POINTS_NOT_ENOUGH:")) {
        void Promise.all([refreshProfile(), refreshPricing()]);
        setRechargeRequiredPoints(hasAllPrices ? estTotal : null);
        setRechargeModalOpen(true);
        showToast(msg.replace(/^POINTS_NOT_ENOUGH:/, ""), "error");
      } else {
        void Promise.all([refreshProfile(), refreshPricing()]);
        showToast(`批量导出失败：${msg}`, "error");
      }
    } finally {
      setBatchExportProgress(null);
      setExporting(false);
      setBusyStatus(null);
    }
  };

  // 已从后端拉取到定价后，只展示已启用模板并按后台 sortOrder 排序
  const visibleTemplates = useMemo(() => {
    if (!pricingLoaded) return SHEET_TEMPLATES;
    return SHEET_TEMPLATES.filter((t) => pricingMap[t.id]?.status === 1).sort(
      (a, b) => (pricingMap[a.id]?.sortOrder ?? 999) - (pricingMap[b.id]?.sortOrder ?? 999)
    );
  }, [pricingLoaded, pricingMap]);

  // 后台配置的默认选中模板（未配置时自动回退到排序第一的启用模板）
  const defaultTemplate = useMemo(() => {
    if (pricingLoaded) {
      const explicit = visibleTemplates.find((t) => pricingMap[t.id]?.isDefault === 1);
      if (explicit) return explicit;
    }
    return visibleTemplates[0] || SHEET_TEMPLATES[0];
  }, [pricingLoaded, visibleTemplates, pricingMap]);

  // 首次同步到后台配置（或后台切换默认模板）时，若用户尚未导入素材也未手动切换过模板，自动切换为后台默认模板
  useEffect(() => {
    if (!pricingLoaded || userPickedTemplateRef.current) return;
    if (characters.length !== 1) return;
    const onlyChar = characters[0];
    if (Object.keys(onlyChar.assetsMap).length > 0) return;
    if (onlyChar.templateId === defaultTemplate.id) return;

    setCharacters([
      {
        ...onlyChar,
        templateId: defaultTemplate.id,
        slots: createDefaultSlotsForTemplate(defaultTemplate),
        selectedSlotId: defaultTemplate.slots[0]?.id ?? null,
        selectedBlurId: null,
      },
    ]);
    setGlobalSettings((prev) => ({
      ...prev,
      backgroundColorHex: defaultTemplate.defaultBgHex,
    }));
  }, [pricingLoaded, defaultTemplate, characters]);

  // 若当前角色所用模板已被后台禁用，自动切到后台默认模板（或第一个可用模板）并保留已有素材重排
  useEffect(() => {
    if (!pricingLoaded || visibleTemplates.length === 0) return;
    if (visibleTemplates.some((t) => t.id === activeChar.templateId)) return;
    const fallback = defaultTemplate;
    setCharacters((prev) =>
      prev.map((ch) => {
        if (visibleTemplates.some((t) => t.id === ch.templateId)) return ch;
        const aspect = resolveAspectRatio(fallback, ch);
        const assetsListForChar = Object.values(ch.assetsMap);
        const nextSlots =
          assetsListForChar.length > 0
            ? buildMatchedSlotsForCharacter(ch.assetsMap, fallback, aspect).slots
            : createDefaultSlotsForTemplate(fallback);
        return {
          ...ch,
          templateId: fallback.id,
          slots: nextSlots,
          selectedSlotId: fallback.slots[0]?.id ?? null,
          selectedBlurId: null,
        };
      })
    );
  }, [pricingLoaded, visibleTemplates, defaultTemplate, activeChar.templateId]);

  const currentTemplatePoints = useMemo(() => {
    const p = pricingMap[activeChar.templateId];
    return p ? p.points : null;
  }, [pricingMap, activeChar.templateId]);

  const batchTotalPoints = useMemo(() => {
    if (readyCharacters.length === 0) return null;
    let sum = 0;
    for (const ch of readyCharacters) {
      const p = pricingMap[ch.templateId];
      if (!p) return null;
      sum += p.points;
    }
    return sum;
  }, [pricingMap, readyCharacters]);

  const handleLogout = async () => {
    setAccountMenuOpen(false);
    await platformLogoutRust();
    setUserProfile(null);
    showToast("已退出 MovFlow 账号");
  };

  const isAuthGateActive = !authChecked || !userProfile;

  const hasActiveModal = Boolean(
    isAuthGateActive ||
      confirmDialog ||
      exportDone ||
      batchExportDone ||
      authModalOpen ||
      rechargeModalOpen ||
      updateModalOpen ||
      helpModalOpen
  );

  // 模态弹窗打开时记住触发元素并锁死焦点在弹窗内；关闭后自动把焦点还给触发按钮
  const prevModalOpenRef = useRef(false);
  useEffect(() => {
    if (hasActiveModal && !prevModalOpenRef.current) {
      lastFocusedBeforeModalRef.current = document.activeElement as HTMLElement | null;
    } else if (!hasActiveModal && prevModalOpenRef.current) {
      const target = lastFocusedBeforeModalRef.current;
      lastFocusedBeforeModalRef.current = null;
      if (target && target.isConnected) {
        window.requestAnimationFrame(() => target.focus());
      }
    }
    prevModalOpenRef.current = hasActiveModal;
  }, [hasActiveModal]);

  // 全局键盘快捷键：模态框打开时锁定 Tab/Shift+Tab 在弹窗内循环，拦截一切画布快捷键，Esc 关闭
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (hasActiveModal) {
        if (e.key === "Escape") {
          e.preventDefault();
          if (updateModalOpen && updateInfo?.forceUpdate) {
            return;
          }
          if (isAuthGateActive) {
            setUpdateModalOpen(false);
            return;
          }
          setConfirmDialog(null);
          setExportDone(null);
          setBatchExportDone(null);
          setAuthModalOpen(false);
          setRechargeModalOpen(false);
          setUpdateModalOpen(false);
          setHelpModalOpen(false);
          return;
        }
        if (e.key === "Tab") {
          const box = modalBoxRef.current;
          if (box) {
            const focusables = Array.from(
              box.querySelectorAll<HTMLElement>(
                'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
              )
            );
            if (focusables.length > 0) {
              const first = focusables[0];
              const last = focusables[focusables.length - 1];
              const activeEl = document.activeElement as HTMLElement | null;
              if (e.shiftKey) {
                if (!activeEl || !box.contains(activeEl) || activeEl === first) {
                  e.preventDefault();
                  last.focus();
                }
              } else {
                if (!activeEl || !box.contains(activeEl) || activeEl === last) {
                  e.preventDefault();
                  first.focus();
                }
              }
            } else {
              e.preventDefault();
            }
          }
        }
        return;
      }

      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (
        e.key === "Delete" &&
        activeChar.selectedSlotId &&
        activeChar.slots[activeChar.selectedSlotId]?.assetPath
      ) {
        pushUndoSnapshot();
        handleUpdateSlot(activeChar.selectedSlotId, { assetPath: null, blurRegions: [] });
      } else if (e.key.toLowerCase() === "g" && !mod) {
        setGlobalSettings((prev) => ({ ...prev, showGuides: !prev.showGuides }));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeChar.selectedSlotId,
    activeChar.slots,
    handleRedo,
    handleUndo,
    handleUpdateSlot,
    hasActiveModal,
    pushUndoSnapshot,
  ]);

  const currentSlotState = activeChar.selectedSlotId
    ? activeChar.slots[activeChar.selectedSlotId] || null
    : null;
  const currentSlotAsset =
    currentSlotState?.assetPath ? activeChar.assetsMap[currentSlotState.assetPath] || null : null;

  const anyFullBodyBlurOn = template.slots.some(
    (s) => s.role === "fullbody" && !s.isBackView && activeChar.slots[s.id]?.blurEnabled
  );

  // 启动校验中：展示极简暗黑启动屏，避免闪出主界面
  if (!authChecked) {
    return (
      <div className="h-screen w-screen studio-stage-bg flex flex-col items-center justify-center gap-3 text-[#f2f2f3]">
        <div className="w-14 h-14 rounded-[16px] bg-gradient-to-b from-[#26262b] to-[#17171a] border border-white/[0.12] shadow-[0_12px_28px_rgba(0,0,0,0.55)] flex items-center justify-center">
          <BrandMark className="w-10 h-10" />
        </div>
        <div className="flex items-center gap-2 text-[12px] text-[#8e8e96]">
          <IconSpinner className="w-3.5 h-3.5 text-[#E59A3C]" />
          <span>正在连接 MovFlow 账号...</span>
        </div>
      </div>
    );
  }

  // 未登录门禁：不渲染主工作区，必须完成登录后进入（允许弹出在线更新弹窗）
  if (!userProfile) {
    return (
      <div className="h-screen w-screen studio-stage-bg text-[#f2f2f3] overflow-hidden">
        <AuthModal
          open={true}
          standalone={true}
          appVersion={appVersion}
          reasonHint={authReasonHint}
          onClose={() => {}}
          onLoggedIn={(profile) => {
            setUserProfile(profile);
            setAuthModalOpen(false);
            setAuthReasonHint(null);
            void refreshPricing();
            showToast(`欢迎回来，${profile.nickName}（当前 ${profile.pointsBalance} 积分）`);
          }}
        />
        <UpdateModal
          open={updateModalOpen}
          updateInfo={updateInfo}
          onClose={() => {
            if (!updateInfo?.forceUpdate) {
              setUpdateModalOpen(false);
            }
          }}
        />
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-[#121213] text-[#f2f2f3] overflow-hidden">
      {/* 主工作区：模态框打开时加 inert 彻底隔绝背景焦点与点击 */}
      <div
        className="flex-1 flex flex-col min-h-0 overflow-hidden"
        aria-hidden={hasActiveModal}
        inert={hasActiveModal}
      >
        {/* 顶部单行工具栏：中间画布工具 + 右侧 MovFlow 账号与积分区（z-40 确保下拉菜单浮于下方工作区之上） */}
        <header className="relative z-40 h-[46px] shrink-0 px-4 bg-[#19191b] border-b border-[#2a2a2e] flex items-center justify-center">
          <nav className="flex items-center gap-1" aria-label="画布工具">
            {/* 整合下拉导入菜单 */}
            <div ref={importMenuRef} className="relative">
              <button
                onClick={() => setImportMenuOpen((v) => !v)}
                disabled={loadingAssets}
                className="h-8 px-2.5 rounded-[6px] text-[#f2f2f3] hover:bg-[#26262b] disabled:opacity-50 text-[13px] font-medium flex items-center gap-1.5 transition-[background-color] duration-150"
              >
                {loadingAssets ? (
                  <IconSpinner className="w-4 h-4 text-[#E59A3C]" />
                ) : (
                  <IconFolderImport className="w-4 h-4 text-[#E59A3C]" />
                )}
                <span>{loadingAssets ? "解析中..." : "导入"}</span>
                <IconChevronDown className="w-3.5 h-3.5 text-[#a1a1aa]" />
              </button>

              {importMenuOpen && (
                <div className="absolute left-0 top-full mt-1.5 w-52 rounded-[8px] bg-[#1f1f23] border border-[#36363c] shadow-[0_16px_40px_rgba(0,0,0,0.6)] py-1 z-50">
                  <button
                    onClick={handleImportNewCharacterFiles}
                    className="w-full px-3 py-2 text-left text-[13px] text-[#f2f2f3] hover:bg-[#2a2a30] flex items-center gap-2 transition-[background-color] duration-150"
                  >
                    <IconFolderImport className="w-4 h-4 text-[#E59A3C]" />
                    <span>导入新角色（选照片）</span>
                  </button>
                  <button
                    onClick={handleAppendMultiple}
                    className="w-full px-3 py-2 text-left text-[13px] text-[#e4e4e7] hover:bg-[#2a2a30] flex items-center gap-2 transition-[background-color] duration-150"
                  >
                    <IconPlus className="w-4 h-4 text-[#a1a1aa]" />
                    <span>追加到当前角色</span>
                  </button>
                  <div className="my-1 border-t border-[#2d2d33]" />
                  <button
                    onClick={handleImportMultipleFolders}
                    className="w-full px-3 py-2 text-left text-[13px] text-[#e4e4e7] hover:bg-[#2a2a30] flex items-center gap-2 transition-[background-color] duration-150"
                  >
                    <IconMultiFolder className="w-4 h-4 text-[#a1a1aa]" />
                    <span>批量导入角色文件夹</span>
                  </button>
                </div>
              )}
            </div>

            <span className="w-[1px] h-4 bg-[#2a2a2e] mx-0.5" />

            {/* 撤销与重做 */}
            <button
              onClick={handleUndo}
              disabled={historyPast.length === 0}
              className="w-8 h-8 rounded-[6px] text-[#d4d4d8] hover:text-[#ffffff] hover:bg-[#242428] disabled:opacity-30 disabled:hover:bg-transparent flex items-center justify-center transition-[background-color,color,opacity] duration-150"
              title={`撤销 (${MOD_KEY_LABEL} + Z)`}
            >
              <IconUndo className="w-4 h-4" />
            </button>
            <button
              onClick={handleRedo}
              disabled={historyFuture.length === 0}
              className="w-8 h-8 rounded-[6px] text-[#d4d4d8] hover:text-[#ffffff] hover:bg-[#242428] disabled:opacity-30 disabled:hover:bg-transparent flex items-center justify-center transition-[background-color,color,opacity] duration-150"
              title={`重做 (${MOD_KEY_LABEL} + Shift + Z)`}
            >
              <IconRedo className="w-4 h-4" />
            </button>

            <span className="w-[1px] h-4 bg-[#2a2a2e] mx-0.5" />

            <button
              onClick={handleSmartMatchAll}
              className="h-8 px-2.5 rounded-[6px] text-[#d4d4d8] hover:text-[#ffffff] hover:bg-[#242428] text-[13px] flex items-center gap-1.5 transition-[background-color,color] duration-150"
              title="按正、侧、背面视角重新自动排版"
            >
              <IconAutoSort className="w-4 h-4" />
              <span className="hidden xl:inline">按视角自动排版</span>
              <span className="xl:hidden">自动排版</span>
            </button>
            <button
              onClick={handleAlignAllSlots}
              className="h-8 px-2.5 rounded-[6px] text-[#d4d4d8] hover:text-[#ffffff] hover:bg-[#242428] text-[13px] flex items-center gap-1.5 transition-[background-color,color] duration-150"
              title="统一全身等高防裁切与特写眼位"
            >
              <IconHeightAlign className="w-4 h-4" />
              <span>等高对齐</span>
            </button>
            <button
              onClick={() => handleToggleAllFullBodyBlur(!anyFullBodyBlurOn)}
              className={`h-8 px-2.5 rounded-[6px] text-[13px] flex items-center gap-1.5 transition-[background-color,color] duration-150 ${anyFullBodyBlurOn
                  ? "bg-[#26262b] text-[#f2f2f3]"
                  : "text-[#d4d4d8] hover:text-[#ffffff] hover:bg-[#242428]"
                }`}
              title="一键开关所有全身照（非背面）的面部模糊"
            >
              <IconFaceBlur className={`w-4 h-4 ${anyFullBodyBlurOn ? "text-[#E59A3C]" : ""}`} />
              <span className="hidden xl:inline">全身照面部模糊</span>
              <span className="xl:hidden">面部模糊</span>
            </button>
            <button
              onClick={() => setGlobalSettings((p) => ({ ...p, showGuides: !p.showGuides }))}
              className={`h-8 px-2.5 rounded-[6px] text-[13px] flex items-center gap-1.5 transition-[background-color,color] duration-150 ${settings.showGuides
                  ? "bg-[#26262b] text-[#f2f2f3]"
                  : "text-[#d4d4d8] hover:text-[#ffffff] hover:bg-[#242428]"
                }`}
              title="显示或隐藏对齐参考线与画格标签 (G)"
            >
              <IconGuides className={`w-4 h-4 ${settings.showGuides ? "text-[#E59A3C]" : ""}`} />
              <span>参考线</span>
            </button>

            <span className="w-[1px] h-4 bg-[#2a2a2e] mx-0.5" />

            <button
              onClick={handleRequestClearCurrentCharacter}
              disabled={isEmptyCanvas}
              className="w-8 h-8 rounded-[6px] text-[#a1a1aa] hover:text-[#e56b6f] hover:bg-[#242428] disabled:opacity-30 disabled:hover:bg-transparent flex items-center justify-center transition-[background-color,color,opacity] duration-150"
              title="清空当前角色素材与画布"
            >
              <IconTrash className="w-4 h-4" />
            </button>
          </nav>

          {/* 右侧 MovFlow 账号与积分状态 */}
          <div className="absolute right-4 top-1/2 -translate-y-1/2 flex items-center gap-2">
            {userProfile ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setRechargeRequiredPoints(null);
                    setRechargeModalOpen(true);
                  }}
                  className="group h-8 pl-2.5 pr-1.5 rounded-full bg-white/[0.04] hover:bg-white/[0.075] border border-white/[0.09] hover:border-[#E59A3C]/45 text-[12px] text-[#f4f4f5] font-medium flex items-center gap-2 tabular-nums transition-all duration-150"
                  title="点击充值 MovFlow 积分"
                >
                  <span className="flex items-center gap-1.5 text-[#f5c27b]">
                    <Coins className="w-3.5 h-3.5 text-[#E59A3C]" />
                    <span>{userProfile.pointsBalance.toLocaleString()}</span>
                  </span>
                  <span className="h-5 px-2 rounded-full bg-gradient-to-b from-[#f0aa4c] to-[#d9892a] text-[#121214] text-[11px] font-semibold flex items-center">
                    充值
                  </span>
                </button>

                <div ref={accountMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setAccountMenuOpen((v) => !v)}
                    className={`h-8 pl-1.5 pr-2.5 rounded-full border text-[12px] text-[#e4e4e7] flex items-center gap-2 max-w-[152px] transition-all duration-150 ${
                      accountMenuOpen
                        ? "bg-white/[0.1] border-white/[0.18]"
                        : "bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.08]"
                    }`}
                  >
                    <span className="w-5 h-5 rounded-full bg-gradient-to-br from-[#f0aa4c] to-[#b96d1a] text-[#121214] text-[11px] font-bold flex items-center justify-center shrink-0">
                      {(userProfile.nickName || "U").slice(0, 1).toUpperCase()}
                    </span>
                    <span className="truncate font-medium">{userProfile.nickName}</span>
                    <IconChevronDown
                      className={`w-3 h-3 text-[#8e8e96] shrink-0 transition-transform duration-150 ${
                        accountMenuOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  {accountMenuOpen && (
                    <div className="absolute right-0 top-full mt-2 w-[224px] rounded-[14px] studio-modal-card overflow-hidden z-50">
                      {/* 顶部个人信息行：左头像昵称 + 右会员徽章/刷新 */}
                      <div className="px-3.5 py-3 flex items-center justify-between gap-2.5 border-b border-white/[0.07]">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#f0aa4c] to-[#b96d1a] text-[#121214] text-[13px] font-bold flex items-center justify-center shrink-0 shadow-[0_4px_12px_rgba(229,154,60,0.28)]">
                            {(userProfile.nickName || "U").slice(0, 1).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="text-[13px] font-semibold text-white truncate leading-tight">
                              {userProfile.nickName}
                            </div>
                            <div className="text-[11px] text-[#7c7c85] truncate mt-0.5 tabular-nums">
                              {userProfile.phone
                                ? userProfile.phone.replace(/^(\d{3})\d{4}(\d{4})$/, "$1****$2")
                                : userProfile.email || `ID ${userProfile.userId}`}
                            </div>
                          </div>
                        </div>

                        {userProfile.isMember > 0 && userProfile.levelName ? (
                          <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#E59A3C]/16 border border-[#E59A3C]/30 text-[#f5c27b] text-[10px] font-medium">
                            <Crown className="w-2.5 h-2.5" />
                            {userProfile.levelName}
                          </span>
                        ) : (
                          <button
                            type="button"
                            title="刷新余额与定价"
                            onClick={async () => {
                              await Promise.all([refreshProfile(), refreshPricing()]);
                              showToast("已刷新积分余额与模板定价");
                            }}
                            className="w-7 h-7 rounded-[8px] text-[#8e8e96] hover:text-white hover:bg-white/[0.08] flex items-center justify-center shrink-0 transition-colors"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {/* 中段操作行：每行左右两端对齐，消除右侧留白 */}
                      <div className="p-1.5 space-y-0.5 border-b border-white/[0.07]">
                        <button
                          type="button"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            setRechargeRequiredPoints(null);
                            setRechargeModalOpen(true);
                          }}
                          className="w-full px-2.5 py-2 rounded-[9px] hover:bg-white/[0.06] flex items-center justify-between gap-2 transition-colors group"
                        >
                          <span className="flex items-center gap-2 text-[12px] text-[#e4e4e7] group-hover:text-white">
                            <Coins className="w-3.5 h-3.5 text-[#E59A3C]" />
                            <span>积分充值</span>
                          </span>
                          <span className="flex items-center gap-1 text-[12px] font-semibold text-[#f5c27b] tabular-nums">
                            <span>{userProfile.pointsBalance.toLocaleString()}</span>
                            <ChevronRight className="w-3.5 h-3.5 text-[#7c7c85] group-hover:text-[#f5c27b] transition-colors" />
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={async () => {
                            setAccountMenuOpen(false);
                            await Promise.all([refreshProfile(), refreshPricing()]);
                            showToast("已刷新积分余额与模板定价");
                          }}
                          className="w-full px-2.5 py-2 rounded-[9px] hover:bg-white/[0.06] flex items-center justify-between gap-2 transition-colors group"
                        >
                          <span className="flex items-center gap-2 text-[12px] text-[#d4d4d8] group-hover:text-white">
                            <RefreshCw className="w-3.5 h-3.5 text-[#8e8e96] group-hover:text-white transition-colors" />
                            <span>同步余额与定价</span>
                          </span>
                          <span className="text-[11px] text-[#6f6f78] group-hover:text-[#a1a1aa]">
                            刷新
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            setHelpModalOpen(true);
                          }}
                          className="w-full px-2.5 py-2 rounded-[9px] hover:bg-white/[0.06] flex items-center justify-between gap-2 transition-colors group"
                        >
                          <span className="flex items-center gap-2 text-[12px] text-[#d4d4d8] group-hover:text-white">
                            <BookOpen className="w-3.5 h-3.5 text-[#8e8e96] group-hover:text-white transition-colors" />
                            <span>使用手册</span>
                          </span>
                          <ChevronRight className="w-3.5 h-3.5 text-[#6f6f78] group-hover:text-[#a1a1aa]" />
                        </button>

                        <button
                          type="button"
                          disabled={checkingUpdate}
                          onClick={() => {
                            setAccountMenuOpen(false);
                            if (updateInfo?.hasUpdate) {
                              setUpdateModalOpen(true);
                            } else {
                              void handleCheckUpdate(false);
                            }
                          }}
                          className="w-full px-2.5 py-2 rounded-[9px] hover:bg-white/[0.06] disabled:opacity-50 flex items-center justify-between gap-2 transition-colors group"
                        >
                          <span className="flex items-center gap-2 text-[12px] text-[#d4d4d8] group-hover:text-white">
                            <Download className="w-3.5 h-3.5 text-[#8e8e96] group-hover:text-white transition-colors" />
                            <span>检查更新</span>
                          </span>
                          {updateInfo?.hasUpdate ? (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#E59A3C]/20 text-[#f5c27b] text-[10px] font-semibold tabular-nums">
                              v{updateInfo.latestVersion}
                            </span>
                          ) : (
                            <span className="text-[11px] text-[#6f6f78] tabular-nums">
                              v{appVersion}
                            </span>
                          )}
                        </button>
                      </div>

                      {/* 底部栏（参照 p2：左快捷图标 + 右退出登录，完全对称） */}
                      <div className="px-2.5 py-2 bg-white/[0.015] flex items-center justify-between">
                        <button
                          type="button"
                          title="访问 MovFlow 官网个人中心"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            void openUrl("https://movflow.tv/uc/points");
                          }}
                          className="h-7 px-2 rounded-[7px] text-[11px] text-[#8e8e96] hover:text-white hover:bg-white/[0.07] flex items-center gap-1.5 transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>官网账单</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleLogout}
                          className="h-7 px-2.5 rounded-[7px] text-[12px] text-[#a1a1aa] hover:text-[#f87171] hover:bg-[#e56b6f]/12 flex items-center gap-1.5 transition-colors"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>退出登录</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAuthReasonHint(null);
                  setAuthModalOpen(true);
                }}
                className="h-8 px-3.5 rounded-full bg-gradient-to-b from-[#f0aa4c] to-[#d9892a] hover:from-[#f5b45c] hover:to-[#e09334] text-[#121214] text-[12px] font-semibold flex items-center gap-1.5 shadow-[0_4px_14px_rgba(229,154,60,0.28)] transition-all"
              >
                <User className="w-3.5 h-3.5" />
                <span>登录 / 注册</span>
              </button>
            )}
          </div>
        </header>

        {/* 多角色文档标签栏 */}
        <CharacterBar
          characters={characters}
          activeCharId={activeChar.id}
          templates={SHEET_TEMPLATES}
          loadingAssets={loadingAssets}
          onSelectCharacter={setActiveCharId}
          onCreateCharacter={handleCreateCharacter}
          onDeleteCharacter={handleDeleteCharacter}
          onRenameCharacter={handleRenameCharacter}
          onImportFolders={handleImportMultipleFolders}
        />

        {/* 三栏主工作区（保留边缘自由调宽） */}
        <main className="flex-1 flex min-h-0 overflow-hidden relative">
          <LeftSidebar
            width={leftWidth}
            templates={visibleTemplates}
            currentTemplateId={activeChar.templateId}
            pricingMap={pricingMap}
            assets={assetsList}
            selectedSlotId={activeChar.selectedSlotId}
            loadingAssets={loadingAssets}
            onSelectTemplate={handleSelectTemplate}
            onImportNewBatch={handleImportNewCharacterFiles}
            onAppendFiles={handleAppendMultiple}
            onClearAssets={handleRequestClearCurrentCharacter}
            onRemoveAsset={handleRemoveAsset}
            onAssignAssetToSelected={(assetPath) => {
              const target = activeChar.selectedSlotId || template.slots[0]?.id;
              if (target && activeChar.assetsMap[assetPath]) {
                assignAssetToSlot(target, activeChar.assetsMap[assetPath]);
              }
            }}
            onSmartMatchAll={handleSmartMatchAll}
          />
          <div
            onPointerDown={(e) => startResizePanel("left", e)}
            className="w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-[#E59A3C]/50 transition-[background-color] duration-150"
            title="拖动调整左侧栏宽度"
          />

          <CanvasEditor
            ref={canvasRef}
            template={template}
            slots={activeChar.slots}
            assets={activeChar.assetsMap}
            selectedSlotId={activeChar.selectedSlotId}
            selectedBlurId={activeChar.selectedBlurId}
            settings={settings}
            isEmptyCanvas={isEmptyCanvas}
            loadingAssets={loadingAssets}
            previewWatermarkEnabled={clientConfig.watermarkEnabled}
            previewWatermarkText={clientConfig.watermarkText}
            onSelectSlot={(sid) => {
              updateActiveChar((ch) => ({
                ...ch,
                selectedSlotId: sid,
                selectedBlurId:
                  sid && ch.slots[sid]?.blurRegions[0] ? ch.slots[sid].blurRegions[0].id : null,
              }));
            }}
            onSelectBlur={(bid) => updateActiveChar((ch) => ({ ...ch, selectedBlurId: bid }))}
            onBeginEditAction={pushUndoSnapshot}
            onUpdateSlot={handleUpdateSlot}
            onUpdateBlurRegion={handleUpdateBlurRegion}
            onDropAssetToSlot={(sid, assetPath) => {
              if (activeChar.assetsMap[assetPath]) {
                assignAssetToSlot(sid, activeChar.assetsMap[assetPath]);
              }
            }}
            onSwapSlots={handleSwapSlots}
            onClickEmptySlot={handlePickFilesForSlot}
            onAutoAlignSlot={handleAutoAlignSlot}
            onImportPhotos={handleImportNewCharacterFiles}
            onImportFolders={handleImportMultipleFolders}
          />

          <div
            onPointerDown={(e) => startResizePanel("right", e)}
            className="w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-[#E59A3C]/50 transition-[background-color] duration-150"
            title="拖动调整右侧栏宽度"
          />
          <RightInspector
            width={rightWidth}
            template={template}
            selectedSlotId={activeChar.selectedSlotId}
            selectedBlurId={activeChar.selectedBlurId}
            slotState={currentSlotState}
            slotAsset={currentSlotAsset}
            settings={settings}
            filledCount={filledCount}
            readyCharacterCount={readyCharacters.length}
            currentTemplatePoints={currentTemplatePoints}
            batchTotalPoints={batchTotalPoints}
            isLoggedIn={Boolean(userProfile)}
            exporting={exporting}
            batchExportProgress={batchExportProgress}
            onBeginEditAction={pushUndoSnapshot}
            onUpdateSettings={handleUpdateSettings}
            onUpdateSlot={handleUpdateSlot}
            onUpdateBlurRegion={handleUpdateBlurRegion}
            onAddBlurRegion={handleAddBlurRegion}
            onRemoveBlurRegion={handleRemoveBlurRegion}
            onRedetectFaceBlur={handleRedetectFaceBlur}
            onAutoAlignSlot={handleAutoAlignSlot}
            onRotateSlot={handleRotateSlot}
            onReplaceSlotImage={handlePickFilesForSlot}
            onClearSlot={(sid) => {
              pushUndoSnapshot();
              handleUpdateSlot(sid, { assetPath: null, blurRegions: [] });
            }}
            onResetSlot={(sid) => {
              const tSlot = template.slots.find((s) => s.id === sid);
              if (!tSlot) return;
              pushUndoSnapshot();
              handleUpdateSlot(sid, {
                extraRotationDeg: 0,
                fitMode: tSlot.defaultFit,
                zoom: 1,
                offsetX: 0,
                offsetY: 0,
                flipX: false,
              });
            }}
            onExport={handleExportCurrent}
            onBatchExportAll={handleBatchExportAll}
          />

          <LoadingOverlay status={busyStatus} />

          {isDraggingOsFiles && (
            <div className="pointer-events-none absolute inset-0 bg-black/45 border border-dashed border-[#E59A3C] z-40 flex items-center justify-center backdrop-blur-[2px]">
              <div className="px-6 py-4 rounded-[10px] bg-[#19191b] border border-[#3a3a40] shadow-2xl text-center">
                <p className="text-[14px] font-semibold text-[#f2f2f3]">
                  松开以导入角色照片或文件夹
                </p>
                <p className="text-[12px] text-[#a1a1aa] mt-1">
                  多个文件夹会自动拆分为独立角色并按视角自动排版
                </p>
              </div>
            </div>
          )}
        </main>
      </div>

      {toast && (
        <div
          className={`fixed top-14 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 rounded-[7px] text-[12px] font-medium shadow-xl border backdrop-blur-md ${toast.kind === "error"
              ? "bg-[#2a1618] border-[#e56b6f]/50 text-[#f5b7b9]"
              : "bg-[#1f1f23]/95 border-[#3a3a40] text-[#f2f2f3]"
            }`}
        >
          {toast.text}
        </div>
      )}

      {/* 清空 / 删除影响范围确认弹窗 */}
      {confirmDialog && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            ref={modalBoxRef}
            className="w-full max-w-sm rounded-[10px] bg-[#19191b] border border-[#333338] shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-start gap-3">
              <IconAlert className="w-5 h-5 text-[#E59A3C] shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <h4 className="text-[14px] font-semibold text-[#f2f2f3]">{confirmDialog.title}</h4>
                <p className="text-[12px] text-[#a1a1aa] leading-relaxed">
                  {confirmDialog.description}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                autoFocus
                onClick={() => setConfirmDialog(null)}
                className="h-8 px-3.5 rounded-[6px] bg-[#242428] hover:bg-[#2f2f35] text-[13px] text-[#d4d4d8] transition-[background-color] duration-150"
              >
                取消
              </button>
              <button
                onClick={confirmDialog.onConfirm}
                className="h-8 px-4 rounded-[6px] bg-[#e56b6f] hover:bg-[#eb7d81] text-[13px] font-medium text-[#111113] transition-[background-color] duration-150"
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 单角色导出成功弹窗 */}
      {exportDone && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            ref={modalBoxRef}
            className="w-full max-w-md rounded-[10px] bg-[#19191b] border border-[#333338] shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2.5">
                <IconCheckCircle className="w-5 h-5 text-[#E59A3C] shrink-0" />
                <div>
                  <h4 className="text-[14px] font-semibold text-[#f2f2f3]">成片已导出</h4>
                  <p className="text-[12px] text-[#a1a1aa] mt-0.5 tabular-nums">
                    渲染耗时 {exportDone.elapsedMs} ms
                  </p>
                </div>
              </div>
              <button
                onClick={() => setExportDone(null)}
                className="w-7 h-7 rounded-[5px] hover:bg-[#26262b] text-[#a1a1aa] flex items-center justify-center"
              >
                <IconClose className="w-4 h-4" />
              </button>
            </div>

            <div className="py-3 border-y border-[#26262a] text-[12px] space-y-1.5 tabular-nums">
              <div className="flex justify-between">
                <span className="text-[#a1a1aa]">像素尺寸</span>
                <span className="text-[#f2f2f3]">
                  {exportDone.width} × {exportDone.height} px
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#a1a1aa]">文件体积</span>
                <span className="text-[#f2f2f3]">
                  {(exportDone.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB
                </span>
              </div>
              {exportDone.pointsCharged !== undefined && (
                <div className="flex justify-between">
                  <span className="text-[#a1a1aa]">积分消耗</span>
                  <span className="text-[#E59A3C]">
                    -{exportDone.pointsCharged} 积分（剩余 {exportDone.balanceAfter ?? "-"} 积分）
                  </span>
                </div>
              )}
              <div className="pt-1.5 text-[#8e8e96] break-all">{exportDone.outputPath}</div>
            </div>

            <div className="flex gap-2 justify-end">
              <button
                onClick={() => setExportDone(null)}
                className="h-8 px-3.5 rounded-[6px] bg-[#242428] hover:bg-[#2e2e34] text-[13px] text-[#d4d4d8]"
              >
                继续编辑
              </button>
              <button
                onClick={() => {
                  void revealInFolderRust(exportDone.outputPath);
                  setExportDone(null);
                }}
                className="h-8 px-4 rounded-[6px] bg-[#f4f4f5] hover:bg-[#ffffff] text-[13px] font-semibold text-[#111113] flex items-center gap-1.5"
              >
                <IconFolderImport className="w-4 h-4" />
                <span>打开所在目录</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 多角色批量导出成功弹窗 */}
      {batchExportDone && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            ref={modalBoxRef}
            className="w-full max-w-lg rounded-[10px] bg-[#19191b] border border-[#333338] shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2.5">
                <IconCheckCircle className="w-5 h-5 text-[#E59A3C] shrink-0" />
                <div>
                  <h4 className="text-[14px] font-semibold text-[#f2f2f3] tabular-nums">
                    已完成 {batchExportDone.items.length} 个角色批量导出
                  </h4>
                  <p className="text-[12px] text-[#a1a1aa] mt-0.5 tabular-nums">
                    总耗时 {(batchExportDone.totalElapsedMs / 1000).toFixed(2)} 秒
                    {batchExportDone.pointsCharged !== undefined && (
                      <span className="ml-2 text-[#E59A3C]">
                        · 共消耗 {batchExportDone.pointsCharged} 积分（剩余{" "}
                        {batchExportDone.balanceAfter ?? "-"} 积分）
                      </span>
                    )}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setBatchExportDone(null)}
                className="w-7 h-7 rounded-[5px] hover:bg-[#26262b] text-[#a1a1aa] flex items-center justify-center"
              >
                <IconClose className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-56 overflow-y-auto py-2 border-y border-[#26262a] text-[12px] divide-y divide-[#242428] tabular-nums">
              {batchExportDone.items.map((item) => (
                <div
                  key={item.result.outputPath}
                  className="py-2 flex items-center justify-between gap-2"
                >
                  <span className="text-[#f2f2f3] font-medium truncate">{item.characterName}</span>
                  <span className="text-[#a1a1aa] shrink-0">
                    {item.result.width}×{item.result.height} ·{" "}
                    {(item.result.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB
                  </span>
                </div>
              ))}
            </div>

            <div className="flex gap-2 justify-end">
              <button
                onClick={() => setBatchExportDone(null)}
                className="h-8 px-3.5 rounded-[6px] bg-[#242428] hover:bg-[#2e2e34] text-[13px] text-[#d4d4d8]"
              >
                完成
              </button>
              <button
                onClick={() => {
                  const firstPath =
                    batchExportDone.items[0]?.result.outputPath || batchExportDone.outputDir;
                  void revealInFolderRust(firstPath);
                  setBatchExportDone(null);
                }}
                className="h-8 px-4 rounded-[6px] bg-[#f4f4f5] hover:bg-[#ffffff] text-[13px] font-semibold text-[#111113] flex items-center gap-1.5"
              >
                <IconFolderImport className="w-4 h-4" />
                <span>打开导出目录</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* MovFlow 登录 / 注册弹窗 */}
      <AuthModal
        open={authModalOpen}
        reasonHint={authReasonHint}
        onClose={() => {
          setAuthModalOpen(false);
          setAuthReasonHint(null);
        }}
        onLoggedIn={(profile) => {
          setUserProfile(profile);
          setAuthModalOpen(false);
          setAuthReasonHint(null);
          void refreshPricing();
          showToast(`欢迎回来，${profile.nickName}（当前 ${profile.pointsBalance} 积分）`);
        }}
      />

      {/* MovFlow 积分充值二维码弹窗 */}
      <RechargeModal
        open={rechargeModalOpen}
        currentBalance={userProfile?.pointsBalance ?? 0}
        requiredPoints={rechargeRequiredPoints}
        onClose={() => {
          setRechargeModalOpen(false);
          setRechargeRequiredPoints(null);
        }}
        onPaidSuccess={async () => {
          await refreshProfile();
          showToast("充值成功，积分已实时到账");
        }}
      />

      {/* 在线更新弹窗 */}
      <UpdateModal
        open={updateModalOpen}
        updateInfo={updateInfo}
        onClose={() => {
          if (!updateInfo?.forceUpdate) {
            setUpdateModalOpen(false);
          }
        }}
      />

      {/* 产品使用手册弹窗 */}
      <HelpManualModal
        open={helpModalOpen}
        appVersion={appVersion}
        modKeyLabel={MOD_KEY_LABEL}
        templates={visibleTemplates}
        pricingMap={pricingMap}
        onClose={() => setHelpModalOpen(false)}
      />
    </div>
  );
}
