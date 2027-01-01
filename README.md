# DouGame · dougame.fun

抖音小站开源互动游戏聚合试玩馆（Astro + Tailwind CSS + Cloudflare Pages + D1 + R2）。

## 特性
- **纯站内即点即玩**：内置 `window.dy` 浏览器兼容垫片（支持安全区、Feed/详情页切换、`localStorage` 云存档模拟与音量控制），让原生抖音小站 H5 源码在普通浏览器直接跑通。
- **清爽画廊体验**：编辑精选推荐 + 7 大分类 + 横竖屏筛选 + 精选/最热/最新/点赞排序 + 实时搜索 + 手机扫码接着玩。
- **零后台纯 Git + PR 审核流**：
  - 定时 GitHub Actions 自动发现抖音小站开源游戏 → Playwright 无头冒烟校验 + 首屏截屏 → 上传 Cloudflare R2 (`assets.dougame.fun`) → 自动提 PR；
  - 站长在 Cloudflare Pages 自动生成的 PR 预览链接试玩无误后 Merge 即上线。
- **三种手动添加入口**：
  1. GitHub Actions 网页表单（`Manual Import Game`）；
  2. 本地 CLI：`npm run import -- <GitHub URL | 本地目录 | ZIP>`；
  3. 前台「投稿游戏」→ GitHub Issue 模板（打上 `approved-import` 标签自动建 PR）。

## 本地开发
```bash
npm install
npm run dev
```

## 手动导入单个游戏
```bash
npm run import -- https://github.com/owner/repo --category decompress --featured
```
