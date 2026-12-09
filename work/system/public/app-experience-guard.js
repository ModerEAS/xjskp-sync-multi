// 控制台经验保护重新布防：请求、恢复判定与会话过期恢复入口。
// 依赖由 app.js 统一注入（拆分前这些名字都是 app.js 的模块级绑定）。
let api, currentProfile, currentProfileRun, experienceGuardRearmFlights,
  isExperienceGuardLegacyRecoveryAvailable, isExperienceGuardRearmRecoverable,
  isExperienceGuardSettlementRecoveryAvailable, refreshAfterAction,
  refreshAfterFailedAction, renderQueue, showToast, state;
export function setDeps(next) {
  ({
    api, currentProfile, currentProfileRun, experienceGuardRearmFlights,
    isExperienceGuardLegacyRecoveryAvailable, isExperienceGuardRearmRecoverable, isExperienceGuardSettlementRecoveryAvailable, refreshAfterAction,
    refreshAfterFailedAction, renderQueue, showToast, state,
  } = next);
}

async function rearmCurrentExperienceGuard() {
  const profile = currentProfile();
  if (!profile) {
    showToast("请先选择账号。");
    return;
  }
  const actionProfileId = profile.id;
  const actionProfileLabel = profile.label || actionProfileId;
  if (experienceGuardRearmFlights.has(actionProfileId)) return;
  experienceGuardRearmFlights.add(actionProfileId);
  renderQueue();

  try {
    const encodedProfileId = encodeURIComponent(actionProfileId);
    const guardControl = await api(`/api/profiles/${encodedProfileId}/experience-guard`);
    if (state.selectedProfileId !== actionProfileId) {
      showToast(`已切换账号，未对 ${actionProfileLabel} 执行重新布防。`);
      return;
    }
    if (guardControl?.pendingRearm) {
      state.experienceGuardControl = guardControl;
      renderQueue();
      showToast("重新布防已提交，等待实时等级确认。");
      return;
    }
    if (guardControl?.pendingSettlementRecovery) {
      state.experienceGuardControl = guardControl;
      renderQueue();
      showToast(
        guardControl.pendingSettlementRecovery.recoveryMode === "legacy-unverified"
          ? "历史未决锁人工解除已提交；不会自动重试收益。"
          : "未决结算恢复已提交，等待新鲜土地权威核对；不会自动重试收获。",
      );
      return;
    }

    const guardState = guardControl?.state || null;
    if (!Number.isInteger(guardState?.stateRevision)) {
      throw new Error("经验保护状态缺少有效 revision，请刷新后重试。");
    }
    const settlementUncertain = guardState?.invalid === true
      && guardState?.invalidReason === "experience-guard-settlement-unresolved";
    if (settlementUncertain) {
      const pendingSettlement = guardControl?.pendingSettlement;
      if (!pendingSettlement?.requestId) {
        throw new Error("未决收益请求缺少可核对的账号状态，请刷新后重试。");
      }
      if (!isExperienceGuardSettlementRecoveryAvailable(pendingSettlement)) {
        if (!isExperienceGuardLegacyRecoveryAvailable(pendingSettlement)) {
          throw new Error("未决收益请求缺少可用的权威核对路径，保护锁保持不变。");
        }
        if (currentProfileRun()) {
          throw new Error("当前账号仍在运行，请先停止账号后再人工解除历史保护锁。");
        }
        const legacyConfirmed = confirm(
          `账号“${actionProfileLabel}”缺少未决请求的执行前快照，无法证明请求未发送。\n\n`
          + `请求：${pendingSettlement.iface || "未知接口"}，土地：${pendingSettlement.actionArgs?.landId ?? "未知"}\n`
          + "确认后仅人工解除当前保护锁，并记录远端可能已执行的风险；不会自动重试收获，也不会按时间或重启判定安全。\n"
          + "请确认账号已停止，且你接受该历史请求无法核实的风险。",
        );
        if (!legacyConfirmed || state.selectedProfileId !== actionProfileId) return;

        const legacyOperatorReason = "用户停止后遗留请求缺少执行前快照；人工接受远端可能已执行的不确定性，仅解除当前经验保护锁，不自动重试收益。";
        const result = await api(`/api/profiles/${encodedProfileId}/experience-guard/resolve-legacy-settlement`, {
          method: "POST",
          body: {
            confirm: true,
            legacyUnverified: true,
            expectedStateRevision: guardState.stateRevision,
            pendingRequestId: pendingSettlement.requestId,
            operatorReason: legacyOperatorReason,
          },
        });
        if (state.selectedProfileId === actionProfileId) {
          state.experienceGuardControl = {
            ...guardControl,
            state: result?.state || guardControl.state,
            pendingSettlement: null,
            pendingSettlementRecovery: null,
          };
          renderQueue();
        }
        const refreshOk = await refreshAfterAction({ refreshProfiles: true });
        showToast(refreshOk
          ? `账号“${actionProfileLabel}”历史保护锁已人工解除；不会自动重试收益。`
          : `账号“${actionProfileLabel}”历史保护锁已人工解除，但状态刷新失败，请稍后刷新。`);
        return result;
      }
      const confirmed = confirm(
        `确认核对账号“${actionProfileLabel}”的未决收益请求吗？\n\n`
        + `请求：${pendingSettlement.iface || "未知接口"}，土地：${pendingSettlement.actionArgs?.landId ?? "未知"}\n`
        + "系统只会使用新鲜 gs.usrLand.refresh 权威状态；土地仍保持执行前完全相同的成熟快照时，才判定为未发送/未结算。"
        + "不会自动重试收获，也不会仅按时间或重启解除保护。",
      );
      if (!confirmed || state.selectedProfileId !== actionProfileId) return;

      const result = await api(`/api/profiles/${encodedProfileId}/experience-guard/recover-settlement`, {
        method: "POST",
        body: {
          confirm: true,
          expectedStateRevision: guardState.stateRevision,
          pendingRequestId: pendingSettlement.requestId,
        },
      });
      if (state.selectedProfileId === actionProfileId) {
        state.experienceGuardControl = {
          ...guardControl,
          pendingSettlementRecovery: result?.request || { requestId: "pending" },
        };
        renderQueue();
      }
      const refreshOk = await refreshAfterAction({ refreshProfiles: true });
      showToast(refreshOk
        ? `账号“${actionProfileLabel}”未决结算恢复已提交，等待土地权威核对；不会自动重试收获。`
        : `账号“${actionProfileLabel}”未决结算恢复已提交，但状态刷新失败，请稍后刷新。`);
      return result;
    }
    if (!isExperienceGuardRearmRecoverable(guardState)) {
      throw new Error("当前经验保护状态不能通过重新布防恢复，请先查看异常原因。");
    }

    const level = guardState.lastAuthoritativeLevel ?? guardState.ceilingLevel ?? "未知";
    const confirmed = confirm(
      `确认重新布防账号“${actionProfileLabel}”吗？\n\n`
      + `系统将在下一次实时权威读取后，以当时等级（当前记录：${level}）作为新的等级上限。\n`
      + "停止或重启任务不会解除该锁；本操作不会自动启动或停止账号。\n\n"
      // 阶段三提醒：升级弹窗里的分享/看视频奖励错过就没了（协议层不能补领）。
      + `提醒：刚升级时游戏内的升级弹窗有「分享/看视频领 元宝5 + 水滴5 + 金币1000」，`
      + "弹窗关掉就没了（后台也补不回来），想拿请在弹窗里手动点一下。",
    );
    if (!confirmed || state.selectedProfileId !== actionProfileId) return;

    const result = await api(`/api/profiles/${encodedProfileId}/experience-guard`, {
      method: "POST",
      body: {
        confirm: true,
        expectedStateRevision: guardState.stateRevision,
      },
    });
    if (state.selectedProfileId === actionProfileId) {
      state.experienceGuardControl = {
        profileId: actionProfileId,
        state: guardState,
        pendingRearm: result?.request || { requestId: "pending" },
      };
      renderQueue();
    }
    const refreshOk = await refreshAfterAction({ refreshProfiles: true });
    showToast(refreshOk
      ? `账号“${actionProfileLabel}”重新布防已提交，等待实时等级确认。`
      : `账号“${actionProfileLabel}”重新布防已提交，但状态刷新失败，请稍后刷新。`);
    return result;
  } catch (error) {
    if (error?.status === 409) {
      await refreshAfterFailedAction();
      throw new Error("经验保护状态已更新，请查看最新状态后重新确认；系统没有自动重试。");
    }
    throw error;
  } finally {
    experienceGuardRearmFlights.delete(actionProfileId);
    renderQueue();
  }
}

export {
  rearmCurrentExperienceGuard,
};
