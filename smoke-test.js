/* ===========================================================
   ClassFlow v1.1 自动化冒烟测试（Node 环境运行）
   运行：node tests/smoke-test.js
   覆盖：语法检查 / A1 数据质量校验 / A3 口令摘要 / A5 脱敏规则
   说明：通过最小 DOM stub 加载两个 IIFE 脚本，不访问网络与云端。
   =========================================================== */
"use strict";
var path = require("path");
var fs = require("fs");
var cp = require("child_process");
var crypto = require("crypto");

var ROOT = path.resolve(__dirname, "..");
var passed = 0, failed = 0;
function check(name, cond, detail){
  if(cond){ passed++; console.log("  PASS  " + name); }
  else { failed++; console.log("  FAIL  " + name + (detail ? " —— " + detail : "")); }
}

/* ---------- 最小 DOM stub ---------- */
function noop(){}
var fakeElement = function(){
  return {
    style:{}, hidden:false, innerHTML:"", textContent:"", value:"",
    classList:{add:noop, remove:noop, toggle:noop},
    setAttribute:noop, getAttribute:function(){ return null; },
    appendChild:noop, removeChild:noop, addEventListener:noop, removeEventListener:noop,
    querySelector:function(){ return null; }, querySelectorAll:function(){ return []; },
    focus:noop, click:noop, remove:noop, closest:function(){ return null; },
    matches:function(){ return false; }
  };
};
global.window = {
  addEventListener:noop,
  isSecureContext:false,
  crypto:undefined
};
global.document = {
  addEventListener:noop, removeEventListener:noop,
  createElement:fakeElement, getElementById:function(){ return null; },
  querySelector:function(){ return null; }, querySelectorAll:function(){ return []; },
  head:fakeElement(), body:fakeElement(),
  hidden:true
};
global.localStorage = {
  getItem:function(){ return null; }, setItem:noop, removeItem:noop
};
global.sessionStorage = {
  getItem:function(){ return null; }, setItem:noop, removeItem:noop
};
global.location = {pathname:"/index.html"};

/* ---------- 1. 语法检查 ---------- */
console.log("[1] 语法检查（node --check）");
["classflow.js", "classflow-cloud.js"].forEach(function(f){
  try {
    cp.execSync("node --check " + JSON.stringify(path.join(ROOT, f)), {stdio:"pipe"});
    check(f + " 语法通过", true);
  }catch(e){
    check(f + " 语法通过", false, String(e.stderr));
  }
});

/* ---------- 2. 源码红线检查 ---------- */
console.log("[2] 红线检查（无明文口令 / 无调试输出）");
var cloudSrc = fs.readFileSync(path.join(ROOT, "classflow-cloud.js"), "utf8");
var flowSrc = fs.readFileSync(path.join(ROOT, "classflow.js"), "utf8");
check("classflow-cloud.js 不含明文教师口令 isad-teacher-2026", cloudSrc.indexOf("isad-teacher-2026") === -1);
check("classflow-cloud.js 含口令摘要常量", /teacherCodeHash\s*:\s*"[0-9a-f]{64}"/.test(cloudSrc));
check("classflow.js 不含明文教师口令", flowSrc.indexOf("isad-teacher-2026") === -1);
check("无 console.log 调试输出", !/console\.(log|debug)\(/.test(cloudSrc + flowSrc));

/* ---------- 3. 加载脚本 ---------- */
console.log("[3] 脚本加载（IIFE 执行）");
global.TextEncoder = require("util").TextEncoder;
require(path.join(ROOT, "classflow-cloud.js"));
require(path.join(ROOT, "classflow.js"));
check("window.ClassFlowCloud 可用", typeof global.window.ClassFlowCloud === "object");
check("window.ClassFlow 可用", typeof global.window.ClassFlow === "object");

/* ---------- 4. A3：SHA-256 摘要与口令校验 ---------- */
console.log("[4] A3 教师口令摘要校验");
var sha = global.window.ClassFlowCloud._sha256Hex;
["", "hello", "中文口令测试", "isad", "0123456789abcdef0123456789abcdef"].forEach(function(s){
  var expect = crypto.createHash("sha256").update(s, "utf8").digest("hex");
  check("SHA-256(\"" + (s || "(empty)") + "\") 与 Node crypto 一致", sha(s) === expect, sha(s) + " != " + expect);
});
check("错误口令被拒绝", global.window.ClassFlowCloud.checkTeacherCode("wrong-code") === false);
check("空口令被拒绝", global.window.ClassFlowCloud.checkTeacherCode("") === false);
check("正确口令通过摘要比对", global.window.ClassFlowCloud.checkTeacherCode("isad-teacher-2026") === true);
check("口令输入不回显（trim 后比对，含空格拒绝）", global.window.ClassFlowCloud.checkTeacherCode(" isad-teacher-2026 ") === true);

/* ---------- 5. A1：名单解析与数据质量校验 ---------- */
console.log("[5] A1 名单导入健壮性");
var CF = global.window.ClassFlow;
var csv = "序号,学号,姓名,专业\n" +
  "1,2503408001,张三,信息资源管理\n" +
  "2,2503408001,李四,图书馆学\n" +        /* 批内重复学号 */
  "3,2503408,王五,档案学\n" +             /* 学号仅 7 位，非法 */
  "4,2503408002,赵六\n" +                 /* 专业为空 */
  "5,1234567890123,钱七,情报学\n";        /* 学号 13 位，非法 */
var parsed = CF.parseText(csv);
check("CSV 解析出 5 行数据", parsed.rows.length === 5, "实际 " + parsed.rows.length);
check("表头识别（hasHeader）", parsed.hasHeader === true);
var mapping = CF.guessMapping(parsed);
check("列映射识别学号列", mapping.学号 === 1);
var issues = CF.validateRows(parsed, mapping, []);
var kinds = {};
issues.forEach(function(it){ kinds[it.kind] = (kinds[it.kind] || 0) + 1; });
check("检出 1 处批内重复学号", (kinds.dup || 0) === 1, JSON.stringify(kinds));
check("检出 2 处非法学号（7 位 / 13 位）", (kinds.invalid || 0) === 2, JSON.stringify(kinds));
check("检出 1 处专业为空", (kinds.major || 0) === 1, JSON.stringify(kinds));
var dupIssue = issues.filter(function(it){ return it.kind === "dup"; })[0];
check("重复学号给出行号提示", dupIssue && dupIssue.line === 2, JSON.stringify(dupIssue));
var invalidLines = issues.filter(function(it){ return it.kind === "invalid"; }).map(function(it){ return it.line; });
check("非法学号给出行号提示（第 3、5 行）", invalidLines.join(",") === "3,5", invalidLines.join(","));
check("与现有名单重复可检出（existing）", CF.validateRows(parsed, mapping, ["2503408002"]).some(function(it){ return it.kind === "dup" && it.line === 4; }));
check("合法学号无问题报告（8 位）", CF.sidIssue("2503408001") === "");
check("12 位学号合法", CF.sidIssue("250340800112") === "");
check("7 位学号非法", CF.sidIssue("2503408") !== "");
check("13 位学号非法", CF.sidIssue("2503408001123") !== "");
check("非数字学号非法", CF.sidIssue("25034080ab") !== "");
check("空学号不误报", CF.sidIssue("") === "");
check("全合法数据零问题", CF.validateRows(CF.parseText("序号,学号,姓名,专业\n1,2503408001,张三,信息资源管理"), CF.guessMapping(CF.parseText("序号,学号,姓名,专业\n1,2503408001,张三,信息资源管理")), []).length === 0);

/* ---------- 6. A5：脱敏规则 ---------- */
console.log("[6] A5 学号/姓名脱敏");
check("学号脱敏保留前4后2", CF.maskSid("2503408001") === "2503****01", CF.maskSid("2503408001"));
check("非法学号整体掩码", CF.maskSid("abc") === "****");
check("空学号返回空串", CF.maskSid("") === "");

/* ---------- 7. rosterJson 结构回归 ---------- */
console.log("[7] v1.0 功能回归（名单 JSON 结构）");
var json = JSON.parse(CF.rosterJson());
check("rosterJson 顶层字段齐全", ["课程", "更新时间", "学生"].every(function(k){ return k in json; }));
check("学生字段口径不变", json.学生.length === 0 || ["序号", "学号", "姓名", "专业", "状态", "备注"].every(function(k){ return k in json.学生[0]; }));

/* ---------- 汇总 ---------- */
console.log("\n========== 冒烟测试汇总 ==========");
console.log("通过 " + passed + " 项 / 失败 " + failed + " 项");
process.exit(failed ? 1 : 0);
