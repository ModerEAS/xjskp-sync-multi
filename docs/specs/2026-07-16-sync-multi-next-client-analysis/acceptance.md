# xjskp-sync-multi-next 安全副本与客户端源码解析验收

Status: Frozen
Date: 2026-07-16

## 当前状态

本需求已于 2026-07-16 Frozen，冻结状态仍有效。Task 1 安全副本、Task 2 身份与端口隔离、Task 3 离线解析工具骨架、Task 4 fixture 输入校验与原子发布、Task 5 fixture 格式化与基础索引，以及 Task 6 fixture 客户端业务地图均已完成并验证；真实客户端解析和最终验收仍为“未验证”。

## 自动验收

### A. 源目录不变

- [x] 复制前生成 `xjskp-sync-multi` 文件路径、大小和 SHA256 基线。
- [x] Task 1 完成后重新计算源目录哈希。
- [ ] 任务结束时源目录相对基线无新增文件、删除文件或内容变化。
- [x] Task 1 的 Git 状态比较未出现由本需求造成的源目录新差异。

状态：Task 1 已验证；后续 Task 仍需继续复核。

### B. 副本范围

- [x] `xjskp-sync-multi-next` 存在。
- [x] 程序、测试、客户端包和 `bin` 已复制。
- [x] `runtime` 不存在。
- [x] `outputs` 不存在。
- [x] 未复制账号、设置、日志、状态临时文件和运行锁。
- [x] `copy-manifest.json` 能验证包含文件的 SHA256。

状态：Task 1 已验证。

### C. 身份隔离

- [x] 副本包名为 `xjskp-sync-multi-next`。
- [x] 默认端口为 `43722`。
- [x] 发布目录和自标识不再指向原包。
- [x] 副本静态测试覆盖包名和端口。
- [x] 不启动控制台也能完成身份隔离验证。

状态：Task 2 已验证；2026-07-17 审查修正补强验证通过。

### D. 解析工具隔离

- [x] AST 依赖只出现在 `client-analysis/tools/package.json` 和锁文件（Task 3 已验证）。
- [x] 副本根 `package.json` 没有新增解析工具生产依赖（Task 3 已验证）。
- [x] 工具使用 Node.js `>=22`（Task 3 已验证）。
- [x] 工具 fixture 测试通过（Task 3 已验证）。

状态：Task 3 已验证。

### E. 版本与发布安全

- [x] fixture manifest 记录输入 `game.js` SHA256 和大小（Task 4 已验证）。
- [x] fixture build 失败不更新正式版本目录或 `latest.json`（Task 4 已验证）。
- [x] fixture 同版本不同哈希拒绝覆盖并保持 `latest.json`（Task 4 已验证）。
- [x] fixture 相同输入返回既有版本而不覆盖（Task 4 已验证）。
- [ ] 相同输入重复解析的生成产物哈希稳定。

状态：Task 4 的 fixture 输入读取、manifest、失败隔离、冲突拒绝和幂等返回已验证；真实 `370.0.22` 输入及生成产物稳定性留待 Task 11。

### F. 基础解析产物

- [x] fixture `game.formatted.js` 能再次通过 JavaScript 语法解析（Task 5 已验证）。
- [x] fixture 控制器、界面、接口、配置表和调用位置索引存在（Task 5 已验证）。
- [x] fixture 每个索引项能够追溯到原始字节范围（Task 5 已验证）。
- [x] fixture snippet 文件及哈希存在（Task 5 已验证）。
- [x] fixture 动态或无法确认的调用进入 `unresolved.json`（Task 5 已验证）。

状态：Task 5 仅以临时 fixture 验证基础机器产物；真实 `game.js` 的正式产物留待后续 Task 验证。

### G. 客户端业务地图

- [x] 业务地图综合控制器、界面、接口、配置表和引用关系（Task 6 fixture 已验证）。
- [x] 每个发现项被分配到客户端业务域或 `unclassified`（Task 6 fixture 已验证）。
- [x] 未分类数量和原因有统计（Task 6 fixture 已验证）。
- [x] 活动框架和具体活动实例能够区分（Task 6 fixture 已验证）。
- [x] 业务分类不依赖现有自动化文件结构（Task 6 实现已验证）。

状态：Task 6 仅以临时 fixture 验证机器业务地图与目录草案；fixture 已覆盖 `no-client-domain-evidence` 与 `missing-static-evidence` 两类未分类原因及逐原因统计。真实 `game.js` 的正式业务地图留待后续 Task 验证。

### H. 文档完整性

- [ ] 客户端事实文档入口存在。
- [ ] 客户端业务目录依据真实业务地图复核。
- [ ] 重要结论引用稳定 snippet 和原始字节范围。
- [ ] 文档相对链接、索引链接和 snippet 链接全部有效。
- [ ] 自动化对照与优化建议位于独立开发分析层。

状态：未验证。

### I. 项目检查

- [ ] 副本 `npm run check` 通过。
- [ ] 分析工具测试通过。
- [ ] 目标静态测试通过。
- [ ] 全量测试中的既有失败与新增失败明确区分。
- [ ] 没有通过删除测试、跳过测试或降低断言掩盖失败。

状态：未验证。

## 人工验收

- [ ] 抽样检查客户端平台、核心业务、社交业务、扩展玩法和活动文档。
- [ ] 抽样结论能够从文档跳转到对应 snippet，并核对原始代码范围。
- [ ] 客户端事实文档没有以“当前自动化是否支持”为分类依据。
- [ ] 优化候选的客户端证据、当前实现、收益、风险和测试建议清晰。
- [ ] 源目录 `xjskp-sync-multi` 可继续按原方式使用，未被副本工作破坏。

状态：未验证。

## 安全验收

- [ ] 未复制或输出账号凭据、token、cookie 和 `.env` 内容。
- [ ] 未上传客户端源码或解析产物到外部服务。
- [ ] 未启动真实账号。
- [ ] 未执行收益动作。
- [ ] 未修改 `xjskp-sync-multi`。

状态：未验证。

## 冻结前已验证

- [x] 用户确认副本名称为 `xjskp-sync-multi-next`。
- [x] 用户确认排除 `runtime` 和 `outputs`。
- [x] 用户批准混合解析方案。
- [x] 用户批准客户端事实层优先、自动化对照层独立。
- [x] 用户批准错误处理、测试和验收边界。
- [x] 本轮未创建副本、未修改业务代码、未启动账号。

## 当前结论

需求保持 Frozen。Task 1 至 Task 6 已完成各自范围内验证；真实客户端解析和最终验收仍不得标记为通过。下一步必须等待用户复核，只有再次确认后才可开始 Task 7。
