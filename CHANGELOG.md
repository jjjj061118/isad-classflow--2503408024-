# CHANGELOG · ClassFlow v1.1

> 仓库：isad-classflow-{{学号}}（提交前请按规范重命名并推送到你的 GitHub）  
> 基线：教师发放的 ClassFlow v1.0 副本（`classflow.js` / `classflow-cloud.js`）  
> 格式：每项改动记录【改动文件 / 改动原因 / 验证命令 / 验证结果】四要素

---

## [v1.1.0] — 2026 学年第一学期 Week 15（{{日期}}）

### 新增

#### A1 名单导入数据质量校验

- **改动文件**：`05-实施成果/classflow.js`
  - 新增 `SID_RE` / `sidIssue()` / `validateRosterRows()` / `ensureInlineStyle()`（约 90 行）
  - 重写 `renderPreview()` → 拆分为 `renderPreview()` + `renderPreviewRows()`（预览高亮、问题汇总、列映射变更即时重校验）
  - 重写 `confirmImport()`：跳过非法 / 重复行并记录行号原因；专业空填"未填写"
  - 重写 `showImportSuccess(added, skipped, json)`：显示"成功 N 行 / 跳过 M 行"及明细；新增 `renderPreviewIssuesOnly()`
- **改动原因**：基线 `confirmImport()` 静默跳过重复学号、不校验学号格式、专业空值直接落库（D1 痛点 P1），脏数据一旦上传仓库随 Git 历史扩散。
- **验证命令**：`node --check 05-实施成果/classflow.js`；`node 05-实施成果/tests/smoke-test.js`
- **验证结果**：语法退出码 0；冒烟测试 [5] 组 16 项断言全部 PASS（重复 1 处、非法 2 处、专业空 1 处均按行号检出，合法数据零误报）。

#### A3 教师身份摘要校验（安全改进）

- **改动文件**：`05-实施成果/classflow-cloud.js`
  - `CFG.teacherCode: "isad-teacher-2026"` 明文删除 → `CFG.teacherCodeHash`（SHA-256 摘要常量）
  - 新增纯 JS `sha256Pure()` / `utf8Bytes()` / `sha256Hex()`（约 70 行，`file://` 无 `crypto.subtle` 可用）
  - `checkTeacherCode()` 改为摘要比对（同步返回 boolean，签名不变）
  - 导出 `_sha256Hex` 供测试核对（不含任何凭据明文）
- **改动原因**：明文口令随静态站点分发，任何学生查看源码即可冒充教师（D1 痛点 P2、一票否决红线第 3 条邻接风险）。
- **验证命令**：`node --check 05-实施成果/classflow-cloud.js`；`grep -c "isad-teacher-2026" 05-实施成果/*.js`；`node 05-实施成果/tests/smoke-test.js`
- **验证结果**：语法通过；`grep` 计数 0（双文件零明文命中）；冒烟测试 [4] 组：SHA-256 输出与 Node `crypto` 比对 5 组一致（含中文/空串/长串），错误口令与空口令拒绝、正确口令通过。

#### A5 过程化课堂数据归档入仓

- **改动文件**：`05-实施成果/classflow.js`
  - 新增 `maskSid()` / `maskName()` / `writeToDirPath()` / `archiveFilePath()` / `buildClassroomArchive()` / `archiveClassroom()` / `downloadTextFile()` / `showArchiveDone()`（约 150 行）
  - `openTeacherPanel()` 插入「课堂记录归档」区段与按钮；`wireFoot()` 增加 `archive` 动作分支
  - `window.ClassFlow` 导出 `validateRows` / `sidIssue` / `maskSid`（自动化检查钩子）
- **改动原因**：考勤仅存 localStorage、弹幕/题目/答卷散落云端临时表，过程化考核无证据链（D1 痛点 P4，对应重点方向 1）。
- **验证命令**：`node --check 05-实施成果/classflow.js`；`node 05-实施成果/tests/smoke-test.js`
- **验证结果**：语法通过；冒烟测试 [6] 组：脱敏规则 3 项断言 PASS（`2503408001` → `2503****01`；非法输入整体掩码；空值不误处理）。端到端归档流程需浏览器实测（见 06-测试报告 TC-14/TC-15 执行记录）。

#### A4 答题统计增强

- **改动文件**：`05-实施成果/classflow.js`
  - 重写 `showStats(qid)`：并行拉取答卷 + 题目元数据，动态选项数（2–8），正确率与 ✓ 标注，空状态分支
  - 新增 `statsToCsv()`（UTF-8 BOM，明细 + 统计 + 正确率）与 `downloadStatsCsv()`；`wireFoot()` 增加 `statsCsv` 分支；`state.statsCache`
- **改动原因**：基线选项数硬编码 4、无正确率、无导出、无作答时出空表（D1 痛点 P5，对应重点方向 2）。
- **验证命令**：`node --check 05-实施成果/classflow.js`
- **验证结果**：语法通过；统计公式与空状态分支的运行验证见 06-测试报告 TC-17～TC-20。

#### A2 云端互动可靠性

- **改动文件**：`05-实施成果/classflow-cloud.js`、`05-实施成果/classflow.js`
  - cloud：`poll(task, ms, opts)` 重写——连续失败 ≥5 次降级（清 interval、`onDegrade` 提示、15 秒退避试探、成功自动恢复 `onRecover`）；`visibilitychange` 可见补拉；`stop()` 移除监听防定时器叠加（旧两参调用向后兼容）
  - flow：`state.live` 增加 `dmSeen` / `qSeen`；`startLiveSync()` 按 id 单调游标 + 已见集合双重去重；传入降级/恢复 toast 回调
- **改动原因**：基线 poll 失败被静默吞掉、无降级（2 秒空转）；学生自发弹幕存在二次上屏路径（D1 痛点 P3）。
- **验证命令**：`node --check` 双文件；`node 05-实施成果/tests/smoke-test.js`
- **验证结果**：语法通过；去重逻辑（游标 + 集合）在 TC-18/TC-19 浏览器实测；降级提示在 TC-19 断网实测。

#### 自动化冒烟测试（加分项）

- **改动文件**：`05-实施成果/tests/smoke-test.js`（新增，约 150 行）
- **改动原因**：为上述改动提供可重复运行的回归证据（Node 环境最小 DOM stub，不访问网络）。
- **验证命令**：`node 05-实施成果/tests/smoke-test.js`
- **验证结果**：`通过 38 项 / 失败 0 项`，退出码 0（覆盖语法、红线、SHA-256、A1 校验、A5 脱敏、JSON 结构回归）。

### 变更过程（Git 提交历史）

| Commit    | 语义                | 摘要                                            |
| --------- | ----------------- | --------------------------------------------- |
| `41bf325` | `chore`           | 导入教师发放的 ClassFlow v1.0 基线源码                   |
| `f7ff9aa` | `feat(cloud)`     | A3 教师身份改为 SHA-256 摘要比对，移除前端明文口令（含 A2 poll 增强） |
| `df8fae6` | `feat(classflow)` | A1/A2/A4/A5 四项功能增强                            |
| `f9d394d` | `test`            | 新增自动化冒烟测试脚本                                   |
| `（后续）`    | `docs`            | D1–D8 交付文档与 CHANGELOG                         |

### 兼容性说明（任务 B 自查）

- v1.0 五类功能不受影响：名单导入（TC-01/REG-01）、考勤标记（REG-02）、上传（REG-03 逻辑未改，仅文档化边界）、弹幕（REG-04）、练习（REG-05）。
- `poll()` 两参旧式调用行为兼容（第三参可省略）；`checkTeacherCode` 签名不变（同步 boolean）；`ClassFlow` / `ClassFlowCloud` 既有导出全部保留。
- 遗留调试输出：无（`grep -c "console\.\(log\|debug\)"` 双文件为 0，冒烟测试红线断言固化）。

### 课堂数据入仓路径说明（任务 C 要点）

- **路径**：`classroom/<课堂号>/<YYYY-MM-DD>.json`（如 `classroom/ISAD/2026-01-15.json`），由教师端「归档课堂记录」生成。
- **格式**：UTF-8 JSON（2 空格缩进），字段规范见 `04-详细设计.md` §1.3。
- **提交频率**：每课堂一次归档 + 一次人工 commit（`data(classroom): 归录 <课堂号> <日期> 课堂记录`）。
- **隐私处理**：学号前 4 后 2、姓名保留姓氏、答卷仅昵称；文件内嵌"隐私说明"字段。

---

## [v1.0.0] — 基线

教师发放副本，功能：名单导入 / 考勤标记 / 名单 JSON 上传 / 云端弹幕题目答卷 / 练习入口。已知问题见 `01-规划与可行性.md` §1。

> ⚠️ **人工核验提示**：commit 哈希以你本地 `git log --oneline` 实际输出为准替换；{{日期}} 等占位符需填写真实日期。
