import React, { useCallback, useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  User,
  X,
} from "lucide-react";
import { CaptchaImageRes, PlatformUserProfile } from "../types";
import {
  platformGetCaptchaRust,
  platformLoginPasswordRust,
  platformLoginSmsRust,
  platformSendLoginSmsRust,
} from "../lib/tauriBridge";
import { BrandMark, IconSpinner } from "./Icons";
import loginSheet9Img from "../assets/showcase/login-sheet-9.jpg";
import loginSheet10Img from "../assets/showcase/login-sheet-10.jpg";
import loginSheetTriClassicImg from "../assets/showcase/login-sheet-tri-classic.jpg";
import loginSheetTriProImg from "../assets/showcase/login-sheet-tri-pro.jpg";

interface Props {
  open: boolean;
  reasonHint?: string | null;
  /** 独立全屏登录门禁模式（未登录拦截主界面，不可关闭） */
  standalone?: boolean;
  appVersion?: string;
  onClose: () => void;
  onLoggedIn: (profile: PlatformUserProfile) => void;
}

interface SlotTag {
  label: string;
  left: string;
  top: string;
  compact?: boolean;
}

interface ShowcaseSlide {
  id: string;
  title: string;
  image: string;
  aspectRatio: string;
  slotLabels: SlotTag[];
}

const SHOWCASE_SLIDES: ShowcaseSlide[] = [
  {
    id: "sheet-9",
    title: "九格角色设定",
    image: loginSheet9Img,
    aspectRatio: "1 / 1",
    slotLabels: [
      { label: "正面大特写", left: "0%", top: "0%" },
      { label: "全身·正面", left: "43%", top: "0%", compact: true },
      { label: "全身·右90°", left: "57.25%", top: "0%", compact: true },
      { label: "全身·左90°", left: "71.5%", top: "0%", compact: true },
      { label: "全身·背面", left: "85.75%", top: "0%", compact: true },
      { label: "特写·右45°", left: "0%", top: "64%" },
      { label: "特写·左45°", left: "25%", top: "64%" },
      { label: "特写·左90°", left: "50%", top: "64%" },
      { label: "特写·右90°", left: "75%", top: "64%" },
    ],
  },
  {
    id: "sheet-10",
    title: "十格全视角",
    image: loginSheet10Img,
    aspectRatio: "1 / 1",
    slotLabels: [
      { label: "正面大特写", left: "0%", top: "0%" },
      { label: "全身·正面", left: "38%", top: "0%", compact: true },
      { label: "全身·45°侧", left: "53.5%", top: "0%", compact: true },
      { label: "全身·90°侧", left: "69%", top: "0%", compact: true },
      { label: "全身·背面", left: "84.5%", top: "0%", compact: true },
      { label: "特写·右45°", left: "0%", top: "65%", compact: true },
      { label: "特写·左45°", left: "20%", top: "65%", compact: true },
      { label: "特写·右90°", left: "40%", top: "65%", compact: true },
      { label: "特写·左90°", left: "60%", top: "65%", compact: true },
      { label: "特写·后脑", left: "80%", top: "65%", compact: true },
    ],
  },
  {
    id: "tri-classic",
    title: "全身三视图",
    image: loginSheetTriClassicImg,
    aspectRatio: "1 / 1",
    slotLabels: [
      { label: "全身·正面", left: "0%", top: "0%" },
      { label: "全身·侧面90°", left: "33.33%", top: "0%" },
      { label: "全身·背面", left: "66.67%", top: "0%" },
    ],
  },
  {
    id: "tri-pro",
    title: "三视图＋特写",
    image: loginSheetTriProImg,
    aspectRatio: "1 / 1",
    slotLabels: [
      { label: "正面大特写", left: "0%", top: "0%" },
      { label: "全身·正面", left: "37%", top: "0%", compact: true },
      { label: "全身·侧面90°", left: "58%", top: "0%", compact: true },
      { label: "全身·背面", left: "79%", top: "0%", compact: true },
    ],
  },
];

const AUTOPLAY_INTERVAL_MS = 8000;

export const AuthModal: React.FC<Props> = ({
  open,
  reasonHint,
  standalone = false,
  appVersion = "1.0.0",
  onClose,
  onLoggedIn,
}) => {
  const [mode, setMode] = useState<"sms" | "password">("sms");

  // 短信登录表单
  const [phone, setPhone] = useState("");
  const [captcha, setCaptcha] = useState<CaptchaImageRes | null>(null);
  const [captchaCode, setCaptchaCode] = useState("");
  const [smsCode, setSmsCode] = useState("");
  const [countdown, setCountdown] = useState(0);
  const [sendingSms, setSendingSms] = useState(false);

  // 密码登录表单
  const [account, setAccount] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [loadingCaptcha, setLoadingCaptcha] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 左侧作品画布轮播状态
  const [slideIdx, setSlideIdx] = useState(0);
  const [showcaseHovered, setShowcaseHovered] = useState(false);
  const [windowFocused, setWindowFocused] = useState(true);

  const loadCaptcha = useCallback(async () => {
    setLoadingCaptcha(true);
    try {
      const res = await platformGetCaptchaRust();
      setCaptcha(res);
      setCaptchaCode("");
    } catch (err) {
      setErrorMsg(`图形验证码加载失败：${String(err)}`);
    } finally {
      setLoadingCaptcha(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setErrorMsg(null);
      if (mode === "sms") {
        void loadCaptcha();
      }
    }
  }, [open, mode, loadCaptcha]);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setTimeout(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown]);

  // 监听窗口焦点与页面可见性，失焦时暂停自动轮播
  useEffect(() => {
    if (!open || !standalone) return;
    const onFocus = () => setWindowFocused(true);
    const onBlur = () => setWindowFocused(false);
    const onVis = () => setWindowFocused(!document.hidden);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [open, standalone]);

  // 每 8 秒平滑淡入淡出切换（悬停或窗口失焦时暂停）
  useEffect(() => {
    if (!open || !standalone || SHOWCASE_SLIDES.length <= 1) return;
    if (showcaseHovered || !windowFocused) return;
    const timer = window.setTimeout(() => {
      setSlideIdx((prev) => (prev + 1) % SHOWCASE_SLIDES.length);
    }, AUTOPLAY_INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [open, standalone, showcaseHovered, windowFocused, slideIdx]);

  if (!open) return null;

  const handlePrevSlide = () => {
    setSlideIdx((prev) => (prev - 1 + SHOWCASE_SLIDES.length) % SHOWCASE_SLIDES.length);
  };

  const handleNextSlide = () => {
    setSlideIdx((prev) => (prev + 1) % SHOWCASE_SLIDES.length);
  };

  const handleSendSms = async () => {
    setErrorMsg(null);
    const trimmedPhone = phone.trim();
    if (!/^1[3-9]\d{9}$/.test(trimmedPhone)) {
      setErrorMsg("请输入正确的 11 位中国大陆手机号");
      return;
    }
    if (!captcha?.imageCodeId || !captchaCode.trim()) {
      setErrorMsg("请先输入图形验证码");
      return;
    }
    setSendingSms(true);
    try {
      await platformSendLoginSmsRust(trimmedPhone, captcha.imageCodeId, captchaCode.trim());
      setCountdown(60);
    } catch (err) {
      setErrorMsg(String(err));
      void loadCaptcha();
    } finally {
      setSendingSms(false);
    }
  };

  const handleSubmitSms = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmedPhone = phone.trim();
    if (!/^1[3-9]\d{9}$/.test(trimmedPhone)) {
      setErrorMsg("请输入正确的 11 位中国大陆手机号");
      return;
    }
    if (!smsCode.trim()) {
      setErrorMsg("请输入短信验证码");
      return;
    }
    setSubmitting(true);
    try {
      const profile = await platformLoginSmsRust(trimmedPhone, smsCode.trim());
      onLoggedIn(profile);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!account.trim()) {
      setErrorMsg("请输入手机号或邮箱");
      return;
    }
    if (!password) {
      setErrorMsg("请输入登录密码");
      return;
    }
    setSubmitting(true);
    try {
      const profile = await platformLoginPasswordRust(account.trim(), password);
      onLoggedIn(profile);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setSubmitting(false);
    }
  };

  /* 右侧登录卡片：保持现有样式、尺寸、交互和登录逻辑不变 */
  const loginCard = (
    <div className="relative w-[392px] max-w-[92vw] shrink-0 rounded-[20px] studio-modal-card overflow-hidden">
      {/* 顶部柔和暖光高光 */}
      <div
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[260px] h-[140px] rounded-full blur-3xl opacity-[0.16]"
        style={{ background: "radial-gradient(circle, #E59A3C 0%, transparent 72%)" }}
      />

      {!standalone && (
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          aria-label="关闭登录窗口"
          className="absolute right-[16px] top-[16px] z-10 w-[32px] h-[32px] rounded-full bg-white/[0.05] hover:bg-white/[0.11] text-[#A3A3A8] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-[16px] h-[16px]" />
        </button>
      )}

      <div className="relative px-[30px] pt-[34px] pb-[28px]">
        {/* 居中品牌徽标与标题 */}
        <div className="flex flex-col items-center text-center mb-[24px]">
          <div className="w-[52px] h-[52px] mb-[14px] rounded-[14px] bg-[#1F1F24] border border-white/[0.1] shadow-[0_10px_24px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.1)] flex items-center justify-center">
            <BrandMark className="w-[34px] h-[34px]" />
          </div>
          <h2 className="text-[20px] leading-[28px] font-semibold tracking-tight text-[#F2F2F2]">
            构面 · Ortho
          </h2>
          <p className="text-[13px] leading-[19px] text-[#A3A3A8] mt-[4px]">
            使用 MovFlow 账号登录
          </p>
        </div>

        {reasonHint && (
          <div className="mb-[16px] px-[12px] py-[10px] rounded-[10px] bg-[#E59A3C]/10 border border-[#E59A3C]/30 text-[12.5px] leading-[18px] text-[#f5c27b] text-center">
            {reasonHint}
          </div>
        )}

        {/* 精致分段切换 */}
        <div className="grid grid-cols-2 p-[4px] mb-[20px] rounded-[11px] bg-white/[0.04] border border-white/[0.07]">
          <button
            type="button"
            onClick={() => {
              setMode("sms");
              setErrorMsg(null);
            }}
            className={`h-[34px] rounded-[8px] text-[13px] font-medium transition-all duration-150 cursor-pointer ${
              mode === "sms"
                ? "bg-white/[0.12] text-[#F2F2F2] shadow-[0_2px_8px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.1)]"
                : "text-[#8E8E96] hover:text-[#D4D4D8]"
            }`}
          >
            验证码登录
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("password");
              setErrorMsg(null);
            }}
            className={`h-[34px] rounded-[8px] text-[13px] font-medium transition-all duration-150 cursor-pointer ${
              mode === "password"
                ? "bg-white/[0.12] text-[#F2F2F2] shadow-[0_2px_8px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.1)]"
                : "text-[#8E8E96] hover:text-[#D4D4D8]"
            }`}
          >
            密码登录
          </button>
        </div>

        {errorMsg && (
          <div className="mb-[14px] px-[12px] py-[10px] rounded-[10px] bg-[#e56b6f]/12 border border-[#e56b6f]/30 text-[12.5px] leading-[18px] text-[#fca5a5] break-words">
            {errorMsg.replace(/^AUTH_REQUIRED:/, "")}
          </div>
        )}

        {/* 固定最小高度容器，切换方式时卡片高度与内部位置零跳动 */}
        <div className="min-h-[266px] flex flex-col">
          {mode === "sms" ? (
            <form onSubmit={handleSubmitSms} className="space-y-[12px]">
              <div className="studio-input-shell h-[44px] rounded-[10px] px-[14px] flex items-center gap-[10px]">
                <Smartphone className="w-[16px] h-[16px] text-[#8A8A91] shrink-0" />
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="手机号"
                  maxLength={11}
                  autoComplete="tel"
                  className="flex-1 min-w-0 bg-transparent border-0 outline-none text-[14px] text-[#F2F2F2] placeholder:text-[#787882]"
                />
              </div>

              <div className="studio-input-shell h-[44px] rounded-[10px] pl-[14px] pr-[6px] flex items-center gap-[10px]">
                <ShieldCheck className="w-[16px] h-[16px] text-[#8A8A91] shrink-0" />
                <input
                  type="text"
                  value={captchaCode}
                  onChange={(e) => setCaptchaCode(e.target.value)}
                  placeholder="图形验证码"
                  maxLength={8}
                  className="flex-1 min-w-0 bg-transparent border-0 outline-none text-[14px] text-[#F2F2F2] placeholder:text-[#787882]"
                />
                <button
                  type="button"
                  onClick={loadCaptcha}
                  disabled={loadingCaptcha}
                  title="点击刷新图形验证码"
                  className="relative h-[32px] w-[96px] shrink-0 rounded-[7px] bg-[#2a2a30] overflow-hidden flex items-center justify-center group cursor-pointer"
                >
                  {captcha?.image ? (
                    <>
                      <img
                        src={`data:image/jpeg;base64,${captcha.image}`}
                        alt="图形验证码"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <RefreshCw className="w-[14px] h-[14px] text-white" />
                      </span>
                    </>
                  ) : (
                    <RefreshCw
                      className={`w-[14px] h-[14px] text-[#a1a1aa] ${loadingCaptcha ? "animate-spin" : ""}`}
                    />
                  )}
                </button>
              </div>

              <div className="studio-input-shell h-[44px] rounded-[10px] pl-[14px] pr-[6px] flex items-center gap-[10px]">
                <KeyRound className="w-[16px] h-[16px] text-[#8A8A91] shrink-0" />
                <input
                  type="text"
                  value={smsCode}
                  onChange={(e) => setSmsCode(e.target.value)}
                  placeholder="短信验证码"
                  maxLength={8}
                  className="flex-1 min-w-0 bg-transparent border-0 outline-none text-[14px] text-[#F2F2F2] placeholder:text-[#787882]"
                />
                <button
                  type="button"
                  onClick={handleSendSms}
                  disabled={sendingSms || countdown > 0}
                  className="h-[32px] px-[12px] shrink-0 rounded-[7px] bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-45 text-[12.5px] text-[#F2F2F2] font-medium tabular-nums transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  {sendingSms ? "发送中" : countdown > 0 ? `${countdown}s` : "获取验证码"}
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-[44px] mt-[8px] rounded-[10px] bg-gradient-to-b from-[#efa94b] to-[#dc8d2d] hover:from-[#f4b35a] hover:to-[#e29636] active:scale-[0.99] disabled:opacity-50 text-[#141416] text-[14px] font-semibold shadow-[0_6px_18px_rgba(229,154,60,0.22),inset_0_1px_0_rgba(255,255,255,0.3)] flex items-center justify-center gap-[8px] transition-all cursor-pointer disabled:cursor-not-allowed"
              >
                {submitting && <IconSpinner className="w-[16px] h-[16px] text-[#141416]" />}
                <span>{submitting ? "正在登录..." : "登录"}</span>
              </button>

              <p className="pt-[4px] text-center text-[12px] leading-[18px] text-[#7A7A84]">
                首次登录将自动创建 MovFlow 账号
              </p>
            </form>
          ) : (
            <form onSubmit={handleSubmitPassword} className="space-y-[12px]">
              <div className="studio-input-shell h-[44px] rounded-[10px] px-[14px] flex items-center gap-[10px]">
                <User className="w-[16px] h-[16px] text-[#8A8A91] shrink-0" />
                <input
                  type="text"
                  value={account}
                  onChange={(e) => setAccount(e.target.value)}
                  placeholder="手机号或邮箱"
                  autoComplete="username"
                  className="flex-1 min-w-0 bg-transparent border-0 outline-none text-[14px] text-[#F2F2F2] placeholder:text-[#787882]"
                />
              </div>

              <div className="studio-input-shell h-[44px] rounded-[10px] pl-[14px] pr-[8px] flex items-center gap-[10px]">
                <Lock className="w-[16px] h-[16px] text-[#8A8A91] shrink-0" />
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="登录密码"
                  autoComplete="current-password"
                  className="flex-1 min-w-0 bg-transparent border-0 outline-none text-[14px] text-[#F2F2F2] placeholder:text-[#787882]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "隐藏密码" : "显示密码"}
                  className="w-[30px] h-[30px] rounded-[7px] hover:bg-white/[0.08] text-[#8A8A91] hover:text-[#F2F2F2] flex items-center justify-center transition-colors cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-[16px] h-[16px]" />
                  ) : (
                    <Eye className="w-[16px] h-[16px]" />
                  )}
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-[44px] mt-[8px] rounded-[10px] bg-gradient-to-b from-[#efa94b] to-[#dc8d2d] hover:from-[#f4b35a] hover:to-[#e29636] active:scale-[0.99] disabled:opacity-50 text-[#141416] text-[14px] font-semibold shadow-[0_6px_18px_rgba(229,154,60,0.22),inset_0_1px_0_rgba(255,255,255,0.3)] flex items-center justify-center gap-[8px] transition-all cursor-pointer disabled:cursor-not-allowed"
              >
                {submitting && <IconSpinner className="w-[16px] h-[16px] text-[#141416]" />}
                <span>{submitting ? "正在登录..." : "登录"}</span>
              </button>

              <p className="pt-[4px] text-center text-[12px] leading-[18px] text-[#7A7A84]">
                还没有账号？切换至「验证码登录」即可一键创建
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );

  if (standalone) {
    const activeSlide = SHOWCASE_SLIDES[slideIdx] ?? SHOWCASE_SLIDES[0];
    const hasCarousel = SHOWCASE_SLIDES.length > 1;
    const currentNum = String(slideIdx + 1).padStart(2, "0");
    const totalNum = String(SHOWCASE_SLIDES.length).padStart(2, "0");

    return (
      <div className="fixed inset-0 z-40 studio-stage-bg text-[#F4F4F5] flex flex-col justify-between select-none overflow-hidden">
        {/* 顶部极简栏 */}
        <header className="px-[40px] pt-[26px] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-[10px]">
            <BrandMark className="w-[26px] h-[26px] shrink-0" />
            <span className="text-[15px] font-medium tracking-[-0.01em] text-[#F4F4F5]">
              构面 · Ortho
            </span>
          </div>
          <span className="text-[12px] text-[#6E6E75] tabular-nums">v{appVersion}</span>
        </header>

        {/* 主体内容：左专业画布作品展示区 + 右精致登录卡片 */}
        <main className="flex-1 min-h-0 flex items-center justify-center px-[44px] py-[12px]">
          <div className="w-full max-w-[1100px] flex items-center justify-center gap-[56px] xl:gap-[80px]">
            {/* 左侧：专业画布质感作品展示区（统一左对齐，各模块等宽） */}
            <section
              className="hidden md:flex flex-col shrink-0 text-left"
              style={{ width: "min(620px, max(420px, 37.5vw), calc(100vh - 235px))" }}
              onMouseEnter={() => setShowcaseHovered(true)}
              onMouseLeave={() => setShowcaseHovered(false)}
            >
              {/* 1. 顶部产品标题 */}
              <div className="mb-[20px]">
                <h1
                  className="font-semibold tracking-[-0.02em] text-[#F4F4F5] leading-[1.24]"
                  style={{ fontSize: "clamp(23px, 1.95vw, 32px)" }}
                >
                  角色设定板工作台
                </h1>
                <p className="mt-[6px] text-[14px] leading-[20px] text-[#A1A1AA]">
                  从多角度原片，到完整角色设定。
                </p>
              </div>

              {/* 2. 专业画布容器 + 背后微弱暖色环境光 */}
              <div className="relative w-full">
                {/* 背后微弱暖色径向环境光（比画布大 ~25%，自然消散） */}
                <div
                  className="pointer-events-none absolute -inset-[25%] -z-0"
                  style={{
                    background:
                      "radial-gradient(ellipse at center, rgba(190, 125, 65, 0.10) 0%, rgba(150, 95, 45, 0.04) 45%, transparent 75%)",
                  }}
                  aria-hidden="true"
                />

                {/* 深色专业画布容器 */}
                <div
                  className="relative z-10 w-full rounded-[14px] bg-[#1C1C20] p-[12px]"
                  style={{
                    border: "1px solid rgba(255, 255, 255, 0.12)",
                    boxShadow: "0 16px 48px rgba(0, 0, 0, 0.35)",
                  }}
                >
                  {/* 固定 1:1 画布视口：不同宽高比作品均完整居中展示，切换零布局跳动 */}
                  <div className="relative w-full aspect-square rounded-[6px] overflow-hidden bg-[#141417]">
                    {SHOWCASE_SLIDES.map((slide, idx) => {
                      const isActive = idx === slideIdx;
                      return (
                        <div
                          key={slide.id}
                          aria-hidden={!isActive}
                          className={`absolute inset-0 flex items-center justify-center transition-opacity duration-[450ms] ease-in-out ${
                            isActive ? "opacity-100" : "opacity-0 pointer-events-none"
                          }`}
                        >
                          {/* 按作品原始宽高比包裹，保证四角视角标注与成片像素对齐 */}
                          <div
                            className="relative max-w-full max-h-full w-full flex items-center justify-center overflow-hidden"
                            style={{ aspectRatio: slide.aspectRatio }}
                          >
                            <img
                              src={slide.image}
                              alt={`${slide.title}示例作品`}
                              draggable={false}
                              className="w-full h-full object-cover block"
                            />
                            {/* 各画格左上角真实视角标签 */}
                            {slide.slotLabels.map((tag) => {
                              const isSquareTopLeftCorner =
                                slide.aspectRatio === "1 / 1" && tag.left === "0%" && tag.top === "0%";
                              return (
                                <span
                                  key={tag.label}
                                  style={{ left: tag.left, top: tag.top }}
                                  className={`pointer-events-none absolute rounded-[3px] bg-[#141417]/76 border border-white/[0.1] text-[#F4F4F5] leading-none whitespace-nowrap backdrop-blur-[2px] ${
                                    tag.compact
                                      ? "mt-[4px] ml-[4px] px-[3.5px] py-[2px] text-[8.5px] tracking-[-0.03em]"
                                      : isSquareTopLeftCorner
                                      ? "mt-[16px] ml-[16px] px-[6px] py-[3px] text-[10px]"
                                      : "mt-[5px] ml-[5px] px-[6px] py-[3px] text-[10px]"
                                  }`}
                                >
                                  {tag.label}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}

                    {/* 四角固定 L 形取景框定位标记（距离边缘 8px，长 14px，线宽 1.5px，轻微深色投影） */}
                    <span
                      className="pointer-events-none absolute top-[8px] left-[8px] w-[14px] h-[14px] border-t-[1.5px] border-l-[1.5px] border-white/65 drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]"
                      aria-hidden="true"
                    />
                    <span
                      className="pointer-events-none absolute top-[8px] right-[8px] w-[14px] h-[14px] border-t-[1.5px] border-r-[1.5px] border-white/65 drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]"
                      aria-hidden="true"
                    />
                    <span
                      className="pointer-events-none absolute bottom-[8px] left-[8px] w-[14px] h-[14px] border-b-[1.5px] border-l-[1.5px] border-white/65 drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]"
                      aria-hidden="true"
                    />
                    <span
                      className="pointer-events-none absolute bottom-[8px] right-[8px] w-[14px] h-[14px] border-b-[1.5px] border-r-[1.5px] border-white/65 drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]"
                      aria-hidden="true"
                    />
                  </div>
                </div>
              </div>

              {/* 3. 底部简洁作品名称 + 轮播切换控制 */}
              <div className="mt-[14px] flex items-center justify-between gap-[16px]">
                <span className="text-[15px] leading-[22px] font-semibold text-[#F4F4F5]">
                  {activeSlide.title}
                </span>

                {hasCarousel && (
                  <div className="flex items-center gap-[4px]">
                    <button
                      type="button"
                      onClick={handlePrevSlide}
                      aria-label="上一套示例作品"
                      className="w-[28px] h-[28px] rounded-[7px] bg-transparent hover:bg-white/[0.08] active:scale-95 text-[#A1A1AA] hover:text-[#F4F4F5] flex items-center justify-center transition-all cursor-pointer"
                    >
                      <ChevronLeft className="w-[15px] h-[15px]" />
                    </button>
                    <span className="px-[4px] text-[13px] leading-[20px] tabular-nums">
                      <span className="text-[#F4F4F5] font-medium">{currentNum}</span>
                      <span className="text-[#71717A]"> / {totalNum}</span>
                    </span>
                    <button
                      type="button"
                      onClick={handleNextSlide}
                      aria-label="下一套示例作品"
                      className="w-[28px] h-[28px] rounded-[7px] bg-transparent hover:bg-white/[0.08] active:scale-95 text-[#A1A1AA] hover:text-[#F4F4F5] flex items-center justify-center transition-all cursor-pointer"
                    >
                      <ChevronRight className="w-[15px] h-[15px]" />
                    </button>
                  </div>
                )}
              </div>

              {/* 4. AI 素材声明 */}
              <p className="mt-[8px] text-[12px] leading-[18px] text-[#929299] text-left">
                示例人物由 AI 生成，仅供演示
              </p>
            </section>

            {/* 右侧：精致暗黑登录卡片（原样保留） */}
            <section className="flex items-center justify-center">{loginCard}</section>
          </div>
        </main>

        {/* 底部极简留白占位，保证主体视觉垂直居中 */}
        <div className="h-[22px] shrink-0" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[6px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      {loginCard}
    </div>
  );
};
