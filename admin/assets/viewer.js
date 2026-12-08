/* ===== 优安纳伞业 H5 电子画册 · 分享端（横屏优先 / 微信兼容 / 防闪屏版） ===== */
(function () {
  "use strict";

  // ===== 云端内容端点（暂未启用，保留备用）=====
  // CLOUD_JSON_URL：填入腾讯云 CloudBase 的 HTTP 访问服务地址后，会自动启用
  //                 「先用内置内容秒开 → 后台静默升级到云端最新版」。
  //                 当前留空 = 只使用部署内置内容，不发起任何外部请求（永远可用的兜底）。
  // CLOUD_TOKEN  ：与云函数环境变量 ALBUM_TOKEN 对应；云函数没开令牌校验时留空即可。
  var CLOUD_JSON_URL = "https://youanna-album-d2g77e9hr1805d56d-1478789156.ap-shanghai.app.tcloudbase.com/album-content";
  var CLOUD_TOKEN = "youanna2025";

  // 内容优先级：分享短链(#d=压缩 / #c=原始) 立即返回；其余交给实时拉取（fetchLiveContent 内含 本地/内置 兜底）
  function loadContent() {
    var hash = location.hash || "";
    if (hash.indexOf("#d=") === 0 && window.LZString) {
      try {
        var dec = window.LZString.decompressFromEncodedURIComponent(hash.slice(3));
        if (dec) return JSON.parse(dec);
      } catch (e) { /* ignore */ }
    }
    if (hash.indexOf("#c=") === 0) {
      try { return JSON.parse(decodeURIComponent(hash.slice(3))); } catch (e) { /* ignore */ }
    }
    return null; // 非分享链：由 fetchLiveContent 实时拉取服务器最新内容
  }

  // 读取 URL 中的外部存储 ID（后台生成的二维码会带 ?b=<id>）
  function getBlobId() {
    var m = location.search.match(/[?&]b=([^&]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  }
  // 内容拉取：同域静态 content.json（部署时与页面一致）→ 失败回退 本机 localStorage > 部署内置 __EMBED__。
  // 说明：外部存储(jsonblob)方案已在当前网络/CORS 下确认不可用（POST 403、无跨域头），已废弃；
  // 线上内容更新走「后台改完 → 导出 content.json → 重新打包部署」，故此处不再发起任何外部请求，画册即时打开。
  function fetchLiveContent(cb, fail) {
    var done = false;
    function fallback() {
      if (done) return; done = true;
      var ls = localStorage.getItem("youanna_brochure");
      if (ls) { try { cb(JSON.parse(ls)); return; } catch (e) { /* ignore */ } }
      if (window.__EMBED__) { cb(window.__EMBED__); return; }
      if (fail) fail();
    }
    fetch("content.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("http " + r.status); return r.json(); })
      .then(function (d) { if (d && d.pages) { if (!done) { done = true; cb(d); } } else fallback(); })
      .catch(function () { fallback(); });
  }

  var content = loadContent();
  var stage = document.getElementById("stage");
  var ui = document.getElementById("ui");
  var arrowsEl = document.getElementById("arrows");
  var dotsWrap = document.getElementById("dots");
  var pageNo = document.getElementById("pageNo");
  var canvas = null;
  var rotor = null;
  var current = 0;
  var pages = [];
  var tocEl = null; // 顶部目录导航容器
  var tocItems = []; // 目录项（按栏目去重，每栏目仅首页生成一项）
  var rotState = 0; // 当前舞台旋转态：0=未旋转，90 / 270=被 CSS 强制旋转，用于把屏幕滑动换算到内容坐标系

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  // 元素定位（百分比坐标 + 旋转 + 层级）。字号缩放交由 CSS calc(var(--ch)) 处理，兼容微信 X5。
  function posStyle(el) {
    var s = "left:" + (el.x || 0) + "%;top:" + (el.y || 0) + "%;width:" + (el.w || 20) + "%;";
    if (el.type === "image" || el.type === "rect" || el.type === "button" || el.type === "table") {
      // 图片/色块/按钮：固定高度，避免比例失控
      s += "height:" + (el.h || 20) + "%;";
    } else if (el.type === "text") {
      // 文字图层：高度随内容自适应（min-height 兜底），并锁死在「框顶 → 页面底」(100 - el.y) 之内，
      // 既不裁字、也不溢出页面；内容过长时由 fitTextToBox() 缩小字号装进可用区，电脑/手机渲染一致。
      var topPct = el.y || 0;
      var availPct = Math.max(2, 100 - topPct);
      var mh = el.h != null ? Math.min(el.h, availPct) : availPct;
      s += "min-height:" + mh + "%;";
    }
    s += "z-index:" + (el.z || 0) + ";";
    if (el.rotate) s += "transform:rotate(" + el.rotate + "deg);";
    return s;
  }
  // 文字样式：基准字号统一由外层 .el-text 的 font-size（calc(var(--ch)*fs/100)）决定，
  // 这里只输出颜色/字重/对齐/字距/行高，英文用 0.62em 相对缩小（继承 box 字号，便于整体缩放）。
  function textStyle(el, isEn) {
    var ls = isEn ? (el.letterSpacingEn != null ? el.letterSpacingEn : el.letterSpacing || 0) : (el.letterSpacing || 0);
    var lh = isEn ? (el.lineHeightEn != null ? el.lineHeightEn : el.lineHeight || 1.35) : (el.lineHeight || 1.35);
    var enFs = el.enSize != null ? el.enSize : Math.round((el.fontSize || 3) * 0.62 * 10) / 10;
    // 英文相对 box 字号的比例（enSize 同样以画布高度百分比表达，换算成相对 box 的 em）
    var enScale = (el.fontSize || 3) ? (enFs / (el.fontSize || 3)) : 0.62;
    return "color:" + (el.color || "#ffffff") + ";font-weight:" + (el.weight || 400) +
      ";text-align:" + (el.align || "left") +
      ";letter-spacing:calc(var(--ch, 600px) * " + (ls / 100).toFixed(4) + ");line-height:" + lh +
      (isEn ? ";font-size:" + enScale.toFixed(3) + "em" : "");
  }

  // 自由画布：所有元素绝对定位（仅元素，背景由外层 section 承载，避免 .page 嵌套导致内容被隐藏）
  function renderElements(p) {
    return (p.elements || []).map(function (el) {
      if (el.type === "image") {
        // 双矩形裁剪模型（与后台一致）：bx/by/bw/bh=原图框，x/y/w/h=裁剪窗口；旧数据惰性归一化
        if (el.bx == null) { el.bx = el.x; el.by = el.y; el.bw = el.w; el.bh = el.h; }
        var ix = (el.bx - el.x) / el.w * 100;
        var iy = (el.by - el.y) / el.h * 100;
        var iw = el.bw / el.w * 100;
        var ih = el.bh / el.h * 100;
        var inner = el.src
          ? '<div class="img-clip" style="position:absolute;inset:0;overflow:hidden">' +
            '<div class="img-layer" style="position:absolute;left:' + ix + "%;top:" + iy + "%;width:" + iw + "%;height:" + ih + '%">' +
            '<img data-src="' + esc(el.src) + '" alt="" decoding="async" loading="lazy" style="width:100%;height:100%;object-fit:contain;display:block;"></div>' +
            "</div>"
          : '<span class="ph-label">图片</span>';
        return '<div class="el el-img" style="' + posStyle(el) + '">' + inner + "</div>";
      }
      if (el.type === "table") {
        var trows = Math.max(1, Math.min(30, parseInt(el.rows, 10) || 3));
        var tcols = Math.max(1, Math.min(12, parseInt(el.cols, 10) || 3));
        var tcells = Array.isArray(el.cells) ? el.cells : [];
        var tcolW = Array.isArray(el.colW) ? el.colW.slice(0, tcols) : [];
        var trowH = Array.isArray(el.rowH) ? el.rowH.slice(0, trows) : [];
        var tbg = Array.isArray(el.bgc) ? el.bgc : [];
        var _i;
        while (tcolW.length < tcols) tcolW.push(1);
        while (trowH.length < trows) trowH.push(1);
        for (_i = 0; _i < tcolW.length; _i++) tcolW[_i] = Math.max(0.2, parseFloat(tcolW[_i]) || 1);
        for (_i = 0; _i < trowH.length; _i++) trowH[_i] = Math.max(0.2, parseFloat(trowH[_i]) || 1);
        var _cwSum = 0, _rhSum = 0;
        for (_i = 0; _i < tcols; _i++) _cwSum += tcolW[_i];
        for (_i = 0; _i < trows; _i++) _rhSum += trowH[_i];
        if (!(_cwSum > 0)) _cwSum = tcols;
        if (!(_rhSum > 0)) _rhSum = trows;
        var tfs = "calc(var(--ch, 600px) * " + ((el.fontSize || 2.6) / 100).toFixed(4) + ")";
        var tcolor = el.color || "#ffffff";
        var tbc = el.borderColor || "#8a94a3";
        var talign = el.align || "center";
        var theadbg = el.headerBg || "rgba(255,255,255,.10)";
        var th = '<table style="width:100%;height:100%;border-collapse:collapse;table-layout:fixed;font-size:' + tfs + ";color:" + tcolor + ";text-align:" + talign + ';">';
        th += "<colgroup>";
        for (var _c = 0; _c < tcols; _c++) th += '<col style="width:' + (tcolW[_c] / _cwSum * 100).toFixed(3) + '%">';
        th += "</colgroup>";
        for (var tr = 0; tr < trows; tr++) {
          th += '<tr style="height:' + (trowH[tr] / _rhSum * 100).toFixed(3) + '%">';
          for (var tc = 0; tc < tcols; tc++) {
            var isH = el.header && tr === 0;
            var tv = (tcells[tr] && tcells[tr][tc] != null) ? String(tcells[tr][tc]) : (isH ? ("列 " + (tc + 1)) : "");
            var tcbg = (tbg[tr] && tbg[tr][tc]) ? String(tbg[tr][tc]) : (isH ? theadbg : "");
            var tcs = "border:1px solid " + tbc + ";padding:0.35em 0.5em;overflow:hidden;word-break:break-word;vertical-align:middle;" +
              ((isH || (el.headCol && tc === 0)) ? "font-weight:800;" : "") + (tcbg ? "background:" + tcbg + ";" : "");
            th += '<td style="' + tcs + '">' + esc(tv) + "</td>";
          }
          th += "</tr>";
        }
        th += "</table>";
        return '<div class="el el-table" style="' + posStyle(el) + '">' + th + "</div>";
      }
      if (el.type === "rect") {
        var radius = el.radius ? "border-radius:" + el.radius + "px;" : "";
        return '<div class="el el-rect" style="' + posStyle(el) + radius + "background:" + (el.bg || "#c9a24b") + '"></div>';
      }
      if (el.type === "button") {
        var bstyle = "background:" + (el.bg || "#c9a24b") + ";color:" + (el.color || "#1a1206") +
          ";font-size:calc(var(--ch, 600px) * " + ((el.fontSize || 3) / 100).toFixed(4) + ");font-weight:700;" +
          "text-align:center;border-radius:999px;display:flex;align-items:center;justify-content:center;";
        var linkAttr = el.link ? ' data-link="' + esc(el.link) + '"' : "";
        return '<div class="el el-btn"' + linkAttr + ' style="' + posStyle(el) + bstyle + '"><span>' + esc(el.text || el.zh || "按钮") + "</span></div>";
      }
      var fsVal = "calc(var(--ch, 600px) * " + ((el.fontSize || 3) / 100).toFixed(4) + ")";
      var baseFs = "font-size:" + fsVal + ";";
      var zh = el.zh ? '<div class="el-zh" style="' + textStyle(el, false) + '">' + esc(el.zh) + "</div>" : "";
      var enStyleStr = textStyle(el, true) + (el.zh ? "" : "margin-top:0;");
      var en = el.en ? '<div class="el-en" style="' + enStyleStr + '">' + esc(el.en) + "</div>" : "";
      // data-fs 保存原始基准字号表达式（纯 calc 值），fitTextToBox 在缩放/窗口变化时用于复位
      var hp = (el.h != null) ? Math.min(el.h, Math.max(2, 100 - (el.y || 0))).toFixed(2) : 0;
      return '<div class="el el-text" style="' + posStyle(el) + baseFs + '" data-fs="' + fsVal + '" data-hpct="' + hp + '">' + zh + en + "</div>";
    }).join("");
  }

  // 读取设备物理方向角（screen.orientation 优先，window.orientation 兜底；微信/X5 可能不暴露 → 返回 null）
  function readAngle() {
    var so = screen.orientation;
    if (so && typeof so.angle === "number") return so.angle;
    if (typeof window.orientation === "number") return window.orientation;
    return null;
  }

  // 物理横竖屏判定（稳健版，根治微信/X5「横屏不过来」）：
  //  - 视口已翻转(vw>vh)：普通浏览器横屏，直接横屏；
  //  - 否则依赖设备方向角 angle：90/-90/270 为横屏，0/180 为竖屏；
  //  - 若 angle 信号不可靠（微信横屏时 angle 不更新，orientationchange 触发后 angle 仍不变），
  //    标记 angleReliable=false，改默认横屏铺满，避免被误判竖屏、画布缩成窄条「横不过来」。
  var angleReliable = true;
  var lastAngle = readAngle();
  function detectLand() {
    var vw = window.innerWidth || document.documentElement.clientWidth || 360;
    var vh = window.innerHeight || document.documentElement.clientHeight || 640;
    if (vw > vh) return true;                 // 视口翻转 → 真横屏
    if (!angleReliable) return true;          // angle 不可靠 → 默认横屏铺满
    var ang = readAngle();
    if (ang !== null && Math.abs(ang % 180) === 90) return true;  // 物理旋转 90°/270°
    return false;                             // angle 可靠且为竖屏
  }

  // 方向适配：视口已是横屏→直接填满；视口仍为竖屏（含微信/X5 不翻转视口）→强制旋转 90° 让横屏内容填满。
  // 旋转数学：rotor 设为 100vh×100vw，再用 translate(100vw,0) rotate(90)（或 translate(0,100vh) rotate(270)）
  // 经坐标推导可精确映射到视口 [0,vw]×[0,vh]，保证画面旋转后完整填满、不偏移、不白屏。
  function applyOrientation() {
    if (!rotor) return false;
    var vw = window.innerWidth || document.documentElement.clientWidth || 360;
    var vh = window.innerHeight || document.documentElement.clientHeight || 640;
    // 横竖屏判定：优先 CSS media query（微信/X5 对 orientation 媒体查询支持可靠），
    // 其次 window.orientation，最后退用视口尺寸比较。避免微信横屏后视口尺寸不翻转导致误判为竖屏、
    // 内容长时间被旋转 90° 且提示条常显、用户“横屏仍进不去”的问题。
    var forceRot = false; // 强制横屏：竖屏提示条由 CSS @media 控制，JS 不再干预
    // rotor 与 #ui 的旋转统一由 viewer.css 固定（始终 rotate90 填满物理横屏），
    // 不在此处覆盖，避免破坏 CSS 旋转、亦彻底不依赖微信/X5 不可靠的方向检测。

    // 目录条 #toc 插在画布内、贴画布顶部，随内容一起旋转；
    // 内容本身是正立显示的，故画布顶边即等于物理顶部——90°/270°/正常横屏均适用。
    if (tocEl) {
      tocEl.style.top = "0";
      tocEl.style.bottom = "auto";
    }

    var rb = document.getElementById("rotate");
    if (rb) rb.classList.toggle("show", forceRot);
    return forceRot;
  }

  // 按视口计算 16:9 画布尺寸并写入 --ch（供字号缩放）。强制横屏时按旋转后的可用区计算，保证填满。
  function fit() {
    if (!canvas) return;
    applyOrientation(); // 切换顶部提示条、复位画布正立（不再旋转）
    var vw = window.innerWidth || document.documentElement.clientWidth || 360;
    var vh = window.innerHeight || document.documentElement.clientHeight || 640;
    // 关键：微信/X5 横屏时 innerWidth 不翻转，故按物理方向用 max/min 还原真实可用区，
    // 让横屏铺满、竖屏等比缩小，画布始终正立（不旋转）——“强制横屏”误判已根治。
    var land = true; // 强制横屏：永远按物理横屏铺满（长边=宽、短边=高），不再检测方向，根治微信「横不过来」
    var availW = land ? Math.max(vw, vh) : Math.min(vw, vh);
    var availH = land ? Math.min(vw, vh) : Math.max(vw, vh);
    var W, H;
    if (availW / availH >= 16 / 9) { H = availH; W = Math.round(H * 16 / 9); }
    else { W = availW; H = Math.round(W * 9 / 16); }
    canvas.style.width = W + "px";
    canvas.style.height = H + "px";
    // --ch 写在 documentElement 上：让位于旋转层之外的顶层目录条(#toc)也能继承字号缩放
    document.documentElement.style.setProperty("--ch", H + "px");
    // --ch 变化后，文字块需重新按新基准缩放字号以适配固定高度
    fitTextToBox();
  }

  // 文字块：高度随内容自适应（box height=auto + min-height 兜底），当内容超出「框顶→页面底」的可用高度时，
  // 自动缩小整块字号（zh/en 通过 em 联动）直到刚好装进可用区——既不裁字、也不溢出页面。
  // 可用高度 = canvasH * (100 - el.y)/100，与设备无关（同比例缩放），故电脑/手机渲染一致。
  function fitTextToBox() {
    if (!canvas) return;
    var canvasH = canvas.clientHeight;
    Array.prototype.slice.call(canvas.querySelectorAll(".el-text")).forEach(function (box) {
      var fs0 = box.getAttribute("data-fs");
      if (!fs0) return;
      var hp = parseFloat(box.getAttribute("data-hpct")) || 0;
      box.style.fontSize = fs0; // 复位为原始基准（calc(var(--ch)*x)），随 --ch 自适应
      box.style.height = "auto";
      box.style.overflow = "visible";
      var topPct = parseFloat(box.style.top) || 0;
      var availPx, hardBox = false;
      if (hp > 0) {
        // 文字有设计高度：锁死到 el.h% 硬框，字号适配该框 → 桌面/手机几何一致，不再因窄屏换行错位
        availPx = canvasH * hp / 100; hardBox = true;
      } else {
        // 允许铺到页面底部（留 1% 安全边距），保证文字绝不溢出页面、也不被页面裁掉底部
        availPx = canvasH * (100 - topPct) / 100 - canvasH * 0.01;
      }
      if (availPx < 12) availPx = 12;
      var tries = 0;
      while (box.scrollHeight > availPx + 1 && tries < 140) {
        var cur = parseFloat(getComputedStyle(box).fontSize);
        if (!cur || cur < 6) break; // 字号下限保护，避免无限缩小
        box.style.fontSize = (cur * 0.97).toFixed(2) + "px";
        tries++;
      }
      if (hardBox) { box.style.height = hp + "%"; box.style.overflow = "hidden"; }
    });
  }

  function build() {
    if (!content || !content.pages || !content.pages.length) {
      stage.innerHTML = '<div class="rotor" id="rotor"><div class="fit"><div class="canvas"><section class="page active"><div class="el el-text" style="left:30%;top:45%;width:40%;text-align:center"><div class="el-zh">画册内容为空</div></div></section></div></div></div>';
      canvas = document.querySelector(".canvas"); rotor = document.getElementById("rotor"); fit(); return;
    }
    var brand = content.brand || {};
    document.documentElement.style.setProperty("--primary", brand.primary || "#13283f");
    document.documentElement.style.setProperty("--accent", brand.accent || "#c9a24b");

    stage.innerHTML = '<div class="rotor" id="rotor"><div class="fit"><div class="canvas" id="canvas">' +
      content.pages.map(function (p, i) {
        var bg = p.bg || "#0d1b2a";
        return '<section class="page' + (i === 0 ? " active" : "") + '" data-i="' + i + '" style="background:' + esc(bg) + '">' + renderElements(p) + "</section>";
      }).join("") + "</div></div></div>";

    canvas = document.getElementById("canvas");
    rotor = document.getElementById("rotor");
    buildToc();
    fit();
    pages = Array.prototype.slice.call(canvas.querySelectorAll(".page"));
    dotsWrap.innerHTML = content.pages.map(function (_, i) {
      return '<span class="dot' + (i === 0 ? " active" : "") + '" data-i="' + i + '"></span>';
    }).join("");
    pageNo.textContent = "1 / " + content.pages.length;
    ensureImages(0);
    bindDots();
    Array.prototype.slice.call(canvas.querySelectorAll(".el-btn[data-link]")).forEach(function (b) {
      b.style.cursor = "pointer";
      b.addEventListener("click", function () { var l = b.getAttribute("data-link"); if (l) window.open(l, "_blank", "noopener"); });
    });
  }

  // 顶部目录导航：从 content.pages[i].nav 读取中英文标签，点击跳转到对应页。
  // #toc 插在画布内、贴画布顶部：画布随内容一起被强制旋转 90°，而内容本身是正立显示的，
  // 故画布顶边即等于物理顶部——强制横屏与正常横屏下目录条都落在物理正上方且方向正确。
  function buildToc() {
    tocEl = null;
    tocItems = [];
    if (!canvas || !content || !content.pages) return;
    var old = document.getElementById("toc");
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var toc = document.createElement("div");
    toc.id = "toc";
    // 每栏目仅首页（带 nav 且为栏目首个同名项）生成目录项；其余页归入该栏目，不额外占导航
    content.pages.forEach(function (p, i) {
      if (!p.nav || !p.nav.zh) return;
      if (tocItems.length && tocItems[tocItems.length - 1].zh === p.nav.zh) return;
      tocItems.push({ pageIndex: i, zh: p.nav.zh, en: p.nav.en || p.nav.zh });
    });
    tocItems.forEach(function (e, idx) {
      var item = document.createElement("div");
      item.className = "toc-item" + (e.pageIndex === current ? " active" : "");
      item.setAttribute("data-target", e.pageIndex);
      item.innerHTML = '<span class="t-zh">' + esc(e.zh) + '</span><span class="t-en">' + esc(e.en) + '</span>';
      item.addEventListener("click", function (ev) { ev.stopPropagation(); goTo(e.pageIndex); });
      toc.appendChild(item);
    });
    canvas.insertBefore(toc, canvas.firstChild);
    tocEl = toc;
  }

  /* 图片按需加载：所有页面初始只写 data-src、不写 src，避免重叠布局下浏览器一次性解码全部图片导致卡顿；
     仅当前页及相邻页设置 src（预取），把解码压力分摊到翻页过程中。 */
  function ensureImages(i) {
    if (!canvas || !content || !content.pages) return;
    [i - 1, i, i + 1].forEach(function (idx) {
      if (idx < 0 || idx >= content.pages.length) return;
      var pageEl = canvas.querySelector('.page[data-i="' + idx + '"]');
      if (!pageEl) return;
      Array.prototype.slice.call(pageEl.querySelectorAll("img[data-src]")).forEach(function (img) {
        if (!img.getAttribute("src")) img.src = img.getAttribute("data-src");
      });
    });
  }

  function goTo(i) {
    if (i < 0 || i >= pages.length) return;
    ensureImages(i);
    pages.forEach(function (pg, idx) {
      pg.classList.remove("active", "prev", "next");
      if (idx === i) pg.classList.add("active");
      else if (idx < i) pg.classList.add("prev");
      else pg.classList.add("next");
    });
    Array.prototype.slice.call(dotsWrap.children).forEach(function (d, idx) {
      d.classList.toggle("active", idx === i);
    });
    if (tocEl) {
      // 高亮当前页所属栏目的目录项：tocItems 按 pageIndex 升序，取最后一个 <= i 的项
      var ti = 0;
      for (var k = 0; k < tocItems.length; k++) {
        if (tocItems[k].pageIndex <= i) ti = k; else break;
      }
      Array.prototype.slice.call(tocEl.children).forEach(function (it, idx) {
        it.classList.toggle("active", idx === ti);
      });
    }
    pageNo.textContent = (i + 1) + " / " + pages.length;
    current = i;
  }

  function bindDots() {
    Array.prototype.slice.call(dotsWrap.children).forEach(function (d) {
      d.addEventListener("click", function () { goTo(parseInt(d.getAttribute("data-i"), 10)); });
    });
  }

  function next() { goTo(current + 1); }
  function prev() { goTo(current - 1); }

  // 触摸 / 鼠标左右滑动翻页（基础交互，无复杂手势）
  var startX = 0, startY = 0, tracking = false;
  function onStart(e) {
    if (e.touches && e.touches.length !== 1) return;
    startX = (e.touches ? e.touches[0].clientX : e.clientX);
    startY = (e.touches ? e.touches[0].clientY : e.clientY);
    tracking = true;
  }
  function onEnd(e) {
    if (!tracking) return; tracking = false;
    var cx = (e.changedTouches ? e.changedTouches[0].clientX : e.clientX);
    var cy = (e.changedTouches ? e.changedTouches[0].clientY : e.clientY);
    var dx = cx - startX, dy = cy - startY;
    // 强制横屏下内容被 CSS 旋转 90°，且微信/X5 物理横竖屏无法可靠检测，故采用「主轴无关」翻页：
    // 手指在屏幕上任一明显方向滑动（左右或上下，取位移更大的轴）即翻页，保证任意持机方向都能滑动翻页。
    var horiz = Math.abs(dx) >= Math.abs(dy);
    var mag = horiz ? dx : dy;
    if (Math.abs(mag) > 45) { if (mag < 0) next(); else prev(); }
  }
  if (stage) {
    stage.addEventListener("touchstart", onStart, { passive: true });
    stage.addEventListener("touchend", onEnd, { passive: true });
    stage.addEventListener("mousedown", onStart);
    stage.addEventListener("mouseup", onEnd);
  }

  var prevBtn = document.getElementById("prevBtn");
  var nextBtn = document.getElementById("nextBtn");
  if (prevBtn) prevBtn.addEventListener("click", prev);
  if (nextBtn) nextBtn.addEventListener("click", next);
  document.addEventListener("keydown", function (e) {
    if (e.key === "ArrowRight") next();
    else if (e.key === "ArrowLeft") prev();
  });

  // 云端热更新：页面已用内置内容秒开，这里再后台静默拉取云端最新版本。
  // 仅在确认为新版本时才重绘，并恢复用户当前所在页码；任何失败都静默忽略，画面保持不动。
  // 这样即使云端服务不可用、被拦截或未配置，客人打开画册也完全不受影响。
  function pullCloudUpdate() {
    if (!CLOUD_JSON_URL) return; // 未配置端点：维持内置内容，不发起任何外部请求
    var ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 5000); // 5 秒超时，绝不阻塞/拖慢打开
    var url = CLOUD_JSON_URL + (CLOUD_JSON_URL.indexOf("?") >= 0 ? "&" : "?") + "t=" + Date.now();
    var opts = { cache: "no-store" };
    if (ctl) opts.signal = ctl.signal;
    fetch(url, opts)
      .then(function (r) { if (!r.ok) throw new Error("http " + r.status); return r.json(); })
      .then(function (d) {
        clearTimeout(timer);
        var doc = d && d.payload ? d.payload : d; // 兼容云函数包装与裸 JSON
        if (!doc || !doc.pages || !doc.pages.length) return; // 云端为空：继续用内置内容
        // 版本比对：内容没变就不重绘，避免无谓闪烁
        if (content && content.updatedAt && doc.updatedAt && doc.updatedAt === content.updatedAt) return;
        var keep = current; // 记住当前页码，热替换后回到原处
        content = doc;
        build();
        if (keep > 0 && keep < content.pages.length) goTo(keep);
      })
      .catch(function () { clearTimeout(timer); }); // 云端不可用：静默降级，用户无感
  }

  // 竖屏提示条：由 CSS 控制显示（竖屏常显、横屏隐藏），不依赖 JS 定时器，避免遮挡或误隐藏
  // 注意：pullCloudUpdate 必须在 content 就绪之后调用，避免与异步的 fetchLiveContent 争抢赋值
  if (content) { build(); pullCloudUpdate(); } // 分享短链：内容已同步就绪，直接渲染
  else if (window.__EMBED__) { content = window.__EMBED__; build(); pullCloudUpdate(); } // 部署内置内容：零等待即时渲染
  else { fetchLiveContent(function (d) { content = d; build(); pullCloudUpdate(); }, function () {
    stage.innerHTML = '<div class="fit"><div class="canvas"><section class="page active"><div class="el el-text" style="left:25%;top:45%;width:50%;text-align:center"><div class="el-zh">加载失败</div></div></section></div></div>';
  }); }

  window.addEventListener("resize", fit);
  window.addEventListener("orientationchange", function () {
    var a0 = lastAngle;
    setTimeout(function () {
      var a1 = readAngle();
      if (a1 === a0) angleReliable = false; // angle 未随方向变化 → 微信/X5 卡死，标记不可靠，默认横屏铺满
      lastAngle = a1;
      fit();
    }, 200);
  });
  window.addEventListener("load", fit);
  if (screen.orientation && screen.orientation.addEventListener) {
    screen.orientation.addEventListener("change", function () {
      var a0 = lastAngle;
      setTimeout(function () {
        var a1 = readAngle();
        if (a1 === a0) angleReliable = false;
        lastAngle = a1;
        fit();
      }, 50);
    });
  }
  // 微信/X5 对 orientationchange 可能不触发或延迟，补一条 media query 监听，方向变化时即时重排
  if (window.matchMedia) {
    var mqOri = window.matchMedia("(orientation: portrait)");
    var onMq = function () { setTimeout(fit, 50); };
    if (mqOri.addEventListener) mqOri.addEventListener("change", onMq);
    else if (mqOri.addListener) mqOri.addListener(onMq);
  }
})();
