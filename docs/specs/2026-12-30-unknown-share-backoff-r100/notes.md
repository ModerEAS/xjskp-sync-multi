# Notes / 风险与后续（r100）

- **5201语义未知**：只有 lead 提供的测试号真实结构化响应，官方 `c_msgCode` 查无该码故无官方文案。不要写“活动结束”“永久失效”“账号异常/封禁”；它可能是临时资格/活动/风控/参数/其它，均未证实。也不要混淆活动定义表里同数值的5201编号。不要为了测试主动制造5201或做探测请求。
- 退避是请求纪律，不是结论：视频首次仍10m，同码连续失败后续1h→6h→24h封顶，此后每24h最多一次恢复尝试；不是永久封禁、不是永不清。成功/换码/明确终态才清或重置。重复同码超过4次仍保持每24h一次（count继续增长用于审计/展示，delay封顶）。
- **礼包8**：原同进程 `freeGiftbagCache` 已让它不会10分钟重撞share8（等待shop的cd；代码默认7200s，实际读取bag.cdSeconds，本轮未实机读取）；它重启即忘。新持久退避在cache miss后挡住share8，首次记录的until=max(now+10m,该次shop cd到期)，不缩短原冷却；跨进程仍按持久until。之后同码增长，超过2h cd后可见6h→24h；若实际cd本身更长，以原cd为下限，可能超过新退避24h（保留原保护，不假装缩短）。
- **enter前门控（候选交集修正版，未实机）**：lead实机确认基础退避版本c1–c18仍每轮发 `gs.shopGiftbag.enter`；首版77fd7f9门控用“账户启用集合”仍被实机证明失败：测试号8/15开关都true但静态可领候选只有share8，15从未有真实候选/退避，导致永不skip。修正版在原有额度计划移除blocked后、enter前，用已读取静态 `shopGiftbagConfigRows` 按与 `collectFreeGiftbags` 相同筛选（type=1、shareId>0、id正整数）得到真实配置shareIds，再与剩余enabled取交集；仅非legacy、交集非空且交集内全部有未到期结构未知退避（含坏账本24h degraded/写失败内存保守）才 `return`并打固定 `freeGiftbagEnterSkipped`（shareIds仅列实际交集）。任一真实启用候选缺失/已到期照原enter；新增真实share15候选而8仍活跃→enter恢复且只试15。交集为空（如缺配置或只有未启用候选）不视作“全退避”，仍旧enter但不会越权领取；type2/id0诱饵不算候选。普通shop缓存、普通额度耗尽、非结构化timeout/unknown仍非skip依据；到期恢复一次探测/至多一次尝试；不新增请求/IO。**残余**：legacy `AUTO_CLAIM_FREE_GIFTBAG=1`可超出账户启用范围，保守不套用，仍每轮enter。看代码/测试时勿把首版当最终；修正版尚待提交部署实机。
- 礼包退避按shareId聚合，若同一shareId8对应多个shopId，其中一个5201会使同shareId的其它礼包领取也延后（保守降频）；成功任一个会清该shareId streak。此为有意的shareId粒度取舍。
- 持久账本在 `runtime/system/video-share-unknown-backoff/<profileId>/share-<shareId>.json`（或覆盖目录）；只存version/shareId/code/count/untilMs，不存message/token/账号原值。profileId在目录名沿用既有usage-ledger约定，不进日志/docs。默认每个profile隔离，不写default。
- 降级：损坏/不可读→当前进程按该share 24h封顶保守挡，不覆盖坏文件，到点给一次恢复尝试（若仍坏文件存在，新进程仍按新now再24h）；写失败→内存至少24h且标记persistenceFailed，之后不降档，但立即崩掉时磁盘未写成，无法跨崩溃记住，残余风险。成功收到但清盘失败→业务成功不回滚，旧记录可能使后续偏保守（不会多请求）。
- 旧 `VIDEO_SHARE_UNKNOWN_FAILURE_COOLDOWN_MS` 导出仍为10分钟；新增的是数字结构化未知码路径，文本/timeout/非数字业务码（包括原测试里的waterwheel_tips10等）原10m内存、不持久、新state可立即试均保留。
- 测试只用 stub/tmp；未调用settings/未启停/未发真实请求/未部署/未commit。基础退避b6f6ef0及首版门控77fd7f9已由lead提交并做过实机；77fd7f9实机失败见progress（22:54:44 c1仍有freeGiftbagPlan），修正版是当前未提交工作树改动，需lead复核决定提交、部署和批准后的极窄观察窗口。观察优先看 `videoShareCooldown`（未知数字码/count/persisted/cooldownMs）、`videoShareUnknownBackoff`（礼包失败）、`freeGiftbagEnterSkipped`（真实启用候选全部受阻时固定reason/shareIds/最早到期/剩余ms）、`videoShareUnknownBackoffSkip`、降级/写失败告警；若仍每轮 `freeGiftbagPlan`，核对当前部署是否含候选交集修正、退避是否到期、是否legacy模式或新进程坏账本。不要打印原始错误message或账号标识。


## 2026-12-31 行为合同修订（lead 授权）

- 实机新反证：测试号新进程 07:34 c1 与 08:34 c86，share13 首档收到结构化未知 5201 后仍在同轮补发 id=1，产生2次请求/只记1次 streak；share9/10各只1次。原 Frozen 句“未知失败仍各尝试一次”因此废止，改为首档结构化数字未知码即停余下 ext；非结构化 unknown/timeout 仍保持原行为。
- 这是有依据的最小行为变更：修在 `work/video-share-line.mjs` 循环终止条件，退避档位/存储/额度/开关不变；用户持续迭代授权下由子代理实现，lead独立复核测试后提交。
