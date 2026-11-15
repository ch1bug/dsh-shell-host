/**
 * 车道形状守卫：`scripts/msys-lane.sh` 必须**先重建副本构件、再跑套件**（#101 retro 落地）。
 *
 * 为什么存在：这条车道是本仓唯一的推送闸门（无 CI，ADR-0014 的边界），却**零自动覆盖** ——
 * `tests/scripts-coverage.spec.ts` 的位置约定只管 `scripts/*.mjs`，`.sh` 不在内；此前 `tests/**`
 * 对 `msys-lane.sh` 的命中为零。而它刚刚新增的那一步（同步后 `node --run build`）正是为了堵住
 * 「新 spec + 旧构件 ⇒ 空心绿」：三档 e2e 安装/打包的都是副本 `lib/`，而 `lib/` 被 gitignore，
 * 同步搬不动它。**这一步没有任何回归守卫**：谁删掉它、或把它挪到跑套件之后，车道的读数都不会红，
 * 缺陷静默回归。这里把那条契约钉成形状判据（先例：`tests/patch-shape.spec.ts` 的活体仓扫描 +
 * 合成文本负例）。
 *
 * 契约八条（判据在 `laneViolations`，负例在第一个 describe；6–8 为 #198 lane 假红治理三面，
 * 编号与 `laneViolations` 内注释的「契约 6/7/8」一一对应）：
 *   1. 存在 `node --run build`；
 *   2. 它的行号**早于**首次 `vitest.mjs run`（先重建再跑）；
 *   3. 构建步之后、跑套件之前有 `lib/pty/index.js` 的存在性判据 —— 建不出来要**在这里响亮失败**，
 *      而不是退化成三档 e2e 的「门禁未开」loud skip（那会把构建坏了说成环境没开）；
 *   4. 跑套件那行同时给 `--reporter=json` 与 `--reporter=default`（`#133`）：读数里的 loud 行数
 *      与三档 e2e 环表都取自 `$log` 的**控制台**，而 json reporter 不记 console —— 只给 json 时
 *      这些读数结构性恒 0。机制 / 取舍 / 代价的**单一来源**：[dev-environment.md §0.1.1](../docs/dev-environment.md)
 *      （判据本处只钉形状，成因不复述）。
 *   5. 副本缺失 FAIL 给跨身份修法 + node 版本下限（批 O retro，两条坑实录见下方用例）。
 *   6. 同机并发检测闸（#198 AC1）：跑套件前探测，命中/探测失败都 loud skip + exit 0（不阻断 push）。
 *   7. 红档失败明细结构化提取（#198 AC2）：不再只靠「末 40 行」窗口。
 *   8. 读数 JSON 时间戳留存（#198 AC3）：时间戳名 + .scratch/ 落点 + 删除行不得回归。
 *   行为级验收（`--check-concurrency` 真跑 bash）在文件尾 describe —— 探测器三分支注入 +
 *   「有并发」触发形态的真实验证（spec 宿主自身即 vitest 进程）。
 *
 * @module tests/msys-lane.spec.ts
 */

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/** 被守卫的车道脚本（与 `scripts/msys-lane.sh` 同名同位置）。 */
const LANE_URL = new URL("../scripts/msys-lane.sh", import.meta.url);
const REPO = fileURLToPath(new URL("..", import.meta.url));
const LANE_SH = join(REPO, "scripts", "msys-lane.sh");

/**
 * 按八条契约扫一段脚本文本，返回违规说明（空数组 = 合规）。
 * 逐行判据而非整段正则：报错要能指出**第几行**，形状守卫才可执行。
 */
export function laneViolations(text: string): string[] {
  const lines = text.split("\n");
  const buildAt = lines.findIndex((line) => line.includes("node --run build"));
  const runAt = lines.findIndex((line) => /vitest\.mjs"? run/u.test(line));
  const problems: string[] = [];

  if (buildAt === -1) {
    problems.push("缺 `node --run build`：车道不再重建副本构件（同步搬不动 gitignore 的 lib/）");
  }
  if (runAt === -1) {
    problems.push("找不到 `vitest.mjs run` 调用行：本守卫的判据失效，先修守卫");
  }
  if (buildAt !== -1 && runAt !== -1 && buildAt > runAt) {
    problems.push(`构建步（第 ${String(buildAt + 1)} 行）在跑套件（第 ${String(runAt + 1)} 行）之后：被测的仍是旧构件`);
  }
  const artifactAt = lines.findIndex(
    (line, i) => i > buildAt && i < (runAt === -1 ? lines.length : runAt) && line.includes("lib/pty/index.js"),
  );
  if (buildAt !== -1 && artifactAt === -1) {
    problems.push("构建步之后没有 `lib/pty/index.js` 存在性判据：建不出来会退化成 e2e 的 loud skip");
  }
  // 契约 4（#133）：loud 计数读 `$log`，而 json reporter 不记 console（机制 / 代价见
  // docs/dev-environment.md §0.1.1）⇒ 跑套件那行必须同时给 default reporter。断言的是**两件必须
  // 同时成立的事**：计数行还在（否则读数能力被删）、reporter 组合还在（否则计数失去输入）。
  // 只看**非注释行**：脚本里解释这两个 reporter 的注释本身含 `--reporter=json` 字样。
  const isComment = (line: string): boolean => line.trimStart().startsWith("#");
  const loudAt = lines.findIndex(
    (line) => !isComment(line) && line.includes('"!! SKIP (loud)"') && line.includes("$log"),
  );
  if (loudAt === -1) {
    problems.push("缺 loud skip 计数行（`grep -c \"!! SKIP (loud)\" \"$log\"`）：读数汇总的 PASS* 信号无从取值");
  }
  const attribAt = lines.findIndex((line) => !isComment(line) && line.includes("含 loud 的档"));
  if (attribAt === -1) {
    problems.push("缺逐档归因行（`含 loud 的档：…`）：只剩总数就答不了票面「影响」要的那一档");
  }
  const jsonAt = lines.findIndex((line) => !isComment(line) && line.includes("--reporter=json"));
  if (jsonAt === -1) {
    problems.push("找不到 `--reporter=json`：本守卫的逐档表判据失效，先修守卫");
  } else if (!lines[jsonAt].includes("--reporter=default")) {
    problems.push(
      `第 ${String(jsonAt + 1)} 行（含 \`--reporter=json\` 的那行）只给了 json reporter：它不记 console ⇒ ` +
        "`$log` 里没有 `!! SKIP (loud)`，loud skip 行数会结构性恒 0（加 `--reporter=default`）",
    );
  }
  // 契约 5（批 O retro）：环境身份判据 —— 副本缺失的 FAIL 必须给**跨身份**修法（DSH_MSYS_COPY
  // 指认），否则消息会把人引去 clone 第二份副本（副本多半在别的 bash 身份家里）；node 必须有
  // 版本下限（msys 自带 v18 溜过 ucrt64 检查，套件跑在错工具链上）。两坑实录：批 O 编排批末门
  // 两次假红（无 /d 挂载的 bash / msys64 家目录无副本）。
  const copyFailAt = lines.findIndex((line) => line.includes("没有部署副本"));
  if (copyFailAt === -1) {
    problems.push("缺部署副本缺失判据：环境身份不对时会跑到一半才炸，或把「身份不对」读成「测试红」");
  } else {
    const hintAt = lines.findIndex(
      (line, i) => i >= copyFailAt && i <= copyFailAt + 4 && line.includes("DSH_MSYS_COPY"),
    );
    if (hintAt === -1) {
      problems.push(
        `部署副本 FAIL（第 ${String(copyFailAt + 1)} 行）没给 DSH_MSYS_COPY 指认提示：跨身份时该消息会误导去 clone 第二份副本`,
      );
    }
  }
  const nodeFloorAt = lines.findIndex(
    (line) => !isComment(line) && line.includes("process.versions.node.split"),
  );
  if (nodeFloorAt === -1) {
    problems.push("缺 node 版本下限判据：msys 自带的旧 node（v18）会溜过 ucrt64 检查，套件跑在错工具链上");
  }
  // 契约 6（#198 AC1）：同机并发检测闸 —— 跑套件**之前**探测；命中 / 探测失败都 loud skip
  // + exit 0（票面边界：只 skip 不阻断 push）。三个文案各自钉一个分支：命中要点名（推送人
  // 据此自行判断）、探测失败要响亮（探不了 ≠ 无并发，缺席必响亮）。
  const probeCallAt = lines.findIndex((line) => !isComment(line) && line.includes("$(detect_concurrent_tests)"));
  if (probeCallAt === -1) {
    problems.push("缺同机并发检测调用（$(detect_concurrent_tests)）：负载敏感假红（#198 实测链）无闸，读数被当真红");
  } else {
    if (runAt !== -1 && probeCallAt > runAt) {
      problems.push(
        `并发检测调用（第 ${String(probeCallAt + 1)} 行）在跑套件（第 ${String(runAt + 1)} 行）之后：` +
          "检测就晚了，假红照样跑出来（#198 AC1 要的是「跑前探」）",
      );
    }
    if (!lines.some((line) => !isComment(line) && line.includes("同机并发检测到"))) {
      problems.push("缺并发命中点名文案（「同机并发检测到 …」）：loud skip 不点名，推送人无从自行判断");
    }
    if (!lines.some((line) => !isComment(line) && line.includes("并发检测未能完成"))) {
      problems.push("缺探测器缺席响亮分支（「并发检测未能完成」）：探不了会被当「无并发」照常跑出假红");
    }
    const concGate = lines.slice(probeCallAt, runAt === -1 ? lines.length : runAt + 1);
    if (!concGate.some((line) => !isComment(line) && /exit 0/u.test(line))) {
      problems.push(
        "并发闸段没有 exit 0：命中并发/探测失败时若非 0 退出会阻断 push（票面边界：只 loud skip 不阻断）",
      );
    }
  }
  // 契约 7（#198 AC2）：红档失败明细**结构化提取** —— 不再只靠「末 40 行」窗口（#198 实测
  // 该窗口两次截掉失败断言明细）。两件必须同时成立：明细段在场、断言级提取（failureMessages）
  // 在场 —— 只有一段壳、里面不提 failureMessages，等于没提取。
  if (!lines.some((line) => !isComment(line) && line.includes("失败明细（结构化"))) {
    problems.push(
      "缺结构化失败明细段（「失败明细（结构化…」）：红档归因仍只靠末 40 行窗口（#198 实测两次截掉断言明细）",
    );
  }
  if (!lines.some((line) => !isComment(line) && line.includes("failureMessages"))) {
    problems.push("缺失败断言明细提取（failureMessages）：结构化段拿不到「哪个用例哪条断言」的现场");
  }
  // 契约 8（#198 AC3）：读数 JSON 时间戳名 + 保留 + 落 gitignore 覆盖的 .scratch/。三件缺一
  // 不可：不带时间戳 = 重跑互相覆盖；落工作树 = 副本 untracked，下次 lane 的 tree_status 红；
  // 存在删除行 = 即写即删回来，归因又依赖即时快照。
  if (!lines.some((line) => !isComment(line) && line.includes("dsh-lane-results-"))) {
    problems.push("读数 JSON 未带时间戳名（dsh-lane-results-<ts>）：重跑互相覆盖，「保留」无从谈起");
  }
  if (!lines.some((line) => !isComment(line) && line.includes('JSON_OUT=".scratch/'))) {
    problems.push("读数 JSON 不在副本 .scratch/（.gitignore 全层级覆盖）：留在工作树会脏副本，下次 lane 前置检查红");
  }
  if (lines.some((line) => !isComment(line) && line.includes('rm -f "$JSON_OUT'))) {
    problems.push('存在读数 JSON 的删除行（rm -f "$JSON_OUT…"）：即写即删回来了，归因又依赖即时快照');
  }
  return problems;
}

/** 合成文本：形状正确的最小脚本（负例由它删/挪一处得到，**不依赖临时改真文件**）。 */
const HEALTHY = [
  "#!/bin/bash",
  'NODE_MAJOR=$(node -p \'process.versions.node.split(".")[0]\' 2>/dev/null || echo 0)',
  '[ "$NODE_MAJOR" -ge 20 ] || fail "生效的 node 过旧 —— 本车道要求 Windows 侧 node ≥ 20"',
  '[ -d "$COPY/.git" ] || fail "没有部署副本（探测过：$COPY）"',
  '    b) 跨身份跑的正解：DSH_MSYS_COPY=<副本路径> 指认现有副本；',
  'step "同步：副本 …"',
  'if ! (cd "$COPY" && node --run build) >"$buildlog" 2>&1; then',
  '  fail "副本重建失败"',
  "fi",
  '[ -f "$COPY/lib/pty/index.js" ] || fail "重建后仍没有构件"',
  'CONC=$(detect_concurrent_tests)',
  'case "$CONC" in',
  '  0) step "并发检测：同机无测试进程 —— 照常跑" ;;',
  '  ERR) step "并发检测未能完成（探测器缺席或查询失败）——本轮 loud skip：lane 读数仅参考"; exit 0 ;;',
  '  *) step "同机并发检测到 $CONC 个测试进程，lane 读数仅参考 —— 本轮 loud skip"; exit 0 ;;',
  'esac',
  'TS=$(date +%Y%m%d-%H%M%S)',
  'JSON_OUT=".scratch/dsh-lane-results-$TS.json"',
  'runner=(node node_modules/vitest/vitest.mjs run --project "$LANE")',
  '(cd "$COPY" && "${runner[@]}" --reporter=json --reporter=default --outputFile="$JSON_OUT") >"$log" 2>&1',
  'loud=$(grep -c "!! SKIP (loud)" "$log" || true)',
  'printf \'%s\\n\' "$loud_by_file" | sed \'s/^/  含 loud 的档：/\'',
  'echo "--- 失败明细（结构化提取，#198 AC2）---"',
  'detail=$(node -e "... failureMessages ..." "$JSON_OUT_PATH")',
].join("\n");

describe("车道形状检查器（合成文本）", () => {
  it("合规文本：0 违规", () => {
    expect(laneViolations(HEALTHY)).toEqual([]);
  });

  it("删掉构建步 → 报「缺 `node --run build`」", () => {
    const broken = ["#!/bin/bash", 'runner=(node node_modules/vitest/vitest.mjs run --project "$LANE")'].join("\n");
    expect(laneViolations(broken).join(" | ")).toContain("缺 `node --run build`");
  });

  it("构建步挪到跑套件之后 → 报顺序违规", () => {
    // 动态定位（HEALTHY 会增长——硬编码切片在 #185 批 O retro 扩行后失配过一次）：
    // 把构建步三行（if/fail/fi）滤出，插到跑套件行之后。
    const lines = HEALTHY.split("\n");
    const isBuild = (line: string) =>
      line.includes("node --run build") || line.includes("副本重建失败") || line === "fi";
    const buildBlock = lines.filter(isBuild);
    const rest = lines.filter((line) => !isBuild(line));
    const runAt = rest.findIndex((line) => /vitest\.mjs"? run/u.test(line));
    const moved = [...rest.slice(0, runAt + 1), ...buildBlock, ...rest.slice(runAt + 1)].join("\n");
    expect(laneViolations(moved).join(" | ")).toContain("之后：被测的仍是旧构件");
  });

  it("构建步之后没有构件存在性判据 → 报 loud skip 退化风险", () => {
    const noCheck = HEALTHY.split("\n")
      .filter((line) => !line.includes("lib/pty/index.js"))
      .join("\n");
    expect(laneViolations(noCheck).join(" | ")).toContain("没有 `lib/pty/index.js` 存在性判据");
  });

  // 变异（#133）：把修复**改回只给 json reporter**，守卫必须红 —— 否则新判据等于没牙。
  it("变异：只给 json reporter → 报 loud 计数会结构性恒 0", () => {
    const onlyJson = HEALTHY.split("\n")
      .map((line) => line.replace(" --reporter=default", ""))
      .join("\n");
    expect(laneViolations(onlyJson).join(" | ")).toContain("loud skip 行数会结构性恒 0");
  });

  it("删掉 loud 计数行 → 报「缺 loud skip 计数行」", () => {
    const noLoud = HEALTHY.split("\n")
      .filter((line) => !line.includes("!! SKIP (loud)"))
      .join("\n");
    expect(laneViolations(noLoud).join(" | ")).toContain("缺 loud skip 计数行");
  });

  it("删掉逐档归因行 → 报「缺逐档归因行」（只剩总数答不了「哪一档」）", () => {
    const noAttrib = HEALTHY.split("\n")
      .filter((line) => !line.includes("含 loud 的档"))
      .join("\n");
    expect(laneViolations(noAttrib).join(" | ")).toContain("缺逐档归因行");
  });

  it("变异：副本 FAIL 没给 DSH_MSYS_COPY 指认 → 报跨身份误导（批 O 两次假红的第一个坑）", () => {
    const noHint = HEALTHY.split("\n")
      .filter((line) => !line.includes("DSH_MSYS_COPY"))
      .join("\n");
    expect(laneViolations(noHint).join(" | ")).toContain("跨身份时该消息会误导");
  });

  it("删掉 node 版本下限 → 报「缺 node 版本下限判据」（msys v18 溜过 ucrt64 检查的第二个坑）", () => {
    const noFloor = HEALTHY.split("\n")
      .filter((line) => !line.includes("process.versions.node.split"))
      .join("\n");
    expect(laneViolations(noFloor).join(" | ")).toContain("缺 node 版本下限判据");
  });

  // —— #198 三面（契约 6/7/8）的负例 ——
  it("#198 删掉并发检测调用 → 报「负载敏感假红无闸」", () => {
    const noProbe = HEALTHY.split("\n")
      .filter((line) => !line.includes("$(detect_concurrent_tests)"))
      .join("\n");
    expect(laneViolations(noProbe).join(" | ")).toContain("缺同机并发检测调用");
  });

  it("#198 并发检测挪到跑套件之后 → 报位次违规（跑前探才堵得住假红）", () => {
    const lines = HEALTHY.split("\n");
    const probe = lines.filter((line) => line.includes("$(detect_concurrent_tests)"));
    const rest = lines.filter((line) => !line.includes("$(detect_concurrent_tests)"));
    const runAt = rest.findIndex((line) => /vitest\.mjs"? run/u.test(line));
    const moved = [...rest.slice(0, runAt + 1), ...probe, ...rest.slice(runAt + 1)].join("\n");
    expect(laneViolations(moved).join(" | ")).toContain("之后：检测就晚了");
  });

  it("#198 删掉并发命中点名文案 → 报「推送人无从自行判断」", () => {
    const noHit = HEALTHY.split("\n")
      .filter((line) => !line.includes("同机并发检测到"))
      .join("\n");
    expect(laneViolations(noHit).join(" | ")).toContain("缺并发命中点名文案");
  });

  it("#198 删掉探测器缺席分支 → 报「探不了会被当无并发」", () => {
    const noErr = HEALTHY.split("\n")
      .filter((line) => !line.includes("并发检测未能完成"))
      .join("\n");
    expect(laneViolations(noErr).join(" | ")).toContain("缺探测器缺席响亮分支");
  });

  it("#198 并发闸段没有 exit 0 → 报「会阻断 push」（票面边界：只 loud skip 不阻断）", () => {
    const noExit = HEALTHY.split("\n")
      .filter((line) => !line.includes("exit 0"))
      .join("\n");
    expect(laneViolations(noExit).join(" | ")).toContain("并发闸段没有 exit 0");
  });

  it("#198 删掉结构化失败明细段 → 报「仍只靠末 40 行窗口」", () => {
    const noDetail = HEALTHY.split("\n")
      .filter((line) => !line.includes("失败明细（结构化"))
      .join("\n");
    expect(laneViolations(noDetail).join(" | ")).toContain("缺结构化失败明细段");
  });

  it("#198 删掉 failureMessages 提取 → 报「拿不到哪个用例哪条断言」", () => {
    const noMsg = HEALTHY.split("\n")
      .filter((line) => !line.includes("failureMessages"))
      .join("\n");
    expect(laneViolations(noMsg).join(" | ")).toContain("缺失败断言明细提取");
  });

  it("#198 JSON 改回固定名 → 报「重跑互相覆盖」", () => {
    const fixedName = HEALTHY.replace("dsh-lane-results-$TS.json", "dsh-lane-results.json");
    expect(laneViolations(fixedName).join(" | ")).toContain("未带时间戳名");
  });

  it("#198 JSON 挪出 .scratch/ → 报「脏副本，下次 lane 前置检查红」", () => {
    const inWorktree = HEALTHY.replace('JSON_OUT=".scratch/', 'JSON_OUT="');
    expect(laneViolations(inWorktree).join(" | ")).toContain("不在副本 .scratch/");
  });

  it("#198 加回读数 JSON 的删除行 → 报「即写即删回来了」", () => {
    const withRm = `${HEALTHY}\n[ -f "$JSON_OUT_PATH" ] && rm -f "$JSON_OUT_PATH"`;
    expect(laneViolations(withRm).join(" | ")).toContain("即写即删回来了");
  });

  // 契约 4 的判据**不锚行尾**（`includes`），按 `docs/agents/TESTING.md` 的 E11(b)：只需一条
  // LF/CRLF 都命中的 invariance + 一条**锚行尾对照**（展示 A1 的翻车形态），不硬造假报。
  it("E11(b) ①：CRLF 行尾下判据不误报（invariance）", () => {
    expect(laneViolations(HEALTHY.replaceAll("\n", "\r\n"))).toEqual([]);
  });

  it("E11(b) ②：锚行尾的判据在 CRLF 下会假报（对照：本判据为什么不锚 `$`）", () => {
    // A1 的真实形态：按 "\n" 切行，行尾仍带 "\r"。
    const crlfLines = HEALTHY.replaceAll("\n", "\r\n").split("\n");
    const invocation = crlfLines.find((line) => line.includes("--reporter=json")) ?? "";
    expect(/--outputFile="\$JSON_OUT"\)$/u.test(invocation)).toBe(false); // 锚 `$` ⇒ 假报
    expect(/--outputFile="\$JSON_OUT"\)/u.test(invocation)).toBe(true); // 不锚 ⇒ 正确
  });
});

describe("活体仓：scripts/msys-lane.sh", () => {
  it("同步后重建副本构件、构建步在跑套件之前、且 reporter 组合能让 loud 计数取到值", () => {
    const problems = laneViolations(readFileSync(LANE_URL, "utf8"));
    expect(problems, `scripts/msys-lane.sh 与车道契约不符：\n${problems.join("\n")}`).toEqual([]);
  });
});

/**
 * 并发检测的行为级验收（#198 AC1/AC4）：走脚本自检入口 `--check-concurrency` 真跑 `bash`
 * （与钩子调起形态同构：spawn bash + 脚本路径），探测器经 `DSH_LANE_PROC_PROBE` 注入。
 *
 * 「有并发」的触发形态有一个**天然的真实驱动**：本 spec 自己就跑在 vitest 下 —— 系统进程
 * 表里恒有 ≥1 个 vitest 形态的 node 进程（本 spec 的宿主进程），裸跑（不注入）必检出 ≥1。
 * 「无并发 → 照常全量」分支在本环境**不可真实构造**（spec 自身即是 vitest 进程），由注入
 * `echo 0` 用例 + 形状契约（活体断言）覆盖；lane 真跑时该分支的行为以当日 lane 实跑读数为据。
 */
function runCheckConcurrency(probe?: string) {
  const env: Record<string, string | undefined> = { ...process.env };
  delete env.DSH_LANE_PROC_PROBE; // 真探测用例防环境残留污染注入面
  if (probe !== undefined) env.DSH_LANE_PROC_PROBE = probe;
  const r = spawnSync("bash", [LANE_SH, "--check-concurrency"], { cwd: REPO, encoding: "utf8", env });
  if (r.error !== undefined || r.status === null) {
    // 起不了 bash = 自检面根本没验：响亮红，绝不静默当绿（先例：commit-msg-hook.spec.ts）。
    throw new Error(`msys-lane --check-concurrency 起不动（bash 缺席？）：${String(r.error ?? r.status)}`);
  }
  return r;
}

describe("并发检测自检（#198 AC1/AC4，行为级）", () => {
  it("注入假探测器：3 个并发 → 点名文案含 N + exit 0", () => {
    const r = runCheckConcurrency("echo 3");
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("同机并发检测到 3 个测试进程");
  });

  it("注入假探测器：0 个 → 无并发文案 + exit 0", () => {
    const r = runCheckConcurrency("echo 0");
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("同机无测试进程");
  });

  it("注入假探测器：探测失败（exit 7）→「未能完成」响亮文案 + exit 0（不静默当无并发）", () => {
    const r = runCheckConcurrency("exit 7");
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("并发检测未能完成");
  });

  it("真探测（无注入）：spec 自身就是 vitest 进程 → 必检出 ≥1（触发形态真实生效）", () => {
    const r = runCheckConcurrency();
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/同机并发检测到 [1-9][0-9]* 个测试进程/u);
  });
});