# 第 5 项变更边界快照

Status: Frozen

快照时间：2026-08-12，第 6 项实施前。

## 用途

当前工作区包含第 1～5 项以及用户既有修改，部分代码位于同一文件中，无法安全地用整文件暂存或提交实现物理隔离。本清单以 SHA-256 和行数固化第 6 项前基线，后续差异只以本快照为起点复核。

| 文件 | 行数 | SHA-256 |
| --- | ---: | --- |
| `package.json` | 24 | `7a08aca945c105b460b56b3bbc33c03c6217593be143f8598043f9a2d898ee7b` |
| `work/account-scheduler.mjs` | 227 | `0c29ae1ccaef1835e10ca59faa05dd6932ea7c91c8f3f6ce9747a70a94eb4723` |
| `work/account-scheduler.test.mjs` | 154 | `40689b29506f13b2b9d911ce37d8dc873a0a0f1fbcb2d660180c438a2024f50f` |
| `work/inspect-garden-dryrun.mjs` | 12,185 | `a2d32823113075f1ccea85ad04b4d8aa0dd597dbded471bd4a8a2aca5db6c35e` |
| `work/inspect-garden-cycle.test.mjs` | 14,710 | `077744f91c9e08b7b7f0a343f7940592737cbd2fcfea5c292e12d7e859dc6b84` |
| `work/account-command-gateway.test.mjs` | 933 | `c8e5dff4904134573a04da672e018349a8c67a4d8cf152c61da4e7deb4600e3d` |
| `work/system/package-green.mjs` | 353 | `8e52af459f7dd76563b0176a1a95042b43ad52af65dba19a37e8080ddfebde0b` |
| `work/system-package-plan.test.mjs` | 269 | `56bb94d2e43ba565d2558ed8bd55ec5f698537e7fe1469ac0b07137f0b4da81e` |

## 第 5 项专属新增文件

- `work/account-scheduler.mjs`
- `work/account-scheduler.test.mjs`
- `docs/specs/2026-08-11-account-scheduler/`

## 第 5 项共享修改文件

- `work/inspect-garden-dryrun.mjs`
- `work/inspect-garden-cycle.test.mjs`
- `work/account-command-gateway.test.mjs`
- `work/system/package-green.mjs`
- `work/system-package-plan.test.mjs`
- `package.json`

## 验收基线

- 全量测试：1282/1282。
- `npm run check`：通过。
- 真实双账号空闲请求降幅：83.6% 与 81.4%。
- 可见运行实例：`90eca563-6668-4d63-8534-316131cf3112`；两账号周期错误均为 0。

