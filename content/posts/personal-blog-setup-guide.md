---
title: 从零搭建现代个人独立博客：Astro + TypeScript + Obsidian + GitHub Pages 完整实战
description: 完整复盘本站从零开始的技术选型、核心代码实现、Obsidian 内容解耦、Giscus 评论接入与 GitHub Pages 免费自动部署全流程。
pubDate: 2026-12-14
category: 技术
tags:
  - Astro
  - TypeScript
  - Obsidian
  - 建站
visibility: public
draft: false
---

这篇文章完整记录了我从零搭建「个人空间」的全过程——从环境与技术栈选型、一步步编写核心配置文件与页面代码，到接入免维护评论区并免费部署到 `https://optiany.github.io`。

---

## 1. 定位与技术栈选型

我希望这个博客方便使用维护、阅读体验良好：

- **内容与代码解耦**：所有文章都是本地纯文本 Markdown（`.md`）+ YAML Frontmatter，平时在 Windows 端用 **Obsidian** 写作，不被锁死在任何平台或数据库里。
-  **现代化阅读体验**：原生支持行内与块级 LaTeX 数学公式、亮/暗双主题代码高亮、代码块一键复制、自动目录（TOC）与毫秒级全文搜索。
- **零服务器、零运维成本**：纯静态构建 + GitHub Pages 免费托管 + Giscus 零后端评论。

最终选定的技术栈如下：

| 层级 | 技术选型 | 职责 |
| :--- | :--- | :--- |
| **Web 框架** | **Astro 7** | 负责文件路由、Content Collections 内容层与静态 HTML 生成（默认零多余前端 JS） |
| **构建引擎** | **Vite**（Astro 内置） | 开发时提供热更新（HMR），打包时编译 TypeScript 与压缩静态资源 |
| **核心语言** | **TypeScript 6 (`strict`)** | 提供全站强类型检查与组件 Props 约束 |
| **样式排版** | **Tailwind CSS 4** + `@tailwindcss/typography` | 现代极简视觉与长文阅读排版 |
| **公式与代码** | `remark-math` + `rehype-katex` + **Shiki** | 编译时渲染 LaTeX 公式与双主题代码高亮 |
| **检索与订阅** | **Pagefind** + `@astrojs/rss` + `@astrojs/sitemap` | 纯静态中文全文搜索、RSS 2.0 与站点地图 |
| **评论与部署** | **Giscus** + **GitHub Pages** | 依托 GitHub Discussions 免维护评论与免费 CDN 托管 |

> **如何理解 Astro 与 Vite 的分工？**
> 可以把 **Vite** 理解成底层「编译引擎 + 本地热更新服务器」，把 **Astro** 理解成上层「内容型 Web 框架」。Astro 内部调用 Vite 来翻译 TS/CSS 与打包，自己则专注于页面路由、Markdown 渲染和内容集合校验。

---

## 2. 开发环境与 Obsidian 跨盘避坑

开发环境采用 **WSL2（Ubuntu）+ Node 24 LTS + pnpm**，项目代码放在 Linux 原生目录 `~/myblog` 中，避免 `node_modules` 放在 `/mnt/c` 带来的跨盘 I/O 性能损耗。

### 一个真实踩坑：Windows Obsidian 无法直接打开 `\\wsl.localhost\...`

Windows 版 Obsidian 基于 Electron，启动时会对仓库目录调用 Node.js 的 `fs.watch`。而 WSL2 暴露给 Windows 的 `\\wsl.localhost\...` 是 9P 网络文件系统，不支持这种目录级监听句柄，直接打开会报 `EISDIR: illegal operation on a directory, watch`。

**最终解法（反过来放，更彻底的解耦）**：

1. **纯 Markdown 笔记主库放在 Windows 磁盘**（例如 `D:\AccumulateMore\MyBlogNotes`），用 Windows 原生 Obsidian 丝滑写作（支持插件、中文输入法与模板）。
2. **博客源码与 `node_modules` 留在 WSL2**（`~/myblog`），享受 Linux 原生构建速度。
3. 通过一个 TypeScript 同步脚本 `pnpm sync:notes`，将 Windows 笔记目录单向镜像同步到 WSL2 项目的 `content/` 中，并顺手拦截所有私密日记。

---

## 3. 项目骨架与核心代码清单

整个项目的目录结构清晰克制（牢记 Astro 的「约定大于配置」：`astro.config.mjs`、`src/content.config.ts`、`src/pages/`、`public/` 属于框架固定路径，其余为自定义业务模块）：

```text
myblog/
├── .github/workflows/deploy.yml   # GitHub Actions 自动构建部署流水线
├── astro.config.mjs               # Astro 总配置（Tailwind / KaTeX / Shiki / Sitemap）
├── package.json                   # 依赖与脚本命令（dev / build / preview / check / sync:notes）
├── tsconfig.json                  # 继承 astro/tsconfigs/strict，开启 @/* 路径别名
├── content/posts/                 # 同步后的公开 Markdown 文章目录
├── scripts/sync-notes.ts          # Windows Obsidian -> WSL2 同步脚本（含私密门禁）
└── src/
    ├── config/site.ts             # 站点全局配置（标题、作者、导航、Giscus 配置）
    ├── content.config.ts          # Content Layer 内容集合 + Zod Frontmatter 校验
    ├── lib/posts.ts               # 文章查询、可见性过滤、标签/分类/归档聚合工具
    ├── styles/global.css          # Tailwind 4、Typography、KaTeX 与暗色模式样式
    ├── layouts/BaseLayout.astro   # 全站基础布局（含无闪烁暗黑模式初始化）
    ├── components/                # Header / Footer / PostCard / TableOfContents / Comments
    └── pages/                     # 首页、文章详情页、归档、分类、标签、搜索、关于、RSS、404
```

### 第一步：初始化与核心配置

安装核心依赖（Astro 7 默认 Markdown 引擎切换为 Sätteri，使用 `remark-math` + `rehype-katex` 需同时安装 `@astrojs/markdown-remark`；使用 `astro check` 需搭配 `typescript@^6`）：

```bash
pnpm add astro tailwindcss @tailwindcss/vite @tailwindcss/typography \
         @astrojs/markdown-remark remark-math rehype-katex katex \
         @astrojs/rss @astrojs/sitemap
pnpm add -D "typescript@^6" @astrojs/check @types/node pagefind
```

在 `astro.config.mjs` 中串联 Tailwind、Sitemap、LaTeX 公式流水线与 Shiki 双主题：

```js
// astro.config.mjs
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import { unified } from "@astrojs/markdown-remark";
import tailwindcss from "@tailwindcss/vite";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";

export default defineConfig({
  site: "https://optiany.github.io",
  integrations: [
    sitemap({
      filter: (page) => !page.endsWith("/search/") && !page.endsWith("/404/"),
    }),
  ],
  vite: { plugins: [tailwindcss()] },
  markdown: {
    processor: unified({
      remarkPlugins: [remarkMath],
      rehypePlugins: [rehypeKatex],
    }),
    shikiConfig: {
      themes: { light: "github-light", dark: "github-dark" },
      wrap: true,
    },
  },
});
```

顺便验证一下配置好之后的 LaTeX 数学公式渲染效果——例如高斯积分：

$$
\int_{-\infty}^{+\infty} e^{-x^2}\,\mathrm{d}x = \sqrt{\pi}
$$

### 第二步：站点配置与内容层 Schema（TypeScript + Zod）

1. **`src/config/site.ts`**：用 `interface` 和联合类型统一管理站点名、简介、导航和评论配置，以后改站点信息只动这一个文件。
2. **`src/content.config.ts`**：用 Astro Content Layer 的 `glob` 加载器读取根目录 `content/posts/**/*.md`，并用 **Zod** 对每篇文章的 YAML Frontmatter 做运行时校验 + 编译时类型推导：

```ts
// src/content.config.ts
import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

export const VISIBILITY_VALUES = ["public", "private", "unlisted"] as const;

const posts = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./content/posts" }),
  schema: z.object({
    title: z.string().min(1),
    description: z.string().default(""),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    category: z.string().default("未分类"),
    tags: z.array(z.string()).default([]),
    visibility: z.enum(VISIBILITY_VALUES).default("public"),
    draft: z.boolean().default(false),
  }),
});

export const collections = { posts };
```

3. **`src/lib/posts.ts`**：封装统一查询层，实现严格的可见性规则：
   - `isPostRoutable(post)`：过滤 `draft === true` 与 `visibility === "private"`，决定哪些文章允许生成 `/posts/[slug]` 页面。
   - `isPostPublic(post)`：仅放行 `visibility === "public"` 且非草稿的文章，供首页、归档、分类、标签与 RSS 使用。

### 第三步：私密日记双重防线

为了让公开的 GitHub Pages 仓库绝不泄露私密日记，我们设置了两道独立防线：

1. **物理门禁（`scripts/sync-notes.ts`）**：同步 Windows Obsidian 笔记时，自动解析每篇 `.md` 的 Frontmatter；凡是 `visibility: private` 的文件一律跳过，**压根不复制进 WSL2 的 `content/posts/`**（如果旧文章被改为 `private`，同步时还会自动删除旧副本）。
2. **构建过滤（`src/lib/posts.ts`）**：即便有 `private` 文件意外出现在目录里，Astro 构建阶段也不会为它生成 HTML、RSS、Sitemap 或 Pagefind 索引。

### 第四步：布局、排版与核心页面

- **`BaseLayout.astro`**：在 `<head>` 中注入同步 `is:inline` 脚本，在页面绘制前读取 `localStorage` 与系统配色偏好，切换 `<html class="dark">`，彻底消除暗黑模式刷新白屏闪烁（FOUC）。
- **`[slug].astro`（文章详情页）**：
  - 通过 `getStaticPaths()` 在编译期预生成所有公开与 `unlisted` 文章路由；
  - 桌面端左侧正文 + 右侧粘性自动目录（`TableOfContents.astro`，配合 `IntersectionObserver` 滚动高亮当前章节），移动端自动切换为顶部折叠目录；
  - 轻量前端脚本为每个 Shiki 代码块注入悬停**一键复制按钮**；
  - 仅为公开文章添加 `data-pagefind-body` 属性，控制 Pagefind 精确索引范围。
- **聚合页与功能页**：依次实现首页（`index.astro`）、年份时间线归档（`archive.astro`）、分类页（`categories/`）、标签页（`tags/`）、关于与留言板（`about.astro`）、站内搜索（`search.astro`，支持 `Ctrl+K` 快捷键）、RSS 端点（`rss.xml.ts`）与 `404.astro`。

### 第五步：构建串联 Pagefind 全文搜索

在 `package.json` 中把生产构建命令串联为：

```json
{
  "scripts": {
    "dev": "astro dev --host",
    "build": "astro build && pagefind --site dist",
    "preview": "astro preview --host",
    "check": "astro check",
    "sync:notes": "node scripts/sync-notes.ts"
  }
}
```

`astro build` 生成静态网页后，紧接着 `pagefind --site dist` 扫描带有 `data-pagefind-body` 的公开文章，20 毫秒即可生成支持中文分词的静态索引文件到 `dist/pagefind/`，无需任何搜索后端。

---

## 4. 接入零后端评论区：Giscus

为了让评论区零服务器、零运维，选用基于 GitHub Discussions 的 **Giscus**：

1. 在 GitHub 单独新建一个公开仓库（如 `optiany/blog-comments`），与博客代码仓库解耦，方便未来任意迁移。
2. 在该仓库的 `Settings -> General -> Features` 中开启 **Discussions**。
3. 访问 `https://github.com/apps/giscus` 安装官方 App 并授权给评论仓库。
4. 打开 `https://giscus.app/zh-CN`，输入仓库名，映射关系选 **pathname**、分类选 **Announcements**，拿到 `data-repo`、`data-repo-id`、`data-category`、`data-category-id` 填入 `src/config/site.ts`。
5. 在 `src/components/Comments.astro` 中通过 `MutationObserver` 监听 `<html class="dark">` 变化，向 Giscus `iframe` 发送 `postMessage`，实现**网页切换暗色模式时评论框实时同步变色**。

---

## 5. 免费自动部署到 GitHub Pages

### (1). 为什么仓库名要叫 `optiany.github.io`？

GitHub Pages 约定：与你用户名同名的公开仓库 `<username>.github.io` 会自动分配干净的根域名 `https://<username>.github.io/`，无需给全站路径加子目录前缀。

### (2). 配置 GitHub Actions 自动流水线

在项目中创建 `.github/workflows/deploy.yml`：每次推送代码到 `main` 分支，GitHub 自动启动云端 Ubuntu 虚拟机，依次执行：

1. `pnpm install --frozen-lockfile`（安装锁定依赖）
2. `pnpm check`（TypeScript 静态检查）
3. `pnpm build`（Astro 静态编译 + Pagefind 索引生成）
4. `actions/upload-pages-artifact` + `actions/deploy-pages`（把 `dist/` 部署到 GitHub Pages 全球 CDN 并签发免费 HTTPS）

### (3). 首次上线步骤

1. 在 GitHub 新建空的公开仓库 `optiany.github.io`（不要勾选 README / `.gitignore`）。
2. 进入仓库 **Settings -> Pages -> Build and deployment**，将 **Source** 改为 **GitHub Actions**。
3. 为 WSL2 配置 GitHub **SSH 公钥**（`ssh-keygen -t ed25519` 生成公钥并添加到 GitHub Settings -> SSH keys），相比 HTTPS Token 可永久免密码且自带推送 `.github/workflows/` 的权限。
4. 本地提交并推送：

```bash
git config --global user.name "optiany"
git branch -M main
git add .
git commit -m "feat: initialize optian personal blog"
git remote add origin git@github.com:optiany/optiany.github.io.git
git push -u origin main
```

等待仓库 **Actions** 页面出现绿色对勾 ✅，打开 `https://optiany.github.io`，整套个人独立博客即正式上线！

---


