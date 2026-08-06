# 收获后自动升级花朵规格

Status: Frozen
Date: 2026-08-05

## 背景

主循环每轮在收获成熟花朵（`gs.usrLand.harvest`）后，当前实现不会检查花朵是否可升级。花朵升级能缩短种植 cd、提高 harvestExp / cropGets / seedGets 等收益，但需要满足金币与精华条件。本需求在每轮收获后自动检查并升级可升级花朵。

## 官方客户端事实（380.0.25 / 391.0.25 game.formatted.js）

- 升级接口：`gs.cultivate.upgrade { flowerId }`（game.formatted.js 211768-211771 行）。
- 客户端升级入口 `_tap_btn_up`（65121-65131 行）：
  - 当前等级取 `mbMap[i].d.lvl || 1`。
  - 升级条件：`checkItemEnough(11, gldCost)`（金币 item 11）且 `checkItemEnough($$seedId, lvlUpCost 数量)`（精华道具）。
  - 通过 `cultivateMgr.getMb(i).upgrade(cb)` 直接调用，入口无额外 `enter`。
- 面板升级数据（9001-9007 行）：`lvlUpCost` 在客户端本地为数组 `[eliteId, count]`，`gldCost` 为金币需求；满级判断 `lvl == c_flowerLvl.$lvlMax`（65048 行）。

## 服务端配置事实（g-data.2f3f6.text，391.0.25，已解码验证）

- `c_flowerLvlCfg` 共 20 行（Lv1-20）：
  - `gldCost`：Lv1=100 ... Lv19=75000（按等级通用，不区分花朵）。
  - `lvlUpCost`：服务端为**纯数字**（升级所需精华数量），Lv1=1、Lv2=2、Lv3=4 ... Lv19=15000。
  - Lv20 行无 `gldCost` / `lvlUpCost`（满级不可再升级）。
  - 升级收益：cd 60→35 秒、cropGets 2→5 等。
- `c_flowerLvl` meta 行（id=-1）：`$lvlMax = 20`。
- `c_flower` 表 533 行：含 `eliteId`（如 23001 → 22001）与 `seedId`。

> 关键澄清：服务端 `c_flowerLvlCfg.lvlUpCost` 是数字（精华数量），客户端本地表同名字段是数组 `[道具ID, 数量]`。本地判断以服务端为准：精华数量 ≥ `c_flowerLvlCfg[lvl].lvlUpCost`（数字），精华道具 id = `c_flower[flowerId].eliteId`。

## 实现规则

1. 在每轮收获块（`harvestMatureLands`）成功之后、订单处理之前，新增独立的"自动升级"步骤；本步骤失败不阻断本轮其余逻辑（沿用 `runCycleStep` 包装）。
2. 遍历 `sync.cultivateTot.cultivateMap`，对每朵未满级花朵（`lvl < $lvlMax = 20`）计算升级候选：
   - 金币（item 11，`getGardenResourceStatus(sync).gold.count`）≥ `c_flowerLvlCfg[lvl].gldCost`；
   - 精华（`c_flower[flowerId].eliteId`）数量（`getItemCount`）≥ `c_flowerLvlCfg[lvl].lvlUpCost`。
3. 候选按等级升序、同等级按 flowerId 升序逐朵调用 `gs.cultivate.upgrade { flowerId }`；每次成功后 `mergeLandSync` 合并响应并刷新资源。
4. 单轮不限量，但每朵花每轮最多尝试一次（维护本轮已尝试集合，防响应合并缺失导致重复请求）；每朵成功后重新计算候选，直到无未尝试且满足条件的候选为止。
5. 新增开关 `AUTO_HANDLE_FLOWER_UPGRADE`，默认开启（`!== "0"` 即开启），对齐现有 `AUTO_HANDLE_*` 命名。
6. 升级失败（errMsg 或异常）只记录日志并继续，不中断本轮循环；`gs.cultivate.upgrade` 为普通写接口，经 `createExperienceGuardedWs` 无额外副作用。
7. 花朵等级数据源：`sync.cultivateTot.cultivateMap[flowerId].lvl`（兼容 lvl/level/lv 字段，复用 order-state.mjs `getCultivateLevel` 逻辑）。

## 明确排除

- 不处理精华不足时的合成、购买或兑换。
- 不修改种植、收获、订单、组队等其他现有逻辑。
- 不做按指定花朵优先升级的配置（仅按等级升序 + flowerId 升序）。
- 不调用 `gs.cultivate.clearCulCd`、`reduceByHelp`、`reduceByItem`、`unlockSlot`、`randomSkill` 等其他 cultivate 接口。
- 默认离线验收不执行真实账号写接口；真实运行验收必须取得单独明确授权。

## 风险控制

- 升级会消耗金币与精华，可能影响种植/订单所需资源；提供 `AUTO_HANDLE_FLOWER_UPGRADE=0` 关闭。
- 单轮不限量但每朵每轮只尝试一次；升级成功后按刷新后的资源状态重新计算候选，资源不足时自然收敛，不会死循环。
- 服务端校验可能与本地判断不一致（如金币/精华精度、是否需要先进入培养界面）；失败仅记录错误，不影响循环。
- 服务端 upgrade 响应结构未实测，预期与 harvest 同模式（响应 value 含 cultivateTot / $usrTot 增量）；实现时按 `washResponse` + `mergeLandSync` 处理，并在 notes.md 记录实测结果。
- 工作区存在历史遗留未提交修改；实现只做定点增量，不覆盖既有改动。
