/**
 * 将 Windows Obsidian 笔记目录同步到当前博客的 content/ 目录
 *
 * 安全门禁（默认开启）：
 * - 同步 posts/ 时会自动检查每篇 Markdown 的 Frontmatter：
 *   凡是 `visibility: private` 的私密日记都会被直接跳过，绝不会进入博客目录和 Git 仓库。
 * - 如仅在本地临时调试，可传入 `--include-private` 参数。
 *
 * 运行方式：pnpm sync:notes（Node 24 原生支持直接运行 TypeScript 文件）
 */

import fs from "node:fs";
import path from "node:path";

const PROJECT_ROOT = process.cwd();
const TARGET_ROOT = path.join(PROJECT_ROOT, "content");
const SYNC_SUBDIRS = ["posts", "assets"] as const;
const IGNORED_NAMES = new Set([".obsidian", ".DS_Store", "Thumbs.db", ".git"]);
const INCLUDE_PRIVATE = process.argv.includes("--include-private");

interface SyncStats {
  copied: number;
  skippedPrivate: string[];
  removed: number;
}

/** 从 .env.local 读取环境变量（避免额外引入 dotenv 依赖） */
function loadEnvLocal(): void {
  const envPath = path.join(PROJECT_ROOT, ".env.local");
  if (!fs.existsSync(envPath)) return;

  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex === -1) continue;

    const key = line.slice(0, eqIndex).trim();
    const value = line.slice(eqIndex + 1).trim().replace(/^["']|["']$/g, "");
    if (key && !(key in process.env)) {
      process.env[key] = value;
    }
  }
}

/**
 * 解析 Markdown 顶部的 YAML Frontmatter，判断是否为私密文章（visibility: private）
 */
function isPrivateMarkdown(filePath: string): boolean {
  if (!filePath.endsWith(".md")) return false;
  const content = fs.readFileSync(filePath, "utf8");
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return false;

  const frontmatter = match[1];
  return /^visibility\s*:\s*["']?private["']?\s*$/m.test(frontmatter);
}

/** 递归镜像同步单个目录（source -> target） */
function mirrorDirectory(
  sourceDir: string,
  targetDir: string,
  stats: SyncStats,
  checkPrivacy: boolean,
): void {
  fs.mkdirSync(targetDir, { recursive: true });

  const rawEntries = fs
    .readdirSync(sourceDir, { withFileTypes: true })
    .filter((entry) => !IGNORED_NAMES.has(entry.name));

  // 过滤掉私密 Markdown 文章（默认绝不复制到博客仓库）
  const allowedEntries = rawEntries.filter((entry) => {
    if (!checkPrivacy || INCLUDE_PRIVATE || !entry.isFile()) return true;
    const srcPath = path.join(sourceDir, entry.name);
    if (isPrivateMarkdown(srcPath)) {
      stats.skippedPrivate.push(entry.name);
      return false;
    }
    return true;
  });

  const validNames = new Set(allowedEntries.map((entry) => entry.name));

  // 1. 删除目标目录中已不存在或已被改为 private 的旧文件（保留 .gitkeep）
  for (const targetEntry of fs.readdirSync(targetDir, { withFileTypes: true })) {
    if (targetEntry.name === ".gitkeep") continue;
    if (!validNames.has(targetEntry.name)) {
      fs.rmSync(path.join(targetDir, targetEntry.name), {
        recursive: true,
        force: true,
      });
      stats.removed += 1;
    }
  }

  // 2. 复制允许同步的文件与子目录
  for (const entry of allowedEntries) {
    const srcPath = path.join(sourceDir, entry.name);
    const dstPath = path.join(targetDir, entry.name);

    if (entry.isDirectory()) {
      mirrorDirectory(srcPath, dstPath, stats, checkPrivacy);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
      stats.copied += 1;
    }
  }
}

function main(): void {
  loadEnvLocal();

  const sourceRoot = process.env.NOTES_SOURCE_DIR;
  if (!sourceRoot) {
    console.error(
      "错误：未配置 NOTES_SOURCE_DIR，请在 .env.local 中设置 Windows 笔记目录路径。",
    );
    process.exit(1);
  }

  if (!fs.existsSync(sourceRoot)) {
    console.error(`错误：找不到源目录 ${sourceRoot}`);
    process.exit(1);
  }

  const stats: SyncStats = { copied: 0, skippedPrivate: [], removed: 0 };

  for (const subdir of SYNC_SUBDIRS) {
    const src = path.join(sourceRoot, subdir);
    const dst = path.join(TARGET_ROOT, subdir);
    if (fs.existsSync(src)) {
      mirrorDirectory(src, dst, stats, subdir === "posts");
    }
  }

  console.log(`同步完成：${sourceRoot} -> ${TARGET_ROOT}`);
  console.log(`已同步 ${stats.copied} 个文件，清理 ${stats.removed} 项旧内容。`);
  if (stats.skippedPrivate.length > 0) {
    console.log(
      `已按隐私门禁跳过 ${stats.skippedPrivate.length} 篇私密文章（不会进入 Git）：${stats.skippedPrivate.join(", ")}`,
    );
  }
}

main();
