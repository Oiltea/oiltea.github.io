/**
 * Astro Content Layer 内容集合配置
 *
 * TS + Zod 学习要点：
 * 1. `as const`（常量断言）会把数组推导成只读元组 `readonly ["public", "private", "unlisted"]`，
 *    而不是宽泛的 `string[]`，这样 Zod 的 `z.enum(...)` 就能精确推导出字面量联合类型。
 * 2. Zod 会在构建阶段校验每篇 Markdown 的 YAML Frontmatter：
 *    字段缺失、类型写错（如把 visibility 写成 "secret"）都会在编译时立刻报错。
 */

import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

export const VISIBILITY_VALUES = ["public", "private", "unlisted"] as const;

const posts = defineCollection({
  // 从项目根目录的 content/posts/ 加载所有 .md 文件，彻底与 src/ 代码解耦
  loader: glob({ pattern: "**/*.md", base: "./content/posts" }),
  schema: z.object({
    title: z.string().min(1, "文章必须填写 title"),
    description: z.string().default(""),
    // z.coerce.date() 会自动把 YAML 里的 "2026-12-13" 解析成标准的 JS Date 对象
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    category: z.string().default("未分类"),
    tags: z.array(z.string()).default([]),
    visibility: z.enum(VISIBILITY_VALUES).default("public"),
    draft: z.boolean().default(false),
  }),
});

export const collections = { posts };
