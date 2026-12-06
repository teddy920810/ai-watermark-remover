# SEO 实体、面包屑与分页

## 唯一输出入口

`src/lib/content/seo-schema.ts` 构造 JSON-LD；Site 页面由 `SiteLayout.astro` 通过 `serializeJsonLd` 安全输出。独立 App 所有的 `/pricing` 复用相同构造与转义，不改支付、Analytics 或认证初始化协议。

首页定义 `/#organization`、`/#website` 和首页 WebPage。应用相关的 `about` / `itemOffered` 直接引用实际 `/app` URL，不再引用未声明的 `/#application` 实体。其他页面的 WebPage/CollectionPage 引用 WebSite；Article 保留真实作者、编辑提供的发布日期/更新日期和 publisher。没有公开作者介绍页时不编造个人或作者链接。

当前暂不输出 `SoftwareApplication` / `WebApplication` 软件应用富媒体声明。[Google 软件应用规范](https://developers.google.com/search/docs/appearance/structured-data/software-app)要求真实的 `offers.price` 和 `aggregateRating` 或 `review`；在可核实且与页面可见内容一致的数据来源齐备前，不把 CMS 历史 `price: 0` 当作收费应用的真实 Offer，也不将首页评价展示卡片直接视为已核实的用户评价记录。这会暂停软件应用富媒体申报，保留其他页面实体；不能用新增虚构价格、评分或替换成其他富媒体类型来消除缺项。后续恢复声明时，应同步审阅价格/评价来源、最终 HTML 和 Google 验证结果。

## 页面合同

| 页面 | JSON-LD 与可见导航 |
| --- | --- |
| 首页 | Organization、WebSite、WebPage，加可见 FAQ 对应的 FAQPage；无面包屑 |
| 可用工具 | WebPage 的 about 引用实际 `/app`，Home → 当前工具；FAQPage 从可见问答生成 |
| 指南或替代流程工具 | 直接 PDF 与批量处理指南使用 WebPage 和面包屑，不关联应用；名单见 `route-policy.mjs` 的 `guideOnlyLandingSlugs`。复用既有操作的页面按实际入口归类 |
| 文章 | Article、Home → Guides → 原文章 H1。优先使用现有封面，否则使用现有正文首张 `/uploads/` 图片；缺失资源不作为代表图 |
| Blog 首页/分页 | CollectionPage、当前页 ItemList、Home → Guides → Page n。ItemList 只列当前可见切片，排除草稿 |
| 定价 | WebPage 的 about 与 Offer 的 itemOffered 引用实际 `/app`，Home → Pricing。Offer 仅在请求中的支付目录为 live 且启用时输出，名称、金额、币种与可见购买组件来自同一个 public catalog |
| 法律页 | WebPage 引用 WebSite；当前没有可见面包屑，因此不额外声明 BreadcrumbList |

可见导航和 BreadcrumbList 必须使用同一 `Breadcrumb[]`。姓名、顺序、路径和当前页一致，不能分别维护两套数组。 移动端工具页在面包屑之后减少 Hero 顶部留白，保留可见导航并确保主上传按钮仍在首屏；按钮和上传区尺寸不缩小。

## CMS 与内容维护

软件应用声明修复仅调整 JSON-LD 及其引用，不迁移 CMS 字段或独立内容基线，不改标题、正文、FAQ、图片、alt、上传入口或工具可用性。

Facebook、Instagram、CapCut、Kling、Sora、Veo 和字幕清理落地页使用既有通用 `video-watermark` 操作，内容的 `toolKind` 为 `video-watermark-remover`。页面状态、说明、CTA 和结构化数据与现有视频工作区一致；不新增平台专用处理链，不承诺平台 URL 导入或移动水印跟踪。TikTok 页面使用既有免费链接下载入口，保存后的文件清理另进视频工作区。直接 PDF 与批量处理指南继续由 `guideOnlyLandingSlugs` 明确维护。

本次使用既有 `seoTitle`、`coverImage`、`coverAlt`、FAQ、博客设置字段，无新增 CMS 字段或数据版本迁移。文章 H1、slug 和既有图片文件保持。授权变更包含引用、截图、内链和两篇无图文章的封面；移动水印文章的 9 个原有空 alt 直接采用各图现有图注，满足完整内容安全校验，其余 alt 保持。

博客设置的 heading 与 description 管理首页。后续分页 H1 自动加页码，描述从当前切片前两篇真实标题生成并限制在 180 字符内；新增文章或调整 `postsPerPage` 后自动同步，避免写死分页主题。此行为取代表格中第 2–5 页的固定主题文案。既有作者和日期不因内链批量调整而改写。

新素材 `public/uploads/seo-20261129/` 包含 CyberLink 官方 Quick Edit 截图（图注保留官方教程来源）和两张站内编辑示意图，不把官方截图声称为本站实测，也不把编辑示意图当处理效果。旧截图保留，退出复核见 [兼容记录](COMPATIBILITY.md)。

独立内容基线仅更新此次已授权且实际发生变化的记录。本地迭代的授权记录不能冒充已审阅 PR；准备远端交付时仍须按现有内容负责人审批与受保护 PR 流程审阅实际差异。

## 验证

`seo-navigation.test.ts` 检查实体、面包屑、指南页边界、真实目录 Offer 与动态分页；`seo-audit.test.ts` 和独立审计 fixture 检查全部授权标题、正文内链、引用和 FAQ。最终 HTML 还须核对 BreadcrumbList 与导航一致、全部当前页 ItemList、Article 图片、链接可达和原有图片/alt。局部源码测试不能替代生成页面及浏览器检查。

官方依据：[Google Breadcrumb](https://developers.google.com/search/docs/appearance/structured-data/breadcrumb)、[Google Article](https://developers.google.com/search/docs/appearance/structured-data/article)、[Schema.org WebApplication](https://schema.org/WebApplication)、[Schema.org Offer](https://schema.org/Offer)。
