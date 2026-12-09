// 经验等级布防状态机 —— follow 模式自动跟进。
// 职责：等级正常上涨时自动跟进 ceiling（不进入 breached），并对异常跳跃做安全阀熔断。
// 本模块只计算 next 的 follow 相关字段，不做任何磁盘 IO。
import {
  readEvidenceExpGain,
  positiveLevel,
  nonNegativeNumber,
  clone,
} from "./experience-guard-common.mjs";

export function createExperienceGuardFollowMode(ctx) {
  const {
    profileId,
    autoFollowMaxLevelJump,
    autoFollowMaxExpMultiplier,
    emitGuardEvent,
  } = ctx;

  // ---------------------------------------------------------------------------
  // follow 模式（选项 C）：等级正常上涨时自动跟进 ceiling，不进入 breached。
  // ---------------------------------------------------------------------------
  const describeAutoFollowExpLevelMismatch = ({ currentExp, requiredExp }) => {
    const observedExp = nonNegativeNumber(currentExp);
    const required = nonNegativeNumber(requiredExp);
    if (observedExp == null || required == null || required <= 0) return null;
    // 等级要向上跟进，但当前经验已达到/超过本级升级所需经验：正常结算里升级瞬间经验会
    // 回卷到新等级阈值之下（例：9905 等级 8 时 147/5000），>= requiredExp 只能来自
    // 等级表与经验快照错位（跨会话回写/服务端数据异常）。这种情况不能当正常升级跟进。
    return observedExp >= required
      ? "experience-guard-auto-follow-exp-level-mismatch"
      : null;
  };

  // 单次动作经验相对本级所需经验的倍数是否异常（evidence 缺 actualExpDelta 时返回 null）。
  const describeAutoFollowExpGainAnomaly = ({ evidence, requiredExp }) => {
    const gainedExp = readEvidenceExpGain(evidence);
    const required = nonNegativeNumber(requiredExp);
    if (gainedExp == null || required == null || required <= 0) return null;
    const ratio = gainedExp / required;
    return ratio >= autoFollowMaxExpMultiplier
      ? "experience-guard-auto-follow-exp-gain-anomaly"
      : null;
  };

  const applyFollowModeProgress = (next, previous, context) => {
    if (next.ceilingLevel == null) return;
    const ceilingLevel = Number(next.ceilingLevel);
    // 安全阀已熔断（异常跳跃/经验等级矛盾）：follow 模式绝不自动解除，只能人工重新布防。
    if (next.breached === true && next.breachEvidence?.autoFollowAnomaly === true) {
      next.lastAutoFollowBlockedAt = context.observedAt;
      return;
    }
    if (context.observedLevel > ceilingLevel) {
      const previousLevel = positiveLevel(previous.lastAuthoritativeLevel);
      const jumpLevels = previousLevel == null ? 0 : context.observedLevel - previousLevel;
      // 三根标尺（任一条命中即安全阀熔断，见文件头常量注释）：
      //   ① 一次观察等级涨 >= 5 级（2~4 级是低等级快速升级的常态）；
      //   ② 单次动作经验 >= 本级所需经验 × 10（异常回写/封号前兆的量级）；
      //   ③ 等级涨了但当前经验 >= 本级升级所需经验（等级表与经验快照自相矛盾）。
      const anomalyReason = jumpLevels >= autoFollowMaxLevelJump
        ? "experience-guard-auto-follow-level-jump"
        : describeAutoFollowExpGainAnomaly(context)
          ?? describeAutoFollowExpLevelMismatch(context);
      const expGain = readEvidenceExpGain(context.evidence);
      if (anomalyReason) {
        next.breached = true;
        next.breachEvidence = {
          ...(next.breachEvidence && typeof next.breachEvidence === "object"
            ? next.breachEvidence
            : {}),
          source: String(context.source || "authority-sync"),
          observedLevel: context.observedLevel,
          observedExp: nonNegativeNumber(context.currentExp),
          requiredExp: nonNegativeNumber(context.requiredExp),
          ceilingLevel: next.ceilingLevel,
          observedAt: context.observedAt,
          evidence: context.evidence ? clone(context.evidence) : null,
          autoFollowAnomaly: true,
          autoFollowAnomalyReason: anomalyReason,
          jumpLevels,
          expGain,
        };
        next.autoFollowBlockedCount =
          Math.max(0, Number(previous.autoFollowBlockedCount) || 0) + 1;
        next.lastAutoFollowBlockedAt = context.observedAt;
        return;
      }
      const fromLevel = ceilingLevel;
      next.armedLevel = context.observedLevel;
      next.ceilingLevel = context.observedLevel;
      next.breached = false;
      next.breachEvidence = null;
      next.autoFollowCount = Math.max(0, Number(previous.autoFollowCount) || 0) + 1;
      next.lastAutoFollowAt = context.observedAt;
      next.lastAutoFollow = {
        fromLevel,
        toLevel: context.observedLevel,
        source: String(context.source || "authority-sync"),
        observedAt: context.observedAt,
      };
      emitGuardEvent({
        step: "experienceGuardAutoFollow",
        profileId,
        fromLevel,
        toLevel: context.observedLevel,
        source: String(context.source || "authority-sync"),
        observedAt: context.observedAt,
      });
      return;
    }
    if (next.breached === true) {
      // 从 protect 切到 follow 时，ceiling 已经追上（或持平）观察等级的**历史熔断**
      // 按「自动重新布防」接管：follow 模式只把异常跳跃写成熔断，
      // 非异常的历史熔断（protect 时代的 ceiling 落后）不该继续卡收益。
      next.armedLevel = context.observedLevel;
      next.breached = false;
      next.breachEvidence = null;
      next.autoFollowAdoptedBreachCount =
        Math.max(0, Number(previous.autoFollowAdoptedBreachCount) || 0) + 1;
      next.lastAutoFollowAt = context.observedAt;
      next.lastAutoFollow = {
        fromLevel: ceilingLevel,
        toLevel: context.observedLevel,
        source: String(context.source || "authority-sync"),
        observedAt: context.observedAt,
        adoption: true,
      };
      emitGuardEvent({
        step: "experienceGuardAutoFollowAdopt",
        profileId,
        fromLevel: ceilingLevel,
        toLevel: context.observedLevel,
        source: String(context.source || "authority-sync"),
        observedAt: context.observedAt,
      });
    }
  };

  return {
    applyFollowModeProgress,
  };
}
