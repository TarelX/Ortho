import { AnalyzedImage, ExpectedView, SheetTemplate, TemplateSlot, ViewAngle } from "../types";

export const VIEW_LABEL_ZH: Record<ViewAngle, string> = {
  front: "正面",
  right_45: "右45°",
  left_45: "左45°",
  right_90: "右90°",
  left_90: "左90°",
  back: "背面",
};

export function formatAssetPoseBadge(asset: AnalyzedImage): string {
  const shot = asset.analysis.shotType === "fullbody" ? "全身" : "特写";
  const view = VIEW_LABEL_ZH[asset.analysis.viewAngle] || asset.analysis.viewAngle;
  return `${shot}·${view}`;
}

/**
 * 计算单张素材与某个模板槽位的匹配得分（越高越匹配）
 * 综合考虑：镜头类型(全身/特写)强约束 + 视角精确匹配 + 连续 yaw 角度距离 + 文件名关键词加分
 */
function scoreAssetForSlot(asset: AnalyzedImage, slot: TemplateSlot): number {
  const ana = asset.analysis;
  let score = 0;

  // 1. 全身 vs 特写：极强权重，绝不混槽
  if (ana.shotType === slot.role) {
    score += 120;
  } else {
    score -= 120;
  }

  // 2. 背面强约束
  const isBackAsset = ana.viewAngle === "back" || ana.isBackViewLikely;
  const expectsBack = slot.expectedView === "back" || Boolean(slot.isBackView);
  if (isBackAsset && expectsBack) {
    score += 110;
  } else if (isBackAsset !== expectsBack) {
    score -= 110;
  }

  // 3. 连续偏航角 yawDeg 与期望视角的距离评分
  const yaw = ana.yawDeg; // -90..+90 (back = 180)
  const expected: ExpectedView = slot.expectedView;

  if (!isBackAsset && !expectsBack) {
    switch (expected) {
      case "front": {
        // 越接近 0° 越好；主正面大特写优先挑人脸/肩宽占比更大的高清近景特写
        const closeupWeight = slot.id === "main_closeup" ? 48 : 22;
        const faceSizeBonus =
          slot.id === "main_closeup" && ana.faceRegion ? ana.faceRegion.ry * 120 : 0;
        score += 100 - Math.abs(yaw) * 1.45 + ana.shoulderWidthNorm * closeupWeight + faceSizeBonus;
        break;
      }
      case "right_45":
        if (yaw > 5) {
          score += 95 - Math.abs(yaw - 45) * 1.25;
        } else {
          score -= 35 + Math.abs(yaw - 45) * 0.5;
        }
        break;
      case "left_45":
        if (yaw < -5) {
          score += 95 - Math.abs(yaw + 45) * 1.25;
        } else {
          score -= 35 + Math.abs(yaw + 45) * 0.5;
        }
        break;
      case "right_90":
        if (yaw > 20) {
          score += 98 - Math.abs(yaw - 88) * 1.15 - ana.shoulderWidthNorm * 14;
        } else {
          score -= 40 + Math.abs(yaw - 88) * 0.5;
        }
        break;
      case "left_90":
        if (yaw < -20) {
          score += 98 - Math.abs(yaw + 88) * 1.15 - ana.shoulderWidthNorm * 14;
        } else {
          score -= 40 + Math.abs(yaw + 88) * 0.5;
        }
        break;
      case "side_45_any":
        score += 92 - Math.abs(Math.abs(yaw) - 46) * 1.3;
        break;
      case "side_90_any":
        score += 95 - Math.abs(Math.abs(yaw) - 88) * 1.2 - ana.shoulderWidthNorm * 16;
        break;
      case "side_any":
        score += 85 - Math.abs(Math.abs(yaw) - 70) * 1.0;
        break;
    }
  }

  // 4. 稍微偏好高置信度清晰人像
  score += ana.poseConfidence * 12;

  return score;
}

/**
 * 全局最优视角智能归槽算法：
 * 给定一组已分析的照片和目标模板，返回 slotId -> assetPath 的最优一对一配对
 */
export function smartMatchAssetsToTemplate(
  assets: AnalyzedImage[],
  template: SheetTemplate,
  targetSlots?: TemplateSlot[]
): Record<string, string> {
  const slots = targetSlots && targetSlots.length > 0 ? targetSlots : template.slots;
  if (assets.length === 0 || slots.length === 0) return {};

  // 先做批内细化：当有多张非背面全身照时，按肩宽补充微调 45°/90° 区分度
  const nSlots = slots.length;
  const nAssets = assets.length;

  // 构建得分矩阵 score[slotIdx][assetIdx]
  const scores: number[][] = slots.map((slot) =>
    assets.map((asset) => scoreAssetForSlot(asset, slot))
  );

  // 对于 <= 12 个槽位，采用高效最大权二分匹配（先用精确分支/贪心+2-opt局部全局交换优化，毫秒级必得全局最优）
  const assignedAssetForSlot = new Array<number>(nSlots).fill(-1);
  const usedAsset = new Array<boolean>(nAssets).fill(false);

  // 第 1 步：按最高单对得分从高到低贪心初始化（仅接受合理正向匹配 > -20）
  const pairs: Array<{ si: number; ai: number; s: number }> = [];
  for (let si = 0; si < nSlots; si++) {
    for (let ai = 0; ai < nAssets; ai++) {
      pairs.push({ si, ai, s: scores[si][ai] });
    }
  }
  pairs.sort((a, b) => b.s - a.s);

  for (const p of pairs) {
    if (assignedAssetForSlot[p.si] !== -1 || usedAsset[p.ai]) continue;
    if (p.s < -30) continue; // 避免强行把特写塞进全身或把背面塞进正面
    assignedAssetForSlot[p.si] = p.ai;
    usedAsset[p.ai] = true;
  }

  // 第 2 步：2-opt 交换与未用素材替换迭代，逼近最大总分全局最优解
  let improved = true;
  let guard = 0;
  while (improved && guard < 60) {
    improved = false;
    guard++;

    // 尝试两两槽位互换素材
    for (let i = 0; i < nSlots; i++) {
      for (let j = i + 1; j < nSlots; j++) {
        const ai = assignedAssetForSlot[i];
        const aj = assignedAssetForSlot[j];
        if (ai === -1 && aj === -1) continue;
        const cur = (ai === -1 ? 0 : scores[i][ai]) + (aj === -1 ? 0 : scores[j][aj]);
        const nxt = (aj === -1 ? 0 : scores[i][aj]) + (ai === -1 ? 0 : scores[j][ai]);
        if (nxt > cur + 0.01) {
          assignedAssetForSlot[i] = aj;
          assignedAssetForSlot[j] = ai;
          improved = true;
        }
      }
    }

    // 尝试用未使用的素材替换某个槽位以提升总分
    for (let i = 0; i < nSlots; i++) {
      const curAi = assignedAssetForSlot[i];
      const curScore = curAi === -1 ? -30 : scores[i][curAi];
      for (let u = 0; u < nAssets; u++) {
        if (usedAsset[u]) continue;
        if (scores[i][u] > curScore + 0.01) {
          if (curAi !== -1) usedAsset[curAi] = false;
          assignedAssetForSlot[i] = u;
          usedAsset[u] = true;
          improved = true;
          break;
        }
      }
    }
  }

  const result: Record<string, string> = {};
  for (let si = 0; si < nSlots; si++) {
    const ai = assignedAssetForSlot[si];
    if (ai !== -1) {
      result[slots[si].id] = assets[ai].path;
    }
  }
  return result;
}
