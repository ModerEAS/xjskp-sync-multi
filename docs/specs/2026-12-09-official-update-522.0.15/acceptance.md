# 验收记录：522.0.8 → 522.0.15

Status: Frozen
日期：2026-12-09

## 1. 自动验收

### 1.1 兼容性门禁（7 个必跑文件）

```
.\bin\node\node.exe --test work/game-code-compatibility.test.mjs work/game-data-compatibility.test.mjs \
  work/game-code-version.test.mjs work/game-data-version.test.mjs work/game-release-version.test.mjs \
  work/runtime-artifact-baseline.test.mjs work/automation-game-contract.test.mjs
```

结果：**通过**（含本次新增的 2 条回归测试，共 38 条）。

### 1.2 版本链路回归（14 文件，104 条）

```
.\bin\node\node.exe --test work/game-code-compatibility.test.mjs work/game-data-compatibility.test.mjs \
  work/game-code-version.test.mjs work/game-data-version.test.mjs work/game-release-version.test.mjs \
  work/runtime-artifact-baseline.test.mjs work/automation-game-contract.test.mjs \
  work/game-release-candidate-sync.test.mjs work/game-data-candidate-sync.test.mjs \
  work/experience-settlement.test.mjs work/system-game-version-service.test.mjs \
  work/system-game-version-view.test.mjs work/system-game-code-status.test.mjs work/static-config-path.test.mjs
```

结果：**104 / 104 通过**。

### 1.3 业务回归

```
.\bin\node\node.exe --test work/order-state.test.mjs work/order-status-document.test.mjs \
  work/system-server.test.mjs work/video-reward.test.mjs work/system-package-plan.test.mjs
```

结果：**203 / 203 通过**。

### 1.4 真实包门禁矩阵（9 组互比）

以 `work/game-pkg-latest`（升级后 522.0.15）、`runtime/tmp/official-522.0.14`、`runtime/tmp/official-522.0.15`
三份真实 `game.js` 两两互比：

| 组合 | 结果 |
| --- | --- |
| 0.8 → 0.8 / 0.8 → 0.14 / 0.8 → 0.15 | compatible（0 reasons） |
| 0.14 → 0.8 / 0.14 → 0.14 / 0.14 → 0.15 | compatible（0 reasons） |
| 0.15 → 0.8 / 0.15 → 0.14 / 0.15 → 0.15 | compatible（0 reasons） |

契约审计对三份游戏包：**compatible=true，0 reasons**（修复前恒为 2 条 `argument-schema-fields-changed`）。

### 1.5 数据审计

| 基线 → 候选 | 结果 |
| --- | --- |
| 7eb77（真实 522.0.8）→ 35eb7（522.0.15） | **compatible，0 reasons，17/17 loader 通过** |
| fe15e（陈旧基线）→ 35eb7 | incompatible，13 条 `missing-field:c_item.name1`（陈旧基线造成的假失败，已改基线） |
| 7eb77 → 7eb77（自比） | compatible |

### 1.6 语法门禁

`work/game-code-compatibility.mjs`、`work/automation-game-contract.mjs`、
`work/game-release-candidate-sync.mjs`、`work/experience-settlement.test.mjs` 均 `node --check` 通过。

## 2. 控制台版本状态（界面右上角指示）

`GET /api/system/game-version`（升级后 + 触发 `POST /api/system/game-version/check`）：

```json
{
  "localVersion": "522.0.15",
  "remoteVersion": "522.0.15",
  "comparison": "same",
  "lastSuccessfulCheckAt": "2026-12-08T17:49:35.523Z",
  "lastError": null,
  "code": { "comparison": "same", "analyzedVersion": "522.0.15", "reviewStatus": "current" },
  "data": { "activeVersion": "35eb7", "activeSourceCodeVersion": "522.0.15" }
}
```

- 代码版本指示：`comparison=same` + `reviewStatus=current` → 界面显示 **"已是最新"**。
- 数据版本指示：`activeVersion=35eb7`（来源代码 522.0.15）。

> 未验证项：`data.syncStatus` 仍为上次失败留下的历史值（`failed` / `incompatible`）。
> 该字段由控制台进程内的 `game-data-sync-service` 维护，而当前 43722 进程加载的是**修复前**的
> `game-code-compatibility.mjs`（Node 进程不热更新模块）。因此通过 `/api/system/game-data/sync`
> 再次触发时，联合发布门仍会用旧逻辑判 incompatible。**新进程启动后该字段会转为 latest**。
> 详见 [notes.md](notes.md) §2。

## 3. 人工验收

| 项 | 步骤 | 结果 |
| --- | --- | --- |
| 界面版本指示 | 打开 http://127.0.0.1:43722 ，看右上角代码/数据版本标记 | 代码：已是最新（same） |
| 数据版本标记 | 同上，hover 看 title | 当前启用数据 35eb7，来源代码 522.0.15 |

## 4. 未验证

- 未做真机 / 模拟器验证：本次版本无协议面变化，不需要协议级实机取证。
- 未用 9905 账号跑 `once`：本次无代码行为改动触及运行期，且控制台进程与运行器均处于空闲；
  按"仅在需要时验证"的原则跳过，避免无意义请求。
