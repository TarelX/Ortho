import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Coins,
  CreditCard,
  ExternalLink,
  Monitor,
  RefreshCw,
  X,
} from "lucide-react";
import QRCode from "qrcode";
import { RechargeListRes, RechargeOrderRes, RechargeTier } from "../types";
import {
  platformCloseCashierWindowRust,
  platformCreateRechargeOrderRust,
  platformGetRechargeListRust,
  platformOpenCashierWindowRust,
  platformQueryOrderStatusRust,
} from "../lib/tauriBridge";
import { IconCheckCircle, IconSpinner } from "./Icons";

interface Props {
  open: boolean;
  currentBalance: number;
  requiredPoints?: number | null;
  onClose: () => void;
  onPaidSuccess: () => Promise<void> | void;
}

function formatYuan(cent: number): string {
  const yuan = cent / 100;
  return Number.isInteger(yuan) ? String(yuan) : yuan.toFixed(2);
}

/** 过滤后台占位符标签（如 "-", "—", "无"） */
function getValidTierBadge(tier: RechargeTier): string | null {
  const raw = (tier.tag || "").trim();
  const meaningless = ["", "-", "--", "—", "无", "none", "null", "undefined"];
  if (raw && !meaningless.includes(raw.toLowerCase())) {
    return raw;
  }
  if ((tier.bonusPoints ?? 0) > 0) {
    return `赠 ${tier.bonusPoints}`;
  }
  return null;
}

export const RechargeModal: React.FC<Props> = ({
  open,
  currentBalance,
  requiredPoints,
  onClose,
  onPaidSuccess,
}) => {
  const [loadingList, setLoadingList] = useState(false);
  const [rechargeInfo, setRechargeInfo] = useState<RechargeListRes | null>(null);
  const [selectedConfigId, setSelectedConfigId] = useState<string | "custom" | null>(null);
  const [customYuanText, setCustomYuanText] = useState<string>("");

  const [creating, setCreating] = useState(false);
  const [order, setOrder] = useState<RechargeOrderRes | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [paidSuccess, setPaidSuccess] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pollTimerRef = useRef<number | null>(null);
  const queryInFlightRef = useRef(false);
  const mountedOpenRef = useRef(open);
  mountedOpenRef.current = open;

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const loadList = useCallback(async () => {
    setLoadingList(true);
    setErrorMsg(null);
    try {
      const data = await platformGetRechargeListRust();
      setRechargeInfo(data);
      const enabled = data.configList
        .filter((t) => (t.status ?? 1) === 1)
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
      if (enabled.length > 0) {
        setSelectedConfigId(enabled[0].id);
      } else if (data.customPoints && data.customPrice) {
        setSelectedConfigId("custom");
        setCustomYuanText("10");
      }
    } catch (err) {
      setErrorMsg(String(err).replace(/^AUTH_REQUIRED:/, ""));
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setOrder(null);
      setQrDataUrl(null);
      setPaidSuccess(false);
      setErrorMsg(null);
      setCustomYuanText("");
      void loadList();
    } else {
      stopPolling();
      void platformCloseCashierWindowRust();
    }
    return () => {
      stopPolling();
    };
  }, [open, loadList, stopPolling]);

  const sortedTiers = useMemo(() => {
    return [...(rechargeInfo?.configList ?? [])]
      .filter((t) => (t.status ?? 1) === 1)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  }, [rechargeInfo]);

  const supportsCustom = Boolean(
    rechargeInfo?.customPoints &&
      rechargeInfo.customPoints > 0 &&
      rechargeInfo?.customPrice &&
      rechargeInfo.customPrice > 0
  );

  const customStepPoints =
    rechargeInfo?.customPoints && rechargeInfo.customPoints > 0 ? rechargeInfo.customPoints : 15;
  const customUnitPriceCent =
    rechargeInfo?.customPrice && rechargeInfo.customPrice > 0 ? rechargeInfo.customPrice : 100;

  // 自定义金额（元）换算为后端要求的 customStepPoints 整数倍积分
  const customComputed = useMemo(() => {
    if (!supportsCustom) return { valid: false, yuan: 0, amountCent: 0, points: 0 };
    const yuan = parseInt(customYuanText, 10);
    if (!Number.isFinite(yuan) || yuan <= 0) {
      return { valid: false, yuan: 0, amountCent: 0, points: 0 };
    }
    const rawCent = yuan * 100;
    if (rawCent % customUnitPriceCent !== 0) {
      return { valid: false, yuan, amountCent: 0, points: 0 };
    }
    const units = rawCent / customUnitPriceCent;
    return {
      valid: units >= 1,
      yuan,
      amountCent: rawCent,
      points: units * customStepPoints,
    };
  }, [supportsCustom, customYuanText, customUnitPriceCent, customStepPoints]);

  const selectedTier = useMemo(
    () =>
      selectedConfigId && selectedConfigId !== "custom"
        ? sortedTiers.find((t) => t.id === selectedConfigId) ?? null
        : null,
    [selectedConfigId, sortedTiers]
  );

  const activeSummary = useMemo(() => {
    if (selectedConfigId === "custom") {
      return {
        valid: customComputed.valid,
        amountCent: customComputed.amountCent,
        points: customComputed.points,
      };
    }
    if (selectedTier) {
      return {
        valid: true,
        amountCent: selectedTier.amount,
        points: selectedTier.points + (selectedTier.bonusPoints || 0),
      };
    }
    return { valid: false, amountCent: 0, points: 0 };
  }, [selectedConfigId, customComputed, selectedTier]);

  const checkOrderPaid = useCallback(
    async (orderNo: string, manual = false) => {
      if (queryInFlightRef.current && !manual) return;
      queryInFlightRef.current = true;
      if (manual) {
        setCheckingStatus(true);
        setErrorMsg(null);
      }
      try {
        const st = await platformQueryOrderStatusRust(orderNo);
        if (!mountedOpenRef.current) return;
        if (st.payStatus === 1) {
          stopPolling();
          await platformCloseCashierWindowRust();
          setPaidSuccess(true);
          await onPaidSuccess();
        } else if (st.payStatus === 2 || st.payStatus === 3) {
          stopPolling();
          setErrorMsg("该笔支付订单已关闭或超时，请重新发起充值");
        } else if (manual) {
          setErrorMsg("尚未检测到支付到账，请完成支付后稍候再试");
        }
      } catch (err) {
        if (manual && mountedOpenRef.current) {
          setErrorMsg(String(err));
        }
      } finally {
        queryInFlightRef.current = false;
        if (manual && mountedOpenRef.current) {
          setCheckingStatus(false);
        }
      }
    },
    [onPaidSuccess, stopPolling]
  );

  useEffect(() => {
    if (!open || !order || paidSuccess) {
      stopPolling();
      return;
    }
    stopPolling();
    pollTimerRef.current = window.setInterval(() => {
      void checkOrderPaid(order.orderNo, false);
    }, 2200);
    return () => stopPolling();
  }, [open, order, paidSuccess, checkOrderPaid, stopPolling]);

  if (!open) return null;

  const handleCreateOrder = async () => {
    setErrorMsg(null);
    if (selectedConfigId === null) {
      setErrorMsg("请选择充值套餐");
      return;
    }
    let payload: { configId?: string; points?: number } = {};
    if (selectedConfigId === "custom") {
      if (!customComputed.valid || customComputed.points <= 0) {
        const minYuan = formatYuan(customUnitPriceCent);
        setErrorMsg(`请输入 ${minYuan} 元的正整数倍金额`);
        return;
      }
      payload = { points: customComputed.points };
    } else {
      payload = { configId: selectedConfigId };
    }

    setCreating(true);
    try {
      const created = await platformCreateRechargeOrderRust(payload);
      setOrder(created);
      const dataUrl = await QRCode.toDataURL(created.counterUrl, {
        width: 224,
        margin: 2,
        color: { dark: "#111113", light: "#ffffff" },
      });
      setQrDataUrl(dataUrl);
    } catch (err) {
      setErrorMsg(String(err).replace(/^AUTH_REQUIRED:/, ""));
    } finally {
      setCreating(false);
    }
  };

  const handleOpenCashierWindow = async () => {
    if (!order?.counterUrl) return;
    setErrorMsg(null);
    try {
      await platformOpenCashierWindowRust(order.counterUrl);
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const handleOpenInBrowser = async () => {
    if (!order?.counterUrl) return;
    setErrorMsg(null);
    try {
      await openUrl(order.counterUrl);
    } catch (err) {
      setErrorMsg(`打开浏览器失败：${String(err)}`);
    }
  };

  const shortfall =
    requiredPoints && requiredPoints > currentBalance ? requiredPoints - currentBalance : 0;

  const gridColsClass = sortedTiers.length === 4 || sortedTiers.length === 2 ? "grid-cols-2" : "grid-cols-3";

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[6px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !creating) onClose();
      }}
    >
      <div className="relative w-full max-w-[520px] rounded-[20px] studio-modal-card overflow-hidden">
        {/* 顶部微光氛围 */}
        <div
          className="pointer-events-none absolute -top-24 left-12 w-60 h-40 rounded-full blur-3xl opacity-16"
          style={{ background: "radial-gradient(circle, #E59A3C 0%, transparent 72%)" }}
        />

        {/* 顶部标题栏 */}
        <div className="relative px-6 pt-5 pb-4 border-b border-white/[0.07] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-[12px] bg-[#E59A3C]/14 border border-[#E59A3C]/30 flex items-center justify-center text-[#E59A3C]">
              <Coins className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-[17px] font-semibold text-white tracking-tight">积分充值</h2>
              <div className="flex items-center gap-2 mt-0.5 text-[12px] text-[#9a9aa3] tabular-nums">
                <span>
                  当前可用{" "}
                  <strong className="text-[#f5c27b] font-semibold">
                    {currentBalance.toLocaleString()}
                  </strong>{" "}
                  积分
                </span>
                {shortfall > 0 && (
                  <span className="px-1.5 py-0.5 rounded-[5px] bg-[#e56b6f]/15 text-[#fca5a5] text-[11px]">
                    导出还差 {shortfall} 积分
                  </span>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭充值窗口"
            className="w-8 h-8 rounded-full bg-white/[0.04] hover:bg-white/[0.1] text-[#8e8e96] hover:text-white flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative px-6 py-5 space-y-4">
          {/* 紧凑居中错误提示胶囊（避免整行大面积空红条） */}
          {errorMsg && (
            <div className="flex justify-center">
              <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[10px] bg-[#e56b6f]/14 border border-[#e56b6f]/35 text-[12px] text-[#fca5a5] max-w-full">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 text-[#f87171]" />
                <span className="break-all">{errorMsg}</span>
              </div>
            </div>
          )}

          {paidSuccess ? (
            <div className="py-8 flex flex-col items-center text-center space-y-3">
              <div className="w-14 h-14 rounded-full bg-[#4ade80]/15 border border-[#4ade80]/35 flex items-center justify-center">
                <IconCheckCircle className="w-8 h-8 text-[#4ade80]" />
              </div>
              <div className="text-[17px] font-semibold text-white">充值成功，积分已到账</div>
              <p className="text-[13px] text-[#a1a1aa] tabular-nums">
                最新余额：
                <span className="text-[#f5c27b] font-semibold">
                  {currentBalance.toLocaleString()} 积分
                </span>
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-3 h-10 px-7 rounded-[11px] bg-gradient-to-b from-[#f0aa4c] to-[#d9892a] hover:from-[#f5b45c] hover:to-[#e09334] text-[#121214] text-[13px] font-semibold shadow-[0_8px_24px_rgba(229,154,60,0.28)]"
              >
                返回继续导出
              </button>
            </div>
          ) : order ? (
            /* ========== 二维码支付界面 ========== */
            <div className="flex flex-col items-center">
              <div className="flex items-center gap-3 text-[12px] text-[#a1a1aa] mb-4">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/[0.06]">
                  <span className="w-2 h-2 rounded-full bg-[#07c160]" />
                  微信支付
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/[0.06]">
                  <span className="w-2 h-2 rounded-full bg-[#1677ff]" />
                  支付宝
                </span>
              </div>

              <div className="relative p-3.5 rounded-[18px] bg-white shadow-[0_18px_48px_rgba(0,0,0,0.55),0_0_0_1px_rgba(255,255,255,0.15)]">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt="支付二维码"
                    className="w-[208px] h-[208px] block rounded-[6px]"
                  />
                ) : (
                  <div className="w-[208px] h-[208px] flex items-center justify-center text-[#52525b] text-[12px]">
                    生成二维码中...
                  </div>
                )}
              </div>

              <div className="mt-4 text-center tabular-nums">
                <div className="flex items-baseline justify-center gap-1 text-[#f5c27b]">
                  <span className="text-[14px] font-medium">¥</span>
                  <span className="text-[28px] font-bold leading-none tracking-tight">
                    {formatYuan(order.payAmount)}
                  </span>
                </div>
                <div className="mt-1.5 text-[11px] text-[#71717a]">订单号 {order.orderNo}</div>
                <div className="mt-2.5 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#E59A3C]/10 border border-[#E59A3C]/25 text-[12px] text-[#f5c27b]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#E59A3C] animate-pulse" />
                  <span>等待支付完成，付款后自动到账</span>
                </div>
              </div>

              <div className="w-full mt-5 pt-4 border-t border-white/[0.07] space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleOpenCashierWindow}
                    className="h-9 rounded-[10px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.06] text-[12px] text-[#d4d4d8] flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Monitor className="w-3.5 h-3.5 text-[#a1a1aa]" />
                    <span>内置收银台打开</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenInBrowser}
                    className="h-9 rounded-[10px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.06] text-[12px] text-[#d4d4d8] flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#a1a1aa]" />
                    <span>默认浏览器打开</span>
                  </button>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      stopPolling();
                      void platformCloseCashierWindowRust();
                      setOrder(null);
                      setQrDataUrl(null);
                      setErrorMsg(null);
                    }}
                    className="h-9 px-4 rounded-[10px] bg-transparent hover:bg-white/[0.05] border border-white/[0.08] text-[12px] text-[#a1a1aa] hover:text-white flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>更换套餐</span>
                  </button>
                  <button
                    type="button"
                    disabled={checkingStatus}
                    onClick={() => void checkOrderPaid(order.orderNo, true)}
                    className="flex-1 h-9 rounded-[10px] bg-gradient-to-b from-[#f0aa4c] to-[#d9892a] hover:from-[#f5b45c] hover:to-[#e09334] disabled:opacity-50 text-[12px] text-[#121214] font-semibold flex items-center justify-center gap-1.5 transition-all"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? "animate-spin" : ""}`} />
                    <span>{checkingStatus ? "查询支付状态中..." : "我已完成支付，刷新余额"}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : loadingList ? (
            <div className="py-12 flex items-center justify-center gap-2 text-[13px] text-[#a1a1aa]">
              <IconSpinner className="w-4 h-4 text-[#E59A3C]" />
              <span>正在加载充值套餐...</span>
            </div>
          ) : (
            /* ========== 参照图 4 效果图的极简居中档位 + 内联自定义金额条 ========== */
            <div className="space-y-4">
              {/* 副标题行：左「选择充值套餐」 + 右汇率 */}
              <div className="flex items-center justify-between text-[13px]">
                <span className="font-medium text-[#e4e4e7]">选择充值套餐</span>
                {supportsCustom && (
                  <span className="text-[12px] text-[#8e8e96] tabular-nums">
                    ¥{formatYuan(customUnitPriceCent)} = {customStepPoints} 积分
                  </span>
                )}
              </div>

              {/* 居中对称 3×2 套餐卡片网格 */}
              <div className={`grid ${gridColsClass} gap-3`}>
                {sortedTiers.map((tier) => {
                  const active = selectedConfigId === tier.id;
                  const totalPts = tier.points + (tier.bonusPoints || 0);
                  const badge = getValidTierBadge(tier);
                  return (
                    <button
                      key={tier.id}
                      type="button"
                      onClick={() => {
                        setSelectedConfigId(tier.id);
                        setErrorMsg(null);
                      }}
                      className={`relative rounded-[13px] px-3 py-4 flex flex-col items-center justify-center text-center transition-all duration-150 ${
                        active
                          ? "bg-gradient-to-b from-[#E59A3C]/22 to-[#E59A3C]/8 border border-[#E59A3C]/85 shadow-[0_0_0_1px_rgba(229,154,60,0.22),0_10px_24px_rgba(0,0,0,0.35)]"
                          : "bg-white/[0.035] hover:bg-white/[0.065] border border-white/[0.08] hover:border-white/[0.16]"
                      }`}
                    >
                      {badge && (
                        <span className="absolute -top-2 left-2.5 px-2 py-0.5 rounded-full bg-gradient-to-r from-[#f0aa4c] to-[#e08b28] text-[#121214] text-[10px] font-semibold shadow-sm">
                          {badge}
                        </span>
                      )}
                      {active && (
                        <span className="absolute top-2 right-2 w-[18px] h-[18px] rounded-full bg-[#f0aa4c] text-[#121214] flex items-center justify-center shadow-sm">
                          <Check className="w-2.5 h-2.5 stroke-[3.2]" />
                        </span>
                      )}

                      <div className="flex items-baseline justify-center gap-1 tabular-nums">
                        <span className="text-[20px] font-bold text-white tracking-tight leading-none">
                          {totalPts.toLocaleString()}
                        </span>
                        <span className="text-[11.5px] text-[#9a9aa3]">积分</span>
                      </div>

                      <div
                        className={`mt-2 text-[15px] font-semibold tabular-nums leading-none ${
                          active ? "text-[#f5b855]" : "text-[#c8c8d0]"
                        }`}
                      >
                        ¥{formatYuan(tier.amount)}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* 整行内联式「自定义金额 | 请输入充值金额 | 元」（与图 4 一致） */}
              {supportsCustom && (
                <div
                  onClick={() => {
                    setSelectedConfigId("custom");
                    setErrorMsg(null);
                  }}
                  className={`h-12 px-4 rounded-[12px] flex items-center gap-3 cursor-text transition-all duration-150 ${
                    selectedConfigId === "custom"
                      ? "bg-[#E59A3C]/10 border border-[#E59A3C]/75 shadow-[0_0_0_3px_rgba(229,154,60,0.12)]"
                      : "bg-white/[0.04] hover:bg-white/[0.06] border border-white/[0.09]"
                  }`}
                >
                  <span className="shrink-0 text-[13px] font-medium text-[#e4e4e7]">自定义金额</span>
                  <span className="w-px h-4 bg-white/[0.16] shrink-0" />
                  <input
                    type="text"
                    inputMode="numeric"
                    value={customYuanText}
                    onFocus={() => {
                      setSelectedConfigId("custom");
                      setErrorMsg(null);
                    }}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/[^\d]/g, "").slice(0, 6);
                      setSelectedConfigId("custom");
                      setCustomYuanText(digits);
                      setErrorMsg(null);
                    }}
                    placeholder="请输入充值金额"
                    className="flex-1 min-w-0 bg-transparent border-0 outline-none text-[13.5px] text-white placeholder:text-[#71717a] tabular-nums"
                  />
                  {selectedConfigId === "custom" && customComputed.valid && (
                    <span className="shrink-0 text-[11.5px] text-[#f5c27b] tabular-nums">
                      = {customComputed.points.toLocaleString()} 积分
                    </span>
                  )}
                  <span className="shrink-0 text-[13px] text-[#a1a1aa]">元</span>
                </div>
              )}

              {/* 底部高质感结算栏 */}
              <div className="pt-3.5 border-t border-white/[0.07] flex items-center justify-between gap-4">
                <div className="tabular-nums">
                  <div className="text-[12px] text-[#9a9aa3]">
                    预计到账{" "}
                    <strong className="text-white font-semibold">
                      {activeSummary.valid ? activeSummary.points.toLocaleString() : "--"}
                    </strong>{" "}
                    积分
                  </div>
                  <div className="mt-1 flex items-baseline gap-1 text-[#f5b855]">
                    <span className="text-[13px] font-medium text-[#d4d4d8]">应付</span>
                    <span className="text-[15px] font-bold">¥</span>
                    <span className="text-[24px] font-bold leading-none tracking-tight">
                      {activeSummary.valid ? formatYuan(activeSummary.amountCent) : "--"}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={creating || !activeSummary.valid}
                  onClick={handleCreateOrder}
                  className="h-11 px-8 rounded-[12px] bg-gradient-to-b from-[#f3b256] to-[#dc8d2c] hover:from-[#f7bd68] hover:to-[#e59736] active:scale-[0.99] disabled:opacity-45 text-[#121214] text-[14px] font-semibold shadow-[0_8px_24px_rgba(229,154,60,0.3),inset_0_1px_0_rgba(255,255,255,0.35)] flex items-center justify-center gap-2 transition-all"
                >
                  {creating ? (
                    <IconSpinner className="w-4 h-4 text-[#121214]" />
                  ) : (
                    <CreditCard className="w-4 h-4" />
                  )}
                  <span>{creating ? "创建订单中..." : "立即支付"}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
