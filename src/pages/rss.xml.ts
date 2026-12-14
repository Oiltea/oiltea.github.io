/**
 * RSS 2.0 订阅源端点（编译时生成 /rss.xml）
 *
 * TS 学习要点：
 * `APIRoute` 是 Astro 提供的标准接口路由类型，它会自动推断 `context.site` 等参数的类型。
 */
import rss from "@astrojs/rss";
import type { APIRoute } from "astro";
import { SITE } from "@/config/site";
import { getPublicPosts } from "@/lib/posts";

export const GET: APIRoute = async (context) => {
  // 严格只读取公开文章（public & 非草稿），private 与 unlisted 绝不进入 RSS
  const posts = await getPublicPosts();

  return rss({
    title: SITE.title,
    description: SITE.description,
    site: context.site ?? SITE.siteUrl,
    items: posts.map((post) => ({
      title: post.data.title,
      description: post.data.description,
      pubDate: post.data.pubDate,
      link: `/posts/${post.id}/`,
      categories: [post.data.category, ...post.data.tags],
    })),
    customData: `<language>${SITE.lang}</language>`,
  });
};
