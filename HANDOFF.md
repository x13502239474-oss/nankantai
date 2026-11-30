# 南看台（nankantai）会话交接文档

> 新会话开工前请先通读本文件与 `PROJECT.md`。仓库地址：`https://github.com/x13502239474-oss/nankantai`（分支 `main`），线上地址：`https://nankantai.pages.dev`。

---

## 1. 最终目标与当前核心需求

- **产品定位**：面向中文用户的纯足球资讯与比分 PWA 应用「南看台」（对标虎扑足球），托管在 Cloudflare Pages，支持 iPhone Safari“添加到主屏幕”全屏运行，并已通过 PWABuilder 生成可安装的 Android APK。
- **固定技术栈**：TypeScript + React + Vite、`react-router-dom`、`vite-plugin-pwa`、原生 CSS（CSS 变量 + `prefers-color-scheme` 深色模式 + iOS `safe-area`）、`localStorage`、Cloudflare Pages Functions（`functions/api/`）。
- **核心功能需求（已从阶段一假数据升级为真实实时数据）**：
  - **资讯**：聚合 15 家中外实时源（虎扑足球、直播吧 + 9 家国外权威图文 + 4 家 YouTube 官方足球视频，**禁止懂球帝**），每 5 分钟刷新；外语标题/摘要自动翻译成简体中文；外语原报道支持 `.translate.goog` 整页连续中文翻译阅读；详情页支持内嵌视频播放与相关中文资讯。
  - **比分 & 积分榜**：覆盖 8 大赛事（英超、西甲、意甲、德甲、法甲、欧冠、中超、国家队），支持日期切换、联赛筛选、7 大联赛完整积分榜；比赛详情页支持「实时事件时间线（进球/红黄牌/换人）」与「双方完整阵容（阵型/首发/替补）」。
  - **我的**：关注球队本地持久化，与资讯/比分页“全部 / 关注”切换联动。
- **工作纪律**：令牌/密钥绝不写入代码或提交记录（GitHub 凭据已存 Windows Credential Manager；`FOOTBALL_DATA_API_KEY` 存在 Cloudflare Pages 环境变量，目前比分已切至免 Key 的 ESPN 接口）；无真实球队队徽图，统一用 `TeamBadge`（队名首字 + 颜色圆形）。

---

## 2. 已完成进度与新增/修改文件清单

- **阶段一 T0–T11**：全部完成并在 `PROJECT.md` 打勾，已逐任务提交推送至 GitHub `main`。
- **Android APK**：已通过 PWABuilder CloudAPK 队列接口生成并解压至本地 `release/南看台.apk`（`release/` 已加入 `.gitignore`，未提交签名密钥）。
- **阶段二（真实实时数据升级）**：已完成并推送至 `main`（最新提交 `ea9695c`），Cloudflare Pages 自动部署。

### 新建与修改的文件路径
- **文档与配置**：
  - `PROJECT.md`、`README.md`、`HANDOFF.md`
  - `.gitignore`（已忽略 `.env`、`.env.*`、`release/`）
  - `index.html`、`package.json`、`tsconfig.app.json`、`vite.config.ts`（含 `navigateFallbackDenylist: [/^\/api\//]`）
  - `public/_redirects`、`public/pwa-192x192.png`、`public/pwa-512x512.png`、`public/pwa-maskable-512x512.png`、`public/apple-touch-icon.png`
  - `design/logo.png`、`design/logo.svg`、`design/logo-with-text.png`、`design/logo-with-text.svg`
- **Cloudflare Pages Functions（后端实时接口）**：
  - `functions/api/_espnNames.ts`（8 大赛事配置 + 五大联赛/中超 16 队/国家队中文映射）
  - `functions/api/_teamNames.ts`（历史遗留 football-data.org 中文队名表，供 `news.ts` 匹配中文队名用）
  - `functions/api/matches.ts`（ESPN 8 大赛事实时赛程比分，45 秒缓存）
  - `functions/api/match.ts`（ESPN 单场 `summary` 实时事件 + 双方首发/替补阵容，30 秒缓存）
  - `functions/api/standings.ts`（ESPN 7 大联赛含中超完整积分榜，5 分钟缓存）
  - `functions/api/news.ts`（15 源聚合：虎扑 + 直播吧 + 9 家国外 RSS + 4 家 YouTube 官方视频 + 自动批量翻译，5 分钟缓存）
- **前端代码**：
  - `src/types/football.ts`
  - `src/services/FootballDataService.ts`、`src/services/MockDataService.ts`、`src/services/ApiDataService.ts`、`src/services/index.ts`
  - `src/hooks/useFollowedTeams.ts`
  - `src/utils/time.ts`
  - `src/components/TabBar.tsx` + `.css`、`src/components/TeamBadge.tsx` + `.css`、`src/components/StateMessage.tsx` + `.css`、`src/components/PwaStatusBar.tsx` + `.css`
  - `src/pages/NewsPage.tsx` + `.css`、`src/pages/NewsDetailPage.tsx` + `.css`
  - `src/pages/MatchesPage.tsx` + `.css`、`src/pages/MatchDetailPage.tsx` + `.css`
  - `src/pages/StandingsPage.tsx` + `.css`、`src/pages/MePage.tsx` + `.css`
  - `src/App.tsx`、`src/main.tsx`、`src/index.css`
- **本地假数据与校验脚本**：
  - `src/mock/leagues.json`、`teams.json`、`matches.json`、`articles.json`、`standings.json`
  - `scripts/verify-mock-data.mjs`

---

## 3. 已试过但失败的方案与踩坑记录（避免重复踩坑）

1. **Cloudflare 创建项目误入 Workers**：Cloudflare 新版后台默认创建 Worker（带 `npx wrangler deploy`），必须点页面底部「继续进入页面（旧版 Pages 工作流程）」创建 Pages 项目；且必须配置环境变量 `NODE_VERSION = 22`，否则默认 Node 版本与 Vite 8 不兼容。
2. **Git 推送认证冲突**：本机 `~/.gitconfig` 配了 `gh.exe` 凭据助手，但用户的精简 PAT 缺少 `read:org` 导致 `gh auth login` 失败。已在本仓库 `.git/config` 局部覆盖为 Windows Git Credential Manager（`provider=generic`）并存入系统凭据管理器，直接 `git push origin main` 即可，勿再改用 `gh`。
3. **PWABuilder 网页下载 APK 被沙盒拦截**：内置 webview 无法保存 `blob:` 下载；旧接口 `/generateAppPackage` 报 `Cannot read properties of undefined (reading 'indexOf')`。**正确方案**：调用新版异步队列接口 `POST /enqueuePackageJob`（必须带 `pwaUrl`、`includeSourceCode: false`、`minSdkVersion: 24`）→ 用返回的 `Bearer accessToken` 轮询 `GET /getPackageJob` → `GET /downloadPackageZip`。
4. **不可用/被拦的新闻源**：
   - Google News RSS：对 Cloudflare 机房返回 `503`。
   - The Guardian RSS：返回 `403`；Goal.com / Football365：返回 `404`；talkSPORT：返回空列表；直播吧 JSON 接口：返回 `403`（改抓 `https://news.zhibo8.com/zuqiu/` HTML 正常，链接为 `//news.zhibo8.com/...` 协议相对路径）。
   - 懂球帝：用户明确要求**不要接入**。
5. **批量翻译换行错位**：`translate.googleapis.com/translate_a/single` 用纯 `\n` 对齐易因断行导致回退英文且 `sl=en` 无法翻译西甲西语标题。已改为 `sl=auto` + 每行 `@@index@@` 编号精准还原。
6. **football-data.org 免费版限制**：缺单场阵容与详细事件、缺中超与国家队、每分钟限 10 次。已改用免 Key 的 ESPN 公开 API（注意：ESPN `scoreboard` 带未来日期范围会返回 `400`，不带 `dates` 参数会自动返回当期实时赛程）。

---

## 4. 当前运行状态与已知问题

- **构建与部署状态**：`npm run build`（`tsc -b && vite build`）0 报错；`npm run lint` 0 errors（仅有 6 条 React Compiler 关于 `useEffect` 内调用异步加载函数的非阻塞 warning）；最新代码 `ea9695c` 已推送至 `main` 并触发 Cloudflare Pages 自动部署。
- **本地开发注意**：直接运行 `npm run dev` 时无 Cloudflare Pages Functions，前端 `ApiDataService` 会自动回退到 `src/mock/` 本地假数据，属预期行为；完整真实接口需在线上 `https://nankantai.pages.dev` 或用 `wrangler pages dev` 验证。
- **已知细节/待优化点**：
  1. **新闻关注球队 ID 尚未完全统一**：`functions/api/news.ts` 中的 `relatedTeamIds` 仍生成旧的 `team_57`（football-data ID），而 `matches.ts` / `standings.ts` 升级到 ESPN 后球队 ID 变为 `espn_359` 等格式。结果：**比分页的“关注”筛选正常，但资讯页切到“关注”时无法匹配新关注的 ESPN 球队 ID**（优先级最高的小 Bug）。
  2. **比赛详情球员名为英文**：ESPN `summary` 接口返回的阵容球员名与事件球员名为英文，尚未做中文翻译或中英文对照。
  3. **安卓 APK 顶部地址栏**：当前 `release/南看台.apk` 未将 `release/unpacked/assetlinks.json` 部署到 `public/.well-known/assetlinks.json`，若安卓安装后顶部显示浏览器栏，补上该文件推送即可全屏。
  4. **未清理冗余文件**：`functions/api/_teamNames.ts` 仅被 `news.ts` 引用，统一 ID 后可与 `_espnNames.ts` 合并。

---

## 5. 下一步按顺序执行计划

1. **修复资讯页与“关注球队” ID 统一（高优先级）**：将 `functions/api/news.ts` 的 `relatedTeamIds` 匹配逻辑改为使用球队中文名/英文名统一映射到 `espn_*` ID（或按标准化中文队名匹配），确保在“我的”页关注球队后，**资讯页**和**比分页**的“关注”视图都能准确联动，并合并清理 `_teamNames.ts`。
2. **线上真机抽检最新 `ea9695c` 变更**：验证 `https://nankantai.pages.dev/api/matches`、`/api/match?id=...`、`/api/standings?league=chn.1`、`/api/news` 在 Cloudflare 线上全部返回 200 且中超、国家队、阵容、事件、中文翻译均显示正常。
3. **可选体验优化（按用户需求推进）**：
   - 将 `release/unpacked/assetlinks.json` 放入 `public/.well-known/assetlinks.json`，让安卓 APK 彻底隐藏顶部网址栏实现纯全屏。
   - 如用户需要，为比赛详情的球员姓名增加中文翻译或常用球星译名表。
   - 如用户需要，清理 `oxlint` 的 6 条 `set-state-in-effect` warning。
