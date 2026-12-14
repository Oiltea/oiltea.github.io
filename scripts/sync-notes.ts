/**
 * 将 Windows Obsidian 笔记目录增量同步到当前博客的 content/ 目录
 *
 * 核心机制：
 * 1. 隐私门禁（默认开启）：自动解析 posts/ 下每篇 .md 的 Frontmatter，
 *    凡是 `visibility: private` 的私密日记一律跳过，绝不进入博客目录和 Git 仓库。
 * 2. 两级增量比对（避免每次全量覆盖）：
 *    - 第一级（元数据快判）：目标文件存在、字节大小一致、且修改时间相差 < 1s → 直接跳过（不读文件内容）
 *    - 第二级（SHA-256 精准兜底）：若时间戳不同但大小相同，比对内容哈希，内容一致仍跳过；仅真正变化时才复制
 *    - 复制后通过 `fs.utimesSync` 保留源文件修改时间，使下次同步直接命中第一级快判
 *
 * 运行方式：pnpm sync:notes（Node 24 原生支持直接运行 TypeScript 文件）
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const PROJECT_ROOT = process.cwd();
const TARGET_ROOT = path.join(PROJECT_ROOT, "content");
const SYNC_SUBDIRS = ["posts", "assets"] as const;
const IGNORED_NAMES = new Set([".obsidian", ".DS_Store", "Thumbs.db", ".git"]);
const INCLUDE_PRIVATE = process.argv.includes("--include-private");

/** NTFS 与 ext4 之间可能存在毫秒级时间戳精度偏差，留 1 秒容差 */
const MTIME_TOLERANCE_MS = 1000;

interface SyncStats {
  added: number;
  updated: number;
  unchanged: number;
  removed: number;
  skippedPrivate: string[];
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

/** 解析 Markdown 顶部的 YAML Frontmatter，判断是否为私密文章（visibility: private） */
function isPrivateMarkdown(filePath: string): boolean {
  if (!filePath.endsWith(".md")) return false;
  const content = fs.readFileSync(filePath, "utf8");
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return false;

  const frontmatter = match[1];
  return /^visibility\s*:\s*["']?private["']?\s*$/m.test(frontmatter);
}

/** 计算文件内容的 SHA-256 摘要（仅在元数据无法直接判定时调用） */
function hashFile(filePath: string): string {
  const buffer = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

/** 复制文件并保留源文件的修改时间，便于下次同步走元数据快判 */
function copyFilePreserveMtime(srcPath: string, dstPath: string, srcStat: fs.Stats): void {
  fs.copyFileSync(srcPath, dstPath);
  fs.utimesSync(dstPath, srcStat.atime, srcStat.mtime);
}

/** 增量同步单个文件 */
function syncSingleFile(srcPath: string, dstPath: string, stats: SyncStats): void {
  const srcStat = fs.statSync(srcPath);

  if (!fs.existsSync(dstPath)) {
    copyFilePreserveMtime(srcPath, dstPath, srcStat);
    stats.added += 1;
    return;
  }

  const dstStat = fs.statSync(dstPath);

  // 第一级快判：大小一致且时间戳误差在 1 秒内，无需读取内容直接跳过
  const sameSize = srcStat.size === dstStat.size;
  const sameMtime = Math.abs(srcStat.mtimeMs - dstStat.mtimeMs) < MTIME_TOLERANCE_MS;
  if (sameSize && sameMtime) {
    stats.unchanged += 1;
    return;
  }

  // 第二级精准兜底：大小一致但时间戳不同时，用 SHA-256 判断内容是否真改了
  if (sameSize && hashFile(srcPath) === hashFile(dstPath)) {
    // 内容一致，仅同步一下修改时间以便下次直接命中第一级快判
    fs.utimesSync(dstPath, srcStat.atime, srcStat.mtime);
    stats.unchanged += 1;
    return;
  }

  // 文件确实发生变化，覆盖写入
  copyFilePreserveMtime(srcPath, dstPath, srcStat);
  stats.updated += 1;
}

/** 递归增量镜像同步单个目录（source -> target） */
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

  // 2. 增量同步允许的文件与子目录
  for (const entry of allowedEntries) {
    const srcPath = path.join(sourceDir, entry.name);
    const dstPath = path.join(targetDir, entry.name);

    if (entry.isDirectory()) {
      mirrorDirectory(srcPath, dstPath, stats, checkPrivacy);
    } else if (entry.isFile()) {
      syncSingleFile(srcPath, dstPath, stats);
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

  const stats: SyncStats = {
    added: 0,
    updated: 0,
    unchanged: 0,
    removed: 0,
    skippedPrivate: [],
  };

  for (const subdir of SYNC_SUBDIRS) {
    const src = path.join(sourceRoot, subdir);
    const dst = path.join(TARGET_ROOT, subdir);
    if (fs.existsSync(src)) {
      mirrorDirectory(src, dst, stats, subdir === "posts");
    }
  }

  console.log(`增量同步完成：${sourceRoot} -> ${TARGET_ROOT}`);
  console.log(
    `新增 ${stats.added}，更新 ${stats.updated}，未变更跳过 ${stats.unchanged}，清理 ${stats.removed}。`,
  );
  if (stats.skippedPrivate.length > 0) {
    console.log(
      `已按隐私门禁跳过 ${stats.skippedPrivate.length} 篇私密文章（不会进入 Git）：${stats.skippedPrivate.join(", ")}`,
    );
  }
}

main();
