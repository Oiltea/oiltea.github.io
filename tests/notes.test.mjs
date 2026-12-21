/** 在临时 Git 远端验证发布规则；测试项目用空的 check/build 代替 Astro。 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse } from "yaml";

test("发布、保留、隐藏和撤下互相独立", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "blog-notes-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const vault = path.join(root, "vault");
  const cwd = path.join(root, "blog");
  const script = path.resolve("scripts/sync-notes.ts");
  for (const dir of [
    "vault/posts/子目录",
    "vault/posts/diary",
    "vault/assets",
    "blog/content/assets",
    "blog/content/posts",
  ]) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
  }
  const run = (cmd, ...args) =>
    execFileSync(cmd, args, {
      cwd,
      encoding: "utf8",
      stdio: "pipe",
      env: { ...process.env, NOTES_SOURCE_DIR: vault },
    });
  const git = (...args) => run("git", ...args);
  const sync = (...args) => run(process.execPath, script, ...args);
  const read = (name) => git("show", "origin/main:content/" + name);
  const list = () =>
    git(
      "-c",
      "core.quotePath=false",
      "ls-tree",
      "-r",
      "--name-only",
      "origin/main",
    );
  const write = (name, text) => fs.writeFileSync(path.join(vault, name), text);
  const article = (body, flags = "visibility: public") =>
    "---\ntitle: test\n" + flags + "\n---\n" + body;
  git("init", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  git("init", "--bare", path.join(root, "remote.git"));
  git("remote", "add", "origin", path.join(root, "remote.git"));
  fs.writeFileSync(
    path.join(cwd, "package.json"),
    JSON.stringify({ scripts: { check: "true", build: "true" } }),
  );
  fs.writeFileSync(path.join(cwd, "content/assets/.gitkeep"), "");
  git("add", ".");
  git("commit", "-m", "init");
  git("push", "-u", "origin", "main");

  const file = "posts/子目录/测试 笔记.md";
  const index = path.join(vault, "publish.yaml");
  write("publish.yaml", "blocked.md: false\n");
  write("posts/blocked.md", article("no"));
  write("posts/diary/missing.md", article("hidden", "category: 日记"));
  write("posts/diary/untyped.md", article("hidden"));
  write("posts/diary/work.md", article("hidden", "category: 日记\ndraft: true"));
  write("posts/diary/ready.md", article("visible", "category: 日记\ndraft: false"));
  write("assets/image.png", "public");
  write("assets/secret.png", "private");
  write(file, article("![pic](../../assets/image.png)"));
  for (const name of ["private", "draft"])
    write("posts/" + name + ".md", article("first"));
  sync("--plan");
  assert.equal(fs.existsSync(path.join(cwd, "content", file)), false);
  assert.equal(
    parse(fs.readFileSync(index, "utf8"))["子目录/测试 笔记.md"],
    undefined,
  );
  sync();
  write("posts/draft.md", article("changed"));
  fs.writeFileSync(path.join(cwd, "unrelated"), "do not publish");
  git("add", "unrelated");
  sync("--push");
  assert.equal(
    parse(fs.readFileSync(index, "utf8"))["子目录/测试 笔记.md"],
    true,
  );
  assert.doesNotMatch(list(), /blocked|secret|unrelated|publish.yaml/);
  assert.match(read("posts/draft.md"), /changed/);
  assert.match(read("posts/diary/ready.md"), /visible/);
  assert.doesNotMatch(list(), /diary\/(missing|untyped|work)\.md/);
  assert.equal(read("assets/image.png"), "public");

  write(file, article("updated ![pic](../../assets/image.png)"));
  write(
    "posts/private.md",
    article("secret", 'visibility: "private" # comment'),
  );
  write("posts/draft.md", article("secret", "draft: true"));
  sync("--push");
  assert.doesNotMatch(list(), /private|draft/);
  assert.match(read(file), /updated/);
  write(file, article("unpublished"));
  sync();
  fs.unlinkSync(path.join(vault, file));
  fs.unlinkSync(path.join(vault, "assets/image.png"));
  sync("--push");
  assert.match(read(file), /updated/);
  assert.equal(read("assets/image.png"), "public");
  write("publish.yaml", '子目录/测试 笔记.md: "false"\n');
  assert.throws(() => sync("--push"));
  assert.match(read(file), /updated/);
  write("publish.yaml", "子目录/测试 笔记.md: false\nblocked.md: false\n");
  sync("--push");
  assert.doesNotMatch(list(), /笔记|image.png|blocked|private|draft/);
  assert.equal(git("diff", "--cached", "--name-only").trim(), "unrelated");
  write(file, article("still blocked"));
  sync();
  assert.equal(fs.existsSync(path.join(cwd, "content", file)), false);
});
