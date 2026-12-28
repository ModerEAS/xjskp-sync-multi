已读手册：AGENTS.md、docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md。

# 游戏在线资源枚举 / 下载 / 只读检查（online-resource-inventory）

- 日期：2026-12-28 深夜（Asia/Shanghai）；执行：activity-reward-scout。
- 任务：task-250 rev14；Timeline tree=tree-4d8edd577e4b1db5；tasks=online-game-resources-r77。
- Status：Draft，检查与下载完成（仍有下文列明的缺失项，不宣称全站无遗漏）。
- 授权边界：仅按用户新授权对公开静态 CDN 发 GET/HEAD；未登录、未用任何主号凭据、未碰主号、未发业务请求、未启停控制台/worker、未改原包/业务/设置/日志/主状态、未执行 Git 写操作。新文件只有本报告；下载/校验证据在独立 `runtime/online-game-resources/`（runtime 不提交）。

## 1. 结论摘要

1. **公开静态入口可用，不需鉴权。** 最新有效 release 指针为 `541.0.24 / f950a`；公开 CDN `https://hygncdn.babigame.cn/` 主源可读，镜像 `https://hyhmcl.babigame.cn/` 抽样同字节；`work/latest-game-info.json` 的公开包地址（`mdn.alipayobjects.com`，无 query）HEAD 200、长度3,186,663字节，与本地包一致。
2. **共成功下载 28,083 件、1,497,710,594 字节（约1.395 GiB）**，全部在独立目录逐件记 status/bytes/sha256：模块48、原版 bundle config 37、可读展开 config 37、import pack 37、native资源27,924；另记录失败121件（模块14+原生107）。文件数/字节与落盘清单严格对平。
3. **最重要的未取得入口是 `project.json`**：两个已确认公开 CDN 根的 `/project.json`、`/my-project.json`、`/remote/project.json` 皆404；仓库没有保存可按公开地址 GET 的页面 origin。因此运行时 `remoteCfgEnabled/remoteCfgRoot` 覆盖值仍未知，不把静态 `config.json` 当 project.json，也不猜域名/接口。
4. **在线下载补到了本地 tar 没有的37个 bundle 脚本、配置、import pack与native媒体**；所有可解码文本已解析。未发现能改变此前账本结论的新可领证据；在线语言新增若干福利/渠道文案线索（美团、桌面/订阅、粉丝福利等），但没有对应账本/按钮资格证据，不能写成可领。

## 2. Active 指针与公开入口判断

- 有效指针：`runtime/status/game-release-active.json` → `releaseId=541.0.24-2d0f2e199d6f--f950a`，activatedAt=2026-12-28T11:07:30.081Z；以现有只读解析器 `readActiveGameRelease({rootDir:process.cwd()})` 实调返回 valid、code `541.0.24`、data `f950a`。旧 `runtime/status/game-data-active.json` 仍是12-08的7eb77旧值，只作遗留冲突记录，不覆盖 release。
- CDN 根来自现有源码 `work/sync-static-config-download.mjs` 的公开兜底常量；取样验证：两源 `src/settings.69204.json` 皆200/2253字节同sha；镜像另测 raw config、import pack 同sha。实际完整下载只用主源，镜像用于失败复核，避免重复下双份流量。
- 最新 `work/latest-game-info.json`：`appVersion=541.0.24`、`pkgUrl.pkgUrl` 为公开 HTTPS包对象；http只 HEAD一次。本地 `work/game-pkg-2021004163668677-latest.bin` 3,186,663字节、sha256 `cfa8c5a4…f9f1e0`，与新公开URL长度一致，故不重下同一包。
- 本地 tar/settings/game.js：settings 的 `projectBundles` 37项、`preloadBundles=main/resources`、打包默认 `remoteBundles=[]`；嵌入 `bundleVers`/`bundleConfigVers`/`bundleJscVers` 各37项；`modules.json.main` 62文件。在线实际入口按这些版本表构造并验证，不以旧资源hash猜。
- **未取得/不推断**：`project.json`（及可选 my-project）在公开根源未知；`mo.PROJ.load`源码是相对页面 `/project.json?version=<entry>`，报告不写 query，不调用可能需账号的配置查询来发现真实origin。若真入口需登录/鉴权则停报；目前结论是「已核公开根无此文件，真实 origin 与是否需要鉴权未知」，不是404即不存在。

## 3. 全量下载清单与文件布局

落盘根：`runtime/online-game-resources/`；文件按公开 URL 的 path 原样镜像到 `by-host/hygncdn.babigame.cn/`（保留 `assets/<bundle>/...`、`src/...`）。主总账 `inventory-summary.json`；分项记录 `download-modules.json`、`download-configs.json`、`download-configs-expanded.json`、`download-import-packs.json`、`native-<bundle>.json`。每条成功记录含去query URL（公开静态，全程无token）、相对落盘路径、status、bytes、sha256、必要时contentType/ext；失败记录含bundle/path/type/尝试过的扩展/状态。

| 类别 | 尝试 | 成功 | 失败 | 成功字节 | 说明 |
| --- | ---: | ---: | ---: | ---: | --- |
| `modules.json.main` 模块 | 62 | 48 | 14 | 2,759,483 | 37个 bundle `index.<bundleVers>.js` 全成；另11个 src/引擎/设置；14个根级文件404（见§4） |
| raw bundle config（实际版本路径） | 37 | 37 | 0 | 1,735,906 | `assets/<bundle>/config.<bundleConfigVers>.json`，含资源压缩tree |
| 展开 bundle config（脚本版本路径） | 37 | 37 | 0 | 3,259,049 | `assets/<bundle>/config.<bundleVers>.json`；用于语义解析paths/uuids/versions；resources版与 `work/resources-config-aabc9.json` sha相同 |
| import pack | 37 | 37 | 0 | 19,441,067 | raw config 的pack UUID+importVer → `assets/<bundle>/import/<u0:2>/<u>.<ver>.json`；全部合法JSON |
| native 媒体/数据 | 28,031 | 27,924 | 107 | 1,470,515,089 | 依展开config的 versions.native+decodeUuid 定位；GET成功即落盘并校验sha256 |
| **合计** | **28,204** | **28,083** | **121** | **1,497,710,594** | 落盘 by-host 实测28,083文件、同字节数，与记录一致 |

Native 成功构成：`.png` 22,031、`.jpg` 1,274、`.mp3` 488、`.atlas` 2,070、`.bin` 2,046、`.text` 12、`.wasm` 1、`.plist` 2。按声明类型：ImageAsset 23,298成功/104失败；AudioClip 488全成；sp.SkeletonData 2,046全成；cc.Asset 2,083全成；TTFFont 0/2失败；无path归属类型9成功/1失败。bundle体量最大 resources 920.81MB（20,566件成）、spine472.91MB（6,572成）；有native条目的bundle共13个，其中8个全部成功，resources、spine、dy_2002、dy_2004、comm有失败。

## 4. 失败 / 缺失项（未把缺失写成不存在）

### 4.1 根级/引导模块14件：两公开源HEAD均404

`.mini-ide/project-ide.json`、`common/game.js`、`engine-adapter.fe5ed.js`、`game.js`、`game.json`、`gravityengine.mg.my.min.js`、`index-541.0.24.js`、`main-ccb.js`、`modosdk-adapter-hmzfbxyx.min.js`、`myxyx_sdk_v4.8.10.js`、`pc_interactive_adapter.js`、`splash.min.js`、`src/assets/scripts/game.js`、`web-adapter.js`。

判断：这些路径在 `modules.json.main` 内，但不在已确认静态CDN根；本地 tar只有其中部分文件（如game.js/settings等），剩余可能由宿主页面/包入口或另一个源提供。**没有换未知域名重试或猜目录**；不把404当游戏无此模块。bundle内 `assets/.../index.js` 37/37均已取到，故业务逻辑脚本不缺；缺的是顶层壳/SDK/适配器在线副本，本地包+当前已取源码仍可静态审计。

### 4.2 Native清单107件：主源和镜像候选扩展均404

- **resources 102件图像**：`mo/zh/dy/item_big/*` 41、`mo/zh/dy/item/*` 41、`mo/zh/dy/flower/*` 16、`mo/zh/sp/23726_2`、`23726_3`、`23722_3`、`23722_2` 各1（共4个sp）。全部声明cc.ImageAsset；对每件依manifest UUID/version探过 `.png/.jpg/.jpeg/.webp/.bmp/.gif`（部分补试ktx/ktx2/pvr/astc等）主源404，并在镜像试同候选无200。
- **spine 2件图像**：`mo/zh/spine/23722/main`、`mo/zh/spine/23726/main`；同法404。
- **dy_2002、dy_2004 各1个 `cc.TTFFont`（font_ui_cn）**：ttf/otf/ttc/woff/woff2等候选主/镜像皆404。
- **comm 1件 `<no-path>`（hash 50145）**：从 expanded config 仅知UUID/hash，无path/type；试常见媒体/JSON/文本/atlas等主/镜像无200。

上述107件有明确config条目，但当前公开静态两源没有可取得文件；可能是构建未发布/按平台剔除/压缩扩展不在候选，**不等于永久不存在，也不据此宣称奖励可领**。完整条目、UUID、hash及尝试结果在各 `native-*.json` 的 `ok:false` 与 `inventory-summary.json.failuresByCategory.native`。未做全站扫描或目录爆破。

## 5. 完整性对账与解码检查

1. **配置**：在线 `resources` native `g-data` 8,318,604字节，sha256前缀`28cf13d5d68ef703`，与本地 f950a/active数据逐字节相同；下载的展开 `assets/resources/config.aabc9.json` 与 `work/resources-config-aabc9.json` sha256相同。线上 `src/settings.69204.json` 与本地 tar settings解析后JSON语义相同（sha差异来自字段顺序/序列化，非值）。
2. **文本/文案**：12个 `.text` native资产全部是合法JSON：`g-data`、`g-lang-text`（297,155字节、5,712条键值）、`g-data-dlg-main`（2,722,436字节）、`g-data-dlg-evt`（64,389字节）、`mo/zh/res`（413,346字节，资源扩展/路径索引）、`mo/zh/sp/sp`（1,156,397字节，spine/贴图索引），以及dy_2001/2/3和miniGame_wx的三个中文小游戏语言JSON。`g-data-dlg-main/evt`为 `c_dialog` 对话表，不是新增奖励配置；没有发现新活动/奖励表。
3. **import pack**：37包均JSON.parse并递归抽取字符串，共425,966个字符串（中文190个），对福利/奖励/领取/预约/直播/免费/礼包/签到等词检索为0（这些UI文案主要走本地化键，不在prefab文本里）；不能据此认定无相关按钮，只说明没有可直接读出的额外文案。
4. **图片/音频/二进制**：下载并校验了字节与hash，但未做OCR、逐图目视或音频语义分析（任务仅只读内容检查，没有人工看图链路）；PNG/JPG/MP3等只能确认存在、类型/大小/hash和路径名。未解码的二进制不声称检查过内容。

## 6. 在线资源里的新线索（仅线索，不作已证可领）

- `g-lang-text`有5712条；奖励相关词命中例如「奖励」305条、「领取」187条、「免费」29条、「礼包」96条、「红包」25条。多数对应既有宝箱/分享/抽奖/渠道面板，不重复立项。
- **美团渠道福利**：主 `game.js` 有 `mt_tab_desktop`引用，位于sdk.isEnabled("collectToDesktop")分支的页签集合；在线语言有「桌面福利」「桌面收藏」「订阅好礼」「美团二楼订阅成功后可领取奖励」「从手机桌面进入/从手机桌面图示进入才可领取」「完成添加桌面任务，领取丰富奖励」。旧interface-inventory只按SDK类不可做登记过collectToDesktop；本次新增的是渠道文案证据，仍无此测试号资格/账本，不能自动领取，不据此猜API。
- **抖音粉丝福利文案**：主客户端有 `tt_follow_welfare1/2`（各2处引用）：文案称「粉丝量达成%sW，持续7天后将关闭此活动」「活动将在%s后关闭，请及时领取奖励」。补充了此前该入口只有字段名的语义线索；具体W档位、截止、奖励、账号/渠道资格未知，静态c_open是否运行态开放仍未核，不写可领。
- **仅见文案/旧皮肤**：`seven_day_welfare=七日福利`、`eight_day_benefit=八日福利`、`doublefes_3=十一日福利`只在actDraw的import pack字符串中出现，主game.js无字面引用，不能等同七日登录或新签到；`dailySpecDiscount=每日特惠`只是促销字面，不能认定免费；`paper_crane2=看视频可领取`见main paper-crane旧活动代码(c_share[24])，是否在期/已覆盖未验证；`freeTrial/claim_free`等是泛用文案，均只列为待人工看图/运行态核实。
- `project.json`的缺失仍是最大未知：不能从本地tar/公开CDN根/现有静态报告复原运行时远程开关与覆盖值；如要求补齐，需要用户提供游戏公开网页的根地址或另行明确授权的配置入口。

## 7. 交付与交接

- 报告：本文件。
- 下载原件/校验：`runtime/online-game-resources/by-host/hygncdn.babigame.cn/`（28,083文件、1,497,710,594字节）；主总账 `runtime/online-game-resources/inventory-summary.json`；分项/失败明细/重跑脚本 `download-native.mjs` 同目录。所有下载仅为公开静态副本，未写回work或原始包。
- 后续只读优先：①若用户给公开project.json根，单独GET核对remoteCfgEnabled/root；②补查14个根模块是否在另一明确公开官方源；③人工可看时再确认107未取到native是否确为未发布；④对语言里的美团/抖音粉丝福利做运行态/账本核对，当前全部保持不自动化。
