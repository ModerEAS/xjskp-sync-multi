# 备注与风险

- 复用现有轻量接口，不新增服务端 API。服务端默认轻量响应不含 `logs`，前端也没有用轻量 projection 替换 `gardenData`/`orderData`，避免影响需要完整字段的页面；本次只更新 `state.status`/`statusEtag`/`statusLoadError`。
- `statusReadMeta` 只代表最近一次完整读取来源；轻量刷新不修改它（测试断言状态标签仍为“已刷新（首次打开）”）。`statusEtag` 代表最近一次成功摘要的 ETag；失败/畸形响应不覆盖它，304 只清 `statusLoadError`、不重绘。
- 只保留一个 5 秒定时器；`refreshAfterAction` 的普通动作刷新随 `refreshLive` 顺带获益，不新增独立动作后轮询；每次 live tick 最多新增一个轻量 status 请求，位于操作日志之后串行执行。
- 失败只写既有 `statusLoadError` 并保留旧成功状态/ETag，不把空摘要写成 `-`/0，不弹新文案；既有 runtime 离线错误展示（“状态不再实时”）未改动。
- 边界：若本地状态文件本身未更新，摘要不会变化；服务端完整读取 `full=1` 的既有失败行为（含切号后替换账号失败）保持原样，未在本任务扩大改动。
- 本轮按任务要求不实机、不访问真实账号/网络/浏览器、不启停服务、不 git add/commit/push；页面需在部署后加载新静态资源（必要时刷新页面一次）。
- 并发：旧代际/切号后迟到的轻量响应由 generation + selectedProfileId 双检查丢弃；离线恢复拍跳过轻量分支，保持原一次 full 读取。
