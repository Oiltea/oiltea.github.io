/**
 * Windows 笔记库是唯一写作目录。按本地开关和上次发布版本生成 content/，
 * 默认仅更新工作区；--plan 只预览，--push 校验后提交文章并推送 main。
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { parse, parseDocument } from "yaml";
import { fromMarkdown } from "mdast-util-from-markdown";

/** Git 参数直接传递，兼容中文和含空格的路径。 */
function git(...args: string[]): string {
  return execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
}

/** 区分文章和附件，拒绝通过符号链接将笔记库外的文件带入公开仓库。 */
function files(root: string): string[] {
  if (fs.lstatSync(root).isSymbolicLink())
    throw Error("不支持目录链接：" + root);
  const names: string[] = [];
  for (const entry of fs.readdirSync(root, {
    recursive: true,
    withFileTypes: true,
  })) {
    const name = path.relative(root, path.join(entry.parentPath, entry.name));
    if (entry.isSymbolicLink()) throw Error("目录中不支持符号链接：" + name);
    if (entry.isFile() && name !== ".gitkeep") names.push(name);
  }
  return names.sort();
}

/** 用 YAML 解析注释和引号。缺少元数据的普通笔记不发布，非法值阻止本次同步。 */
function isPublic(text: string, name: string): boolean {
  const match = text.match(/^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$/m);
  if (!match || match.index !== 0) {
    if (/^\uFEFF?---/.test(text)) throw Error(name + " 的 Frontmatter 未闭合");
    return false;
  }
  const data = parse(match[1]) ?? {};
  if (typeof data !== "object" || Array.isArray(data))
    throw Error(name + " 的 Frontmatter 无效");
  // 日记须显式解除草稿。目录内缺少分类时也不能误入文章流。
  const inDiary = name.startsWith("diary/");
  const { visibility = "public", draft = inDiary || data.category === "日记" } = data;
  if (inDiary && draft === false && visibility === "public" && data.category !== "日记")
    throw Error(name + " 公开前请将 category 设为日记");
  if (
    !["public", "private"].includes(visibility) ||
    typeof draft !== "boolean"
  ) {
    throw Error(name + " 的 visibility 或 draft 无效");
  }
  return visibility === "public" && !draft;
}

/** 只收录公开正文中实际引用的相对路径附件，防止整个私密附件目录被复制。 */
function attachments(name: string, text: string): Set<string> {
  const result = new Set<string>();
  const tree = fromMarkdown(
    text.replace(/^---[ \t]*\r?\n[\s\S]*?\n---[ \t]*\r?\n/, ""),
  );
  const used = new Set<string>();
  const definitions = new Map<string, string>();
  const urls: string[] = [];
  /** 遍历嵌套图片、链接及引用式链接，代码块中的示例不会触发复制。 */
  function walk(node: typeof tree | (typeof tree.children)[number]) {
    if (node.type === "definition") definitions.set(node.identifier, node.url);
    if (node.type === "imageReference" || node.type === "linkReference")
      used.add(node.identifier);
    if (node.type === "link" || node.type === "image") urls.push(node.url);
    if ("children" in node) node.children.forEach(walk);
  }
  walk(tree);
  for (const id of used)
    if (definitions.has(id)) urls.push(definitions.get(id)!);
  for (const url of urls) {
    if (/^(?:[a-z]+:|\/|#)/i.test(url)) continue;
    const target = path.posix.join(
      "posts",
      path.dirname(name),
      decodeURIComponent(url.split(/[?#]/)[0]),
    );
    if (target.startsWith("assets/")) result.add(target);
  }
  return result;
}

/** 先读完整份索引和文章再写盘，避免解析错误导致部分内容被删除。 */
function sync(vault: string, preview: boolean) {
  const indexFile = path.join(vault, "publish.yaml");
  const before = fs.readFileSync(indexFile, "utf8");
  const index = parseDocument(before);
  if (
    index.errors.length ||
    !index.contents ||
    !(index.toJS({ mapAsMap: true }) instanceof Map)
  ) {
    throw Error(
      "publish.yaml 应为文件名到 true/false 的映射：" + index.errors.join(),
    );
  }
  for (const [name, value] of index.toJS({ mapAsMap: true })) {
    if (typeof name !== "string" || typeof value !== "boolean")
      throw Error("无效的发布开关：" + name);
  }

  const root = path.join(vault, "posts");
  if (fs.lstatSync("content").isSymbolicLink())
    throw Error("content 应为独立发布目录");
  const local = new Set(
    files(root).filter(
      (n) => n.endsWith(".md") && !n.split("/").some((p) => p.startsWith(".")),
    ),
  );
  const ref = "origin/main";
  const remote = new Set(
    git("ls-tree", "-r", "--name-only", "-z", ref, "--", "content/posts")
      .split("\0")
      .filter((n) => n.endsWith(".md"))
      .map((n) => n.slice("content/posts/".length)),
  );
  const wanted = new Map<string, Buffer>();
  const assets = new Set<string>();
  const archiveAssets = new Set<string>();
  let added = false;
  for (const name of new Set([...remote, ...local])) {
    if (index.get(name) === false) continue;
    // 源文消失时只认远程已发布版本，避免把本地未推送的修改误当作存档。
    const text = local.has(name)
      ? fs.readFileSync(path.join(root, name), "utf8")
      : git("show", ref + ":content/posts/" + name);
    if (!isPublic(text, name)) continue;
    if (!index.has(name)) {
      index.set(name, true);
      added = true;
    }
    if (!local.has(name)) console.log("保留云端版本", name);
    wanted.set("posts/" + name, Buffer.from(text));
    for (const asset of attachments(name, text)) {
      (local.has(name) ? assets : archiveAssets).add(asset);
    }
  }
  const localAssets = new Set(
    fs.existsSync(path.join(vault, "assets"))
      ? files(path.join(vault, "assets"))
      : [],
  );
  for (const file of new Set([...assets, ...archiveAssets])) {
    const data =
      assets.has(file) && localAssets.has(file.slice(7))
        ? fs.readFileSync(path.join(vault, file))
        : execFileSync("git", ["show", ref + ":content/" + file], {
            maxBuffer: 128 * 1024 * 1024,
          });
    wanted.set(file, data);
  }

  const existing = new Set(
    ["posts", "assets"].flatMap((folder) =>
      fs.existsSync("content/" + folder)
        ? files("content/" + folder).map((name) => folder + "/" + name)
        : [],
    ),
  );
  const tracked = new Set(git("ls-files", "-z", "--", "content").split("\0"));
  const dirty = new Set(
    git("diff", "--name-only", "-z", "HEAD", "--", "content").split("\0"),
  );
  const changes = new Map<string, Buffer | undefined>();
  for (const file of new Set([...existing, ...wanted.keys()])) {
    const target = "content/" + file;
    const data = wanted.get(file);
    if (existing.has(file) && data?.equals(fs.readFileSync(target))) continue;
    if (
      existing.has(file) &&
      (!tracked.has(target) || dirty.has(target)) &&
      !preview
    ) {
      // 未提交的预览副本也可能被再次修改或撤下，保留原文件以便找回。
      const backup = path.join(
        git("rev-parse", "--git-dir").trim(),
        "notes-backup",
        String(Date.now()),
        target,
      );
      fs.mkdirSync(path.dirname(backup), { recursive: true });
      fs.copyFileSync(target, backup);
      console.log("未提交副本已备份到", backup);
    }
    console.log(!data ? "撤下" : existing.has(file) ? "更新" : "新增", file);
    changes.set(target, data);
  }
  if (!changes.size) console.log("发布副本无文件变化");
  if (preview) return;
  if (fs.readFileSync(indexFile, "utf8") !== before)
    throw Error("索引刚被修改，请重新执行");
  if (added) {
    const tmp = indexFile + "." + process.pid + ".tmp";
    fs.writeFileSync(tmp, index.toString(), { flag: "wx" });
    fs.renameSync(tmp, indexFile);
  }
  for (const [file, data] of changes) {
    if (!data) fs.unlinkSync(file);
    else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, data);
    }
  }
}

/** 推送前刷新远端基线，避开用户暂存的源码，禁止强推。 */
function main() {
  const mode = process.argv[2] ?? "--sync";
  if (!["--plan", "--sync", "--push"].includes(mode))
    throw Error("未知操作：" + mode);
  if (fs.existsSync(".env.local")) process.loadEnvFile(".env.local");
  const vault = fs.realpathSync(process.env.NOTES_SOURCE_DIR || "notes");
  if (mode === "--push") {
    if (git("branch", "--show-current").trim() !== "main")
      throw Error("请在 main 发布");
    git("fetch", "origin", "main");
    if (git("rev-parse", "origin/main") !== git("rev-parse", "HEAD")) {
      throw Error("main 与远端不一致，请先检查 git status 并同步已有提交。");
    }
  }
  sync(vault, mode === "--plan");
  if (mode !== "--push") return;
  const dirs = ["content/posts", "content/assets"];
  if (git("status", "--porcelain", "--", ...dirs)) {
    for (const script of ["check", "build"])
      execFileSync("pnpm", [script], { stdio: "inherit" });
    const managed = dirs.filter(
      (d) => fs.existsSync(d) || git("ls-files", "--", d),
    );
    git("add", "-A", "--", ...managed);
    if (git("diff", "--cached", "--name-only", "--", ...managed)) {
      git("commit", "--only", "-m", "post: 更新博客发布内容", "--", ...managed);
    }
  }
  git("push", "origin", "main");
  console.log("已同步 origin/main，网站部署进度请查看 GitHub Actions。");
}
main();
