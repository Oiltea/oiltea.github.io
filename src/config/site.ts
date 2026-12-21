/**
 * 站点全局配置与 TypeScript 类型定义
 *
 * TS 学习要点：
 * 1. `interface` 用来描述一个对象的“形状”（有哪些字段、各自是什么类型）。
 * 2. 联合类型（Union Type）如 `"none" | "waline" | "twikoo" | "giscus"`
 *    能把取值严格限制在预定义的几个字符串内，写错拼写时编辑器会直接标红。
 */

export interface NavItem {
  label: string;
  href: string;
}

export type CommentProvider = "none" | "waline" | "twikoo" | "giscus";

export interface CommentConfig {
  provider: CommentProvider;
  /** Waline / Twikoo 后端服务地址 */
  serverUrl?: string;
  /** Giscus 仓库配置，如 "username/repo" */
  giscusRepo?: string;
  giscusRepoId?: string;
  giscusCategory?: string;
  giscusCategoryId?: string;
}

export interface SiteConfig {
  title: string;
  subtitle: string;
  description: string;
  author: string;
  /** 线上部署后的域名，用于生成 RSS 与 Sitemap（可随时修改） */
  siteUrl: string;
  lang: string;
  nav: readonly NavItem[];
  comments: CommentConfig;
}

export const SITE: SiteConfig = {
  title: "袁乐天的个人空间",
  subtitle: "技术笔记、思考感悟、生活随笔",
  description: "个人博客，用于日常记录与分享技术笔记、思考感悟、生活随笔",
  author: "optian",
  siteUrl: "https://optiany.github.io",
  lang: "zh-CN",
  nav: [
    { label: "文章", href: "/" },
    { label: "日记", href: "/diary" },
    { label: "归档", href: "/archive" },
    { label: "分类", href: "/categories" },
    { label: "标签", href: "/tags" },
    { label: "关于", href: "/about" },
  ],
  comments: {
    provider: "giscus",
    giscusRepo: "optiany/blog-comments",
    giscusRepoId: "R_kgDOWSfiFw",
    giscusCategory: "Announcements",
    giscusCategoryId: "DIC_kwDOWSfiF84DNaMN",
  },
};
