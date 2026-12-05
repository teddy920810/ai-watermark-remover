# 兼容实现与退出条件

## GA4 免费 Gemini 历史事件名迁移

所有者：研发与增长维护者。替代：共享 gtag 发送边界与 [GA4 埋点方案](product/GA4_TRACKING_PLAN.md) 中的统一业务事件。旧 `gemini_free_*` 不再作为新事件名称双发；GA 中的历史记录保留，下载由“每结果一次”改为“每次有效动作一次”，切换前后次数不能直接比较。复核阶段：本地事件与浏览器回归、必需 CI、Site/App 部署及真实 collect／Realtime；退出证据记录在对应发布 PR 与生产验收记录中。不因文档日期自动删除 GA 历史数据、已有报表或用户资料。

## 构建工具依赖安全修补

所有者：构建/发布维护者。`cross-spawn` 固定为已修复 Windows 参数注入的 7.1.2。`@vercel/nft` 引入的 `@mapbox/node-pre-gyp@2.0.3` 仍依赖有高危解包漏洞的 tar 7，因此仅在该父依赖内覆盖为 tar 8.1.2；项目支持的 Node.js 22/24 满足 tar 8 的运行要求。复核阶段：本次完整发布检查、Linux CI 与 Site/App 实际构建；退出证据：上游父依赖已原生选择修复版本且相同检查通过后移除此覆盖。不得为绕过审计回退到受影响版本。依据：[cross-spawn](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)、[tar](https://github.com/advisories/GHSA-mhqm-9wj8-w7r4)。

## SEO 截图来源更新（本地迭代）

所有者：内容/SEO 维护者。旧 `public/uploads/blog-20261118/how-to-remove-powerdirector-watermark/figure-1.jpg` 由 `public/uploads/seo-20261129/powerdirector-quick-edit.webp` 替代；新图来自图注所引 CyberLink 英文 Quick Edit 教程。原图字节保留，不自动删除。复核阶段：本地修改与验收，未发布。退出证据：后续授权发布后的最终 HTML 不再引用旧图、缓存与外部引用复核完成、内容负责人明确批准退出。本记录不授权清理其他旧资源或已逾期的历史工作树。

## 第四批精简记录

所有者：验收与发布维护者；替代：CreditsAcceptanceBudget 和 processing-acceptance.mjs 的统一授权入口。用户授权移除无正式调用的旧 AcceptanceBudget 执行类、声明和专属测试；历史账本、原预算记录与本机恢复资料保留原样。当前聚合的并发预留、审阅账户/会话/环境绑定、原单位核对及失败/UNKNOWN不释放预算继续生效。生产 smoke 工作流只保留公开检查，背景/物体命令别名委托统一收费验收入口。本地红绿测试和完整验证已完成；发布须通过必需 CI，并分别核对部署版本、公开检查与原任务只读恢复。本轮不发放或消费线上 Credits，生产状态以本轮验收记录为准。

## 第三批退役记录

第三批记录用户当时确认与授权的代码退役范围，已合入 `621f5bf`。部署与生产结果见对应发布记录。金融记录、历史任务与存储恢复资料继续保留。

| 退役项 / 所有者 | 当前替代 | 退役依据与验证 |
| --- | --- | --- |
| 旧上传、/api/jobs、JobService、旧请求/R2存储适配 / 后端维护者 | 六类操作统一v1/Worker | 无真实用户的明确前提、现行消费者检查、旧路由404、六操作与价格/幂等/归属/恢复测试；原字节保存在本机第三批scope快照 |
| 旧Provider remove facet、组合factory与专用配置 / 后端维护者 | WatermarkProvider submit/poll及当前适配器 | 当前供应商请求实现不改；旧配置不再阻塞v1；图片价格映射改名为imageCreditOperation并保持原值 |
| App 29项/Site 15项历史hash携带、下载器与原旧资源代理 / 发布维护者 | 构建只生成当前目标资源 | 两份 `retained-assets.json` 与下载脚本已移除，`46a92f8` 的 27/14 项是旧快照。现行 Site 资源继续按[独立部署规则](../apps/DEPLOYMENT_TARGETS.md)路由，第三批清理由[退役测试](../src/lib/build/legacy-retirement.test.ts)覆盖 |
| 可选独立gateway配置和生成命令 / 发布维护者 | 现有App→Site同域代理 | 仓库当前目标仅Site/App/Worker；保留SEO隔离、安全响应头和必需CI，组合开发/集成构建仍使用 |

现行v1仍使用的账户单位、服务端价格目录、身份、订单/来源账本、原报价、receipt/outbox、UNKNOWN和退款保护继续保留；不把“无真实用户”解释成清空金融或恢复依据。工作树、Git引用、运营/SEO原素材及历史恢复包不在本轮删除范围。

退役前的资源证据：`028a8d2` 之后为仍打开的页面保留两份 App 工作区脚本和一份 Site 上传脚本。`69fcdc9c`（App）和 `a909b8bf`（Site）之后按原 hash 增补两份 App CSS 和一份 Site CSS，累计 App 29 项、Site 15 项。当时的来源分别是 App 不可变生产部署和 Site 固定别名。这些记录用于追溯旧产物。

改动执行者维护，产品负责人确认例外，复核者核对退役证据。复核阶段到达时先检查消费者和数据，不按日期自动删除；生产数据未核实时保持pending。

| 兼容项 | 当前用途/所有者 | 替代/复核阶段 | 退出前证据 |
| --- | --- | --- | --- |
| 旧`freeUses`/`purchasedImageCredits`/`processingCredits`、报价hash与管理员默认CLI | 后端/支付维护者；旧账户、旧任务、退款、历史订单及旧客户端继续依赖 | 默认关闭的`credits`候选；逐账户draining后按来源证据原子切换，正式启用前复核 | 真实隔离PG竞争、精确账户/来源/环境核对、在途/未知/退款/捕获结清、兼容Worker/App及有界六操作验收；本地源码不证明已迁移。不得删除旧账本、quote/job/order或通过关开开关恢复旧扣费 |
| 旧无`X-Credits-Contract`客户端和legacy验收预算 | App与发布维护者；缓存页面/旧账户/历史预算保留 | 当前客户端发送`credits-v1`；新unit验收使用同一经审阅aggregate预算和具体readyScope | 原已接受任务仍恢复；旧客户端对新扣费须拒绝；旧10额度不能重解释为新1000，不因新轮次重置预算；缓存/账户/恢复窗口证据齐全后另行评审退出 |
| 旧Uploader、独立比较器和零消费者UI helper | P7源码已退役并随PR98发布；App/ImageDisplay为当前消费者；原件、hash和静态入边证据在台账 | 当前源代码入口已切换 | 不等于关闭旧API或删除已发布客户端资产 |
| `/app/image`、`/app/video`与本地草稿 | 已有深链与未提交文件；App维护者 | P4统一App外壳 | 深链/草稿/任务兼容；本轮不直接删除 |
| `/app/credits`、`#orders`、activeAttempt存储 | 支付与未知capture恢复；支付维护者 | P2公开Pricing拆分，持续保留 | 新SKU不能覆盖旧请求，按账号隔离和幂等恢复 |
| R2 CAS、attempt/receipt、旧allocation | 金融/供应商未知响应与退款；后端维护者 | P6/P7 | 财务终态、退款来源、旧数据迁移和保留期；不得清空来重跑 |
| 历史身份/旧会话 | 稳定Google账号归属；身份维护者 | P7只读复核 | 旧会话有效窗口、存量映射；无证据不删 |
| 旧单图蒙层和独立比较器 | P7已清理旧源文件与无消费者CSS；2026-11-01撤销P5替图，原路径/alt/素材恢复保留；研发管机制、运营/SEO管内容 | 代码清理与素材审阅分开 | 0/1/2图、加载失败和桌面/手机验收；烘焙控件/缺失图仍运营pending，素材更换与删除须内容授权并核对资源窗口 |
| 旧Uploader/CMS按钮文案字段及组件定义 | P7已移除无消费者CTA字段/组件定义/复制helper；存量JSON/schema仅作数据兼容，App不再消费 | P7清理无消费者表单/抽象，保留必要数据兼容 | merge保存不误删旧记录，存量JSON不得因表单清理而被误删；当前按钮和操作由代码维护 |
| 历史工作树与本地独有草稿 | P0已保全，原聊天持有 | P7归属核对与可恢复归档 | 附件归属、独有源码/证据和恢复包；本任务不绕过应用限制删除 |
| 本地重复部署暂存目录 | 发布维护者；`apps/site/dist`、`apps/app/.vercel/output`由`stageDeploymentArtifact`从`dist-target`复制 | 当前发布已交接且无服务/构建/部署占用时逐文件复核 | 文件集合、大小、SHA全部相同，保留源与发布证据后才清理副本；逐文件记录恢复来源。不得连带删除project.json、源产物、Worker上下文或历史材料 |

本地P0恢复manifest和逐项78项处置位于唯一重构台账旁；凭据继续留在原本机忽略配置，历史源码包不自动回灌当前实现。

## 待观察的退出证据

以下项目仍缺退出窗口或生产访问证据，本次维护不退役它们：

| 项目/责任 | 必须补齐的证据与退出顺序 |
| --- | --- |
| 身份与旧会话 / 身份维护者 | 有效会话窗口、存量稳定Google映射、换号和恢复依赖盘点；没有这些证据不删除旧身份或会话兼容。 |
| 金融与Provider控制 / 后端、支付维护者 | 订单/任务终态、退款来源、receipt/outbox、UNKNOWN积压、迟到结果和财务保留政策；UNKNOWN、SAVING、SETTLING及未完成退款继续保护。 |
| 公共素材 / 运营、SEO | 52个烘焙控件候选和1个原缺图的内容决定、明确授权及资源退出窗口；9个源PNG已缺的本地衍生文件继续保留，不能按可再生缓存删除。 |

R2媒体TTL、短期下载票据和敏感字段擦除的24小时恢复缓冲均不是上述控制记录、旧客户端或静态资源的退出证明。[字段擦除](product/SENSITIVE_RETENTION.md)只按单次计划手动运行，不授权定期调度或删除金融记录。P0/P7恢复包、首失败、原用户PNG、付费验收媒体和预算账本继续保留；历史工作树与分支归属另行核对，本清理不处理Git引用。

## 分支与工作树保留项

普通 feature 远端由 GitHub 在合并后自动删除，本地由 PR owner 按[开发指南](DEVELOPER_GUIDE.md#合并后的分支收尾)完成条件删除。真正需要远端引用的恢复或其他 PR 依赖才登记例外；本地占用只阻止本地删除。以下旧集合继续保留，本表不授权批量删除或解除既有保护。

| 保留项 | 责任 owner | 下次复核与退出证据 |
| --- | --- | --- |
| 上轮 `codex/download-filenames-20261101`、`codex/seo-content-api-20261101`、`codex/video-entry-credits-20261101`、`codex/content-api-merge-recovery-20261101`、`codex/payment-recovery-20261101`、`codex/refactor-release-record-20261101`，以及 `codex/maintenance-closure-20261101` | 总控聊天 `01a190a1-ac52-7a53-a1da-5e3a9f6968c1` 负责逐条复核；原交付 owner 和精确 SHA 见上轮治理 manifest | 2026-11-08 前首次复核：观察期验收、实际恢复依赖、无新提交/开放 PR/占用及恢复包覆盖。另行确认精确 allowlist 后退出，不能因已合并自动扩大此次清理范围。 |
| 旧内容验收夹具 `codex/content-a5395d365d1479f2da110200@52bd65b3b8e0460970e01c8d9fa88d1bf1508f2c` | 内容 API 维护任务 `01a19705-3fa3-79e3-84a3-5a451138d0aa` 提供依赖证据，总控复核 | 2026-11-08 前复核其恢复/幂等验收是否仍需远端 ref；替代证据和恢复包具备后单独确认退出，当前保持保护。 |
| C 盘占用分支 `codex/tool-landing-asset-compat` | 原附件 owner，总控聊天 `01a190a1-ac52-7a53-a1da-5e3a9f6968c1` | 2026-11-08 前核对附件归属、独有内容和恢复包；由有归属权限的 owner 决定可恢复归档并释放占用。不得直接删目录。 |
| C 盘占用分支 `codex/update-legal-pages` | 原聊天 `01a1786a-793b-7c61-86ea-8daf223aaf97`；总控跟进 | 2026-11-08 前按原附件和独有工作复核，具备可恢复归档证据后由 owner 释放；本轮不接管该工作树。 |
| 三个旧框架工作区 `.tools/framework-worktree`、`.tools/framework-phase-2`、`.tools/framework-final`，原 110 条未提交状态记录 | 用户明确授权删除，维护任务 `01a1b550-ffb4-7361-bb1e-178bed8a1463` 执行 | 2026-11-07 已完成可恢复归档并移除这三个目录及其 Git 工作区登记。完整文件快照含忽略文件和依赖，逐文件 SHA-256 与原件比对通过；三个 HEAD bundle 均 verify/list-heads 通过。备份与恢复说明在本机忽略目录 `.tools/archive/framework-20261107/`，精确清理记录在 `.tools/legacy-framework-removal-20261107.json`；未回灌旧实现，其他工作区和分支保留。 |
| 其他历史 detached 工作树 | 已知原聊天继续负责；未查明归属的由总控聊天 `01a190a1-ac52-7a53-a1da-5e3a9f6968c1` 负责认领核对 | 2026-11-08 前完成首次归属复核。先保存独有源码/证据和恢复依据，再通过应用附件 owner 归档；不得因 detached、目录日期或 owner 未明而删除。 |

延期须记录具名 owner、新复核日期和仍缺的退出证据。复核日期不是删除期限；已合并工程的后续运营素材或新发布批次使用新分支，不作为原 feature 永久保留理由。除上表已明确归档的三个旧框架工作区外，上轮 bundle、manifest、首失败和其余既有工作树保留原样。

## 第六批：公开响应别名与重复请求体读取（发布准备）

所有者：App/API 与验收维护者。替代：`processing-public.ts` 的单一公开合同和 `api/request-body.ts` 的受限字节读取器。复核阶段：本地验证已通过；本次发布须通过两个必需CI门禁并核对生产版本与适用验收。用户已确认没有线上真实用户，并授权同步迁移本仓库消费者与验收脚本。媒体顶层重复属性改用 `metadata`；任务顶层金额/单位/结算状态与重复 `quote` 改用 `charge`、`quoteId`；上传 `uploadId`、顶层 `artifactId/previewUrl` 改用 `id`、`artifact`；下载 `downloadUrl` 改用 `url`。

退役依据：仓库字段引用盘点、真实投影的精确字段测试、四类费用单位及 UNKNOWN/结算/退款投影、浏览器恢复/下载与验收脚本负例。内部 UploadRecord/ProcessingJob、报价快照、幂等键、账本和任务恢复格式保持原样，不删除任何数据库、R2 或预算记录。读取器只共享字节收集，各接口原有解析和安全策略保留。生产缓存客户端的公开字段切换仍须随本次受保护发布与适用生产验收核对，本地通过不代表已上线。

## 免费 Gemini 固定浏览器适配器（已发布）

所有者：免费 Gemini 功能维护者。现有适配：src/lib/client/gemini-engine.ts、gemini-worker.ts 与 src/vendor/gemini/ 的 MIT v1.0.46 固定 bundle；依赖 mediabunny@1.46.0。来源 commit、源码及产物散列保存在 provenance.json，显式再生成命令见 docs/product/FREE_GEMINI.md。替代：上游正式发布可直接消费、同时支持图片和浏览器视频的 SDK 后评估替换。

复核阶段：PR137/PR139 已生产发布，许可、Windows/Linux/macOS Chromium、真实图片/视频下载及原文件交接报价已验证，未运行收费任务。当前生产记录见 docs/product/FREE_GEMINI.md；真实手机/Safari 和困难样本持续单列，不据 Chromium 证据扩大承诺。退役证据须包括正式 SDK 等价的检测、音轨、取消、真实 PNG/MP4 下载和付费隔离回归，以及已部署静态资源的兼容窗口。不得仅因上游版本更新或文件可生成而自动删除；本轮不清理旧工作区、旧 API 或历史资产。

## TikTok 本地实验退出登记

| 项目 | Owner / 替代 | 复核与退出证据 |
| --- | --- | --- |
| 被忽略的 `output/tiktok-m1-20261114/server.mjs`、`resolver.mjs`、`decode-response.mjs` 单样本实验 | 本地 MVP 任务；替代为 `src/lib/tiktok/` 与 `/app/free/tiktok` | M1 实验端口已停止；新 MVP 通过本地真实下载后保留脱敏证据。实验文件仅用于回溯，不进入构建、不作为第二套产品入口；后续由本任务 owner 确认不再需要时清理。 |

## 博客后台保存诊断分支

| 资源 | Owner / 替代 | 复核与退出证据 |
| --- | --- | --- |
| `codex/cms-save-diagnostic-20261116` 保存诊断分支 | 博客批量发布维护者；替代为 `codex/cms-blog-editing` 固定编辑分支 | 原分支仅保留CMS同稿格式化的诊断提交。新批量入口真实验收后不再作为编辑入口；保留原诊断证据，不自动迁移或发布其内容，退出前由owner核对独有编辑并留恢复依据。 |
