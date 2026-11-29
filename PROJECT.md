# 一、产品
南看台：面向中文用户的足球资讯 App，对标虎扑的足球板块，只做足球。
首发形态是 PWA：代码放 GitHub，托管在 Cloudflare Pages；iPhone 用 Safari "添加到主屏幕"安装。Android APK 以后再做，本阶段不做。
第一阶段只做"能看"的部分，全部使用本地假数据。

# 二、工作规则
1. 一次只做一个任务，严格按任务清单的顺序，不要提前做后面的。
2. 动手前，用 3–5 行中文说明准备新增或修改哪些文件，再开始写。
3. 满足验收标准才算完成：项目能启动，`npm run build` 无报错，手机上显示正常。完成后在 PROJECT.md 的任务清单里打勾，并写一句话说明。
4. 每个任务完成后提交一次 Git 并推送到 GitHub，提交信息格式如 `T4: 资讯列表页`。
5. 技术栈固定，不要引入清单以外的库；确实需要时先问我并说明理由。
6. 令牌与密钥：我会用 GitHub 令牌授权。令牌只用于 Git 认证，绝不能写入任何文件、代码、日志或提交记录；请使用 Git 凭据管理器或环境变量，并把 `.env` 加入 `.gitignore`。需要我提供令牌时，告诉我该放在哪里。
7. 不要擅自改需求，不要重构与当前任务无关的代码。
8. 请用大白话解释。遇到报错，说明原因，并告诉我怎么验证已经修好。需要我运行命令时，给出完整命令；需要我在网页后台（GitHub、Cloudflare）点选设置时，一步一步告诉我。
9. 变量和类型用英文命名，代码注释用中文，界面文字用简体中文。
10. 图片与版权：App 的 logo 使用 `design/logo.png`（我会告诉你文件在哪里，请帮我放好）。不要使用真实球队队徽、球员照片或新闻图片，占位用"队名首字 + 颜色圆形"。
11. 手机优先：任何界面都先保证在 iPhone 屏幕（约 390px 宽）上好用。
12. 以下情况先停下来问我：需要我手动操作；验收标准无法达成；需要新增付费服务或第三方库。

# 三、第一阶段范围
要做：
- 资讯：资讯列表、资讯详情
- 比分：按日期分组的赛程与比分、联赛筛选、比赛详情（事件时间线）
- 积分榜：每个联赛一张积分榜
- 我的：关注球队（本地保存），资讯和赛程可切换为"全部 / 关注"
- PWA 能力：可安装到主屏幕、全屏运行、断网不白屏
- 基础体验：加载中、空状态、出错提示、深色模式
不做：账号登录、社区、直播间、推送通知、广告、支付、AI 功能、短视频、APK 打包。

# 四、技术方案（已定，不要更改）
- 语言与框架：TypeScript + React + Vite
- 路由：react-router-dom
- PWA：vite-plugin-pwa
- 样式：原生 CSS（CSS 变量 + prefers-color-scheme 适配深色模式），不引入 UI 框架
- 本地存储：浏览器 localStorage（保存关注的球队）
- 托管与部署：GitHub 仓库 `nankantai` + Cloudflare Pages，推送到 main 分支自动部署
- 数据层：定义接口 `FootballDataService`（获取资讯、赛程、比赛详情、积分榜）；阶段一实现 `MockDataService`，读取 `src/mock/` 下的本地 JSON。以后接真实 API 只需新增一个实现，界面代码不改。

# 五、PWA 要求
- 名称和短名称都是"南看台"；display 为 standalone；主题色和背景色取自 logo。
- 图标：根据 `design/logo.png` 生成 192×192、512×512、maskable 512×512 和 apple-touch-icon 180×180。需要用到图片处理工具时先问我。
- iOS 适配：加入 apple-mobile-web-app-capable 和 apple-touch-icon，设置 viewport-fit=cover，用 env(safe-area-inset-*) 处理刘海和底部横条。
- 离线：缓存应用外壳；断网时显示已加载过的内容和"当前离线"提示，不能白屏。
- 更新：发布新版本后，用户再次打开时出现"有新版本，点击刷新"的提示。
- 路由：刷新页面或直接打开 /news/xxx 这类地址不能出现 404（配置单页应用回退）。

# 六、数据模型与假数据
类型（TypeScript）：
- League：id、name
- Team：id、name、shortName、leagueId
- Match：id、leagueId、homeTeamId、awayTeamId、kickoff（ISO 字符串）、status（scheduled / live / finished）、homeScore、awayScore（可空）、events
- MatchEvent：minute、type（goal / yellow / red / sub）、teamId、playerName
- Article：id、title、summary、body、source、publishedAt、tag（转会 / 赛事 / 深度 / 数据）、relatedTeamIds
- StandingRow：rank、teamId、played、won、drawn、lost、goalsFor、goalsAgainst、points

假数据文件（放在 `src/mock/`，UTF-8 合法 JSON，字段名用英文驼峰）：
- leagues.json：[{ "id": "epl", "name": "英超" }]，共两个联赛：英超 epl、西甲 laliga
- teams.json：[{ "id": "arsenal", "name": "阿森纳", "shortName": "ARS", "leagueId": "epl" }]，每个联赛 8 支球队
- matches.json：[{ "id": "m001", "leagueId": "epl", "homeTeamId": "...", "awayTeamId": "...", "kickoff": "带 +08:00 时区的 ISO 时间", "status": "finished", "homeScore": 2, "awayScore": 1, "events": [{ "minute": 23, "type": "goal", "teamId": "...", "playerName": "..." }] }]。未开始的比赛：两个比分为 null，events 为 []。
- articles.json：[{ "id": "a001", "title": "...", "summary": "一两句话摘要", "body": "正文 3–6 段，用换行符分隔", "source": "示例数据", "publishedAt": "ISO 时间", "tag": "赛事", "relatedTeamIds": ["arsenal"] }]
- standings.json：[{ "leagueId": "epl", "rows": [{ "rank": 1, "teamId": "...", "played": 12, "won": 9, "drawn": 2, "lost": 1, "goalsFor": 27, "goalsAgainst": 10, "points": 29 }] }]

数据量（按下限做即可，不要超量）：每个联赛至少 10 场比赛，覆盖已结束、进行中、未开始三种状态，至少 3 场已结束的比赛带 3 条以上事件；至少 20 篇资讯，四种标签都要有；每个联赛一张完整积分榜。
一致性要求：
- 所有被引用的 id 都必须存在。
- 积分榜满足 played = won + drawn + lost，points = 3 × won + drawn，按积分从高到低排序，rank 从 1 连续编号。
- 已结束的比赛，进球事件数量要与比分一致。
- 日期以你运行时的当前日期为准：比赛分布在前后各三天，其中当天至少 3 场（含 1 场 live）；资讯发布时间在最近 5 天内。
- 所有内容都是虚构示例：球员名一律用虚构名字；资讯不要写真实球员的转会、伤病等具体新闻；source 统一填"示例数据"；球队名可以用真实名称。

# 七、界面
底部 Tab 栏，三个标签：
1. 资讯：列表（标题、来源、时间、标签），点进详情；顶部有"全部 / 关注"切换。
2. 比分：顶部日期选择，下面按联赛分组显示比赛；点进比赛详情；另有积分榜入口。
3. 我的：已关注球队列表，可从全部球队里添加关注。
视觉：简洁、手机优先，配色取自 logo，自动适配深色模式，可点击区域不小于 44px。

# 八、任务清单（按顺序，一次一个）
- [x] T0 环境与项目创建（需要我配合）—— 已完成：Node/Git 就绪，Vite+React+TS 初始化完成，logo 已放至 `design/logo.png`，已推送至 GitHub `nankantai` 且电脑与 iPhone 局域网访问正常。
- 我已经装好 Node.js，并注册好了 Cloudflare 账号。请检查 Node.js 和 Git，缺 Git 就指导我安装。
- 如果 GitHub 仓库 `nankantai` 还不存在，一步步指导我在网页上新建一个空仓库，并告诉我令牌需要的最小权限。
- 用 Vite 创建 React + TypeScript 项目，安装依赖；把本提示词保存为 PROJECT.md；问我 logo 的位置并放到 `design/logo.png`。
- 关联 GitHub 仓库，完成第一次提交并推送；启动开发服务器（允许局域网访问）。
验收：电脑浏览器和 iPhone（同一 Wi-Fi）都能打开默认页面；GitHub 里能看到第一次提交。

- [x] T1 项目骨架 —— 已完成：建立目录结构，配置 `react-router-dom` 与底部三栏 TabBar，完成 `#12492b` 品牌色 CSS 变量、深色模式与 iPhone safe-area 适配。
- 建立目录：src/pages、src/components、src/types、src/services、src/mock。
- 配置 react-router-dom，创建底部 Tab 栏（资讯、比分、我的），每个标签先放占位页面。
- 全局样式：CSS 变量、深色模式、safe-area 处理。
验收：iPhone 上能切换三个标签，底部 Tab 栏不被横条遮挡。

- [x] T2 PWA 基础与首次部署（需要我配合）—— 已完成：生成 4 套 PWA 图标，配置 `vite-plugin-pwa`、iOS meta 标签与 Cloudflare Pages 单页回退，已部署上线并通过 iPhone 主屏幕全屏与离线打开验收。
- 配置 vite-plugin-pwa（manifest、图标、service worker、iOS meta 标签）和单页应用回退。
- 一步步指导我在 Cloudflare 创建 Pages 项目并连接 GitHub 仓库（构建命令 `npm run build`，输出目录 `dist`）。
验收：线上 https 地址能在 iPhone Safari 打开；"添加到主屏幕"后出现南看台图标，从图标打开是全屏、没有地址栏；开启飞行模式后重新打开，应用外壳仍能显示。
备注：如果 pages.dev 地址在我的网络下打不开或很慢，先告诉我，再讨论是否需要自定义域名。

- [x] T3 数据类型与假数据：按第六节定义类型、`FootballDataService`、`MockDataService`，并生成假数据。—— 已完成：新增 `src/types/football.ts`、`src/services/` 服务接口与本地实现、5 份假数据 JSON 及 `scripts/verify-mock-data.mjs` 校验脚本，全部通过一致性校验与构建检查。
验收：用简单的检查脚本证明所有数据能被读取，没有类型错误，积分与比分满足一致性要求。

- [x] T4 资讯列表页：标题、来源、相对时间、标签，有加载中和空状态。—— 已完成：实现按发布时间倒序展示的资讯信息流、相对时间格式化和加载/空状态/出错提示，手机端验收通过。
验收：显示全部假资讯，按发布时间倒序。

- [x] T5 资讯详情页：标题、来源、时间、正文。—— 已完成：实现 `/news/:id` 详情页阅读排版、返回导航与直链/刷新兼容，验收通过。
验收：可进入并返回，长正文可滚动；直接打开详情页地址也正常。

- [x] T6 赛程与比分页：日期选择，按联赛分组；未开始显示开球时间，进行中和已结束显示比分。—— 已完成：新增球队占位圆徽 `TeamBadge`、日期切换条、联赛筛选与按联赛分组赛程卡片，三种比赛状态显示准确，构建通过。
验收：切换日期内容随之变化，三种状态显示正确。

- [x] T7 比赛详情页：双方球队和比分，下方事件时间线；无事件时显示"暂无详细数据"。—— 已完成：实现 `/matches/:id` 比分板与按时间排序的进球/黄牌/红牌/换人时间线，无事件显示“暂无详细数据”，构建通过。
验收：有事件的比赛显示完整时间线。

- [x] T8 积分榜：比分页增加入口，可切换联赛；列为排名、球队、赛、胜、平、负、进、失、积分。—— 已完成：新增 `/standings` 积分榜页与比分页顶部入口，支持英超/西甲切换及完整 9 列数据按积分排序展示，构建通过。
验收：两个联赛都能显示，并按积分排序。

- [x] T9 关注球队：我的页可添加和取消关注，用 localStorage 保存；资讯页和比分页增加"全部 / 关注"切换。—— 已完成：实现 `useFollowedTeams` 本地持久化、我的页球队关注管理及资讯/比分页“全部 / 关注”筛选联动，构建通过。
验收：关注一支球队后，切到"关注"只显示相关内容；重新打开仍保持。

- [x] T10 体验打磨与 PWA 检查：所有页面有加载中、空状态、出错提示；深色模式正常；实现更新提示和"当前离线"提示；在 iPhone 主屏幕图标打开的状态下逐页检查。—— 已完成：新增 `PwaStatusBar` 实现“当前离线”与“有新版本，点击刷新”提示，完善各页加载/空态/错误反馈、深色模式对比度与子页面 Tab 高亮，构建通过。
验收：浅色、深色模式下没有看不清或错位；离线和更新提示都能触发。

- [x] T11 阶段一收尾：清理无用代码；写 README.md（简介、如何运行、如何部署、目录结构）；做一次完整提交并确认线上版本是最新的。—— 已完成：清理 Vite 模板无用文件与冗余样式，编写完整 `README.md`，通过数据校验与生产构建并推送至 `main` 触发线上自动部署。
验收：按 README 能在另一台电脑上运行；线上内容与最新代码一致。
