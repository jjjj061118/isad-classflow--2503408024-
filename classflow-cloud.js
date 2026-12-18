/* ===========================================================
   ClassFlow Cloud · 师生双向互动数据层（v1.1 迭代）
   依赖：vendor/workbuddy-cloud-sdk.global.js（本地内置，CDN 兜底）
   说明：云端 SDK 不提供实时订阅，采用 2 秒轮询实现秒级同步。
   身份：课堂号 + 昵称；教师凭口令摘要（SHA-256）比对，仅用于 UI
   角色区分，源码不保存明文口令、控制台不输出任何凭据。
   v1.1：A3 摘要校验 / A2 轮询去重降级与可见补拉
   =========================================================== */
(function(){
  "use strict";

  /* publicConfig 来自云服务开通返回值，可直接随静态站点分发 */
  var CFG = {
    endpoint: "https://isad-classflow.app.workbuddy.host",
    oauthRelayBaseUrl: "https://www.workbuddy.cn/v2/as/genie-baas/oauth",
    publishableKey: "wbpk_toVO64kJ8hHUM8rxfKeMGi_DJbJQYTwlr8gceOzDv9EeggtRH553m6N",
    sdkLocal: "../vendor/workbuddy-cloud-sdk.global.js",
    sdkCdn: "https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@dev/lib/index.global.js",
    /* A3：只存教师口令的 SHA-256 摘要，不存明文（摘要不可逆推原文） */
    teacherCodeHash: "ff2cb246c3e0f2b4d25dcf6a6922cc24fdcba0610d278f893ca14d53ddd6c93a",
    defaultRoom: "ISAD",
    pollMs: 2000,
    degradeFails: 5,      /* 连续失败 N 次触发降级 */
    degradeRetryMs: 15000 /* 降级后的重试间隔 */
  };

  var ID_KEY = "isad_classflow_live_identity_v1";
  var state = {
    client: null,
    readyPromise: null,
    identity: null
  };

  function loadScript(src){
    return new Promise(function(resolve, reject){
      var s = document.createElement("script");
      s.src = src;
      s.onload = function(){ resolve(true); };
      s.onerror = function(){ reject(new Error("加载失败：" + src)); };
      document.head.appendChild(s);
    });
  }
  function ensureClient(){
    if(state.client) return Promise.resolve(state.client);
    if(state.readyPromise) return state.readyPromise;
    state.readyPromise = (window.WorkBuddyCloud
        ? Promise.resolve(true)
        : loadScript(CFG.sdkLocal).catch(function(){ return loadScript(CFG.sdkCdn); })
      ).then(function(){
        if(!window.WorkBuddyCloud || typeof window.WorkBuddyCloud.createWorkBuddyCloud !== "function"){
          throw new Error("云端 SDK 未就绪");
        }
        state.client = window.WorkBuddyCloud.createWorkBuddyCloud({
          endpoint: CFG.endpoint,
          oauthRelayBaseUrl: CFG.oauthRelayBaseUrl,
          publishableKey: CFG.publishableKey
        });
        return state.client;
      }).catch(function(e){
        state.readyPromise = null;
        throw e;
      });
    return state.readyPromise;
  }

  function unwrap(res){
    if(res && res.error) throw new Error(res.error.message || "云端请求失败");
    return (res && res.data) || [];
  }
  function trim(v){ return String(v == null ? "" : v).trim(); }
  function roomOf(){ return (state.identity && state.identity.room) || CFG.defaultRoom; }

  function loadIdentity(){
    try {
      var raw = localStorage.getItem(ID_KEY);
      var obj = raw ? JSON.parse(raw) : null;
      return obj && obj.role && obj.nickname ? obj : null;
    } catch(e){ return null; }
  }
  function setIdentity(role, room, nickname){
    state.identity = {role: role, room: trim(room) || CFG.defaultRoom, nickname: trim(nickname) || "同学"};
    try { localStorage.setItem(ID_KEY, JSON.stringify(state.identity)); } catch(e){}
    return state.identity;
  }
  function clearIdentity(){
    state.identity = null;
    try { localStorage.removeItem(ID_KEY); } catch(e){}
  }
  /* ---- A3：纯 JS SHA-256（同步实现，file:// 无 crypto.subtle 时兜底） ---- */
  function sha256Hex(str){
    return sha256Pure(str);
  }
  var K256 = [
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ];
  function sha256Pure(str){
    var bytes = (typeof TextEncoder !== "undefined") ? new TextEncoder().encode(str) : utf8Bytes(str);
    var h = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    var len = bytes.length;
    var bitLen = len * 8;
    var padded = Array.prototype.slice.call(bytes);
    padded.push(0x80);
    while(padded.length % 64 !== 56) padded.push(0);
    for(var i = 7; i >= 0; i--) padded.push((bitLen / Math.pow(2, i * 8)) & 0xff);
    function rotr(x, n){ return (x >>> n) | (x << (32 - n)); }
    for(var b = 0; b < padded.length; b += 64){
      var w = new Array(64);
      for(var t = 0; t < 16; t++){
        w[t] = (padded[b + t*4] << 24) | (padded[b + t*4 + 1] << 16) | (padded[b + t*4 + 2] << 8) | padded[b + t*4 + 3];
      }
      for(t = 16; t < 64; t++){
        var s0 = rotr(w[t-15],7) ^ rotr(w[t-15],18) ^ (w[t-15] >>> 3);
        var s1 = rotr(w[t-2],17) ^ rotr(w[t-2],19) ^ (w[t-2] >>> 10);
        w[t] = (w[t-16] + s0 + w[t-7] + s1) | 0;
      }
      /* 标准工作变量 a,b,c,d,e,f,g,h（命名为 v0..v7 防止与外层冲突） */
      var v0=h[0],v1=h[1],v2=h[2],v3=h[3],v4=h[4],v5=h[5],v6=h[6],v7=h[7];
      for(t = 0; t < 64; t++){
        var S1 = rotr(v4,6) ^ rotr(v4,11) ^ rotr(v4,25);
        var ch = (v4 & v5) ^ (~v4 & v6);
        var t1 = (v7 + S1 + ch + K256[t] + w[t]) | 0;
        var S0 = rotr(v0,2) ^ rotr(v0,13) ^ rotr(v0,22);
        var mj = (v0 & v1) ^ (v0 & v2) ^ (v1 & v2);
        var t2 = (S0 + mj) | 0;
        v7=v6; v6=v5; v5=v4; v4=(v3 + t1)|0; v3=v2; v2=v1; v1=v0; v0=(t1 + t2)|0;
      }
      h[0]=(h[0]+v0)|0; h[1]=(h[1]+v1)|0; h[2]=(h[2]+v2)|0; h[3]=(h[3]+v3)|0;
      h[4]=(h[4]+v4)|0; h[5]=(h[5]+v5)|0; h[6]=(h[6]+v6)|0; h[7]=(h[7]+v7)|0;
    }
    return h.map(function(x){
      return ("00000000" + (x >>> 0).toString(16)).slice(-8);
    }).join("");
  }
  function utf8Bytes(str){
    var out = [];
    for(var i = 0; i < str.length; i++){
      var cp = str.codePointAt(i);
      if(cp > 0xffff) i++;
      if(cp < 0x80) out.push(cp);
      else if(cp < 0x800){ out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63)); }
      else if(cp < 0x10000){ out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63)); }
      else { out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63)); }
    }
    return out;
  }
  /* A3：口令摘要比对——源码不含明文，任何输入都只与摘要常量比较 */
  function checkTeacherCode(code){
    var input = trim(code);
    if(!input) return false;
    try { return sha256Hex(input) === CFG.teacherCodeHash; }
    catch(e){ return false; }
  }

  /* ---------------- 弹幕 ---------------- */
  function sendDanmaku(text){
    var id = state.identity;
    if(!id) return Promise.reject(new Error("请先进入课堂"));
    var content = trim(text).slice(0, 200);
    if(!content) return Promise.reject(new Error("弹幕内容不能为空"));
    return ensureClient().then(function(c){
      return c.database.from("cf_danmaku").insert({
        room: id.room, content: content, nickname: id.nickname, visible: true
      }).select("id, content, nickname, created_at");
    }).then(unwrap);
  }
  function fetchDanmaku(sinceId, limit){
    var n = parseInt(sinceId, 10) || 0;
    return ensureClient().then(function(c){
      var q = c.database.from("cf_danmaku")
        .select("id, room, content, nickname, visible, created_at")
        .eq("room", roomOf())
        .gt("id", n)
        .order("id", {ascending:true})
        .limit(Math.min(parseInt(limit, 10) || 50, 100));
      return q;
    }).then(unwrap);
  }
  function hideDanmaku(id){
    if(!state.identity || state.identity.role !== "teacher") return Promise.reject(new Error("仅教师可隐藏弹幕"));
    return ensureClient().then(function(c){
      return c.database.from("cf_danmaku").update({visible:false}).eq("id", id).select("id, visible");
    }).then(unwrap);
  }

  /* ---------------- 题目 ---------------- */
  function publishQuestion(q){
    if(!state.identity || state.identity.role !== "teacher") return Promise.reject(new Error("仅教师可发布题目"));
    var stem = trim(q.stem).slice(0, 500);
    if(!stem) return Promise.reject(new Error("题干不能为空"));
    var payload = {
      room: roomOf(),
      stem: stem,
      options: JSON.stringify((q.options || []).map(function(o){ return trim(o).slice(0, 120); }).filter(Boolean)),
      answer_index: parseInt(q.answer_index, 10) >= 0 ? parseInt(q.answer_index, 10) : 0,
      explanation: trim(q.explanation || "").slice(0, 500),
      published: true,
      updated_at: new Date().toISOString()
    };
    return ensureClient().then(function(c){
      return c.database.from("cf_questions").insert(payload).select("id, stem, options, published, created_at");
    }).then(unwrap);
  }
  function fetchQuestions(sinceId){
    var n = parseInt(sinceId, 10) || 0;
    return ensureClient().then(function(c){
      return c.database.from("cf_questions")
        .select("id, room, stem, options, published, created_at")
        .eq("room", roomOf())
        .eq("published", true)
        .gt("id", n)
        .order("id", {ascending:true})
        .limit(100);
    }).then(unwrap);
  }
  function withdrawQuestion(id){
    if(!state.identity || state.identity.role !== "teacher") return Promise.reject(new Error("仅教师可撤回题目"));
    return ensureClient().then(function(c){
      return c.database.from("cf_questions").update({published:false, updated_at:new Date().toISOString()}).eq("id", id).select("id, published");
    }).then(unwrap);
  }

  /* ---------------- 答卷 ---------------- */
  function submitAnswer(questionId, choice){
    if(!state.identity) return Promise.reject(new Error("请先进入课堂"));
    var qid = parseInt(questionId, 10);
    var idx = parseInt(choice, 10);
    if(!qid || idx < 0) return Promise.reject(new Error("作答无效"));
    return ensureClient().then(function(c){
      return c.database.from("cf_answers").insert({
        question_id: qid, room: roomOf(), display_name: state.identity.nickname, choice: idx
      }).select("id, question_id, choice, created_at");
    }).then(unwrap);
  }
  function fetchAnswers(questionId){
    return ensureClient().then(function(c){
      return c.database.from("cf_answers")
        .select("id, question_id, display_name, choice, created_at")
        .eq("room", roomOf())
        .eq("question_id", parseInt(questionId, 10))
        .order("id", {ascending:true})
        .limit(500);
    }).then(unwrap);
  }

  /* ---------------- 轮询调度（A2：去重由调用方配合 id 游标完成） ----------------
     poll(task, ms, opts)：
     - 连续失败 opts.degradeFails（默认 5）次 → 调用 opts.onDegrade 提示并停止空转，
       退避到 degradeRetryMs（默认 15s）低频试探，成功后自动恢复原频率；
     - 窗口重新可见时立即补拉一次（visibilitychange，stop 时自动移除监听）；
     - stop() 清理 interval 与监听器，避免定时器叠加。 */
  function poll(task, ms, opts){
    opts = opts || {};
    var timer = null, retryTimer = null, stopped = false, fails = 0, degraded = false;
    var degradeFails = parseInt(opts.degradeFails, 10) || CFG.degradeFails;
    var normalMs = ms || CFG.pollMs;
    var retryMs = parseInt(opts.degradeRetryMs, 10) || CFG.degradeRetryMs;
    function clearTimers(){
      if(timer){ clearInterval(timer); timer = null; }
      if(retryTimer){ clearInterval(retryTimer); retryTimer = null; }
    }
    function run(){
      if(stopped) return;
      return Promise.resolve().then(task).then(function(){
        fails = 0;
        if(degraded){ /* 低频试探成功，恢复正常轮询 */
          degraded = false;
          clearTimers();
          timer = setInterval(run, normalMs);
          if(opts.onRecover) opts.onRecover();
        }
      }).catch(function(){
        if(stopped) return;
        fails++;
        if(!degraded && fails >= degradeFails){ /* A2：连续失败降级，停止 2s 空转 */
          degraded = true;
          clearTimers();
          if(opts.onDegrade) opts.onDegrade(fails);
          retryTimer = setInterval(run, retryMs);
        }
      });
    }
    run();
    timer = setInterval(run, normalMs);
    function onVisible(){
      if(stopped || document.hidden) return;
      if(!degraded) run(); /* A2：窗口重新可见时补拉一次 */
    }
    document.addEventListener("visibilitychange", onVisible);
    return function stop(){
      stopped = true;
      clearTimers();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }

  state.identity = loadIdentity();

  window.ClassFlowCloud = {
    config: CFG,
    ready: ensureClient,
    getIdentity: function(){ return state.identity; },
    setIdentity: setIdentity,
    clearIdentity: clearIdentity,
    checkTeacherCode: checkTeacherCode,
    sendDanmaku: sendDanmaku,
    fetchDanmaku: fetchDanmaku,
    hideDanmaku: hideDanmaku,
    publishQuestion: publishQuestion,
    fetchQuestions: fetchQuestions,
    withdrawQuestion: withdrawQuestion,
    submitAnswer: submitAnswer,
    fetchAnswers: fetchAnswers,
    poll: poll,
    _sha256Hex: sha256Hex /* 供自动化测试核对摘要实现，不含任何凭据明文 */
  };
})();
