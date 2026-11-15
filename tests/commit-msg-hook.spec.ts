/**
 * 行为级验收：`.githooks/commit-msg` —— 拟提交信息的 privacy 事前门（#197，preset #192 同族）。
 *
 * 为什么有这一份：commit-msg 是「拟提交消息」面在提交窗口的**唯一**拦截点 —— pre-commit
 * 先于本次消息定稿运行（COMMIT_EDITMSG 那时还是上一次的内容），全量 privacy-scan 只挂
 * pre-push lane（事后）。钩子只**接线**判据（`node scripts/privacy-scan.mjs --text-file "$1"`；
 * scripts/privacy-scan.mjs 头注「守卫不得手抄被测语义」口径），本 spec 双向钉住：
 *   1. 脏信息（构造命中字面量）→ exit 1 阻断 + 改法指引 + 输出打码；
 *   2. 净信息 → exit 0 放行；
 *   3. 输入空缺（空文件 / 文件缺席）→ privacy-scan exit 2 → 钩子仍阻断（fail closed，D47）；
 *   4. SKIP_HOOKS=1 逃生门语义不变；判据脚本缺席 fail closed；接线形态有静态锚。
 * 任何一侧被改动，对应用例即红（单侧改动必红）。夹具用完即删（本仓有临时目录泄漏的教训）；
 * 命中样本一律**拼接**写（本文件也在被扫清单里）。
 *
 * @module tests/commit-msg-hook.spec.ts
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const REPO = fileURLToPath(new URL("..", import.meta.url));
const HOOK = join(REPO, ".githooks", "commit-msg");

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** 造一个临时信息文件（用完即删）；内容在测试里拼接写。 */
function msgFile(name: string, content: string): string {
  const dir = mkdtempSync(join(tmpdir(), "commit-msg-hook-"));
  dirs.push(dir);
  const file = join(dir, name);
  writeFileSync(file, content, "utf8");
  return file;
}

/** 真跑钩子：cwd = 仓根、$1 = 拟提交信息文件 —— 与 git 提交窗口同形。 */
function runHook(messagePath: string, env: Record<string, string> = {}) {
  const r = spawnSync("sh", [HOOK, messagePath], { cwd: REPO, encoding: "utf8", env: { ...process.env, ...env } });
  if (r.error !== undefined || r.status === null) {
    // 起不了 sh = 钩子面根本没验：响亮红，绝不静默当绿。
    throw new Error(`commit-msg 钩子起不动（sh 缺席？）：${String(r.error ?? r.status)}`);
  }
  return r;
}

describe("commit-msg 钩子：拟提交信息 privacy 事前门（#197）", () => {
  it("H1 脏信息（字面家目录）→ exit 1 阻断 + 改法指引", () => {
    const file = msgFile("dirty.txt", `旧机副本 /home/` + `someone/dsh-src\n`);
    const r = runHook(file);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("提交被阻断");
    expect(r.stdout).toContain("占位符");
    expect(r.stdout).toContain("pii-allow");
  });

  it("H2 钩子输出整行打码（不回显 token 与行文 —— 输出也是发布面）", () => {
    const file = msgFile("masked.txt", `旧机副本 /home/` + `someone/dsh-src\n`);
    const r = runHook(file);
    expect(r.stdout + r.stderr).not.toContain("someone");
    expect(r.stdout + r.stderr).not.toContain("dsh-src");
  });

  it("H3 净信息 → exit 0 放行", () => {
    const file = msgFile("clean.txt", "fix: placeholder-only message\n");
    const r = runHook(file);
    expect(r.status).toBe(0);
  });

  it("H4 空信息文件 → privacy-scan exit 2 → 钩子仍阻断（fail closed，D47）", () => {
    const file = msgFile("empty.txt", "");
    const r = runHook(file);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("未能核对");
  });

  it("H5 信息文件不存在 → privacy-scan exit 2 → 钩子仍阻断（D47）", () => {
    const missing = join(tmpdir(), "commit-msg-hook-missing-does-not-exist.txt");
    const r = runHook(missing);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("未能核对");
  });

  it("H6 SKIP_HOOKS=1 逃生门语义不变 → exit 0（脏信息也放行）", () => {
    const file = msgFile("skip.txt", `旧机副本 /home/` + `someone/dsh-src\n`);
    const r = runHook(file, { SKIP_HOOKS: "1" });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("SKIP_HOOKS");
  });

  it("H7 判据脚本缺席 → fail closed 阻断（缺席必响亮，D47）", () => {
    const bare = mkdtempSync(join(tmpdir(), "commit-msg-hook-bare-"));
    dirs.push(bare);
    const file = msgFile("bare.txt", "fix: clean\n");
    const r = spawnSync("sh", [HOOK, file], { cwd: bare, encoding: "utf8" });
    if (r.error !== undefined || r.status === null) {
      throw new Error(`commit-msg 钩子起不动（sh 缺席？）：${String(r.error ?? r.status)}`);
    }
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("缺失");
  });

  it("H8 接线锚：钩子走 --text-file 事前模式（判据不手抄、逃生门在）", () => {
    const script = readFileSync(HOOK, "utf8");
    expect(script).toContain(`scripts/privacy-scan.mjs --text-file "$1"`);
    expect(script).toContain("SKIP_HOOKS");
  });
});
