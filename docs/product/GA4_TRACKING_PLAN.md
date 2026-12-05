# GA4 埋点方案：事件、触发点与触发时机

状态：用户已授权的实现与验收合同。整理日期：2026-12-05（北京时间）。源码核对基线：`d9189726197d`；实际发布状态以对应 PR、Site/App 部署及生产收数验收记录为准。

已确定采用 **业务代码 → Google tag（gtag.js）→ GA4**。用户于 2026-12-05 授权按本文件实施、测试、合并 main、部署及验证正式收数，并授权启用 Google Cloud 的 GA4 API 与使用 service account。事件名称、Gemini 迁移及购买上报边界纳入本次实施；代码验证、GA 配置和生产收数仍须分别验收。

## 1. 范围与统计目标

- Site 与浏览器 App 复用现有 GA4 属性和 Web 数据流，测量 ID 继续取 `site.analytics.googleMeasurementId`，不在各业务组件复制配置。
- Site 观察获客页面、工具入口和文件交接；App 观察工具使用、处理、下载和购买。
- `surface` 按页面用途分类，不按 Vercel 构建目标分类：公开内容和 `/pricing` 为 `site`，工作区及 `/app/credits` 为 `app`。
- 一期复用现有事件发送代码，补齐共享发送入口及必要去重；不引入 GTM、独立采集服务或服务端 Measurement Protocol。
- 购买采用浏览器读取服务端订单终态后通过 gtag 上报。完整退款回传、离线购买补报、跨设备 User-ID 及可靠的首次建号 `sign_up` 留待后续设计。

需要回答的问题：哪些流量与页面带来工具使用，用户在登录／上传／报价／处理的哪一步流失，免费工具如何带来云端使用与 Credits 购买。

## 2. 流程总览

```text
Site 直接入口：page_view → tool_entry_click → App page_view → tool_open
Site 文件入口：page_view → [tool_entry_click] → media_selected → App page_view → tool_open
云端处理：    [media_selected] → [login_start → login] → [upload_start → upload_ready]
             → quote_view → process_submit → process_start → process_success → download_started
免费 Gemini：tool_open → media_selected → process_start → process_success → download_started
免费转云端：  upgrade_view → upgrade_click → [login_start → login] → handoff_ready → 云端处理
TikTok：      tool_open → resolve_start → resolve_success → download_started
购买：        pricing page_view → view_item_list → select_item → begin_checkout
             → [login_start → login] → payment_start → purchase
```

方括号为可跳过的步骤；拖拽文件不补造点击事件，已有会话不补造登录事件，恢复已上传文件不补造上传行为。用户可直接访问 App 或结账页，不能要求全部经过 Site。TikTok 从 Site 提交的链接可在工具就绪后自动解析，不要求再次点击。

## 3. 代码触发点索引

下表指向本次接入的业务源文件；第 4 节定义实现与测试共同遵守的触发位置和口径。生产是否已生效以第 9 节的发布验收状态为准。

| 业务区域 | 当前源文件与入口 |
| --- | --- |
| Site 页面与公共入口 | [SiteLayout.astro](../../src/layouts/SiteLayout.astro)、[MediaLauncher.tsx](../../src/components/launcher/MediaLauncher.tsx) 的 `select`、`launchLink` 和入口点击路径；页面内实际调用的 launcher／工具链接 |
| App 初始化与工具选择 | [AppWorkspaceLayout.astro](../../src/layouts/AppWorkspaceLayout.astro)、[AppWorkspace.tsx](../../src/components/workspace/AppWorkspace.tsx)、[WorkspaceOverview.tsx](../../src/components/workspace/WorkspaceOverview.tsx)、[WorkspaceShell.tsx](../../src/components/workspace/WorkspaceShell.tsx) |
| 登录 | [auth-completion.ts](../../src/lib/client/auth-completion.ts) 的 `startGooglePopupSignIn`、`listenForAuthCompletion`，及各入口自己的 `signIn`／会话确认分支 |
| 云端操作 | [WatermarkWorkspace.tsx](../../src/components/workspace/WatermarkWorkspace.tsx) 的 `chooseFile`、`uploadBlob`、`waitForUpload`、报价 effect、`confirmProcessing`、`acceptJob`、`refreshCurrentJob`、`selectRecent`、`download` |
| 免费 Gemini | [FreeGeminiWorkspace.tsx](../../src/components/workspace/FreeGeminiWorkspace.tsx) 的选文件、`process`、`cancel`、`handoff`、结果／下载分支；现有发送模块 [gemini-events.ts](../../src/lib/client/gemini-events.ts) |
| 免费转云端接收 | [PaidHandoffEntry.tsx](../../src/components/workspace/PaidHandoffEntry.tsx) 的 `readPaidHandoff`／`activatePaidHandoff` 成功分支 |
| TikTok | [tiktok.astro](../../src/pages/app/free/tiktok.astro)、[TikTokDownloader.tsx](../../src/components/workspace/TikTokDownloader.tsx) 的 `resolve` 和下载链接 |
| 定价、结账、订单恢复 | [pricing.astro](../../src/pages/pricing.astro)、[CreditCatalog.tsx](../../src/components/payments/CreditCatalog.tsx)、[CreditCheckout.tsx](../../src/components/payments/CreditCheckout.tsx) 的目录确认、`showOrder`、`checkOrder`、`recoverCheckout` 及当前尝试恢复分支；[payment-client.ts](../../src/components/payments/payment-client.ts) 的 `createPaymentCallbacks` |

操作标识和执行方式以 [operation-catalog.ts](../../src/lib/contracts/operation-catalog.ts) 为权威；路由以 [route-policy.mjs](../../src/lib/contracts/route-policy.mjs) 为权威；报价、余额和订单金额仍取既有服务端响应。本文件不另建价格表或改变业务协议。

## 4. 一期事件清单

全部事件遵守第 5～6 节的参数、采集和去重规则。“一次”指本文件规定的业务对象／尝试范围，不表示服务端或 GA 已提供全局 exactly-once 保证。

### 4.1 页面、入口与文件选择

| 事件 | 含义 | 触发点 | 触发时机 | 去重及不触发情况 |
| --- | --- | --- | --- | --- |
| `page_view` | 真实页面访问 | Site／App／Gemini／TikTok／定价／结账页的 Google tag 初始化 | 页面上下文及安全地址准备好后，首次初始化产生一次浏览；真实重新加载可再次产生 | 单页仅初始化一次；不在 React mount 再补发；任务参数更新、轮询、缩放、查看对比图不产生新浏览；OAuth 回调弹窗不采集 |
| `tool_entry_click` | 主动选择工具入口 | Site 工具链接、launcher 选文件按钮、App 总览工具卡、侧栏允许执行的导航 | 有效点击被接受时，在打开文件选择器或离开页面前发送 | 每次有效点击一次；被禁用／导航锁定的点击不发；拖拽不补发；点击文件选择器后取消仍保留这次入口点击 |
| `tool_open` | 具体工具界面就绪 | 云端编辑器、FreeGeminiWorkspace、TikTokDownloader 的实际就绪分支 | 初次可交互，或用户切换到另一个实际工具／操作且界面就绪时 | 不在 loading shell 或工具总览发送；同一工具重渲染、余额刷新、任务状态变化不重发；图片尚未选择时可只有 `tool_id`，不猜 `operation_id` |
| `media_selected` | 有效文件选择完成 | MediaLauncher 的 `select`，云端 `chooseFile`，Gemini 选文件成功分支 | 本地类型／大小等准入及读取成功，文件已经被当前页面接受时 | 同一次选择只由接受文件的一方发送；Site 交接、App 草稿恢复不重发；用户重新选择属于新选择；取消或无效文件不发 |

Site 原始文件在本地选择时尚未上传，不得把 `media_selected` 当成 `upload_ready`。`tool_entry_click` 与 `tool_open` 是意向和实际就绪两个不同事件。

### 4.2 登录、上传与报价

| 事件 | 含义 | 触发点 | 触发时机 | 去重及不触发情况 |
| --- | --- | --- | --- | --- |
| `login_start` | 发起登录尝试 | 各入口 `signIn` 的可执行分支，接入共享登录辅助逻辑 | 主动点击通过本地防重／前置检查，开始调用 Google 登录时 | 每次实际登录尝试一次；禁止在按钮及共享函数两处各发一次；已有会话刷新、弹窗与同页跳转 fallback 不新增尝试 |
| `login` | 登录确认成功 | `listenForAuthCompletion` 的服务端会话确认成功分支；同页 OAuth 返回后的对应确认分支 | 由本次主动登录产生，且会话接口已经确认有效用户时 | 弹窗 message、BroadcastChannel 与会话 effect 只收敛发送一次；初次打开页面就有会话不发；设置 `method=google`；不把本机首次登录当成注册 |
| `upload_start` | 原文件开始云端上传 | `uploadBlob` 中非 `mask` 的上传分支 | 预签名地址获得且实际开始向 R2 发送原文件时 | 同一上传对象一次；上传进度、检查轮询、恢复已上传文件不发；内部 mask 和结果保存不计用户上传 |
| `upload_ready` | 原文件上传及服务端检查通过 | `waitForUpload`／准备文件 effect 的 artifact 就绪分支 | 当前上传达到可用状态并取得有效 artifact 时 | 同一上传对象一次；R2 PUT 返回成功或 `/complete` 返回成功尚不足以触发；仅恢复本浏览器跟踪的未完成上传时允许补上首次 ready |
| `quote_view` | 有效费用报价被展示 | 报价 effect `ready` 后的报价展示区域 | 当前操作的有效报价及余额状态已展示给用户时 | 同一报价首次展示一次；后台预取、失效报价、重复渲染不发；新文件／选区／操作得到新报价后可再发；只报价没有扣费 |

`quote_view` 记录 `credit_unit`、`credit_amount` 和 `balance_state=sufficient/insufficient/unknown`。不同旧额度单位与统一 Credits 保持原单位；余额不足不伪造 `process_submit`。

### 4.3 处理、结果与下载

| 事件 | 含义 | 触发点 | 触发时机 | 去重及不触发情况 |
| --- | --- | --- | --- | --- |
| `process_submit` | 主动提交云端处理确认 | `confirmProcessing` 通过全部有效性检查后 | 实际提交当前报价，发出 `/jobs` 请求之前 | 每个报价确认／幂等提交尝试一次；防重拦截、禁用按钮不发；确认不明时用同一幂等键检查旧提交，不算新提交；免费 Gemini 不发 |
| `process_start` | 云端任务已接受，或本地处理已启动 | 云端 `/jobs` 返回有效任务的接受分支；Gemini `process` 启动处理分支 | 云端确认任务被服务端接受；本地已进入处理并调用引擎时 | 云端同一任务、本地同一 run 各一次；云端表示接受处理，不代表 Provider 已执行；历史任务重开、普通状态轮询不发 |
| `process_success` | 当前处理产物就绪 | 云端 `acceptJob`／`refreshCurrentJob` 的首次有效 `READY`；Gemini 引擎结果接收分支 | 当前跟踪的处理首次得到可用结果时 | 同一任务／run 一次；云端须 `READY` 且存在有效 result；仅网络 200、扣费／结算变化不触发；历史已完成任务只走 `result_reopen` |
| `process_failed` | 处理明确失败 | 当前任务终态观察分支；Gemini 处理异常分类分支 | 云端首次确认 `FAILED` 或失败退回额度的 `REFUNDED`；本地明确执行失败时 | 同一任务／run 一次，FAILED 后转 REFUNDED 不再发一次；超时但结果不明、`UNKNOWN`、结果过期、未检测到、主动取消不归入此事件 |
| `process_not_detected` | 本地引擎未检测到支持的水印 | Gemini 处理结果的未命中分类分支 | 当前本地 run 被引擎适配逻辑确认为未命中时 | 同一 run 一次；不同时发 success 或 failed；仅用于本地 Gemini |
| `process_cancelled` | 用户主动取消本地处理 | Gemini `cancel` | 存在运行中的本地 run，用户主动取消且该 run 未终结时 | 同一 run 一次；清理组件、换账号、重复点击不补造取消；不因此新增云端取消功能 |
| `download_started` | 发起一次结果下载或资源打开 | 云端 `download`；Gemini 下载链接；TikTok 下载／资源打开链接 | 云端已取得可用下载地址且本地合成完成后发起下载；Gemini 有结果且接受下载点击；TikTok 接受资源链接点击时 | 每次真实接受的下载动作一次，重复渲染不发；下载准备失败不发；`download_action=save/open` 区分明确的新标签打开；不宣称磁盘保存成功 |
| `result_reopen` | 重开已有完成结果 | 最近任务点击、历史版本选择、任务深链恢复后的结果展示分支 | 用户请求查看的历史任务确认为 READY 且结果实际展示时 | 每次主动重开一次；初次新结果展示、列表后台加载不发；过期／失败结果不发；恢复当前已跟踪未完成任务到 READY 仍走首次 success |

业务结果判断以现有状态合同为准，`UNKNOWN` 是待确认，`EXPIRED` 是产物过期。任务的 `REFUNDED` 表示处理额度回退，不能当成购买订单的现金退款。

同一次处理的 success／not_detected／cancelled／failed 只记录对应结果。success 表示产生可用产物，不表示用户主观认可效果。用户主动下载多次会产生多次 `download_started`；该事件衡量动作次数，不能直接解释成下载结果数量或结果下载覆盖率，一期不承诺任务级去重下载报表。

### 4.4 免费 Gemini 到云端交接

| 事件 | 含义 | 触发点 | 触发时机 | 去重及不触发情况 |
| --- | --- | --- | --- | --- |
| `upgrade_view` | 云端处理入口曝光 | Gemini 结果／失败页的可用云端入口 | 满足现有交接资格，入口实际呈现并首次进入视口时 | 同一 run 一次；隐藏、禁用、原文件不符合现有云端准入时不发 |
| `upgrade_click` | 点击云端处理入口 | Gemini `handoff` 的主动点击分支 | 点击有效入口并通过本地可执行检查时 | 每次有效主动点击一次；已经打开的窗口仅聚焦不新增交接成功；登录失败或弹窗受阻不触发 handoff_ready |
| `handoff_ready` | 云端工作区成功接收原文件 | PaidHandoffEntry 的接收成功分支 | 核对账户、文件有效期和既有任务后，成功 `activatePaidHandoff` 并放行工作区时 | 同一 handoff 一次；只创建草稿／打开新窗口不发；刷新、已消费交接不重发；文件及 URL 不进 payload |

这三个事件表示曝光、意向和交接成功，不表示购买，也不表示云端处理已经开始。交接后复用已有云端上传、报价与确认流程。

### 4.5 TikTok 链接解析

| 事件 | 含义 | 触发点 | 触发时机 | 去重及不触发情况 |
| --- | --- | --- | --- | --- |
| `resolve_start` | 开始解析链接 | TikTokDownloader 的 `resolve` | 有效解析尝试通过防重，实际请求解析 API 前 | 每次解析尝试一次；既包括 Site 链接交接后的自动解析，也包括 App 主动提交；空输入、浏览器表单阻止提交、重复请求拦截不发 |
| `resolve_success` | 返回可用资源 | `resolve` 的当前请求成功分支 | 响应正常、资源数组有效非空，当前请求结果被页面接受时 | 每次尝试一次；仅 HTTP 200、旧请求迟到、预览播放成功均不作为额外 success |
| `resolve_failed` | 解析明确失败 | `resolve` 的当前请求失败分支 | 当前请求发生解析错误、超时或返回无有效资源时 | 每次尝试一次；用户编辑／清空导致旧请求取消不当成失败；不同时发 flow_error；只发受控错误码 |

解析成功不等于资源下载或视频保存成功。资源点击复用 `download_started`；TikTok 不计入云端处理成功率，不上报视频 URL、标题、作者或封面地址。

### 4.6 定价与购买

| 事件 | 含义 | 触发点 | 触发时机 | 去重及不触发情况 |
| --- | --- | --- | --- | --- |
| `view_item_list` | 套餐列表曝光 | pricing 页面轻量脚本与 CreditCatalog 套餐区 | 服务端目录生成的付费套餐列表首次进入视口时 | 每次页面访问一次；Free 体验卡不作为付费商品；不为埋点把纯 SSR 的 CreditCatalog 改成整块 React hydration |
| `select_item` | 主动选择付费套餐 | CreditCatalog 中具体套餐链接的浏览器点击路径 | 有效点击套餐、准备进入结账页时 | 每次主动点击一次；后台设置默认套餐、目录重载、选择 Free 体验卡不发 |
| `begin_checkout` | 开始新的结账流程 | CreditCheckout 的服务端目录复核及套餐确认后的展示分支 | 当前有效套餐可购买，确认区域已展示，且不是旧 activeAttempt 恢复时 | 同一结账访问／已选套餐一次；未登录可发，后续登录不重发；不可购买、目录尚未确认不发；恢复旧订单不新增结账 |
| `payment_start` | 开始当前支付尝试 | createPaymentCallbacks 的 `createOrder` 主动支付路径 | 用户实际操作 PayPal 按钮，开始创建当前支付订单之前 | 同一支付尝试／幂等键一次；仅 SDK 加载或按钮渲染不发；recoverCheckout、恢复旧订单、资金来源重试不伪造新尝试 |
| `purchase` | 当前订单已确认到账 | 结账当前尝试的订单接受／恢复结果统一观察分支 | 服务端返回同一账户当前订单 `status=fulfilled`，且该订单尚未在本地记录已排队上报时 | `transaction_id=内部订单号`，另做本地去重；onApprove、PayPal 窗口关闭、pending／review 都不足；订单列表批量加载不得补打历史成交 |
| `checkout_outcome` | 当前结账异常或中断状态 | 支付回调、请求完成后的待确认分支、显式订单恢复分支 | 当前尝试进入可见的 cancelled／pending／error／unpaid／review 状态时 | 同一尝试同一 outcome 一次；capture 正在进行的短暂 confirming 不立刻记 pending；初始 idle、历史列表及 fulfilled 不发 |

电商事件采用 GA4 推荐结构：`items` 中 `item_id=sku`、`item_name=服务端套餐名`、`price=实际单价`、`quantity=1`；`purchase` 同时提供 `transaction_id`、`currency`、`value=order.amountCents/100`。Credits 数量不是货币金额，也不是商品件数。购买金额以已接受订单为准，不能使用当前可能变价的套餐卡片价格。[Google 推荐事件](https://developers.google.com/analytics/devguides/collection/ga4/reference/events)

所有电商事件附带实际 `payment_environment` 和目录可用状态；Sandbox／本地模拟不得作为生产真实成交上报。payment_start 失败后的 pending 允许后续恢复成 purchase，不预先判断付款失败。

一期购买覆盖浏览器仍在线或当前尝试可恢复的情况；用户关闭页面、清除本地状态或拦截统计可能导致漏报。本地去重也不提供跨浏览器唯一发送保证。收入、退款及到账核对以订单账本为权威，GA 不能替代财务对账。

### 4.7 其他流程异常

| 事件 | 含义 | 触发点 | 触发时机 | 去重及不触发情况 |
| --- | --- | --- | --- | --- |
| `flow_error` | 主流程中的可观察阻断 | 文件准入／草稿交接、登录、上传、报价、提交、下载准备及历史结果恢复的实际失败分支 | 当前有效尝试确认发生对应问题，并已呈现可行动的错误或待确认提示时 | 同一次尝试同一阶段／受控错误码一次；重复渲染、同一次自动检查不重发；主动重试是新尝试；被 process_failed、resolve_failed、checkout_outcome 覆盖的问题不再双发 |

`stage` 候选值：`file`、`handoff`、`auth`、`upload`、`quote`、`submit`、`download`、`result_recovery`。`error_code` 由已知业务码或固定类别映射，不能直接发送 Error.message、堆栈或供应商原始响应。提交结果不明可记录 `stage=submit,error_code=confirmation_unknown`，但不发 process_failed；恢复确认成功后仍可记录首次 process_start／success。

## 5. 参数与去重标识

### 5.1 业务参数

| 参数 | 适用范围 | 取值与含义 |
| --- | --- | --- |
| `surface`、`page_type` | 全部业务事件；页面浏览在首次发送前配置 | site/app；页面类型采用首页、博客列表、文章、工具落地页、法律页、定价、App 总览、工作区、结账、其他的固定英文枚举 |
| `tool_id`、`operation_id` | 工具、文件、处理、下载事件；已知才传 | 工具标识复用现有 workspace tools；实际操作取 operation catalog；只打开 Gemini 尚未选媒体时不猜图片／视频操作 |
| `media_kind` | 文件、处理、交接、结果事件 | image/video；不适用或尚未知时省略 |
| `execution_mode` | 已确定执行方式的工具事件 | local/cloud/resolver，分别对应浏览器处理、耐久云端处理、链接解析；复用现有 executor 映射 |
| `entry_point`、`source_page` | 工具入口、打开、文件交接、购买来源 | 入口位置采用 header/hero/body/footer/app_overview/app_sidebar/workspace/free_result 等固定枚举；来源只传规范化内部路径；无法确认来源时省略，不伪造 direct |
| `elapsed_ms` | 处理／解析终结，确有完整测量时 | 非负整数；一期为客户端连续观测耗时，跨刷新测量不完整时省略，不解释为 Provider 执行耗时 |
| `credit_unit`、`credit_amount`、`balance_state` | 报价、云端提交／接受 | 取当前有效报价及余额判断；不合并旧额度单位；额度金额不放进电商 value |
| `stage`、`error_code` | flow_error 及适用的终结失败事件 | 固定阶段及受控错误码，不发送原始错误文本 |
| `download_action` | download_started | save/open，明确区分发起保存与打开资源 |
| `outcome` | checkout_outcome | cancelled/pending/error/unpaid/review |
| `item_list_id`、`items`、`currency`、`value`、`transaction_id` | 适用的电商事件 | 按 Google 推荐事件要求发送；列表用固定标识 credits_packages；订单字段来自当前服务端订单 |
| `payment_environment`、`catalog_enabled` | 电商事件 | 当前目录的实际 sandbox/live 与可用状态；生产真实收数验收排除 Sandbox |

Site→App 的内部来源通过当前交接上下文或小量同源状态传递，跨页后仍保留采集允许的入口信息；不在站内链接追加 UTM，也不新建跨域归因服务。外部获客渠道继续使用 GA 原有来源、媒介和营销参数。

### 5.2 本地去重与报表使用

- 文件选择使用本次选择／草稿交接上下文去重；云端任务、上传、报价、handoff、支付尝试分别沿用现有对象标识；这些业务 ID 仅用于本地判断，不直接作为通用事件参数发送。
- 同一个处理对象只记录实际发生的对应终结类型，终结事件只发一次；不根据组件 mount 重置去重。旧 FAILED→REFUNDED 仍只算一次失败。
- 一期不向 GA 添加新的任务级关联标识；下载动作、处理结果及访问用户分别分析，不以下载事件次数计算去重结果覆盖率。
- 同一订单以 `transaction_id` 及有界的本地已排队记录去重。GA 对 purchase 提供交易号去重支持，业务代码仍避免重复调用；gtag 入队不等于 Google 已收到。[电商验证与去重](https://developers.google.com/analytics/devguides/collection/ga4/validate-ecommerce)
- 去重记录限定数量和有效期；存储不可用时降级且不中断业务，不承诺无漏报／无重复。采集被拒绝期间不存分析标识、不排队，之后也不追溯补发该期间的行为。
- 首批只注册业务会使用的事件级维度：surface、page_type、tool_id、operation_id、media_kind、execution_mode、entry_point、stage、error_code；elapsed_ms 需要分析时注册自定义指标。其他字段按报表需求增补，不把任务、订单或运行标识注册为普通自定义维度。[自定义维度说明](https://support.google.com/analytics/answer/14240153?hl=en)

## 6. 页面采集与数据边界

### 6.1 页面浏览

- 建议真实文档加载由现有 Google tag 初始化产生一次 page_view；App 内切换用 tool_open，不手动再补一份 page_view。
- 在共享 Web 流的增强型衡量中核对并关闭基于浏览器历史变化的额外 page_view，避免任务 `replaceState` 与参数清理虚增浏览量。`send_page_view:false` 单独设置并不能关闭增强型衡量的历史监听；以后台实际设置和网络验收为准。[Google 页面统计规则](https://developers.google.com/analytics/devguides/collection/ga4/views)
- 首次发送前准备安全的 page_location／page_referrer，并为后续业务事件维持安全上下文。各区域移除 job、handoff、returnTo、订单恢复信息及所有片段，仅保留经过校验的外部营销归因参数，其他用户输入参数剔除；直接进入 App 的外部营销流量也保留安全归因。OAuth 回调和弹窗页不装统计。
- `/app` 是静态预渲染页面，首次分类必须在浏览器读取当前 URL；operation／job／handoff 等查询参数只用于判定工作区，不能把预渲染时的总览上下文当作访客实际页面，也不直接上传这些参数。
- 自动 `page_view` 的 surface／page_type 通过现有 `config` 命令的参数对象设置，安全 page_location／page_referrer 继续在首次配置前设置；业务事件显式携带自身上下文。配置采用 Google 支持的目标级参数形式，并在真实 collect 请求中核验自动事件的自定义参数。[Google tag config 参数](https://developers.google.com/tag-platform/gtagjs/reference#config)
- 保留 Google 官方命令队列形状、脚本属性和初始化顺序；需要的配置项使用官方支持方式添加，不以“等价改写”替换初始化片段。实现与测试须覆盖 Astro define:vars 的作用域和现有 Arguments 队列兼容性。

### 6.2 自动事件与敏感数据

GA 增强型衡量的外链、自动文件下载等事件可能发送 link_url／file_name 等参数。建议本期在共享 Web 流关闭自动外链、文件下载、表单、视频和站内搜索采集，保留经过核验的页面加载／滚动；业务下载使用本文件的安全事件。设置在共享流生效，会同时影响 Site 和 App，须与代码一起验收，不能只检查自定义 payload。[增强型衡量参数](https://support.google.com/analytics/answer/9216061?hl=en)

禁止传入文件名、文件内容、用户输入 TikTok URL、供应商资源 URL、R2 签名地址、邮箱、Google profile、Token、Cookie、原始异常／堆栈及完整业务请求。页面地址、referrer 和自动事件也必须检查，不能仅依赖“自定义事件没有传敏感字段”。[Google PII 指南](https://support.google.com/analytics/answer/6366371?hl=en)

正常生产采集只在允许采集的状态执行；本地和 Preview 默认不发送到正式数据流，测试使用本地桩或受控调试环境。不得以统计失败阻止上传、处理、登录、下载或付款。

## 7. Gemini 现有事件迁移

一期建议一次切换到统一名称，旧 GA 数据保留并记录切换时间，不长期双发。迁移必须按新触发口径调整，不能只批量替换字符串。

| 当前事件 | 拟对应事件 | 口径变化 |
| --- | --- | --- |
| gemini_free_visit | tool_open | 改为实际工具就绪，而非任意组件 mount |
| gemini_free_selected | media_selected | 交接／恢复不重复计为主动选择 |
| gemini_free_login | login | 仅一次主动登录被服务端会话确认后发送 |
| gemini_free_start | process_start | 保留本地处理真正启动的含义 |
| gemini_free_result | process_success | 有效产物就绪，不代表效果满意 |
| gemini_free_failed / not_detected / cancelled | process_failed / process_not_detected / process_cancelled | 分别保留，不合并故障率 |
| gemini_free_download_started | download_started | 改为每次接受的下载动作；当前每 run 一次的去重需调整，切换前后事件次数不能直接比较 |
| gemini_free_paid_shown | upgrade_view | 要求可用入口实际曝光 |
| gemini_free_paid_entry | upgrade_click | 每次有效意向点击，不等同 handoff_ready 或 purchase |
| gemini_free_reuse | 无独立替代事件 | 新选择走 media_selected，新处理走 process_start，避免多算一条相同业务动作 |

## 8. 实施及验收清单

以下为本次接入必须证明的行为。现有验证命令和风险选择仍以 [测试指南](../TESTING_GUIDE.md#动态验证矩阵) 为准；本地模拟、GA 后台配置、必需 CI 和生产收数分别记录。

| 场景 | 需要核对的事件与顺序 | 必须排除的问题 |
| --- | --- | --- |
| Site 选择文件并跳到 App | Site media_selected 一次；App tool_open；来源保留 | App 重新读草稿又发一次选择；站内 UTM 污染 |
| 直接打开 App／切换工具／刷新 | 首次 page_view 一次；工具就绪 tool_open；真实刷新可新计页面浏览 | loading 产生 tool_open；task replaceState 额外计页面浏览 |
| 登录弹窗及同页 fallback | 一次主动尝试的 login_start → 服务端确认后的 login | 多个完成信号双发；已有会话当成新登录 |
| 云端处理成功 | 上传检查 → 报价 → submit → 接受 → READY → 下载 | PUT 成功就算 ready；点击确认就算接受；后台轮询重复 success |
| 余额不足／报价失效／确认不明 | 有效 quote_view 带余额判断；失败或待确认按阶段记录；恢复保持原尝试 | 禁用按钮产生 submit；UNKNOWN 被判 failed；重试创建虚假新处理 |
| Gemini 成功／未命中／取消／失败 | 每 run 一个对应结果，下载动作单独记录 | 未命中和取消并入故障；新旧事件双发 |
| 免费转云端及恢复 | upgrade 曝光／点击，接收端成功后 handoff_ready 一次 | 打开空窗口就记交接成功；刷新重新交接 |
| TikTok 自动解析／主动解析 | 每次 resolve 的 start → success 或 failed；资源点击单独记录 | 清空旧请求算失败；任何视频 URL／标题进入 GA |
| 购买成功／延迟确认／恢复／取消 | 当前尝试 payment_start；仅 fulfilled 后 purchase；transaction_id 固定 | onApprove 当成交；捕获中瞬态误算 pending；订单列表重报旧 purchase |
| 重开历史结果／重复下载／过期 | READY 历史结果 result_reopen；每次有效下载一次；过期按恢复／下载问题处理 | 历史浏览重算 success；过期当本次处理失败 |
| 采集权限、环境和地址安全 | 允许采集才发；本地／Preview／Sandbox 隔离；最终 collect 请求字段安全 | 正式数据污染；自动外链／下载泄露地址；存储异常阻塞业务 |

本地验证先锁定新增行为的红测，再实现绿测；对事件名称、参数白名单、真实队列格式和跨刷新去重做聚焦验证。实际接入会涉及公共初始化、支付及 TikTok CSP，按对应风险运行必要门禁，不把文档检查当作代码验证。

发布后单列验证真实 collect 请求、GA DebugView／Realtime、GA 自定义定义及去重；HTTP 200／204 或脚本存在均不能单独证明后台已收到正确业务事件。真实 Provider 任务及支付交易仅在明确授权范围执行，不能把模拟结果写成真实验收。

## 9. 当前交付状态

| 项目 | 状态 |
| --- | --- |
| 业务代码 → gtag → GA4 的接入方式 | 用户已选择 |
| 本文件的事件、触发时机、参数及共享流自动采集设置 | 用户已授权实施；代码和后台分别验证 |
| Gemini 一次迁移到统一名称，以及下载从每结果一次改为每动作一次 | 纳入本次实施；历史事件数据保留 |
| 一期浏览器确认订单后上报购买，接受可能漏报；服务端补报／退款回传后续设计 | 纳入本次实施边界 |
| GA4 Data API、Admin API、专用 service account 和免密钥 impersonation | 已启用并验证；专用账号取得属性级 Editor，未生成密钥文件 |
| 共享流增强型衡量、自定义维度与耗时指标 | 2026-12-05 已经 API 配置并回读核对；保留真实加载及滚动，关闭历史变化、外链、下载、表单、视频、搜索自动采集；9 个事件级维度与 elapsed_ms 已注册 |
| 埋点代码、本地检查、受保护 PR、部署、生产收数验收 | 逐门禁记录在对应发布 PR 与验收记录；不以本地模拟或 API 启用代替生产验收 |

本文件属于产品统计方案，不修改页面文案、SEO、素材、业务操作、费用或业务权限；Google 官方初始化队列形状和命令顺序保持，安全上下文采用官方支持的配置方式。无需 CMS 内容迁移；实现和测试与本文件同步。
