# 南看台（South Stand）

面向中文用户的足球资讯与比分 PWA 应用（第一阶段：本地假数据版本）。支持在 iPhone Safari 通过“添加到主屏幕”安装为全屏应用，并具备离线外壳缓存、深色模式自动适配与新版本更新提示。

## 功能概览（阶段一）

- **资讯**：按发布时间倒序展示足球资讯（标题、摘要、标签、来源、相对时间），支持点进详情页阅读及“全部 / 关注”切换。
- **比分**：顶部日期选择、联赛筛选（全部 / 英超 / 西甲）、按联赛分组展示未开始 / 进行中 / 已结束赛程，支持点进比赛详情查看事件时间线，并提供积分榜入口。
- **积分榜**：支持英超与西甲切换，展示排名、球队、赛、胜、平、负、进、失、积分。
- **我的**：支持关注和取消关注球队（本地 `localStorage` 持久化），并与资讯页、比分页的“关注”视图联动。
- **PWA 能力**：完整图标与 manifest 配置、iOS 刘海/底部横条 `safe-area` 适配、断网不白屏（显示“当前离线”提示）与新版发布提示（“有新版本，点击刷新”）。

## 技术栈

- TypeScript + React + Vite
- `react-router-dom`（前端路由）
- `vite-plugin-pwa`（PWA manifest 与 Service Worker）
- 原生 CSS（CSS 变量 + `prefers-color-scheme` 深色模式）

## 本地运行

确保本机已安装 Node.js（建议 20 及以上版本）：

```bash
# 1. 克隆仓库并进入目录
git clone https://github.com/x13502239474-oss/nankantai.git
cd nankantai

# 2. 安装依赖
npm install

# 3. 启动本地开发服务器（已开启局域网访问，同 Wi-Fi 手机可直接打开）
npm run dev
```

其他常用命令：

```bash
# 生产环境构建（类型检查 + 打包 + 生成 PWA Service Worker）
npm run build

# 本地预览生产构建产物
npm run preview

# 校验本地假数据一致性
node scripts/verify-mock-data.mjs
```

## 部署说明（Cloudflare Pages）

本项目托管在 GitHub，并接入 Cloudflare Pages 实现推送 `main` 分支自动部署：

- **生产分支**：`main`
- **构建命令**：`npm run build`
- **构建输出目录**：`dist`
- **单页应用回退**：已通过 `public/_redirects`（`/* /index.html 200`）配置，直接访问或刷新 `/news/a001`、`/matches/m001` 等子路径不会出现 404。

## 目录结构

```text
nankantai/
├── design/                  # 原始品牌 Logo 素材（含 design/logo.png）
├── public/                  # PWA 图标（192/512/maskable/apple-touch-icon）与 _redirects
├── scripts/
│   └── verify-mock-data.mjs # 假数据一致性校验脚本
├── src/
│   ├── components/          # 通用组件（TabBar、TeamBadge、StateMessage、PwaStatusBar）
│   ├── hooks/               # 自定义 Hook（useFollowedTeams 本地关注状态）
│   ├── mock/                # 阶段一本地假数据 JSON（联赛、球队、赛程、资讯、积分榜）
│   ├── pages/               # 页面（资讯列表/详情、赛程比分/详情、积分榜、我的）
│   ├── services/            # 数据服务接口 FootballDataService 与 MockDataService 实现
│   ├── types/               # TypeScript 数据类型定义
│   ├── utils/               # 日期与相对时间格式化工具
│   ├── App.tsx              # 路由与主布局壳
│   ├── index.css            # 全局 CSS 变量、深色模式与安全区样式
│   └── main.tsx             # 应用入口
├── PROJECT.md               # 项目需求与阶段一任务清单
└── vite.config.ts           # Vite 与 vite-plugin-pwa 配置
```
