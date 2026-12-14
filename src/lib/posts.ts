/**
 * 文章查询、隐私过滤与聚合工具函数
 *
 * TS 学习要点：
 * 1. `CollectionEntry<"posts">` 由 Astro 根据 src/content.config.ts 自动生成，
 *    因此 `post.data.title`、`post.data.visibility` 全都有完整的自动补全和类型检查。
 * 2. 索引访问类型 `PostEntry["data"]["visibility"]` 直接复用 Schema 推导出的联合类型，
 *    避免手写重复的类型定义（Single Source of Truth）。
 */

import { getCollection, type CollectionEntry } from "astro:content";

export type PostEntry = CollectionEntry<"posts">;
export type PostVisibility = PostEntry["data"]["visibility"];

export interface TermCount {
  name: string;
  count: number;
}

export interface ArchiveGroup {
  year: number;
  posts: PostEntry[];
}

/**
 * 判断文章是否允许生成静态详情页（/posts/[slug]）：
 * - private 私密日记：严格过滤，绝不生成页面
 * - draft 草稿：默认不发布
 * - public / unlisted：允许生成详情页
 */
export function isPostRoutable(post: PostEntry): boolean {
  if (post.data.draft) return false;
  return post.data.visibility !== "private";
}

/**
 * 判断文章是否公开展示在首页、归档、分类、标签、RSS 中：
 * - 仅 visibility === "public" 且非草稿的文章会公开展示
 * - unlisted（仅凭链接访问）与 private（私密）均不出现在列表里
 */
export function isPostPublic(post: PostEntry): boolean {
  return !post.data.draft && post.data.visibility === "public";
}

/** 按发布时间从新到旧排序（返回新数组，不修改原数组） */
function sortByPubDateDesc(posts: readonly PostEntry[]): PostEntry[] {
  return [...posts].sort(
    (a, b) => b.data.pubDate.getTime() - a.data.pubDate.getTime(),
  );
}

/** 获取所有允许生成路由的文章（public + unlisted，严格排除 private 与 draft） */
export async function getRoutablePosts(): Promise<PostEntry[]> {
  const posts = await getCollection("posts", isPostRoutable);
  return sortByPubDateDesc(posts);
}

/** 获取所有公开文章（仅 public 且非 draft） */
export async function getPublicPosts(): Promise<PostEntry[]> {
  const posts = await getCollection("posts", isPostPublic);
  return sortByPubDateDesc(posts);
}

/** 统计所有公开文章的标签分布 */
export function getAllTags(posts: readonly PostEntry[]): TermCount[] {
  const counter = new Map<string, number>();

  for (const post of posts) {
    for (const tag of post.data.tags) {
      counter.set(tag, (counter.get(tag) ?? 0) + 1);
    }
  }

  return Array.from(counter.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh-CN"));
}

/** 统计所有公开文章的分类分布 */
export function getAllCategories(posts: readonly PostEntry[]): TermCount[] {
  const counter = new Map<string, number>();

  for (const post of posts) {
    const category = post.data.category;
    counter.set(category, (counter.get(category) ?? 0) + 1);
  }

  return Array.from(counter.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh-CN"));
}

/** 按年份分组文章（用于时间线归档页） */
export function groupPostsByYear(posts: readonly PostEntry[]): ArchiveGroup[] {
  const groups = new Map<number, PostEntry[]>();

  for (const post of posts) {
    const year = post.data.pubDate.getFullYear();
    const list = groups.get(year) ?? [];
    list.push(post);
    groups.set(year, list);
  }

  return Array.from(groups.entries())
    .map(([year, yearPosts]) => ({ year, posts: yearPosts }))
    .sort((a, b) => b.year - a.year);
}

/** 将 Date 格式化为 YYYY-MM-DD */
export function formatDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** 估算中英文混合文章的阅读时长（分钟） */
export function estimateReadingMinutes(body: string | undefined): number {
  if (!body) return 1;
  const cleaned = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\$\$[\s\S]*?\$\$/g, " ")
    .replace(/[#>*_`~\[\]()]/g, " ");

  const cjkChars = (cleaned.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const latinWords = cleaned
    .replace(/[\u4e00-\u9fff]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

  const minutes = cjkChars / 350 + latinWords / 220;
  return Math.max(1, Math.ceil(minutes));
}
