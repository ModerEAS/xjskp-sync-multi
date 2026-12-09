// 队列看板的「经验保护」卡片（模式单选、百分比阈值、重新布防按钮）。
import {
  setAttributeIfChanged,
  setBooleanPropertyIfChanged,
  setTextIfChanged,
  toggleClassIfChanged,
} from "./dom-patch.js";
import {
  createCardShell,
  patchDraftValue,
  patchPending,
  patchQueueState,
} from "./queue-dashboard-card-base.js";
import {
  createControl,
  createElement,
  createLabeledValue,
  createTextLeaf,
} from "./queue-dashboard-dom.js";

function createExperienceGuardCard(document, layoutClass, options = {}) {
  const record = createCardShell(
    document,
    "experience-guard",
    "经验保护",
    layoutClass,
    { pending: true, rule: true },
  );
  record.root.classList.add("experience-guard-queue-card");
  const panel = createElement(document, "section", ["experience-guard-panel"]);
  setAttributeIfChanged(panel, "aria-label", "经验保护设置与状态");
  // 等级布防模式（单选）：默认 protect，用户 2026-12-09 选定「选项 C」= follow。
  // 两个选项必须写清代价：follow 放宽的是"升级前不拦"，安全阀（异常跳跃熔断）仍然保留。
  const modeControl = createElement(document, "fieldset", ["experience-guard-mode-control"]);
  const modeProtectInput = createControl(
    document,
    "input",
    "experienceGuardModeProtectInput",
    { type: "radio", name: "experienceGuardMode", value: "protect" },
  );
  const modeProtectLabel = createElement(document, "label", ["experience-guard-mode-option"]);
  setAttributeIfChanged(modeProtectLabel, "for", "experienceGuardModeProtectInput");
  const modeProtectText = createElement(document, "span");
  modeProtectText.append(
    createTextLeaf(document, "strong", "保护模式（默认）"),
    createTextLeaf(
      document,
      "small",
      "0.5% 经验阈值 + 等级上限双保险；等级越过上限立即熔断，所有有经验动作暂停，需人工「重新布防」",
      "experience-guard-mode-protect-description",
    ),
  );
  modeProtectLabel.append(modeProtectInput, modeProtectText);
  const modeFollowInput = createControl(
    document,
    "input",
    "experienceGuardModeFollowInput",
    { type: "radio", name: "experienceGuardMode", value: "follow" },
  );
  const modeFollowLabel = createElement(document, "label", ["experience-guard-mode-option"]);
  setAttributeIfChanged(modeFollowLabel, "for", "experienceGuardModeFollowInput");
  const modeFollowText = createElement(document, "span");
  modeFollowText.append(
    createTextLeaf(document, "strong", "自动跟进模式（选项 C）"),
    createTextLeaf(
      document,
      "small",
      "阈值按 0 处理、升级前不拦；等级正常上涨自动跟进上限（= 自动重新布防）。安全阀保留：单次同步跳 2 级及以上或经验与等级矛盾时仍熔断，需人工重新布防",
      "experience-guard-mode-follow-description",
    ),
  );
  modeFollowLabel.append(modeFollowInput, modeFollowText);
  const modeNote = createTextLeaf(
    document,
    "small",
    "",
    "experience-guard-mode-note",
  );
  modeNote.classList.add("queue-note");
  modeControl.append(
    createTextLeaf(document, "legend", "等级布防模式"),
    modeProtectLabel,
    modeFollowLabel,
    modeNote,
  );
  const control = createElement(document, "label", ["experience-guard-percent-control"]);
  const inputWrap = createElement(document, "span", ["experience-guard-input-wrap"]);
  const input = createControl(document, "input", "experienceGuardThresholdInput", {
    type: "number",
    min: "0",
    step: "0.01",
    inputmode: "decimal",
  });
  inputWrap.append(input, createTextLeaf(document, "span", "%"));
  control.append(createTextLeaf(document, "span", "经验保护百分比"), inputWrap);
  const status = createLabeledValue(document, "经验保护状态：", "experience-status");
  const threshold = createLabeledValue(document, "经验保护线：", "experience-threshold");
  const remaining = createLabeledValue(document, "距离经验保护线：", "experience-remaining");
  // 阶段三提醒：升级弹窗里的分享/看视频奖励错过就没了（协议层补不回来）。
  const levelUpShareTip = createTextLeaf(
    document,
    "small",
    "升级弹窗提醒：刚升级时游戏里的升级弹窗有「分享/看视频领 元宝5 + 水滴5 + 金币1000」，关掉就没了（后台补不回来），想拿请手动点一下。",
    "experience-levelup-share-tip",
  );
  levelUpShareTip.classList.add("queue-note");
  const rearm = createElement(document, "div", ["experience-guard-rearm"]);
  const rearmButton = createControl(document, "button", "experienceGuardRearmButton", {
    type: "button",
  });
  const rearmStatus = createTextLeaf(
    document,
    "small",
    "",
    "experience-rearm-status",
  );
  rearmButton.addEventListener("click", () => options.onExperienceGuardRearm?.());
  rearm.append(rearmButton, rearmStatus);
  panel.append(
    modeControl,
    control,
    status.root,
    threshold.root,
    remaining.root,
    levelUpShareTip,
    rearm,
  );
  record.root.append(panel, record.rule);
  return {
    ...record,
    panel,
    modeControl,
    modeProtectInput,
    modeFollowInput,
    modeNote,
    input,
    status: status.value,
    threshold: threshold.value,
    remaining: remaining.value,
    rearm,
    rearmButton,
    rearmStatus,
    levelUpShareTip,
  };
}

function patchExperienceGuardCard(record, view, document, options) {
  patchQueueState(record.root, view.state);
  patchPending(record, view.hasData, view.pending);
  // 等级布防模式单选（protect / follow）：checked 来自账号设置，禁用与「下一轮生效」由 app.js 决定。
  for (const [input, modeValue] of [
    [record.modeProtectInput, "protect"],
    [record.modeFollowInput, "follow"],
  ]) {
    setBooleanPropertyIfChanged(input, "checked", view.mode === modeValue);
    setBooleanPropertyIfChanged(input, "disabled", view.modeDisabled === true);
    setAttributeIfChanged(input, "aria-busy", view.modeBusy ? "true" : "false");
  }
  toggleClassIfChanged(record.modeControl, "follow", view.mode === "follow");
  setTextIfChanged(record.modeNote, view.modeNote || "");
  setBooleanPropertyIfChanged(record.modeNote, "hidden", !view.modeNote);
  patchDraftValue(document, record.input, view.inputValue, options);
  // follow 模式阈值为 0（已忽略），输入框直接禁用，避免用户误以为还能调。
  setBooleanPropertyIfChanged(
    record.input,
    "disabled",
    view.inputDisabled || view.thresholdIgnored === true,
  );
  setAttributeIfChanged(record.input, "aria-busy", view.inputBusy ? "true" : "false");
  toggleClassIfChanged(record.panel, "blocked", view.panelBlocked);
  toggleClassIfChanged(record.panel, "pending", view.panelPending);
  setTextIfChanged(record.status, view.status);
  setTextIfChanged(record.threshold, view.threshold);
  setTextIfChanged(record.remaining, view.remaining);
  setBooleanPropertyIfChanged(record.rearm, "hidden", !view.rearmVisible);
  setBooleanPropertyIfChanged(record.rearmButton, "hidden", !view.rearmVisible);
  setBooleanPropertyIfChanged(record.rearmButton, "disabled", view.rearmDisabled);
  setAttributeIfChanged(record.rearmButton, "aria-busy", view.rearmPending ? "true" : "false");
  setTextIfChanged(
    record.rearmButton,
    view.settlementUncertain
      ? view.settlementRecoveryPending
        ? view.settlementRecoveryLegacy
          ? "等待历史锁解除生效"
          : "等待未决结算核对"
        : view.legacySettlementRecoveryAvailable
          ? "人工解除历史锁"
          : view.rearmDisabled
            ? "待核对未决请求"
          : "确认恢复未决收益"
      : view.rearmPending ? "等待权威确认" : "重新布防当前等级",
  );
  setTextIfChanged(record.rearmStatus, view.rearmStatus || "");
  setTextIfChanged(record.rule, view.rule || "");
  setBooleanPropertyIfChanged(record.rule, "hidden", !view.rule);
}

export { createExperienceGuardCard, patchExperienceGuardCard };
