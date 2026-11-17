# Vendored / 借用面登记册（dsh-shell-host）

> 目的：lic 归属管理与上游同步的单一登记面。每条记录：载体 / 来源（repo+path+锚）/
> license / 修改形态 / 同步决策。**登记 ≠ 授权复制**——新增借用面先走确认通道再入册。
> 姊妹册：`dsh-matt-preset/docs/vendored-registry.md`（互指）。
> 依据票：#194（vendored 八文件 vs 上游 0.2.2-rc.1 逐一 diff 盘点，三栏结论 + S1–S6
> 决策项在案；报告原件 host `.scratch/verify194/report.md`——gitignored，结论已收编本册）。

## 分类口径（#194 报告 §1 实测澄清）

票面原「8 个文件带 vendored/borrowed 标记」实测为**性质混合清单**：grep "vendored" 全 src
仅 1 文件命中——真 vendored（类 A）1 + 契约/谓词级转录（类 B）3 + 非上游借用件/误含（类 C）4。
清单口径修正建议 = S4（已收编本册分类表）。

## 1. 类 A：真·逐字 vendored（MIT，DeepSeek——deepseek-harness）

| 项 | 内容 |
| --- | --- |
| 载体 | `src/pty/terminal-sanitizer.ts` |
| 来源 | deepseek-harness `packages/terminal/terminal-bash/src/sanitize.ts` @ **dsh-v0.2.1-rc.2（687f282e）** |
| license | MIT，DeepSeek（上游 LICENSE） |
| 修改形态 | 正文 byte-identical（去 27 行头注后与上游零差异）；仅头注差异（VERBATIM VENDORED COPY 标注 + file sha256 溯源——#180 引入，#183 头注全哈希引用过检适配） |
| 上游漂移 | rc.2 → rc.1 **零改动**（两 tag blob sha256 相同实测）；哈希溯源核验 PASS |
| 同步决策 | **S3：不需要跟**（上游零漂移）；同步机制 = 头注哈希溯源（上游改判据面时哈希失配即察觉） |

## 2. 类 B：契约/谓词级转录（声明上游源，非全文拷贝）

### 2.1 `src/remote-fs/contract.ts`（+ `src/remote-fs/index.ts` 的 remote 实现落点）

- 来源：deepseek-harness `packages/fs/fs/src/types.ts` + `packages/fs/fs/src/index.ts`（`FileSystem` abstract class）@ rc.1
- license：MIT，DeepSeek
- 修改形态：name-for-name / shape-for-shape 转录（#137/138/139）；`Branded` 以 `MessageId` brand 复刻上游 dsh-brand（语义等价）；诚实 provenance 注记（`FsErrorCode` 为行为观测集、非 union 逐字转录——13 码 vs 上游 15 码）
- 上游漂移（rc.1 实测）：**新增 `patchText` / `deleteFile` / `moveFile` 三 abstract 方法 + `fs/delete-intent` hook + `FsDeleteOutcome`/`FsMoveSourceFailure`/`FsMoveOutcome` 三类型 + `FS_PATCH_MISMATCH`/`FS_SAME_TARGET` 两错误码**；`get sandboxMode()` getter（rc.2 起上游已存在）本仓缺席——**ADR-0016 decision 10 isomorphism 硬约束实质漂移**
- 同步决策：**S1（高，评估票候选）**——扩面实现 remote patch/delete/move（含 sandboxMode 能力事实声明），或显式申报 out-of-scope 缺席理由；**S2（低，可搭 S1 车）**——`FsError` 补 `override readonly code: FsErrorCode` 类型收窄（运行时等价，纯类型面）

### 2.2 `src/permission-gate.ts`

- 来源：deepseek-harness `packages/sandbox/sandbox/src/escalation.ts`（npm 包 @deepseek-ai/dsh-sandbox，本仓已装 0.2.1-rc.2）@ rc.2
- license：MIT，DeepSeek
- 修改形态：choreography 借用（approveEscalation 有序 fail-closed、`sandbox_permissions`+`justification` 词汇、`[sandbox: …]` marker）；`displayReason` 本仓为开放索引签名（上游 rc.1 八语言 Record 兼容）
- 上游漂移：rc.2 → rc.1 唯一变化 = `displayReason` 文案提取进 locales.ts（en/zh 逐字不变，+6 语言）；choreography/词汇/marker **零漂移**
- 同步决策：**S3：不需要跟**

### 2.3 `src/detect.ts`

- 来源 1：microsoft/vscode `getGitBashPaths()` / Cygwin detectedProfiles / POSIX fact chain（#25）——**MIT，Microsoft**（借源仓不在本机检出，逐一 diff 不可达——loud 申报）
- 来源 2：deepseek-harness `packages/shell/pwsh-local/src/resolve.ts` @ **dsh-v0.2.0-rc.2**（spawnableExists 谓词逐字一致；pwsh 候选表同源）——MIT，DeepSeek
- 修改形态：#164 pwsh 表加 `%LOCALAPPDATA%\Microsoft\WindowsApps` per-user 段（**有意超集**，头注自声明）；#26 POSIX 面；#67 resolveExecutable
- 上游漂移：pwsh-local rc.2 → rc.1 **零改动**（两版互 diff exit 0）；VS Code 侧不可核（loud）
- 同步决策：**S3：不需要跟**（上游锚零漂移）；VS Code 侧闭环 = **S5（低）**——须先摆出 microsoft/vscode 检出（外部动作）

## 3. 类 C：非上游借用件（#194 清单误含澄清——本仓自源）

| 载体 | 实际来源 | 同步决策 |
| --- | --- | --- |
| `src/remote-fs/index.ts` | 本仓 additive 后端（ADR-0016）——无上游同名源 | 不需要（其 fs 契约镜像的漂移已记 §2.1） |
| `src/wsl-plugin/index.ts` | absorbed 自**独立仓** dsh-wsl-bridge（ADR-0007:107——非 harness 上游，借源不可达） | **S5（低）**：闭环逐一 diff 须先摆出 dsh-wsl-bridge 检出（外部动作） |
| `src/tool-support.ts` | 本仓 pre-#136 ssh family（verbatim 对象为本仓自有史） | 不需要 |
| `src/pty/marker-wrapper.ts` | 本仓原创（ADR-0020，#186）——全文件无 vendored/borrowed 字样（清单 grep 口径误含） | 不需要 |

## 4. License 归属汇总

- deepseek-harness（terminal/fs/sandbox/pwsh-local 借用面）：**MIT，Copyright 2026 DeepSeek**。
- microsoft/vscode（detect.ts 借源 1）：**MIT，Microsoft**（借源检出不在机，S5 申报）。
- dsh-wsl-bridge（wsl-plugin absorbed 源）：独立仓，license 随其检出核（S5）。
- 本仓原创面（remote-fs/index、tool-support、marker-wrapper、其余 src/）：本仓 LICENSE。

## 5. 同步决策项汇总（#194 §4 收编，逐项走确认通道）

| # | 对象 | 决策 | 状态 |
| --- | --- | --- | --- |
| S1 | remote-fs/contract.ts (+index.ts) | 上游 fs 契约新增面（三方法+hook+2 错误码+3 类型+sandboxMode getter）——扩面实现或显式申报缺席（评估票候选） | **待拍板/建票** |
| S2 | remote-fs/contract.ts | FsError 类型收窄（可搭 S1 车） | 待 S1 |
| S3 | sanitizer/detect/permission-gate/tool-support/marker-wrapper/remote-fs-index | 零漂移不需跟（detect VS Code 侧 loud 申报） | 已闭环 |
| S4 | 票面清单口径 | 分类清单口径收编本册（1 A + 3 B + 4 C） | **本册即落地** |
| S5 | detect/wsl-bridge 不可达借源 | 闭环须摆出两个检出（外部动作） | 待 human 准备 |

## 6. 维护纪律

- 新增借用面：确认通道（D21）→ 本册入册（来源/锚/license/修改形态/同步决策五栏）→ 头注溯源标注（哈希或锚点名，terminal-sanitizer 先例）。
- 上游同步：锚前移时按本册逐条重跑三栏 diff（#194 方法论：树读不吃工作树 dirt + blob sha256 对照 + 三栏结论）。
- 派生规则类借用（如 fs 契约镜像）：isomorphism 硬约束受上游漂移实质影响——上游新增面即 S 决策项（本册 §5 形态）。
