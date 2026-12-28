import React, { useState } from "react";
import { ArrowLeftRight, ChevronDown, X } from "lucide-react";
import { SheetTemplate, TemplatePriceItem } from "../types";

import loginSheet9Img from "../assets/showcase/login-sheet-9.jpg";
import tpl9Img from "../assets/showcase/tpl-sheet-9-square.jpg";
import tpl10Img from "../assets/showcase/tpl-sheet-10-landscape.jpg";
import tplTriProImg from "../assets/showcase/tpl-tri-view-pro.jpg";
import tplTriClassicImg from "../assets/showcase/tpl-tri-view-classic.jpg";
import tpl6Img from "../assets/showcase/tpl-sheet-6-compact.jpg";
import manualFaceBlurImg from "../assets/showcase/manual-faceblur.jpg";
import manualSwapR45Img from "../assets/showcase/manual-swap-r45.jpg";
import manualSwapL45Img from "../assets/showcase/manual-swap-l45.jpg";
import manualCloseupImg from "../assets/showcase/manual-closeup-front.jpg";

interface Props {
  open: boolean;
  appVersion: string;
  modKeyLabel: string;
  templates: SheetTemplate[];
  pricingMap: Record<string, TemplatePriceItem>;
  onClose: () => void;
}

type ChapterId = "quickstart" | "adjust" | "templates" | "shortcuts" | "faq";

const CHAPTERS: Array<{ id: ChapterId; label: string; heading: string }> = [
  { id: "quickstart", label: "快速上手", heading: "制作第一张角色设定板" },
  { id: "adjust", label: "调整照片", heading: "调整照片" },
  { id: "templates", label: "版式介绍", heading: "版式介绍" },
  { id: "shortcuts", label: "快捷键", heading: "快捷键" },
  { id: "faq", label: "常见问题", heading: "常见问题" },
];

const TEMPLATE_PREVIEW_MAP: Record<string, string> = {
  "sheet-9-square": tpl9Img,
  "sheet-10-landscape": tpl10Img,
  "tri-view-pro": tplTriProImg,
  "tri-view-classic": tplTriClassicImg,
  "sheet-6-compact": tpl6Img,
};

const TEMPLATE_SHORT_DESC: Record<string, string> = {
  "sheet-9-square": "双侧全身 · 四视角特写",
  "sheet-10-landscape": "含 45° 全身 · 后脑特写",
  "tri-view-pro": "三视图 + 正面特写",
  "tri-view-classic": "正侧背等高排列",
  "sheet-6-compact": "三视图 + 45°/90° 特写",
};

const FAQ_ITEMS = [
  {
    q: "哪些操作免费？什么时候扣积分？",
    a: "导入照片、自动扶正、视角归槽、等高对齐、面部模糊调整与实时预览均免费。只有在点击「导出成片」或「批量导出全部角色」生成最终图片时，才会按所选版式扣除对应积分。",
  },
  {
    q: "批量导出多个角色时怎么计算积分？",
    a: "系统会按每个角色各自使用的版式单价求和一次性扣分（例如 2 个九格角色加 1 个全身三视图，即为对应版式单价之和）。导出按钮上会提前显示本次总消耗。",
  },
  {
    q: "导出中途失败会白扣积分吗？",
    a: "不会。导出前客户端会先检查本地原图与写入目录；若扣分后因磁盘空间不足等本地原因写入失败，客户端会自动向平台发起退款，积分将原路退回账户。",
  },
  {
    q: "登录桌面端会影响网页版 MovFlow 吗？",
    a: "不会。构面桌面端使用独立多设备会话，不会使你在浏览器中登录的 MovFlow 网页版退出，也支持同一账号在多台电脑同时登录使用。",
  },
  {
    q: "如何更新到最新版本？",
    a: "软件启动时会自动检查新版本，有更新时会弹窗提示，点击「立即更新并重启」即可自动下载并完成安装。也可以随时在右上角账号菜单中点击「检查更新」。",
  },
];

export const HelpManualModal: React.FC<Props> = ({
  open,
  appVersion,
  modKeyLabel,
  templates,
  pricingMap,
  onClose,
}) => {
  const [chapter, setChapter] = useState<ChapterId>("quickstart");
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  if (!open) return null;

  const activeChapter = CHAPTERS.find((c) => c.id === chapter) ?? CHAPTERS[0];

  const renderTemplateCard = (tpl: SheetTemplate, compact = false) => {
    const price = pricingMap[tpl.id];
    const isFree = price && price.points <= 0;
    const priceText = price
      ? isFree
        ? "免费"
        : `${price.points} 积分`
      : "实时定价";
    const previewSrc = TEMPLATE_PREVIEW_MAP[tpl.id] ?? tpl9Img;
    const ratioLabel = tpl.badge.replace(/^默认\s*/, "");
    const descText = TEMPLATE_SHORT_DESC[tpl.id] ?? tpl.description;

    return (
      <div
        key={tpl.id}
        className="rounded-[10px] border border-[#303033] bg-[#1C1C1E] overflow-hidden flex flex-col"
      >
        <div
          className={`w-full bg-[#BDAFA7] overflow-hidden flex items-center justify-center ${
            compact ? "h-[154px]" : "h-[206px]"
          }`}
        >
          <img
            src={previewSrc}
            alt={`${tpl.name}成片示例`}
            draggable={false}
            className="w-full h-full object-contain block"
          />
        </div>

        <div className="px-[14px] py-[11px] border-t border-[#303033] space-y-[5px]">
          {/* 第一行：版式名称 + 默认比例 */}
          <div className="flex items-baseline justify-between gap-[8px]">
            <h3 className="text-[14.5px] leading-[20px] font-semibold text-[#F2F2F2] whitespace-nowrap">
              {tpl.name}
            </h3>
            <span className="shrink-0 text-[12px] leading-[16px] text-[#7E7E87] tabular-nums">
              {ratioLabel}
            </span>
          </div>

          {/* 第二行：精简说明 + 右下角积分统计 */}
          <div className="flex items-center justify-between gap-[8px]">
            <p className="text-[12px] leading-[18px] text-[#A3A3A8] whitespace-nowrap">
              {descText}
            </p>
            <span
              className={`shrink-0 px-[7px] py-[1.5px] rounded-[5px] text-[12px] leading-[16px] font-medium tabular-nums ${
                isFree
                  ? "bg-white/[0.06] text-[#A3A3A8]"
                  : "bg-[#E59A3C]/14 text-[#E59A3C]"
              }`}
            >
              {priceText}
            </span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-[24px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-[960px] h-[680px] max-h-[86vh] rounded-[14px] bg-[#141414] border border-[#303033] shadow-[0_28px_80px_rgba(0,0,0,0.78)] overflow-hidden flex text-[#F2F2F2]">
        {/* 左侧贯通式导航栏（参考图 3：顶部图标+使用手册 / 中间章节 / 底部版本） */}
        <aside className="w-[200px] shrink-0 border-r border-[#303033] bg-[#141414] flex flex-col justify-between">
          <div>
            {/* 侧栏顶部标题 */}
            <div className="px-[20px] pt-[24px] pb-[20px] flex items-center gap-[10px]">
              <svg
                viewBox="0 0 22 22"
                fill="none"
                className="w-[20px] h-[20px] shrink-0"
                aria-hidden="true"
              >
                <rect
                  x="2.25"
                  y="5.75"
                  width="11.5"
                  height="11.5"
                  rx="1.8"
                  stroke="#F2F2F2"
                  strokeWidth="1.6"
                />
                <rect
                  x="8.25"
                  y="2.75"
                  width="11.5"
                  height="11.5"
                  rx="1.8"
                  stroke="#E59A3C"
                  strokeWidth="1.6"
                />
              </svg>
              <span className="text-[16px] leading-[22px] font-semibold tracking-[-0.01em] text-[#F2F2F2]">
                使用手册
              </span>
            </div>

            {/* 章节目录 */}
            <nav className="px-[12px]">
              <ul className="space-y-[4px]">
                {CHAPTERS.map((item) => {
                  const active = chapter === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => setChapter(item.id)}
                        className={`relative w-full h-[38px] px-[14px] rounded-[8px] text-left text-[14px] flex items-center transition-colors cursor-pointer ${
                          active
                            ? "bg-[#1C1C1E] text-[#F2F2F2] font-medium"
                            : "text-[#A3A3A8] hover:text-[#F2F2F2] hover:bg-[#1C1C1E]/50"
                        }`}
                      >
                        {active && (
                          <span
                            className="absolute left-0 top-[9px] bottom-[9px] w-[2.5px] rounded-full bg-[#E59A3C]"
                            aria-hidden="true"
                          />
                        )}
                        <span>{item.label}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </div>

          {/* 侧栏左下角低调品牌与版本 */}
          <div className="px-[22px] pb-[20px] pt-[16px] text-[12px] leading-[18px] text-[#6E6E75] tabular-nums">
            <div>构面 Ortho</div>
            <div>v{appVersion}</div>
          </div>
        </aside>

        {/* 右侧主体：顶部章节大标题与关闭按钮同行 + 下方正文内容 */}
        <div className="flex-1 min-w-0 flex flex-col bg-[#141414]">
          <header className="px-[36px] pt-[22px] pb-[18px] flex items-center justify-between gap-[16px] shrink-0">
            <h1 className="text-[22px] leading-[30px] font-semibold tracking-[-0.02em] text-[#F2F2F2]">
              {activeChapter.heading}
            </h1>

            <button
              type="button"
              onClick={onClose}
              aria-label="关闭使用手册"
              className="w-[32px] h-[32px] rounded-[8px] bg-[#1C1C1E] hover:bg-[#262629] border border-[#303033] text-[#A3A3A8] hover:text-[#F2F2F2] flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <X className="w-[15px] h-[15px]" />
            </button>
          </header>

          {/* 右侧正文区 */}
          <div className="flex-1 min-w-0 overflow-y-auto px-[36px] pb-[24px]">
            {/* 一、快速上手 */}
            {chapter === "quickstart" && (
              <article className="max-w-[660px] space-y-[28px]">
                <section className="space-y-[12px]">
                  <h2 className="text-[16px] leading-[24px] font-semibold text-[#F2F2F2]">
                    1. 导入角色照片
                  </h2>
                  <p className="text-[14px] leading-[24px] text-[#A3A3A8]">
                    将同一角色的多角度实拍照片直接拖入画布，或点击顶部「导入」选择图片或文件夹。同时拖入多个角色文件夹时，软件会按文件夹名称自动拆分为多个角色标签页。支持 PNG、JPG、WebP、TIFF 与 BMP。
                  </p>

                  {/* 真实成片与自动归槽示意 */}
                  <figure className="pt-[4px]">
                    <div className="rounded-[10px] border border-[#303033] bg-[#1C1C1E] p-[16px]">
                      <div className="flex items-center justify-between text-[12px] text-[#A3A3A8] mb-[12px]">
                        <span>自动归槽与对齐效果</span>
                        <span className="tabular-nums text-[#8A8A91]">9 / 9 画格 · 4000 × 4000</span>
                      </div>
                      <div className="relative mx-auto max-w-[390px] aspect-square rounded-[4px] overflow-hidden border border-[#303033] bg-[#BDAFA7]">
                        <img
                          src={loginSheet9Img}
                          alt="导入后自动排版的九格角色设定板"
                          draggable={false}
                          className="w-full h-full object-cover block"
                        />
                        <span className="absolute top-[6px] left-[6px] px-[6px] py-[2px] rounded-[3px] bg-black/65 text-[10px] text-[#F2F2F2]">
                          正面大特写
                        </span>
                        <span className="absolute top-[6px] left-[44.5%] px-[5px] py-[2px] rounded-[3px] bg-black/65 text-[10px] text-[#F2F2F2]">
                          全身·正面
                        </span>
                        <span className="absolute top-[65.5%] left-[6px] px-[6px] py-[2px] rounded-[3px] bg-black/65 text-[10px] text-[#F2F2F2]">
                          特写·右45°
                        </span>
                        <div
                          className="pointer-events-none absolute top-[55.6%] left-[43%] right-0 border-t border-dashed border-[#E59A3C]"
                          aria-hidden="true"
                        />
                        <span className="absolute top-[50.2%] right-[6px] px-[5px] py-[1px] rounded-[3px] bg-[#141414]/85 text-[10px] text-[#E59A3C]">
                          全身齐脚线
                        </span>
                      </div>
                    </div>
                    <figcaption className="mt-[8px] text-[12px] leading-[18px] text-[#8A8A91]">
                      导入后自动完成方向扶正、全身/特写分类、等高齐脚，并为非背面全身照添加面部模糊。
                    </figcaption>
                  </figure>
                </section>

                <section className="pt-[24px] border-t border-[#303033] space-y-[10px]">
                  <h2 className="text-[16px] leading-[24px] font-semibold text-[#F2F2F2]">
                    2. 检查照片位置
                  </h2>
                  <p className="text-[14px] leading-[24px] text-[#A3A3A8]">
                    快速扫视各画格视角是否准确。如果两张相近角度的照片放反了，按住{" "}
                    <kbd className="px-[6px] py-[1px] rounded-[4px] bg-[#1C1C1E] border border-[#303033] text-[#F2F2F2] text-[12px]">
                      Shift
                    </kbd>{" "}
                    拖动即可互换；选中任意画格可微调构图或全身照的面部模糊范围。
                  </p>
                </section>

                <section className="pt-[24px] border-t border-[#303033] space-y-[10px]">
                  <h2 className="text-[16px] leading-[24px] font-semibold text-[#F2F2F2]">
                    3. 导出成片
                  </h2>
                  <p className="text-[14px] leading-[24px] text-[#A3A3A8]">
                    在右侧栏底部选择 2K / 4K / 6K 分辨率与导出格式（PNG 无损、JPG 超清或保留中文图层的 PSD），点击「导出成片」。导入了多个角色时，可直接点击「批量导出全部角色」一次输出。
                  </p>
                </section>

                <footer className="pt-[20px] border-t border-[#303033] text-[13px] leading-[21px] text-[#8A8A91]">
                  说明：导入、自动排版与画布调整均免费，仅导出成片时按所选版式扣除积分。
                </footer>
              </article>
            )}

            {/* 二、调整照片 */}
            {chapter === "adjust" && (
              <article className="max-w-[660px] space-y-[28px]">
                {/* Q1: 交换照片 */}
                <section className="space-y-[14px]">
                  <h2 className="text-[16px] leading-[24px] font-semibold text-[#F2F2F2]">
                    如何交换两张照片？
                  </h2>
                  <p className="text-[14px] leading-[24px] text-[#A3A3A8]">
                    按住{" "}
                    <kbd className="px-[6px] py-[1px] rounded-[4px] bg-[#1C1C1E] border border-[#303033] text-[#F2F2F2] text-[12px]">
                      Shift
                    </kbd>{" "}
                    键，用鼠标左键把任意画格拖到另一个画格上松手，两张照片会自动互换并重新对齐。
                  </p>

                  <div className="rounded-[10px] border border-[#303033] bg-[#1C1C1E] p-[16px]">
                    <div className="flex items-center justify-center gap-[16px]">
                      <div className="relative w-[200px] aspect-[4/3] rounded-[4px] overflow-hidden border-2 border-[#E59A3C] bg-[#BDAFA7]">
                        <img
                          src={manualSwapR45Img}
                          alt="特写右45度"
                          draggable={false}
                          className="w-full h-full object-cover block"
                        />
                        <span className="absolute top-[6px] left-[6px] px-[6px] py-[2px] rounded-[3px] bg-black/70 text-[11px] text-[#F2F2F2]">
                          特写·右45°
                        </span>
                      </div>

                      <div className="flex flex-col items-center gap-[6px] shrink-0">
                        <div className="w-[34px] h-[34px] rounded-full bg-[#141414] border border-[#303033] flex items-center justify-center text-[#E59A3C]">
                          <ArrowLeftRight className="w-[15px] h-[15px]" />
                        </div>
                        <span className="text-[11px] text-[#A3A3A8]">Shift + 拖动</span>
                      </div>

                      <div className="relative w-[200px] aspect-[4/3] rounded-[4px] overflow-hidden border border-dashed border-[#E59A3C]/70 bg-[#BDAFA7]">
                        <img
                          src={manualSwapL45Img}
                          alt="特写左45度"
                          draggable={false}
                          className="w-full h-full object-cover block"
                        />
                        <span className="absolute top-[6px] left-[6px] px-[6px] py-[2px] rounded-[3px] bg-black/70 text-[11px] text-[#F2F2F2]">
                          特写·左45°
                        </span>
                      </div>
                    </div>
                  </div>
                </section>

                {/* Q2: 调整面部模糊范围 */}
                <section className="pt-[24px] border-t border-[#303033] space-y-[14px]">
                  <h2 className="text-[16px] leading-[24px] font-semibold text-[#F2F2F2]">
                    如何调整面部模糊范围？
                  </h2>
                  <p className="text-[14px] leading-[24px] text-[#A3A3A8]">
                    点击带模糊效果的全身照后，画布上会显示蓝色虚线椭圆。拖动椭圆中心可调整位置，拖动上下左右 4 个控制点可缩放范围，避免误糊发丝或衣领；右侧栏可单独开关该格的模糊效果。
                  </p>

                  <div className="rounded-[10px] border border-[#303033] bg-[#1C1C1E] p-[16px] flex flex-col sm:flex-row items-center gap-[24px]">
                    <div className="relative w-[220px] h-[180px] shrink-0 rounded-[4px] overflow-hidden border border-[#303033] bg-[#BDAFA7]">
                      <img
                        src={manualFaceBlurImg}
                        alt="全身照面部模糊控制框示意"
                        draggable={false}
                        className="w-full h-full object-cover block"
                      />
                      <svg
                        viewBox="0 0 220 180"
                        className="pointer-events-none absolute inset-0 w-full h-full"
                        aria-hidden="true"
                      >
                        <ellipse
                          cx="110"
                          cy="52"
                          rx="25"
                          ry="26"
                          fill="rgba(96, 165, 250, 0.08)"
                          stroke="#60A5FA"
                          strokeWidth="1.4"
                          strokeDasharray="4 3"
                        />
                        <circle cx="110" cy="52" r="3" fill="#60A5FA" stroke="#FFFFFF" strokeWidth="1.2" />
                        <circle cx="110" cy="26" r="3.5" fill="#FFFFFF" stroke="#60A5FA" strokeWidth="1.4" />
                        <circle cx="110" cy="78" r="3.5" fill="#FFFFFF" stroke="#60A5FA" strokeWidth="1.4" />
                        <circle cx="85" cy="52" r="3.5" fill="#FFFFFF" stroke="#60A5FA" strokeWidth="1.4" />
                        <circle cx="135" cy="52" r="3.5" fill="#FFFFFF" stroke="#60A5FA" strokeWidth="1.4" />
                      </svg>
                    </div>

                    <ul className="space-y-[10px] text-[13px] leading-[20px] text-[#A3A3A8]">
                      <li className="flex items-start gap-[10px]">
                        <span className="mt-[6px] w-[7px] h-[7px] rounded-full bg-[#60A5FA] shrink-0" />
                        <span>
                          <strong className="text-[#F2F2F2] font-medium">拖动椭圆内部</strong>
                          ：平移模糊区域中心位置
                        </span>
                      </li>
                      <li className="flex items-start gap-[10px]">
                        <span className="mt-[6px] w-[7px] h-[7px] rounded-full border border-[#60A5FA] bg-[#F2F2F2] shrink-0" />
                        <span>
                          <strong className="text-[#F2F2F2] font-medium">拖动四周圆点</strong>
                          ：分别调节横向宽度与纵向高度
                        </span>
                      </li>
                      <li className="flex items-start gap-[10px]">
                        <span className="mt-[6px] w-[7px] h-[7px] rounded-full bg-[#E59A3C] shrink-0" />
                        <span>
                          <strong className="text-[#F2F2F2] font-medium">右侧面部模糊开关</strong>
                          ：可随时关闭单张照片的模糊或调整羽化强度
                        </span>
                      </li>
                    </ul>
                  </div>
                </section>

                {/* Q3: 移动、缩放与旋转 */}
                <section className="pt-[24px] border-t border-[#303033] space-y-[14px]">
                  <h2 className="text-[16px] leading-[24px] font-semibold text-[#F2F2F2]">
                    如何移动、缩放和旋转照片？
                  </h2>
                  <p className="text-[14px] leading-[24px] text-[#A3A3A8]">
                    在选中的画格内直接左键拖动可平移构图，滚动鼠标滚轮可平滑缩放，双击画格可立即恢复自动对齐。遇到个别需要手动修正方向的原图，可在右侧栏点击「左旋 90°」「右旋 90°」或「镜像」。
                  </p>

                  <div className="rounded-[10px] border border-[#303033] bg-[#1C1C1E] p-[16px] flex flex-col sm:flex-row items-center gap-[24px]">
                    <div className="relative w-[180px] h-[146px] shrink-0 rounded-[4px] overflow-hidden border-2 border-[#E59A3C] bg-[#BDAFA7]">
                      <img
                        src={manualCloseupImg}
                        alt="画格构图微调示意"
                        draggable={false}
                        className="w-full h-full object-cover block"
                      />
                      <span className="absolute top-[6px] left-[6px] px-[6px] py-[2px] rounded-[3px] bg-black/70 text-[10px] text-[#F2F2F2]">
                        正面大特写
                      </span>
                      <span className="absolute bottom-[6px] right-[6px] px-[6px] py-[2px] rounded-[3px] bg-[#141414]/80 text-[10px] text-[#F2F2F2] tabular-nums">
                        145%
                      </span>
                    </div>

                    <div className="space-y-[8px] text-[13px] leading-[21px] text-[#A3A3A8]">
                      <div>
                        <span className="text-[#F2F2F2] font-medium">左键拖动</span> · 在画格内微调人物位置
                      </div>
                      <div>
                        <span className="text-[#F2F2F2] font-medium">鼠标滚轮</span> · 放大或缩小当前画格照片
                      </div>
                      <div>
                        <span className="text-[#F2F2F2] font-medium">双击画格</span> · 一键恢复等高与眼位自动对齐
                      </div>
                      <div>
                        <span className="text-[#F2F2F2] font-medium">右侧栏工具</span> · 支持手动旋转 90° 与水平镜像
                      </div>
                    </div>
                  </div>
                </section>

                {/* Q4: 跨版式保留与背景统一 */}
                <section className="pt-[24px] border-t border-[#303033] space-y-[10px]">
                  <h2 className="text-[16px] leading-[24px] font-semibold text-[#F2F2F2]">
                    切换版式后，之前的调整会保留吗？
                  </h2>
                  <p className="text-[14px] leading-[24px] text-[#A3A3A8]">
                    会。在左侧栏来回切换不同版式对比效果时，每个版式下的位置、缩放与模糊调整都会独立保存，切回后无需重新微调。如果不同角度原图的背景白度略有差异，可在右侧栏开启「统一背景」并适当调节「边缘羽化」。
                  </p>
                </section>
              </article>
            )}

            {/* 三、版式介绍（一屏完整展示，积分统一在卡片右下角） */}
            {chapter === "templates" && (
              <article>
                {templates.length === 5 ? (
                  <div className="space-y-[14px]">
                    <div className="grid grid-cols-2 gap-[14px]">
                      {templates.slice(0, 2).map((tpl) => renderTemplateCard(tpl, false))}
                    </div>
                    <div className="grid grid-cols-3 gap-[12px]">
                      {templates.slice(2, 5).map((tpl) => renderTemplateCard(tpl, true))}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-[14px]">
                    {templates.map((tpl) => renderTemplateCard(tpl, false))}
                  </div>
                )}
              </article>
            )}

            {/* 四、快捷键 */}
            {chapter === "shortcuts" && (
              <article className="max-w-[660px]">
                <div className="border-t border-b border-[#303033] divide-y divide-[#303033]">
                  {[
                    { desc: "撤销", keys: [modKeyLabel, "Z"] },
                    { desc: "重做", keys: [modKeyLabel, "Shift", "Z"] },
                    { desc: "显示 / 隐藏参考线", keys: ["G"] },
                    { desc: "交换照片", keys: ["Shift", "左键拖动"] },
                    { desc: "移动照片 / 拖动模糊框", keys: ["左键拖动"] },
                    { desc: "缩放照片", keys: ["鼠标滚轮"] },
                    { desc: "恢复自动对齐", keys: ["双击画格"] },
                    { desc: "关闭弹窗", keys: ["Esc"] },
                  ].map((row, idx) => (
                    <div
                      key={idx}
                      className="py-[14px] flex items-center justify-between gap-[16px]"
                    >
                      <span className="text-[14px] leading-[22px] text-[#F2F2F2]">{row.desc}</span>
                      <div className="flex items-center gap-[6px] shrink-0">
                        {row.keys.map((k, i) => (
                          <React.Fragment key={k}>
                            {i > 0 && <span className="text-[12px] text-[#6E6E75]">+</span>}
                            <kbd className="min-w-[26px] h-[26px] px-[8px] rounded-[6px] bg-[#1C1C1E] border border-[#303033] text-[12px] font-medium text-[#F2F2F2] inline-flex items-center justify-center">
                              {k}
                            </kbd>
                          </React.Fragment>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </article>
            )}

            {/* 五、常见问题（简洁折叠列表） */}
            {chapter === "faq" && (
              <article className="max-w-[660px]">
                <div className="border-t border-b border-[#303033] divide-y divide-[#303033]">
                  {FAQ_ITEMS.map((item, idx) => {
                    const expanded = openFaqIdx === idx;
                    return (
                      <div key={idx}>
                        <button
                          type="button"
                          onClick={() => setOpenFaqIdx(expanded ? null : idx)}
                          aria-expanded={expanded}
                          className="w-full py-[16px] flex items-center justify-between gap-[16px] text-left cursor-pointer group"
                        >
                          <span className="text-[15px] leading-[22px] font-medium text-[#F2F2F2] group-hover:text-white transition-colors">
                            {item.q}
                          </span>
                          <ChevronDown
                            className={`w-[16px] h-[16px] text-[#A3A3A8] shrink-0 transition-transform duration-150 ${
                              expanded ? "rotate-180 text-[#F2F2F2]" : ""
                            }`}
                          />
                        </button>
                        {expanded && (
                          <div className="pb-[18px] pr-[28px] text-[14px] leading-[24px] text-[#A3A3A8]">
                            {item.a}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </article>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
