/* ===== 优安纳伞业 H5 电子画册 · 管理后台（自由画布 · flbook 式操作） ===== */
(function () {
  "use strict";

  var ADMIN_PASSWORD = "youanna2025";
  var LS_KEY = "youanna_brochure";

  var content = null;
  var selected = 0;
  var editingBrand = false;
  var selectedElIds = [];           // 支持多选（整体移动）
  var dirty = false;
  var uploadTargetEl = null;
  var pendingInsertImage = false;   // 为 true 时，下次选图直接「新建图片元素」而非替换现有元素
  var edZoom = 1;
  var elClip = [];                 // 跨页剪贴板：被复制的元素快照（JSON 深拷贝）
  var elClipPageId = null;         // 复制来源页 id（同页粘贴时用来判断是否原位落点）
  var CLIP_LS = "youanna_el_clip"; // 刷新页面后剪贴板仍在
  try {
    var _clipRaw = localStorage.getItem(CLIP_LS);
    if (_clipRaw) {
      var _clipObj = JSON.parse(_clipRaw);
      if (_clipObj && _clipObj.els && _clipObj.els.length) { elClip = _clipObj.els; elClipPageId = _clipObj.pageId || null; }
    }
  } catch (e) {}

  /* ---------- 多选辅助 ---------- */
  function primaryId() { return selectedElIds.length ? selectedElIds[selectedElIds.length - 1] : null; }
  function isSelected(id) { return selectedElIds.indexOf(id) >= 0; }
  function clearSelection() { selectedElIds = []; }
  function selectOnly(id) { selectedElIds = id ? [id] : []; }
  function toggleSelect(id) { var i = selectedElIds.indexOf(id); if (i >= 0) selectedElIds.splice(i, 1); else selectedElIds.push(id); }
  function syncSelectionUI() {
    if (!canvasEl) return;
    Array.prototype.slice.call(canvasEl.querySelectorAll(".ed-el")).forEach(function (d) {
      d.classList.toggle("selected", isSelected(d.getAttribute("data-id")));
    });
    var delBtn = $("delEl"); if (delBtn) delBtn.disabled = selectedElIds.length === 0;
    renderProps();
  }

  /* ---------- 撤销 / 重做 历史栈 ---------- */
  var undoStack = [];
  var redoStack = [];
  // 撤销快照：每次「动作开始」记一条基线条目，保证「一次动作 = 一次撤销」。
  // 不做任何跨动作合并（不再用时间窗/手势 id 合并），否则连续微调同一图层的多次拖动会被合并成一步，
  // 导致一次撤销退回多步。面板输入框改为「首次真正改值」才记（见 #edProps 事件委托），避免焦点即记造成空操作基线。
  function snapshot(gesture) {
    undoStack.push({ content: JSON.stringify(content), selected: selected, selEl: selectedElIds.join(",") });
    if (undoStack.length > 80) undoStack.shift();
    redoStack = [];
    updateUndoButtons();
  }
  function restore(s) {
    content = JSON.parse(s.content);
    selected = s.selected;
    selectedElIds = s.selEl ? String(s.selEl).split(",").filter(Boolean) : [];
    var p = content.pages[selected];
    if (p && !(p.elements || []).some(function (e) { return isSelected(e.id); })) { /* 保留选择若仍有效 */ }
    markDirty();
    renderAll();
    updateUndoButtons();
  }
  function undo() {
    if (!undoStack.length) return;
    redoStack.push({ content: JSON.stringify(content), selected: selected, selEl: selectedElIds.join(",") });
    restore(undoStack.pop());
  }
  function redo() {
    if (!redoStack.length) return;
    undoStack.push({ content: JSON.stringify(content), selected: selected, selEl: selectedElIds.join(",") });
    restore(redoStack.pop());
  }
  function updateUndoButtons() {
    var u = $("btnUndo"), r = $("btnRedo");
    if (u) u.disabled = undoStack.length === 0;
    if (r) r.disabled = redoStack.length === 0;
  }

  /* ---------- 工具 ---------- */
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function $(id) { return document.getElementById(id); }
  function uid() { return "e" + Date.now().toString(36) + Math.floor(Math.random() * 999); }

  /* ---------- 默认模板（新增页面用） ---------- */
  function template(type) {
    var id = uid();
    switch (type) {
      case "home":
        return { id: id, type: "home", section: "画册", title: "首页", titleEn: "Home", nav: { zh: "首页", en: "Home" }, bg: "#0d1b2a",
          elements: [
            { id: uid(), type: "image", src: "", x: 53, y: 14, w: 43, h: 72 },
            { id: uid(), type: "text", zh: "优安纳伞业", en: "YOUANNA UMBRELLA", x: 6, y: 32, w: 45, fontSize: 8, color: "#ffffff", weight: 800, align: "left" },
            { id: uid(), type: "text", zh: "全球折叠伞制造专家", en: "Global Folding Umbrella Expert", x: 6, y: 46, w: 45, fontSize: 3.4, color: "#c9a24b", weight: 600, align: "left" }
          ] };
      case "about":
        return { id: id, type: "about", section: "画册", title: "优安纳简介", titleEn: "About Youana", nav: { zh: "优安纳简介", en: "About Youana" }, bg: "#f4efe6",
          elements: [
            { id: uid(), type: "image", src: "", x: 5, y: 16, w: 46, h: 64 },
            { id: uid(), type: "text", zh: "优安纳简介", en: "ABOUT YOUANA", x: 55, y: 14, w: 40, fontSize: 6, color: "#1d2b3a", weight: 800, align: "left" },
            { id: uid(), type: "text", zh: "在此输入企业简介正文……", en: "Company introduction...", x: 55, y: 30, w: 40, fontSize: 2.4, color: "#37474f", weight: 400, align: "left" }
          ] };
      case "rd":
        return { id: id, type: "rd", section: "画册", title: "科研创新", titleEn: "R&D", nav: { zh: "科研创新", en: "R&D" }, bg: "#10202f",
          elements: [
            { id: uid(), type: "text", zh: "科研创新", en: "R&D INNOVATION", x: 6, y: 14, w: 50, fontSize: 6, color: "#ffffff", weight: 800, align: "left" },
            { id: uid(), type: "text", zh: "在此输入研发创新与专利成果……", en: "R&D and patents...", x: 6, y: 30, w: 50, fontSize: 2.4, color: "#cdd8e3", weight: 400, align: "left" },
            { id: uid(), type: "image", src: "", x: 60, y: 18, w: 34, h: 64 }
          ] };
      case "honors":
        return { id: id, type: "honors", section: "画册", title: "资质荣誉", titleEn: "Honors", nav: { zh: "资质荣誉", en: "Honors" }, bg: "#f4efe6",
          elements: [
            { id: uid(), type: "text", zh: "资质荣誉", en: "QUALIFICATIONS", x: 6, y: 10, w: 50, fontSize: 5.5, color: "#1d2b3a", weight: 800, align: "left" },
            { id: uid(), type: "image", src: "", x: 5, y: 24, w: 28, h: 30 },
            { id: uid(), type: "image", src: "", x: 36, y: 24, w: 28, h: 30 },
            { id: uid(), type: "image", src: "", x: 67, y: 24, w: 28, h: 30 },
            { id: uid(), type: "image", src: "", x: 5, y: 58, w: 28, h: 30 },
            { id: uid(), type: "image", src: "", x: 36, y: 58, w: 28, h: 30 },
            { id: uid(), type: "image", src: "", x: 67, y: 58, w: 28, h: 30 }
          ] };
      case "new":
        return { id: id, type: "new", section: "画册", title: "新品", titleEn: "New", nav: { zh: "新品", en: "New" }, bg: "#0f1a26",
          elements: [
            { id: uid(), type: "text", zh: "新品推荐", en: "NEW ARRIVALS", x: 6, y: 8, w: 50, fontSize: 5.5, color: "#ffffff", weight: 800, align: "left" },
            { id: uid(), type: "image", src: "", x: 6, y: 26, w: 27, h: 56 },
            { id: uid(), type: "image", src: "", x: 36.5, y: 26, w: 27, h: 56 },
            { id: uid(), type: "image", src: "", x: 67, y: 26, w: 27, h: 56 }
          ] };
      case "folding":
        return { id: id, type: "folding", section: "画册", title: "折叠伞", titleEn: "Folding", nav: { zh: "折叠伞", en: "Folding" }, bg: "#0f1a26",
          elements: [
            { id: uid(), type: "text", zh: "折叠伞", en: "FOLDING UMBRELLA", x: 6, y: 8, w: 50, fontSize: 5.5, color: "#ffffff", weight: 800, align: "left" },
            { id: uid(), type: "image", src: "", x: 6, y: 26, w: 27, h: 56 },
            { id: uid(), type: "image", src: "", x: 36.5, y: 26, w: 27, h: 56 },
            { id: uid(), type: "image", src: "", x: 67, y: 26, w: 27, h: 56 }
          ] };
      case "straight":
        return { id: id, type: "straight", section: "画册", title: "直骨伞", titleEn: "Straight", nav: { zh: "直骨伞", en: "Straight" }, bg: "#13283f",
          elements: [
            { id: uid(), type: "text", zh: "直骨伞", en: "STRAIGHT UMBRELLA", x: 6, y: 8, w: 50, fontSize: 5.5, color: "#ffffff", weight: 800, align: "left" },
            { id: uid(), type: "image", src: "", x: 6, y: 26, w: 27, h: 56 },
            { id: uid(), type: "image", src: "", x: 36.5, y: 26, w: 27, h: 56 },
            { id: uid(), type: "image", src: "", x: 67, y: 26, w: 27, h: 56 }
          ] };
      case "kids":
        return { id: id, type: "kids", section: "画册", title: "童伞", titleEn: "Kids", nav: { zh: "童伞", en: "Kids" }, bg: "#0d1b2a",
          elements: [
            { id: uid(), type: "text", zh: "童伞", en: "KIDS UMBRELLA", x: 6, y: 8, w: 50, fontSize: 5.5, color: "#ffffff", weight: 800, align: "left" },
            { id: uid(), type: "image", src: "", x: 6, y: 26, w: 27, h: 56 },
            { id: uid(), type: "image", src: "", x: 36.5, y: 26, w: 27, h: 56 },
            { id: uid(), type: "image", src: "", x: 67, y: 26, w: 27, h: 56 }
          ] };
      case "contact":
        return { id: id, type: "contact", section: "画册", title: "联系我们", titleEn: "Contact", nav: { zh: "联系我们", en: "Contact" }, bg: "#f4efe6",
          elements: [
            { id: uid(), type: "text", zh: "联系我们", en: "CONTACT US", x: 6, y: 10, w: 50, fontSize: 5.5, color: "#1d2b3a", weight: 800, align: "left" },
            { id: uid(), type: "text", zh: "官网：\n电话：\n邮箱：", en: "Website / Tel / Email", x: 6, y: 30, w: 50, fontSize: 2.4, color: "#37474f", weight: 400, align: "left" },
            { id: uid(), type: "image", src: "", x: 6, y: 60, w: 27, h: 30 },
            { id: uid(), type: "image", src: "", x: 36.5, y: 60, w: 27, h: 30 },
            { id: uid(), type: "image", src: "", x: 67, y: 60, w: 27, h: 30 }
          ] };
      default:
        return { id: id, type: "home", section: "画册", title: "新页面", titleEn: "New Page", nav: { zh: "新页面", en: "New Page" }, bg: "#f4efe6",
          elements: [{ id: uid(), type: "text", zh: "新页面", en: "New Page", x: 30, y: 40, w: 40, fontSize: 5, color: "#1d2b3a", weight: 800, align: "center" }] };
    }
  }

  function defaultContent() {
    return {
      brand: { name: "优安纳伞业", enName: "YOUANNA UMBRELLA", slogan: "晴雨之间，匠心如一", logo: "", primary: "#0d1b2a", accent: "#c9a24b" },
      fontScale: 1,
      pages: [ template("home"), template("about"), template("rd"), template("honors"), template("new"), template("folding"), template("straight"), template("kids"), template("contact") ]
    };
  }

  /* ---------- 存取 ---------- */
  function load() {
    var ls = localStorage.getItem(LS_KEY);
    if (ls) { try { return JSON.parse(ls); } catch (e) {} }
    return null;
  }
  function commit() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(content)); }
    catch (e) { /* localStorage 可能超配额（大图 base64）：忽略，云端才是权威源，且支持「从云端拉取」 */ }
    dirty = false;
    $("saveStatus").textContent = "已保存 " + stamp();
  }
  // ===== 外部 JSON 存储（jsonblob，免密钥）：后台「保存」实时更新线上画册，无需重新部署 =====
  // 该平台只支持静态托管、跑不了自定义后端，故用免密钥的 jsonblob 作为线上内容源。
  // 注意：写入用的 blob id 会暴露在客户端（任何拿到二维码的人都能 PUT 覆盖此画册，影响仅此画册）。
  var BLOB_KEY = "youanna_blob_id";
  var BLOB_BASE = "https://jsonblob.com/api/jsonBlob/";
  function getBlobId() { return localStorage.getItem(BLOB_KEY); }
  function setBlobId(id) { try { localStorage.setItem(BLOB_KEY, id); } catch (e) {} }

  // 推送到外部存储：已有 id 则 PUT 更新；否则 POST 创建并记下返回的 id
  function pushToServer(payload, cb) {
    var id = getBlobId();
    if (id) {
      fetch(BLOB_BASE + encodeURIComponent(id), {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: payload
      }).then(function (r) { if (cb) cb(r.ok, r.ok ? null : { error: "put " + r.status }); })
        .catch(function (e) { if (cb) cb(false, { error: String(e) }); });
      return;
    }
    fetch(BLOB_BASE, { method: "POST", headers: { "Content-Type": "application/json" }, body: payload })
      .then(function (r) {
        if (!r.ok) { if (cb) cb(false, { error: "create " + r.status }); return; }
        var loc = r.headers.get("Location") || "";
        var m = loc.match(/\/api\/jsonBlob\/(.+)$/);
        if (!m) { if (cb) cb(false, { error: "no-location" }); return; }
        var nid = m[1];
        setBlobId(nid);
        if (cb) cb(true, { created: true, id: nid });
      })
      .catch(function (e) { if (cb) cb(false, { error: String(e) }); });
  }
  // 新浏览器（无本地缓存）打开后台时，从静态 content.json 拉取已发布基线，保证与线上一致
  function syncFromServer(cb) {
    fetch("content.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("http " + r.status); return r.json(); })
      .then(function (d) {
        if (d && d.pages && hasRealContent(d)) {
          content = d; normalizeSections();
          if (content.fontScale == null) content.fontScale = 1;
          renderAll();
        }
        if (cb) cb(true);
      })
      .catch(function () { if (cb) cb(false); });
  }
  function stamp() {
    var t = new Date();
    return ("0" + t.getHours()).slice(-2) + ":" + ("0" + t.getMinutes()).slice(-2) + ":" + ("0" + t.getSeconds()).slice(-2);
  }
  function markDirty() {
    dirty = true;
    $("saveStatus").textContent = "● 未保存改动";
  }

  /* ---------- 字体框内斜拉缩放手柄（逐元素，拖动改 el.fontSize） ---------- */
  function bindFontDrag(h, el, key, inputId) {
    key = key || "fontSize"; inputId = inputId || "fSize";
    h.addEventListener("pointerdown", function (e) {
      e.preventDefault(); e.stopPropagation();
      snapshot("font:" + el.id); // 斜拉前记一次撤销点（同元素合并）
      var startY = e.clientY;
      var startSize = key === "enSize"
        ? (el.enSize != null ? el.enSize : (el.fontSize || 3) * 0.62)
        : (el.fontSize || 3);
      var szInput = $(inputId);
      function move(ev) {
        var d = startY - ev.clientY; // 向上拖放大，向下拖缩小
        var v = clamp(Math.round((startSize + d * 0.02) * 10) / 10, 0.5, 20);
        if (key === "enSize") el.enSize = v; else el.fontSize = v;
        if (szInput) szInput.value = v;
        refreshElText(el);
        markDirty();
      }
      function up() {
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerup", up);
      }
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", up);
    });
  }

  // 深拷贝内置默认内容，避免直接引用常量对象被后续编辑污染
  function cloneDefault() {
    try { return JSON.parse(JSON.stringify(window.__ALBUM_DEFAULT__)); } catch (e) { return null; }
  }
  // 判断内容是否含真实图文（空模板无图无文字，应回退内置默认内容）
  function hasRealContent(c) {
    if (!c || !c.pages) return false;
    return c.pages.some(function (p) {
      return (p.elements || []).some(function (e) { return e.type === "image" || e.type === "text"; });
    });
  }
  // 表格自愈：旧版本里表格常被误拖成细条（w 很小 / h 超 100），或反复粘贴叠在同一坐标。
  // 打开后台时先纠正，避免把坏数据再保存回云端（本地缓存里可能还留着坏版本）。
  function sanitizeTables(c) {
    var fixed = 0, merged = 0;
    (c.pages || []).forEach(function (p) {
      var els = p.elements || [];
      // ① 同坐标 + 同内容的重复表格，只保留一张（取 z 最大 / 内容最多的）
      var seen = {};
      els.forEach(function (el) {
        if (el.type !== "table") return;
        var key = [Math.round(el.x || 0), Math.round(el.y || 0), Math.round(el.w || 0), Math.round(el.h || 0),
                   JSON.stringify(el.cells || [])].join("|");
        if (!seen[key]) { seen[key] = el; return; }
        var prev = seen[key];
        var score = function (e) { return ((e.z || 0) * 1000) + (JSON.stringify(e.cells || []).length); };
        if (score(el) > score(prev)) { prev.__drop = true; seen[key] = el; }
        else { el.__drop = true; }
        merged++;
      });
      p.elements = els.filter(function (e) { if (e.__drop) { delete e.__drop; return false; } return true; });

      // ② 尺寸异常（被拖成细条 / 高度溢出）→ 回到默认右半版式
      p.elements.forEach(function (el) {
        if (el.type !== "table") return;
        var w = parseFloat(el.w), h = parseFloat(el.h);
        if (!(w > 0) || !(h > 0) || w < 12 || w > 100 || h > 100) {
          el.x = 50; el.y = 8; el.w = 45; el.h = 84;
          if (!el.z) el.z = 10;
          fixed++;
        }
      });
    });
    return { fixed: fixed, merged: merged };
  }

  function bootstrap() {
    var stored = load();
    if (stored && hasRealContent(stored)) { content = stored; }
    else if (window.__ALBUM_DEFAULT__) { content = cloneDefault() || defaultContent(); }
    else { content = defaultContent(); }
    normalizeSections();
    if (content.fontScale == null) content.fontScale = 1;
    // 打开即自愈：把历史遗留的坏表格数据修正掉，避免一保存就把云端写坏
    var _fix = sanitizeTables(content);
    if (_fix.fixed || _fix.merged) {
      dirty = true;
      setTimeout(function () {
        toastTip("已自动修正 " + (_fix.fixed + _fix.merged) + " 处表格布局（尺寸异常/重复叠加），请点「保存」写回云端", true);
      }, 600);
    }
    undoStack = []; redoStack = [];
    renderAll();
    updateUndoButtons();
    // 关键：开机即以云端为权威源自动拉取最新内容，避免本地旧缓存 / 换浏览器把云端已发布内容覆盖成空。
    // 云端不可达时静默保留本地内容，不影响使用。
    autoPullFromCloud();
  }

  /* ---------- 渲染：页面列表（按栏目分组） ---------- */
  function sectionOrder() {
    var seen = [];
    content.pages.forEach(function (p) { if (seen.indexOf(p.section) === -1) seen.push(p.section); });
    return seen;
  }
  // 取第 i 页所属栏目：本页或之前最近一个带 nav 的页的 nav.zh；无则 "未分类"
  function categoryOf(i) {
    for (var j = i; j >= 0; j--) {
      if (content.pages[j].nav && content.pages[j].nav.zh) return content.pages[j].nav.zh;
    }
    return "未分类";
  }
  // 兼容迁移：连续的同名 nav 视为同一栏目的内页，去掉后面页的 nav（避免目录重复），并补 section
  function normalizeSections() {
    var lastCat = null;
    content.pages.forEach(function (p) {
      if (p.nav && p.nav.zh) {
        if (p.nav.zh === lastCat) { var t = p.title; delete p.nav; if (!t) p.title = lastCat + "（内页）"; }
        else lastCat = p.nav.zh;
        p.section = (p.nav && p.nav.zh) ? p.nav.zh : lastCat;
      } else {
        p.section = lastCat || "未分类";
      }
    });
  }
  function renderPageList() {
    var html = '<div class="page-item' + (editingBrand ? " active" : "") + '" data-brand="1" style="cursor:pointer">' +
      '<span class="idx">★</span><span class="nm">品牌 / 全局设置</span></div>';
    var groups = [];
    content.pages.forEach(function (p, i) {
      var cat = categoryOf(i);
      var g = null;
      for (var x = 0; x < groups.length; x++) { if (groups[x].cat === cat) { g = groups[x]; break; } }
      if (!g) { g = { cat: cat, indices: [] }; groups.push(g); }
      g.indices.push(i);
    });
    groups.forEach(function (g) {
      html += '<div class="sec-head"><input class="sec-input" data-sec="' + esc(g.cat) + '" value="' + esc(g.cat) + '"><span class="sec-tag">栏目</span></div>';
      g.indices.forEach(function (i, k) {
        var p = content.pages[i];
        var isStart = !!(p.nav && p.nav.zh);
        var label = isStart ? p.nav.zh : (p.title ? p.title : (g.cat + " · " + (k + 1)));
        html += '<div class="page-item' + (!editingBrand && i === selected ? " active" : "") + '" draggable="true" data-i="' + i + '">' +
          '<span class="idx">' + (i + 1) + "</span>" +
          '<span class="nm">' + esc(label) + "</span>" +
          '<button class="rn" data-rename="' + i + '" title="重命名">✎</button>' +
          '<button class="edt" data-edit="' + i + '">编辑</button>' +
          '<button class="mv" data-up="' + i + '" title="上移">▲</button>' +
          '<button class="mv" data-dn="' + i + '" title="下移">▼</button>' +
          '<button class="mv" data-dup="' + i + '" title="复制整页">⧉</button>' +
          '<button class="del" data-del="' + i + '" title="删除">✕</button>' +
          "</div>";
      });
    });
    var list = $("pageList");
    list.innerHTML = html;

    list.querySelector('[data-brand]').addEventListener("click", function () { editingBrand = true; clearSelection(); renderAll(); });
    Array.prototype.slice.call(list.querySelectorAll(".page-item[data-i]")).forEach(function (el) {
      var i = parseInt(el.getAttribute("data-i"), 10);
      el.addEventListener("click", function (e) {
        if (e.target.closest(".mv") || e.target.closest(".del") || e.target.closest(".edt")) return;
        editingBrand = false; selected = i; clearSelection(); renderAll();
      });
      el.querySelector("[data-edit]").addEventListener("click", function (e) { e.stopPropagation(); editingBrand = false; selected = i; clearSelection(); renderAll(); });
      var rn = el.querySelector("[data-rename]"); if (rn) rn.addEventListener("click", function (e) {
        e.stopPropagation();
        var nm = el.querySelector(".nm");
        var inp = document.createElement("input");
        inp.type = "text";
        inp.className = "nm-input";
        inp.value = nm.textContent;
        nm.parentNode.replaceChild(inp, nm);
        inp.focus();
        function saveName() {
          var v = inp.value.trim();
          if (v) {
            snapshot();
            p.title = v;
            if (p.nav) p.nav.zh = v;
            markDirty();
          }
          renderPageList();
        }
        inp.addEventListener("blur", saveName);
        inp.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); saveName(); } });
      });
      var up = el.querySelector("[data-up]"); if (up) up.addEventListener("click", function (e) { e.stopPropagation(); move(i, -1); });
      var dn = el.querySelector("[data-dn]"); if (dn) dn.addEventListener("click", function (e) { e.stopPropagation(); move(i, 1); });
      var dp = el.querySelector("[data-dup]"); if (dp) dp.addEventListener("click", function (e) { e.stopPropagation(); dupPage(i); });
      var dl = el.querySelector("[data-del]"); if (dl) dl.addEventListener("click", function (e) { e.stopPropagation(); delPage(i); });
      el.addEventListener("dragstart", function (e) { e.dataTransfer.setData("text/plain", String(i)); });
      el.addEventListener("dragover", function (e) { e.preventDefault(); el.classList.add("dragover"); });
      el.addEventListener("dragleave", function () { el.classList.remove("dragover"); });
      el.addEventListener("drop", function (e) {
        e.preventDefault(); el.classList.remove("dragover");
        var from = parseInt(e.dataTransfer.getData("text/plain"), 10);
        var to = i;
        if (isNaN(from) || from === to) return;
        var arr = content.pages;
        arr.splice(to, 0, arr.splice(from, 1)[0]);
        if (selected === from) selected = to;
        markDirty(); renderPageList();
      });
    });
    Array.prototype.slice.call(list.querySelectorAll(".sec-input")).forEach(function (inp) {
      inp.addEventListener("change", function () {
        var oldSec = inp.getAttribute("data-sec");
        var newSec = inp.value.trim() || oldSec;
        snapshot();
        content.pages.forEach(function (p) { if (p.nav && p.nav.zh === oldSec) p.nav.zh = newSec; });
        markDirty(); renderPageList();
      });
    });
  }

  function move(i, dir) {
    var j = i + dir;
    if (j < 0 || j >= content.pages.length) return;
    snapshot();
    var arr = content.pages;
    var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    if (selected === i) selected = j;
    markDirty(); renderPageList();
  }
  function delPage(i) {
    if (content.pages.length <= 1) { alert("至少保留一页"); return; }
    if (!confirm("确认删除该页面？")) return;
    snapshot();
    content.pages.splice(i, 1);
    if (selected >= content.pages.length) selected = content.pages.length - 1;
    clearSelection();
    markDirty(); renderAll();
  }
  function dupPage(i) {
    snapshot();
    var src = content.pages[i];
    var copy = JSON.parse(JSON.stringify(src));
    copy.id = uid();
    (copy.elements || []).forEach(function (e) { e.id = uid(); });
    content.pages.splice(i + 1, 0, copy);
    selected = i + 1; editingBrand = false; clearSelection();
    markDirty(); renderAll();
  }

  /* ---------- 渲染：编辑器 ---------- */
  function renderAll() { renderPageList(); renderEditor(); }

  var canvasEl = null;


  /* ---------- 表格元素工具 ---------- */
  function tableCells(el) {
    var rows = Math.max(1, Math.min(30, parseInt(el.rows, 10) || 3));
    var cols = Math.max(1, Math.min(12, parseInt(el.cols, 10) || 3));
    var cells = Array.isArray(el.cells) ? el.cells : [];
    for (var r = 0; r < rows; r++) {
      if (!Array.isArray(cells[r])) cells[r] = [];
      for (var c = 0; c < cols; c++) {
        if (cells[r][c] == null) cells[r][c] = (r === 0 && el.header) ? ("列 " + (c + 1)) : "";
      }
      cells[r].length = cols;
    }
    cells.length = rows;
    el.rows = rows; el.cols = cols; el.cells = cells;
    return cells;
  }
  // 行高/列宽用「相对权重」存，渲染时归一化成百分比；改某一列时其它列按比例让位
  function tableWeights(el) {
    tableCells(el);
    var cw = Array.isArray(el.colW) ? el.colW.slice(0, el.cols) : [];
    var rh = Array.isArray(el.rowH) ? el.rowH.slice(0, el.rows) : [];
    var i;
    while (cw.length < el.cols) cw.push(1);
    while (rh.length < el.rows) rh.push(1);
    for (i = 0; i < cw.length; i++) cw[i] = Math.max(0.2, parseFloat(cw[i]) || 1);
    for (i = 0; i < rh.length; i++) rh[i] = Math.max(0.2, parseFloat(rh[i]) || 1);
    el.colW = cw; el.rowH = rh;
    return { colW: cw, rowH: rh };
  }
  function tablePct(weights) {
    var sum = 0, i, out = [];
    for (i = 0; i < weights.length; i++) sum += weights[i];
    if (!(sum > 0)) sum = weights.length || 1;
    for (i = 0; i < weights.length; i++) out.push(weights[i] / sum * 100);
    return out;
  }
  // 单元格底色矩阵（空字符串 = 无自定义底色，跟随表头/透明）
  function tableBg(el) {
    tableCells(el);
    var g = Array.isArray(el.bgc) ? el.bgc : [];
    for (var r = 0; r < el.rows; r++) {
      if (!Array.isArray(g[r])) g[r] = [];
      g[r].length = el.cols;
      for (var c = 0; c < el.cols; c++) if (g[r][c] == null) g[r][c] = "";
    }
    g.length = el.rows;
    el.bgc = g;
    return g;
  }
  function tableSel(el) {
    var r = parseInt(el.selR, 10), c = parseInt(el.selC, 10);
    if (!(r >= 0 && r < el.rows)) r = 0;
    if (!(c >= 0 && c < el.cols)) c = 0;
    el.selR = r; el.selC = c;
    return { r: r, c: c };
  }
  function tableSetColPct(el, idx, pct) {
    tableWeights(el);
    var n = el.cols;
    if (n <= 1) { el.colW = [1]; return; }
    pct = clamp(pct, 5, 95);
    var w = el.colW.slice(), restSum = 0, i;
    for (i = 0; i < n; i++) if (i !== idx) restSum += w[i];
    for (i = 0; i < n; i++) {
      if (i === idx) w[i] = pct;
      else w[i] = restSum > 0 ? (w[i] / restSum) * (100 - pct) : (100 - pct) / (n - 1);
    }
    el.colW = w;
  }
  function tableSetRowPct(el, idx, pct) {
    tableWeights(el);
    var n = el.rows;
    if (n <= 1) { el.rowH = [1]; return; }
    pct = clamp(pct, 5, 95);
    var w = el.rowH.slice(), restSum = 0, i;
    for (i = 0; i < n; i++) if (i !== idx) restSum += w[i];
    for (i = 0; i < n; i++) {
      if (i === idx) w[i] = pct;
      else w[i] = restSum > 0 ? (w[i] / restSum) * (100 - pct) : (100 - pct) / (n - 1);
    }
    el.rowH = w;
  }
  // Excel 式缩放：只动这条线两侧的两列/两行，其它保持不动
  function tableResizeCol(el, idx, boundaryPct) {
    tableWeights(el);
    var cp = tablePct(el.colW);
    if (idx < 0 || idx >= el.cols - 1) return cp[idx] || 0;
    var pair = cp[idx] + cp[idx + 1];
    var minP = Math.min(8, pair / 2);
    var t = clamp(boundaryPct, minP, pair - minP);
    cp[idx] = t;
    cp[idx + 1] = pair - t;
    el.colW = cp;
    return t;
  }
  function tableResizeRow(el, idx, boundaryPct) {
    tableWeights(el);
    var rp = tablePct(el.rowH);
    if (idx < 0 || idx >= el.rows - 1) return rp[idx] || 0;
    var pair = rp[idx] + rp[idx + 1];
    var minP = Math.min(8, pair / 2);
    var t = clamp(boundaryPct, minP, pair - minP);
    rp[idx] = t;
    rp[idx + 1] = pair - t;
    el.rowH = rp;
    return t;
  }

  function tableInsertRow(el, at) {
    tableCells(el); tableWeights(el); tableBg(el);
    at = clamp(parseInt(at, 10) || 0, 0, el.rows);
    if (el.rows >= 30) return false;
    var blank = [];
    for (var i = 0; i < el.cols; i++) blank.push("");
    el.cells.splice(at, 0, blank.slice());
    el.bgc.splice(at, 0, blank.slice());
    var sum = 0, k;
    for (k = 0; k < el.rowH.length; k++) sum += el.rowH[k];
    el.rowH.splice(at, 0, el.rowH.length ? sum / el.rowH.length : 1);
    el.rows = el.rows + 1;
    el.selR = at;
    return true;
  }
  function tableDeleteRow(el, at) {
    tableCells(el); tableWeights(el); tableBg(el);
    if (el.rows <= 1) return false;
    at = clamp(parseInt(at, 10) || 0, 0, el.rows - 1);
    el.cells.splice(at, 1);
    el.bgc.splice(at, 1);
    el.rowH.splice(at, 1);
    el.rows = el.rows - 1;
    if (el.selR >= el.rows) el.selR = el.rows - 1;
    return true;
  }
  function tableInsertCol(el, at) {
    tableCells(el); tableWeights(el); tableBg(el);
    at = clamp(parseInt(at, 10) || 0, 0, el.cols);
    if (el.cols >= 12) return false;
    var r;
    for (r = 0; r < el.rows; r++) {
      el.cells[r].splice(at, 0, r === 0 && el.header ? ("列 " + (at + 1)) : "");
      el.bgc[r].splice(at, 0, "");
    }
    var sum = 0, k;
    for (k = 0; k < el.colW.length; k++) sum += el.colW[k];
    el.colW.splice(at, 0, el.colW.length ? sum / el.colW.length : 1);
    el.cols = el.cols + 1;
    el.selC = at;
    return true;
  }
  function tableDeleteCol(el, at) {
    tableCells(el); tableWeights(el); tableBg(el);
    if (el.cols <= 1) return false;
    at = clamp(parseInt(at, 10) || 0, 0, el.cols - 1);
    for (var r = 0; r < el.rows; r++) {
      el.cells[r].splice(at, 1);
      el.bgc[r].splice(at, 1);
    }
    el.colW.splice(at, 1);
    el.cols = el.cols - 1;
    if (el.selC >= el.cols) el.selC = el.cols - 1;
    return true;
  }
  // mode: cell / row / col / clearCell / clearAll
  function tableFillBg(el, mode, color) {
    tableBg(el);
    var s = tableSel(el), r, c;
    if (mode === "cell") el.bgc[s.r][s.c] = color;
    else if (mode === "clearCell") el.bgc[s.r][s.c] = "";
    else if (mode === "row") { for (c = 0; c < el.cols; c++) el.bgc[s.r][c] = color; }
    else if (mode === "col") { for (r = 0; r < el.rows; r++) el.bgc[r][s.c] = color; }
    else if (mode === "clearAll") {
      for (r = 0; r < el.rows; r++) for (c = 0; c < el.cols; c++) el.bgc[r][c] = "";
    }
  }
  function tableHtml(el, editable, markSel) {
    var cells = tableCells(el);
    var W = tableWeights(el);
    var bg = tableBg(el);
    var sel = tableSel(el);
    var fs0 = el.fontSize || 2.6;
    var color = el.color || "#1d2b3a";
    var bc = el.borderColor || "#8a94a3";
    var align = el.align || "center";
    var headBg = el.headerBg || "#d9dee6";
    var cp = tablePct(W.colW), rp = tablePct(W.rowH);
    var r, c;
    var out = '<table class="ed-table' + (editable ? " ed-table-edit" : "") + '" style="width:100%;height:100%;border-collapse:collapse;table-layout:fixed;font-size:' + fs0 + 'cqh;color:' + color + ';text-align:' + align + ';">';
    out += "<colgroup>";
    for (c = 0; c < el.cols; c++) out += '<col style="width:' + cp[c].toFixed(3) + '%">';
    out += "</colgroup>";
    for (r = 0; r < el.rows; r++) {
      out += '<tr style="height:' + rp[r].toFixed(3) + '%">';
      for (c = 0; c < el.cols; c++) {
        var isHead = el.header && r === 0;
        var txt = String(cells[r][c] == null ? "" : cells[r][c]);
        var cbg = bg[r][c] || (isHead ? headBg : "");
        var cellStyle = "border:1px solid " + bc + ";padding:0.35em 0.5em;overflow:hidden;word-break:break-word;vertical-align:middle;" +
          ((isHead || (el.headCol && c === 0)) ? "font-weight:800;" : "") + (cbg ? "background:" + cbg + ";" : "");
        var attrs = ' data-cell-r="' + r + '" data-cell-c="' + c + '" spellcheck="false"' + (editable ? ' contenteditable="true"' : "");
        var cls = (markSel && r === sel.r && c === sel.c) ? ' class="sel-cell"' : "";
        out += "<td" + cls + attrs + ' style="' + cellStyle + '">' + esc(txt) + "</td>";
      }
      out += "</tr>";
    }
    out += "</table>";
    return out;
  }

  function elMarkup(el, sel) {
    var isSel = sel.indexOf("selected") >= 0;
    var inner = "", styleExtra = "";
    if (el.type === "image") {
      // 双矩形裁剪模型：bx/by/bw/bh = 固定“原图框”；x/y/w/h = 裁剪窗口。
      // 旧数据无框字段时惰性归一化：框=窗口（原图完整显示、未裁剪）。
      if (el.bx == null) { el.bx = el.x; el.by = el.y; el.bw = el.w; el.bh = el.h; }
      var ix = (el.bx - el.x) / el.w * 100;
      var iy = (el.by - el.y) / el.h * 100;
      var iw = el.bw / el.w * 100;
      var ih = el.bh / el.h * 100;
      inner = el.src
        ? '<div class="img-clip" style="position:absolute;inset:0;overflow:hidden">' +
          '<div class="img-layer" style="position:absolute;left:' + ix + "%;top:" + iy + "%;width:" + iw + "%;height:" + ih + '%">' +
          '<img src="' + esc(el.src) + '" alt="" decoding="async" style="width:100%;height:100%;object-fit:contain;display:block;"></div>' +
          "</div>"
        : '<span class="ph-label">图片</span>';
    }
    else if (el.type === "text") {
      var enSize = el.enSize != null ? el.enSize : Math.round((el.fontSize || 3) * 0.62 * 10) / 10;
      var ls = (el.letterSpacing || 0) + "cqh";
      var lh = (el.lineHeight || 1.35);
      var lse = (el.letterSpacingEn != null ? el.letterSpacingEn : el.letterSpacing || 0) + "cqh";
      var lhe = (el.lineHeightEn != null ? el.lineHeightEn : el.lineHeight || 1.35);
      var zhStyle = "letter-spacing:" + ls + ";line-height:" + lh + ";";
      var enStyle = "font-size:" + enSize + "cqh;letter-spacing:" + lse + ";line-height:" + lhe + ";";
      var zhHtml = (el.zh && el.zh.trim() !== "") ? '<div class="ed-zh" style="' + zhStyle + '">' + esc(el.zh) + '</div>' : "";
      var enStyleFull = enStyle + (zhHtml ? "" : "margin-top:0;");
      inner = zhHtml + '<div class="ed-en" style="' + enStyleFull + '">' + esc(el.en || "") + "</div>";
      if (isSel && zhHtml) inner += '<div class="ed-font-drag" data-fontdrag="1" title="斜拉缩放中文字号（↑放大 ↓缩小）">⤢</div>';
    }
    else if (el.type === "rect")
      inner = "";
    else if (el.type === "button")
      inner = '<span class="ed-btn-label">' + esc(el.text || el.zh || "按钮") + "</span>";
    else if (el.type === "table")
      inner = '<div class="ed-table-wrap" style="position:absolute;inset:0;overflow:hidden">' + tableHtml(el, false, isSel) + "</div>" +
        (isSel ? '<div class="ed-table-hint" title="单击选格 · 双击改字 · 拖行列线调宽高">选 / 拖线调宽高</div>' : "");

    // 选中用虚线框表示；缩放方块改为透明（视觉不显示小框），但保留鼠标拖拽边缘缩放：四角等比、四边拉长/拉高
    var handles =
      '<div class="ed-handle h-nw" data-h="nw" title="等比缩放"></div>' +
      '<div class="ed-handle h-ne" data-h="ne" title="等比缩放"></div>' +
      '<div class="ed-handle h-sw" data-h="sw" title="等比缩放"></div>' +
      '<div class="ed-handle h-se" data-h="se" title="等比缩放"></div>' +
      '<div class="ed-handle h-n" data-h="n" title="拉高"></div>' +
      '<div class="ed-handle h-s" data-h="s" title="拉高"></div>' +
      '<div class="ed-handle h-e" data-h="e" title="拉宽"></div>' +
      '<div class="ed-handle h-w" data-h="w" title="拉宽"></div>';

    // 文字图层现在支持显式高度（来自回填或用户拖拽设定）；未设定时走自动高度，保持旧版外观
    var dim = (el.h != null) ? "height:" + el.h + "%;" : (el.type === "text" ? "" : "height:" + (el.h || 20) + "%;");
    var style = "left:" + (el.x || 0) + "%;top:" + (el.y || 0) + "%;width:" + (el.w || 20) + "%;" + dim;
    style += "z-index:" + (el.z || 0) + ";";
    if (el.rotate) style += "transform:rotate(" + el.rotate + "deg);";
    if (el.type === "text") {
      style += "font-size:" + (el.fontSize || 3) + "cqh;color:" + (el.color || "#1d2b3a") +
        ";font-weight:" + (el.weight || 400) + ";text-align:" + (el.align || "left") + ";";
    } else if (el.type === "rect") {
      style += "background:" + (el.bg || "#c9a24b") + ";border-radius:" + (el.radius || 0) + "px;";
    } else if (el.type === "button") {
      style += "background:" + (el.bg || "#c9a24b") + ";color:" + (el.color || "#1a1206") +
        ";font-size:" + (el.fontSize || 3) + "cqh;font-weight:700;text-align:center;border-radius:999px;display:flex;align-items:center;justify-content:center;";
    }
    return '<div class="ed-el ed-' + el.type + sel + '" data-id="' + esc(el.id) + '" data-type="' + el.type + '" style="' + style + '">' + inner + handles + "</div>";
  }

  function renderEditor() {
    var ed = $("editor");
    if (editingBrand) { renderBrandForm(ed); var eb0 = $("edProps"); if (eb0) eb0.innerHTML = ""; return; }
    var p = content.pages[selected];
    if (!p) { ed.innerHTML = "<p>请选择页面</p>"; renderProps(); return; }

    var tools = '<div class="ed-toolbar">' +
      '<span class="tlbl">插入</span>' +
      '<button class="mini" id="addTitle">+ 标题</button>' +
      '<button class="mini" id="addBody">+ 正文</button>' +
      '<button class="mini" id="addEn">+ 英文</button>' +
      '<button class="mini" id="addImg">+ 图片</button>' +
      '<button class="mini" id="addRect">+ 色块</button>' +
      '<button class="mini" id="addBtn">+ 按钮</button>' +
      '<button class="mini" id="addTable">+ 表格</button>' +
      '<button class="mini" id="addSpecTable" title="一键插入伞规格表（SIZE / FRAME / FABRIC / HANDLE / OPEN MODE / WEIGHT / SELLING POINTS）">＋ 伞规格表</button>' +
      '<label class="bg-lab">页面背景 <input type="color" id="bgColor" value="' + esc(p.bg || "#0d1b2a") + '"></label>' +
      '<button class="mini danger" id="delEl" disabled>删除选中</button>' +
      '<button class="mini" id="dupEl" disabled title="原地复制一份（Ctrl/⌘+D）">⎘ 原地复制</button>' +
      '<button class="mini" id="copyEl" disabled title="复制到剪贴板（Ctrl/⌘+C），可粘贴到任意页面">⧉ 复制</button>' +
      '<button class="mini" id="pasteEl" disabled title="剪贴板为空">📋 粘贴</button>' +
      '<span class="sp"></span>' +
      '<button class="mini" id="zoomOut" title="缩小">−</button>' +
      '<span id="zoomVal">' + Math.round(edZoom * 100) + '%</span>' +
      '<button class="mini" id="zoomIn" title="放大">＋</button>' +
      '<button class="mini" id="zoomFit">适应</button>' +
      '<span class="sp"></span>' +
      '<button class="mini" id="addSub" title="在当前栏目里追加一页（不占顶部目录）">＋ 本栏目加页</button>' +
      "</div>";

    var sorted = (p.elements || []).slice().sort(function (a, b) { return (a.z || 0) - (b.z || 0); });
    var elsHtml = sorted.map(function (el) {
      return elMarkup(el, isSelected(el.id) ? " selected" : "");
    }).join("");

    // 顶部目录占位条：与前端画册 #toc 一致，让排版时能看到目录实际占用的顶部区域，避免内容（如规格表首行）被压住
    var tocHtml = "";
    var _seenToc = {};
    (content.pages || []).forEach(function (pg, i) {
      var zh = pg.nav && pg.nav.zh;
      if (!zh || _seenToc[zh]) return;
      _seenToc[zh] = 1;
      var en = (pg.nav && pg.nav.en) || zh;
      var cur = (i === selected) ? " active" : "";
      tocHtml += '<div class="ed-toc-item' + cur + '"><span class="t-zh">' + esc(zh) + '</span><span class="t-en">' + esc(en) + '</span></div>';
    });
    tocHtml = '<div class="ed-toc">' + tocHtml + '</div>';

    var canvasW = Math.round(760 * edZoom);
    var canvas = '<div class="ed-canvas-wrap"><div class="ed-canvas" id="edCanvas" style="width:' + canvasW + 'px;max-width:none;background:' + esc(p.bg || "#0d1b2a") + '">' +
      elsHtml + tocHtml + '<div class="ed-guides" id="edGuides"></div>' +
      '</div></div>';

    ed.innerHTML = tools + canvas;

    bindCanvas();
    renderProps();
    backfillTextHeights();
    var hasSel2 = !!selectedElIds.length;
    var _d1 = $("delEl"), _d2 = $("dupEl");
    if (_d1) _d1.disabled = !hasSel2;
    if (_d2) _d2.disabled = !hasSel2;
    updateClipBtns();
  }

  function findEl(id) {
    var p = content.pages[selected];
    return (p.elements || []).filter(function (e) { return e.id === id; })[0] || null;
  }
  function elDom(id) { return document.querySelector('.ed-el[data-id="' + cssEsc(id) + '"]'); }
  function cssEsc(s) { return String(s).replace(/"/g, '\\"'); }

  function updateElDom(el, tableRefresh) {
    var d = elDom(el.id);
    if (!d) return;
    d.style.left = (el.x || 0) + "%";
    d.style.top = (el.y || 0) + "%";
    d.style.width = (el.w || 20) + "%";
    if (el.h != null) d.style.height = el.h + "%";
    d.style.zIndex = (el.z || 0);
    d.style.transform = el.rotate ? "rotate(" + el.rotate + "deg)" : "";
    // 图片：实时同步「裁剪窗口 vs 固定原图框」的几何关系。否则拖动裁剪边时外层框缩窄、内层原图百分比不刷新，
    // object-fit:cover 会把整张图塞进变窄的框 → 画面整体缩放（看起来四个边都在动）。补上后原图框恒定、只显隐被裁区域。
    if (el.type === "image") {
      if (el.bx == null) { el.bx = el.x; el.by = el.y; el.bw = el.w; el.bh = el.h; }
      var layer = d.querySelector(".img-layer");
      if (layer) {
        var ix = (el.bx - el.x) / el.w * 100;
        var iy = (el.by - el.y) / el.h * 100;
        var iw = el.bw / el.w * 100;
        var ih = el.bh / el.h * 100;
        layer.style.left = ix + "%";
        layer.style.top = iy + "%";
        layer.style.width = iw + "%";
        layer.style.height = ih + "%";
      }
    }
    if (el.type === "table" && tableRefresh) {
      var wrap = d.querySelector(".ed-table-wrap");
      if (wrap) wrap.innerHTML = tableHtml(el, false);
    }
  }

  // 文字图层此前是「自动高度」模型（el.h 为 null），无法用上下/四角手柄调节高度。
  // 这里在渲染后按元素自然高度回填 el.h，使旧画册视觉不变，同时让高度可拖拽。
  // 仅对 el.h == null 的文字回填（已设定或历史已回填的跳过），offsetHeight 不受旋转 transform 影响。
  function backfillTextHeights() {
    if (!canvasEl) return;
    var ch = canvasEl.clientHeight || canvasEl.offsetHeight;
    if (!ch) return;
    Array.prototype.slice.call(document.querySelectorAll(".ed-el.ed-text")).forEach(function (d) {
      var el = findEl(d.getAttribute("data-id"));
      if (!el || el.type !== "text" || el.h != null) return;
      var h = d.offsetHeight;
      if (!h) return;
      el.h = clamp(h / ch * 100, 2, 400);
      d.style.height = el.h + "%";
    });
  }

  function bindOneEl(d, el) {
    var tblNoDbl = 0;        // 刚点过表格行列线 → 抑制随后的 dblclick 进编辑
    var cellTap = { key: "", t: 0 };  // 单元格连点记录（pointerdown 阻止了原生 dblclick）
    d.addEventListener("pointerdown", function (e) {
      if (e.target.classList.contains("ed-handle")) return;
      if (e.target.classList.contains("ed-rot")) return;
      if (e.target.isContentEditable) return;
      // 表格单元格：pointerdown 里的 preventDefault 会吞掉原生 dblclick，
      // 所以在 380ms 内连点同一格时手动判定为「双击」并进入编辑（Excel 手感）
      if (el.type === "table") {
        var tdTap = e.target.closest ? e.target.closest("td[data-cell-r]") : null;
        if (tdTap) {
          var ck = "cell:" + tdTap.getAttribute("data-cell-r") + ":" + tdTap.getAttribute("data-cell-c");
          var nowT = Date.now();
          if ((cellTap.key === ck && nowT - cellTap.t < 380) || e.detail >= 2) {
            cellTap = { key: "", t: 0 };
            e.preventDefault(); e.stopPropagation();
            if (!isSelected(el.id)) { selectOnly(el.id); syncSelectionUI(); }
            setEditableTable(el, d, tdTap);
            return;
          }
          cellTap = { key: ck, t: nowT };
        }
      }
      e.preventDefault();
      // Ctrl/⌘ 或 Shift 点击：切换多选；普通点击且未选中则单选
      if (e.ctrlKey || e.metaKey || e.shiftKey) { toggleSelect(el.id); syncSelectionUI(); }
      else if (!isSelected(el.id)) { selectOnly(el.id); syncSelectionUI(); }
      startDrag(e, el, "move");
    });
    d.addEventListener("dblclick", function (e) {
      if (Date.now() < tblNoDbl) { e.preventDefault(); return; }
      if (el.type === "text") { e.preventDefault(); setEditable(el); }
      if (el.type === "table") { e.preventDefault(); setEditableTable(el, d); }
    });
    if (el.type === "table") {
      /* ===== Excel 手感：直接对着行列线拖 ===== */
      var TOL = 7;            // 线的命中半宽（px），线附近 ±7px 都能抓

      function tblEl() {
        var de = elDom(el.id) || d;
        var wrap = de.querySelector(".ed-table-wrap");
        return wrap ? wrap.querySelector("table") : null;
      }

      // 命中检测：返回 { kind:"col"|"row", idx, rect }（最后一条边=外框，交给元素缩放，不在此处理）
      function tblHit(e) {
        var table = tblEl();
        if (!table) return null;
        var rect = table.getBoundingClientRect();
        if (e.clientX < rect.left - TOL || e.clientX > rect.right + TOL ||
            e.clientY < rect.top - TOL || e.clientY > rect.bottom + TOL) return null;
        var trs = table.querySelectorAll("tr");
        if (!trs.length) return null;
        var tds0 = trs[0].querySelectorAll("td");
        var i, cr;
        for (i = 0; i < tds0.length - 1; i++) {
          cr = tds0[i].getBoundingClientRect();
          if (Math.abs(e.clientX - cr.right) <= TOL) return { kind: "col", idx: i, rect: rect };
        }
        for (i = 0; i < trs.length - 1; i++) {
          cr = trs[i].getBoundingClientRect();
          if (Math.abs(e.clientY - cr.bottom) <= TOL) return { kind: "row", idx: i, rect: rect };
        }
        return null;
      }

      // 参考线 + 数值提示（悬停就出现，拖的时候跟着走）
      var gLine = null, gTip = null;
      function guideEls() {
        if (!gLine) {
          gLine = document.createElement("div");
          gLine.className = "tb-guide";
          document.body.appendChild(gLine);
          gTip = document.createElement("div");
          gTip.className = "tb-tip";
          document.body.appendChild(gTip);
        }
      }
      function guideShow(hit, x, y, label) {
        guideEls();
        var r = hit.rect;
        if (hit.kind === "col") {
          gLine.style.cssText = "left:" + (x - 1) + "px;top:" + r.top + "px;width:3px;height:" + r.height + "px;";
        } else {
          gLine.style.cssText = "left:" + r.left + "px;top:" + (y - 1) + "px;width:" + r.width + "px;height:3px;";
        }
        gLine.style.display = "block";
        if (label) {
          gTip.textContent = label;
          gTip.style.display = "block";
          gTip.style.left = Math.round(x + 12) + "px";
          gTip.style.top = Math.round(y + 12) + "px";
        } else {
          gTip.style.display = "none";
        }
      }
      function guideHide() {
        if (gLine) gLine.style.display = "none";
        if (gTip) gTip.style.display = "none";
      }

      function markCell(td) {
        Array.prototype.slice.call(d.querySelectorAll("td[data-cell-r]")).forEach(function (x) {
          x.classList.toggle("sel-cell", x === td);
        });
      }

      // 只改「这一条线两侧」的两列/两行，其它保持不动（和 Excel 一致）
      function resizeCol(idx, boundaryPct) { return tableResizeCol(el, idx, boundaryPct); }
      function resizeRow(idx, boundaryPct) { return tableResizeRow(el, idx, boundaryPct); }
      // 轻量刷新（不重建 DOM，拖动时不闪、不丢焦点）
      function paintSizes() {
        var t = tblEl();
        if (!t) return;
        var cp = tablePct(el.colW), rp = tablePct(el.rowH);
        var cols = t.querySelectorAll("col"), trs = t.querySelectorAll("tr"), i;
        for (i = 0; i < cols.length && i < cp.length; i++) cols[i].style.width = cp[i].toFixed(3) + "%";
        for (i = 0; i < trs.length && i < rp.length; i++) trs[i].style.height = rp[i].toFixed(3) + "%";
      }

      var lastTap = { key: "", t: 0 };
      function autoFit(kind) {
        snapshot();
        if (kind === "col") el.colW = [];
        else el.rowH = [];
        tableWeights(el);
        guideHide();
        rebuildEl(el); renderProps(); markDirty();
      }

      // 悬停：变双箭头 + 亮出那条线
      d.addEventListener("pointermove", function (e) {
        if (e.target && e.target.isContentEditable) { d.style.cursor = ""; guideHide(); return; }
        var hit = tblHit(e);
        if (!hit) { d.style.cursor = ""; guideHide(); return; }
        d.style.cursor = hit.kind === "col" ? "col-resize" : "row-resize";
        guideShow(hit, e.clientX, e.clientY, "");
      });
      d.addEventListener("pointerleave", function () { guideHide(); });

      // 捕获阶段接管：命中线就拖线，绝不能把整块表格拖走
      d.addEventListener("pointerdown", function (e) {
        var hit = tblHit(e);
        if (!hit) return;
        e.preventDefault();
        e.stopPropagation();
        tblNoDbl = Date.now() + 600;

        // 双击这条线 = 均分（Excel 双击自适应的等价操作）
        var tapKey = hit.kind + ":" + hit.idx, now = Date.now();
        if ((lastTap.key === tapKey && now - lastTap.t < 380) || e.detail >= 2) {
          lastTap = { key: "", t: 0 };
          autoFit(hit.kind);
          return;
        }
        lastTap = { key: tapKey, t: now };

        if (!isSelected(el.id)) { selectOnly(el.id); syncSelectionUI(); }

        var td0 = e.target && e.target.closest ? e.target.closest("td[data-cell-r]") : null;
        if (td0) {
          el.selR = parseInt(td0.getAttribute("data-cell-r"), 10);
          el.selC = parseInt(td0.getAttribute("data-cell-c"), 10);
          markCell(td0);
        }

        var startX = e.clientX, startY = e.clientY, lastX = startX, lastY = startY;
        var moved = false, raf = 0, pick = hit;

        function apply() {
          raf = 0;
          var t = tblEl();
          if (!t) return;
          var r = t.getBoundingClientRect();
          if (pick.kind === "col") {
            var p = resizeCol(pick.idx, (lastX - r.left) / Math.max(1, r.width) * 100);
            paintSizes();
            guideShow({ kind: "col", rect: r }, r.left + r.width * p / 100, lastY, "列宽 " + Math.round(p) + "%");
          } else {
            var q = resizeRow(pick.idx, (lastY - r.top) / Math.max(1, r.height) * 100);
            paintSizes();
            guideShow({ kind: "row", rect: r }, lastX, r.top + r.height * q / 100, "行高 " + Math.round(q) + "%");
          }
          markDirty();
        }
        function onMove(ev) {
          if (ev.buttons === 0) { onUp(); return; }
          lastX = ev.clientX; lastY = ev.clientY;
          if (!moved) {
            if (Math.abs(ev.clientX - startX) <= 2 && Math.abs(ev.clientY - startY) <= 2) return;
            moved = true;
            snapshot();
          }
          if (!raf) raf = requestAnimationFrame(apply);
        }
        function onUp() {
          document.removeEventListener("pointermove", onMove);
          document.removeEventListener("pointerup", onUp);
          if (raf) { cancelAnimationFrame(raf); raf = 0; }
          guideHide();
          var nd = elDom(el.id);
          if (nd) nd.style.cursor = "";
          if (moved) { rebuildEl(el); renderProps(); markDirty(); }
        }
        document.addEventListener("pointermove", onMove);
        document.addEventListener("pointerup", onUp);
      }, true);

      // 普通单元格：单击选中（不阻止冒泡，仍可拖动整块表格）
      d.addEventListener("pointerdown", function (e) {
        var td = e.target && e.target.closest ? e.target.closest("td[data-cell-r]") : null;
        if (!td) return;
        var r0 = parseInt(td.getAttribute("data-cell-r"), 10);
        var c0 = parseInt(td.getAttribute("data-cell-c"), 10);
        var changed = (el.selR !== r0 || el.selC !== c0);
        el.selR = r0; el.selC = c0;
        markCell(td);
        if (changed) renderProps();
      });
    }


    Array.prototype.slice.call(d.querySelectorAll(".ed-handle")).forEach(function (h) {
      h.addEventListener("pointerdown", function (e) {
        e.preventDefault(); e.stopPropagation();
        startResize(e, el, h.getAttribute("data-h"));
      });
    });
    var rot = d.querySelector(".ed-rot");
    if (rot) rot.addEventListener("pointerdown", function (e) {
      e.preventDefault(); e.stopPropagation();
      startRotate(e, el);
    });
    var fd = d.querySelector(".ed-font-drag");
    if (fd) bindFontDrag(fd, el);
  }

  function bindCanvas() {
    canvasEl = $("edCanvas");
    Array.prototype.slice.call(canvasEl.querySelectorAll(".ed-el")).forEach(function (d) {
      var id = d.getAttribute("data-id");
      var el = findEl(id);
      if (el) bindOneEl(d, el);
    });
    canvasEl.addEventListener("pointerdown", startMarquee);
    $("addTitle").addEventListener("click", function () { addEl("title"); });
    $("addBody").addEventListener("click", function () { addEl("body"); });
    $("addEn").addEventListener("click", function () { addEl("en"); });
    $("addImg").addEventListener("click", function () {
      // 直接上传原始图片：点按钮即弹文件选择，选中后按原图真实比例插入（不再先建空框）
      pendingInsertImage = true;
      uploadTargetEl = null;
      var fi = $("fileInput"); if (fi) fi.click();
    });
    $("addRect").addEventListener("click", function () { addEl("rect"); });
    $("addBtn").addEventListener("click", function () { addEl("button"); });
    $("addTable").addEventListener("click", function () { addEl("table"); });
    $("addSpecTable").addEventListener("click", function () { addEl("specTable"); });
    $("bgColor").addEventListener("input", function () {
      content.pages[selected].bg = this.value;
      canvasEl.style.background = this.value;
      markDirty();
    });
    $("bgColor").addEventListener("pointerdown", function () { snapshot(); });
    var delBtn = $("delEl");
    if (delBtn) delBtn.addEventListener("click", function () { deleteEl(); });
    var dupBtn = $("dupEl");
    if (dupBtn) dupBtn.addEventListener("click", function () { dupEl(); });
    var copyBtn = $("copyEl");
    if (copyBtn) copyBtn.addEventListener("click", function () { copySel(); });
    var pasteBtn = $("pasteEl");
    if (pasteBtn) pasteBtn.addEventListener("click", function () { pasteEl(); });
    var zo = $("zoomOut"), zi = $("zoomIn"), zf = $("zoomFit");
    if (zo) zo.addEventListener("click", function () { edZoom = clamp(edZoom - 0.1, 0.4, 1.6); renderEditor(); });
    if (zi) zi.addEventListener("click", function () { edZoom = clamp(edZoom + 0.1, 0.4, 1.6); renderEditor(); });
    var addSub = $("addSub"); if (addSub) addSub.addEventListener("click", addSubPage);
    if (zf) zf.addEventListener("click", function () {
      var host = $("editor");
      var avail = (host ? host.clientWidth : 800) - 44;
      edZoom = clamp(avail / 760, 0.4, 1.4);
      renderEditor();
    });
  }

  /* ---------- 框选（整体多选） ---------- */
  function startMarquee(e) {
    if (e.target.closest(".ed-el")) return;
    if (e.target.closest(".ed-handle")) return;
    if (e.target.closest(".ed-rot")) return;
    e.preventDefault();
    var rect = canvasEl.getBoundingClientRect();
    var sx = e.clientX, sy = e.clientY;
    var box = document.createElement("div");
    box.className = "ed-marquee";
    canvasEl.appendChild(box);
    function mv(ev) {
      var x1 = Math.min(sx, ev.clientX), y1 = Math.min(sy, ev.clientY), x2 = Math.max(sx, ev.clientX), y2 = Math.max(sy, ev.clientY);
      box.style.left = (x1 - rect.left) + "px";
      box.style.top = (y1 - rect.top) + "px";
      box.style.width = (x2 - x1) + "px";
      box.style.height = (y2 - y1) + "px";
    }
    function up(ev) {
      document.removeEventListener("pointermove", mv);
      document.removeEventListener("pointerup", up);
      box.remove();
      var x1 = Math.min(sx, ev.clientX), y1 = Math.min(sy, ev.clientY), x2 = Math.max(sx, ev.clientX), y2 = Math.max(sy, ev.clientY);
      if (Math.abs(x2 - x1) < 4 && Math.abs(y2 - y1) < 4) { clearSelection(); syncSelectionUI(); return; }
      var ids = [];
      (content.pages[selected].elements || []).forEach(function (el) {
        var ex = rect.left + (el.x || 0) / 100 * rect.width;
        var ey = rect.top + (el.y || 0) / 100 * rect.height;
        var ew = (el.w || 20) / 100 * rect.width;
        var eh = (el.h || 20) / 100 * rect.height;
        if (ex < x2 && ex + ew > x1 && ey < y2 && ey + eh > y1) ids.push(el.id);
      });
      if (ids.length) { selectOnly(ids[ids.length - 1]); ids.forEach(function (id) { if (selectedElIds.indexOf(id) < 0) selectedElIds.push(id); }); }
      else clearSelection();
      syncSelectionUI();
    }
    document.addEventListener("pointermove", mv);
    document.addEventListener("pointerup", up);
  }

  /* ---------- 对齐辅助线 ---------- */
  function clearGuides() { var g = $("edGuides"); if (g) g.innerHTML = ""; }
  function showV(x) { var g = $("edGuides"); if (!g) return; var d = document.createElement("div"); d.className = "gv"; d.style.left = x + "%"; g.appendChild(d); }
  function showH(y) { var g = $("edGuides"); if (!g) return; var d = document.createElement("div"); d.className = "gh"; d.style.top = y + "%"; g.appendChild(d); }
  // 等距自动捕捉：拖动 E 时，让它与某邻居的间距自动等于该邻居与另一侧邻居的间距；或夹在两者间时两间距相等
  function applyEqualGuides(el, thX, thY) {
    var others = (content.pages[selected].elements || []).filter(function (o) { return o.id !== el.id; });
    var w = el.w || 20, h = el.h || 20;
    // ---- 水平 ----
    others.forEach(function (O) {
      var Ow = O.w || 20, OL = O.x || 0, OR = OL + Ow;
      var leftN = null, best = -1e9;
      others.forEach(function (P) { if (P.id === O.id) return; var Pr = (P.x || 0) + (P.w || 20); if (Pr <= OL + 1e-6 && Pr > best) { best = Pr; leftN = P; } });
      if (leftN) { var targetL = OR + (OL - best); if (Math.abs(el.x - targetL) <= thX) { el.x = targetL; showV(targetL); showV(OR); } }
      var rightN = null, bestR = 1e9;
      others.forEach(function (P) { if (P.id === O.id) return; var Pl = P.x || 0; if (Pl >= OR - 1e-6 && Pl < bestR) { bestR = Pl; rightN = P; } });
      if (rightN) { var targetR = OL - (bestR - OR); if (Math.abs((el.x + w) - targetR) <= thX) { el.x = targetR - w; showV(targetR); showV(OL); } }
    });
    var Ln = null, Lbest = -1e9, Rn = null, Rbest = 1e9;
    others.forEach(function (P) { var Pl = P.x || 0, Pr = Pl + (P.w || 20); if (Pr <= el.x + 1e-6 && Pr > Lbest) { Lbest = Pr; Ln = P; } if (Pl >= el.x + w - 1e-6 && Pl < Rbest) { Rbest = Pl; Rn = P; } });
    if (Ln && Rn) { var gL = el.x - Lbest, gR = Rbest - (el.x + w); if (Math.abs(gL - gR) <= thX * 1.5) { el.x += (gR - gL) / 2; showV(Lbest); showV(Rbest); } }
    // ---- 垂直 ----
    others.forEach(function (O) {
      var Oh = O.h || 20, OT = O.y || 0, OB = OT + Oh;
      var topN = null, best = -1e9;
      others.forEach(function (P) { if (P.id === O.id) return; var Pb = (P.y || 0) + (P.h || 20); if (Pb <= OT + 1e-6 && Pb > best) { best = Pb; topN = P; } });
      if (topN) { var targetT = OB + (OT - best); if (Math.abs(el.y - targetT) <= thY) { el.y = targetT; showH(targetT); showH(OB); } }
      var botN = null, bestB = 1e9;
      others.forEach(function (P) { if (P.id === O.id) return; var Pt = P.y || 0; if (Pt >= OB - 1e-6 && Pt < bestB) { bestB = Pt; botN = P; } });
      if (botN) { var targetB = OT - (bestB - OB); if (Math.abs((el.y + h) - targetB) <= thY) { el.y = targetB - h; showH(targetB); showH(OT); } }
    });
    var Tn = null, Tbest = -1e9, Bn = null, Bbest = 1e9;
    others.forEach(function (P) { var Pt = P.y || 0, Pb = Pt + (P.h || 20); if (Pb <= el.y + 1e-6 && Pb > Tbest) { Tbest = Pb; Tn = P; } if (Pt >= el.y + h - 1e-6 && Pt < Bbest) { Bbest = Pt; Bn = P; } });
    if (Tn && Bn) { var gT = el.y - Tbest, gB = Bbest - (el.y + h); if (Math.abs(gT - gB) <= thY * 1.5) { el.y += (gB - gT) / 2; showH(Tbest); showH(Bbest); } }
  }
  function applyGuides(el, rect) {
    clearGuides();
    // 吸附阈值：约 12px，且不小于画布宽/高的 1.5%，在大屏上也容易吸上（之前 7px 太紧，几乎要对齐像素才触发）
    var thX = Math.max(12 / rect.width * 100, 1.5);
    var thY = Math.max(12 / rect.height * 100, 1.5);
    var vRefs = [0, 50, 100], hRefs = [0, 50, 100];
    (content.pages[selected].elements || []).forEach(function (o) {
      if (o.id === el.id) return;
      var ow = o.w || 20, oh = o.h || 20, ox = o.x || 0, oy = o.y || 0;
      vRefs.push(ox, ox + ow / 2, ox + ow);          // 其它图层的 左/中/右 三条参考线
      hRefs.push(oy, oy + oh / 2, oy + oh);          // 其它图层的 上/中/下 三条参考线
    });
    var w = el.w || 20, h = el.h || 20;
    // 两轮吸附：每轮内每条边都按「当前 el 位置」实时重算，保证多个参考线能同时对齐
    for (var pass = 0; pass < 2; pass++) {
      for (var i = 0; i < 3; i++) {
        var eV = [el.x, el.x + w / 2, el.x + w];
        for (var j = 0; j < vRefs.length; j++) {
          if (Math.abs(eV[i] - vRefs[j]) <= thX) { el.x += (vRefs[j] - eV[i]); showV(vRefs[j]); break; }
        }
      }
      for (var k = 0; k < 3; k++) {
        var eH = [el.y, el.y + h / 2, el.y + h];
        for (var m = 0; m < hRefs.length; m++) {
          if (Math.abs(eH[k] - hRefs[m]) <= thY) { el.y += (hRefs[m] - eH[k]); showH(hRefs[m]); break; }
        }
      }
    }
    applyEqualGuides(el, thX, thY);   // 等距捕捉：间距自动对齐到相邻图层的相同间距
    // 图片原图可大于画布，允许自由定位/裁剪（不强行夹回画布内）；文字仍按画布夹取
    if (el.type === "image") {
      el.x = clamp(el.x, -el.w, 200);
      el.y = clamp(el.y, -el.h, 200);
    } else {
      el.x = clamp(el.x, 0, 100 - w);
      var maxY = (el.h == null) ? 100 : 100 - h; // 文字图层无固定高度，可一路拖到画布最底
      el.y = clamp(el.y, 0, maxY);
    }
    // 关键：applyGuides 改了 content 里的坐标，必须同步 DOM，否则屏幕上显示的是“未吸附”位置、
    // 而 content 存的是“吸附/夹取后”位置，两者不一致；切页/缩放/撤销触发整页重渲染时就会“弹回”。
    updateElDom(el);
  }

  /* ---------- 拖动（整体移动：多选同时移动） ---------- */
  function startDrag(e, el, mode) {
    var rect = canvasEl.getBoundingClientRect();
    var sx = e.clientX, sy = e.clientY;
    var group = isSelected(el.id) ? selectedElIds.slice() : [el.id];
    var orig = group.map(function (id) {
      var e2 = findEl(id);
      // 注意：文字图层没有固定 h（高度自适应），这里保留真实 h（无则 null），
      // 不要在 move 里把它当 20 去夹 y，否则文字永远到不了画布底部。
      return { id: id, x: e2 ? (e2.x || 0) : 0, y: e2 ? (e2.y || 0) : 0, w: e2 ? (e2.w || 20) : 20, h: e2 ? e2.h : null, bx: e2 ? e2.bx : null, by: e2 ? e2.by : null };
    });
    var single = group.length === 1;
    var begun = false;   // 是否已越过移动阈值：用于区分“纯点击”与“拖动”
    var axis = null;     // Shift 锁定的方向："x"=水平 / "y"=垂直
    function move(ev) {
      var tdx = ev.clientX - sx, tdy = ev.clientY - sy;
      if (!begun) {
        // 移动阈值：仅点击（位移 < 3px）不触发移动，也不写入撤销历史
        if (Math.abs(tdx) < 3 && Math.abs(tdy) < 3) return;
        begun = true;
        snapshot("drag:" + el.id);
      }
      // 首次拖动且按住 Shift：按当前主导方向锁定为水平或垂直
      if (ev.shiftKey && !axis) axis = Math.abs(tdx) >= Math.abs(tdy) ? "x" : "y";
      var dx = tdx / rect.width * 100;
      var dy = tdy / rect.height * 100;
      if (ev.shiftKey && axis === "x") dy = 0;          // 只水平
      else if (ev.shiftKey && axis === "y") dx = 0;     // 只垂直
      if (mode === "move") {
        orig.forEach(function (o) {
          var e2 = findEl(o.id); if (!e2) return;
          // 有固定高度（图片/色块/按钮）的按 100-h 夹住整块不出界；
          // 文字等无固定高度(h=null)的放开到画布底（y 上限 100），可自由下移到最底。
          // 图片原图可大于画布，允许自由定位（溢出画布两侧均可）；文字/色块等仍夹在画布内
          var maxX, maxY, loX, loY;
          if (e2.type === "image") { maxX = 200; maxY = 200; loX = -o.w; loY = -o.h; }
          else { maxX = 100 - (o.w || 0); maxY = (o.h == null) ? 100 : 100 - (o.h || 0); loX = 0; loY = 0; }
          e2.x = clamp(o.x + dx, loX, maxX);
          e2.y = clamp(o.y + dy, loY, maxY);
          if (e2.type === "image") {
            // 原图框随窗口同步平移，保持裁剪关系不变
            if (e2.bx == null) { e2.bx = o.x; e2.by = o.y; e2.bw = e2.w; e2.bh = e2.h; }
            e2.bx = (o.bx != null ? o.bx : o.x) + dx;
            e2.by = (o.by != null ? o.by : o.y) + dy;
          }
          updateElDom(e2);
        });
        if (single) applyGuides(el, rect);
      }
      syncSelectionUI();
    }
    function up() {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      if (begun) { if (!single) clearGuides(); markDirty(); }
    }
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
  }

  /* ---------- 缩放（四角=等比例，四边=自由比例；支持旋转坐标系） ---------- */
  function handleDir(h) {
    switch (h) {
      case "nw": return { x: -1, y: -1 };
      case "ne": return { x: 1, y: -1 };
      case "sw": return { x: -1, y: 1 };
      case "se": return { x: 1, y: 1 };
      case "n": return { x: 0, y: -1 };
      case "s": return { x: 0, y: 1 };
      case "e": return { x: 1, y: 0 };
      case "w": return { x: -1, y: 0 };
    }
    return { x: 1, y: 1 };
  }

  function startResize(e, el, handle) {
    snapshot("resize:" + el.id);
    var rect = canvasEl.getBoundingClientRect();
    var r = (el.rotate || 0) * Math.PI / 180;
    var cos = Math.cos(r), sin = Math.sin(r);
    var w0 = (el.w || 20), h0 = (el.h || 20);
    var isText = el.type === "text";
    var ccx = ((el.x || 0) + w0 / 2) / 100 * rect.width;
    var ccy = ((el.y || 0) + h0 / 2) / 100 * rect.height;
    var wPx = w0 / 100 * rect.width, hPx = h0 / 100 * rect.height;

    var hd = handleDir(handle);
    var ad = { x: -hd.x, y: -hd.y };
    var anchorLocal = { x: ad.x * wPx / 2, y: ad.y * hPx / 2 };
    var anchorAbs = {
      x: ccx + (anchorLocal.x * cos - anchorLocal.y * sin),
      y: ccy + (anchorLocal.x * sin + anchorLocal.y * cos)
    };
    var ratio = wPx / (hPx || 1);
    // 图片裁剪模型：① 拖角（斜拉）= 等比例缩放裁剪窗口（窗口宽高比不变，拉方框还是方框）；② 拖单边（左/右/上/下）= 自由裁剪，只动那条边
    var proportional = !isText && hd.x !== 0 && hd.y !== 0;

    function toLocal(px, py) {
      var dx = px - ccx, dy = py - ccy;
      return { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };
    }
    function mv(ev) {
      var L = toLocal(ev.clientX - rect.left, ev.clientY - rect.top);
      var newW = wPx, newH = hPx;
      if (proportional) {
        var lx = L.x - anchorLocal.x, ly = L.y - anchorLocal.y;
        newW = Math.max(Math.abs(lx), Math.abs(ly) * ratio);
        newH = newW / ratio;
      } else {
        // 文字与图片的边/角手柄：沿对应轴自由拉伸。
        // 文字图层此前被空分支跳过 height/y 写入，导致上下(n/s)手柄与四角的高度分量完全失效——现已修复。
        if (hd.x !== 0) newW = Math.abs(L.x - anchorLocal.x);
        if (hd.y !== 0) newH = Math.abs(L.y - anchorLocal.y);
      }
      newW = clamp(newW, 6 / 100 * rect.width, rect.width * 3);
      newH = clamp(newH, 6 / 100 * rect.height, rect.height * 3);
      // 表格：手感上很容易误拖到元素边框手柄（以为在拖列线），一旦变窄就再也看不见内容。
      // 这里兜住最小 12%，整表永远不会被拖成一条线；要更小请用右侧「重置整表尺寸」或宽度面板。
      if (el.type === "table") {
        newW = Math.max(newW, rect.width * 0.12);
        newH = Math.max(newH, rect.height * 0.12);
      }
      var na = { x: ad.x * newW / 2, y: ad.y * newH / 2 };
      var ncx = anchorAbs.x - (na.x * cos - na.y * sin);
      var ncy = anchorAbs.y - (na.x * sin + na.y * cos);
      el.w = clamp(newW / rect.width * 100, 2, 400);
      var cxp = ncx / rect.width * 100;
      el.x = clamp(cxp - el.w / 2, -100, 200);
      // 所有图层（含文字）都写入高度与纵向位置
      el.h = clamp(newH / rect.height * 100, 2, 400);
      var cyp = ncy / rect.height * 100;
      el.y = clamp(cyp - el.h / 2, -100, 200);
      if (el.type === "image") {
        if (el.imgLock && proportional) {
          // 整体等比缩放：原图框始终跟随裁剪窗口，整图完整显示并等比缩放（拖角时）
          el.bx = el.x; el.by = el.y; el.bw = el.w; el.bh = el.h;
        } else {
          // 自由裁剪：窗口必须落在原图框内（拉哪边裁哪边，框固定不动）
          if (el.bx == null) { el.bx = el.x; el.by = el.y; el.bw = el.w; el.bh = el.h; }
          var maxX = el.bx + el.bw - el.w, maxY = el.by + el.bh - el.h;
          el.x = maxX >= el.bx ? clamp(el.x, el.bx, maxX) : el.bx + (el.bw - el.w) / 2;
          el.y = maxY >= el.by ? clamp(el.y, el.by, maxY) : el.by + (el.bh - el.h) / 2;
        }
      }
      updateElDom(el);
      applyGuides(el, rect);
    }
    function up() {
      document.removeEventListener("pointermove", mv);
      document.removeEventListener("pointerup", up);
      clearGuides(); markDirty();
    }
    document.addEventListener("pointermove", mv);
    document.addEventListener("pointerup", up);
  }

  /* ---------- 旋转（顶部手柄） ---------- */
  function startRotate(e, el) {
    snapshot("rotate:" + el.id);
    var rect = canvasEl.getBoundingClientRect();
    var ccx = rect.left + ((el.x || 0) + (el.w || 20) / 2) / 100 * rect.width;
    var ccy = rect.top + ((el.y || 0) + (el.h || 20) / 2) / 100 * rect.height;
    function mv(ev) {
      var dx = ev.clientX - ccx, dy = ev.clientY - ccy;
      var ang = Math.atan2(dy, dx) * 180 / Math.PI + 90;
      el.rotate = Math.round(((ang % 360) + 360) % 360);
      updateElDom(el);
    }
    function up() { document.removeEventListener("pointermove", mv); document.removeEventListener("pointerup", up); markDirty(); }
    document.addEventListener("pointermove", mv);
    document.addEventListener("pointerup", up);
  }

  /* ---------- 图片取景：框尺寸不变，拖动内部画面自由定位（object-position 平移） ---------- */
  function imageOverflow(img, cw, ch, scale) {
    if (scale == null) scale = 1;
    if (!img || !img.naturalWidth) return { x: cw * scale, y: ch * scale }; // 图片未加载时退化为整宽映射
    var nw = img.naturalWidth, nh = img.naturalHeight;
    var coverScale = Math.max(cw / nw, ch / nh);
    // 实际渲染尺寸 = 原图 × coverScale × 缩放；溢出量 = 实际渲染尺寸 − 框尺寸（<0 视为 0，表示已完整显示、无裁剪）
    return { x: Math.max(nw * coverScale * scale - cw, 0.0001), y: Math.max(nh * coverScale * scale - ch, 0.0001) };
  }
  function applyPos(el, d) {
    if (!d) d = elDom(el.id);
    if (!d) return;
    var img = d.querySelector("img");
    if (!img) return;
    var sc = el.scale == null ? 1 : el.scale;
    var op = (el.ox == null ? 50 : el.ox) + "% " + (el.oy == null ? 50 : el.oy);
    img.style.objectPosition = op;
    img.style.transform = "scale(" + sc + ")";
    img.style.transformOrigin = op;
  }
  function updatePanUI(el) {
    var a = $("fOx"), b = $("fOy"), c = $("fScale");
    if (a) a.value = Math.round(el.ox == null ? 50 : el.ox);
    if (b) b.value = Math.round(el.oy == null ? 50 : el.oy);
    if (c) c.value = Number((el.scale == null ? 1 : el.scale).toFixed(2));
  }
  function startPan(e, el) {
    snapshot("pan:" + el.id);
    var d = elDom(el.id); if (!d) return;
    var img = d.querySelector("img");
    var rect = d.getBoundingClientRect();
    var sc = el.scale == null ? 1 : el.scale;
    var ov = imageOverflow(img, rect.width, rect.height, sc);
    var sx = e.clientX, sy = e.clientY;
    var x0 = el.ox == null ? 50 : el.ox;
    var y0 = el.oy == null ? 50 : el.oy;
    function mv(ev) {
      var dx = ev.clientX - sx, dy = ev.clientY - sy;
      el.ox = clamp(x0 + (ov.x > 0 ? -dx * 100 / ov.x : 0), 0, 100);
      el.oy = clamp(y0 + (ov.y > 0 ? -dy * 100 / ov.y : 0), 0, 100);
      applyPos(el, d);
      updatePanUI(el);
    }
    function up() {
      document.removeEventListener("pointermove", mv);
      document.removeEventListener("pointerup", up);
      markDirty();
    }
    document.addEventListener("pointermove", mv);
    document.addEventListener("pointerup", up);
  }

  // 伞规格表预设：7 行 2 列（左=字段名，右=填内容），末行「SELLING POINTS（必填）」加高+高亮
  function newSpecTable() {
    var labels = ["SIZE", "FRAME", "FABRIC", "HANDLE", "OPEN MODE", "WEIGHT", "SELLING POINTS（必填）"];
    var cells = [], bgc = [];
    for (var i = 0; i < labels.length; i++) {
      cells.push([labels[i], ""]);
      bgc.push(i === labels.length - 1 ? ["#f8e7bb", "#fffaf0"] : ["#eef2f7", "#ffffff"]);
    }
    return {
      id: uid(), type: "table",
      rows: labels.length, cols: 2,
      cells: cells,
      header: false,       // 不启用「首行表头」
      headCol: true,       // 首列（字段名）加粗
      fontSize: 2.6,
      color: "#1d2b3a",
      borderColor: "#c3cbd6",
      headerBg: "#eef2f7",
      align: "left",
      colW: [1, 1.95],                    // 字段名列 ≈ 33.9%，内容列 ≈ 66.1%
      rowH: [1, 1, 1, 1, 1, 1, 2.4],      // 卖点行加高，方便写多条
      bgc: bgc,
      selR: 0, selC: 1,
      x: 50, y: 8, w: 45, h: 84
    };
  }

  function addEl(type) {
    snapshot();
    var el;
    if (type === "image") el = { id: uid(), type: "image", src: "", x: 35, y: 35, w: 30, h: 30, scale: 1 };
    else if (type === "rect") el = { id: uid(), type: "rect", bg: "#c9a24b", x: 20, y: 30, w: 30, h: 40 };
    else if (type === "button") el = { id: uid(), type: "button", text: "了解更多", link: "", bg: "#c9a24b", color: "#1a1206", x: 38, y: 42, w: 24, h: 8, fontSize: 3 };
    else if (type === "table") el = { id: uid(), type: "table", rows: 3, cols: 3, cells: [["表头1","表头2","表头3"],["","",""],["","",""]], header: true, fontSize: 2.6, color: "#1d2b3a", borderColor: "#8a94a3", headerBg: "#d9dee6", align: "center", x: 25, y: 35, w: 50, h: 30 };
    else if (type === "specTable") el = newSpecTable();
    else if (type === "title") el = { id: uid(), type: "text", zh: "双击编辑标题", en: "EDIT TITLE", x: 30, y: 30, w: 40, fontSize: 6, enSize: 3.7, color: "#1d2b3a", weight: 800, align: "left", lineHeight: 1.35, letterSpacing: 0 };
    else if (type === "body") el = { id: uid(), type: "text", zh: "双击编辑正文", en: "", x: 30, y: 44, w: 40, fontSize: 2.4, color: "#37474f", weight: 400, align: "left", lineHeight: 1.5, letterSpacing: 0.2 };
    else if (type === "en") el = { id: uid(), type: "text", zh: "", en: "Double-click to edit", x: 30, y: 44, w: 40, fontSize: 2.4, enSize: 1.6, color: "#37474f", weight: 400, align: "left", lineHeight: 1.35, letterSpacing: 0 };
    else el = { id: uid(), type: "text", zh: "双击编辑文字", en: "Double-click to edit", x: 30, y: 35, w: 40, fontSize: 4, color: "#1d2b3a", weight: 600, align: "left" };
    if (!content.pages[selected].elements) content.pages[selected].elements = [];
    content.pages[selected].elements.push(el);
    selectOnly(el.id);
    markDirty(); renderEditor();
  }

  // 直接插入一张原始图片：按图片真实宽高比设置裁剪框尺寸（保持不变形），默认完整显示、居中放置
  function insertImageElement(dataUrl, nw, nh) {
    snapshot();
    var rect = canvasEl ? canvasEl.getBoundingClientRect() : null;
    var cw = (rect && rect.width) ? rect.width : 1600;
    var ch = (rect && rect.height) ? rect.height : 900;
    var w, h;
    if (nw > 0 && nh > 0) {
      // 保持原图真实宽高比，整张图完整放进画布（contain 适配：不裁切、不溢出、不变形），居中放置
      var scale = Math.min(cw / nw, ch / nh);   // 让完整原图落在画布内的最大缩放因子（像素级）
      w = nw * scale / cw * 100;
      h = nh * scale / ch * 100;
    } else { w = 60; h = 45; }
    var bx0 = (100 - w) / 2, by0 = (100 - h) / 2;   // 居中放置（完整显示原图，不裁剪）
    var el = {
      id: uid(), type: "image", src: dataUrl,
      x: bx0, y: by0, w: w, h: h,            // 裁剪窗口（初始=原图框，完整显示原图）
      bx: bx0, by: by0, bw: w, bh: h,        // 固定原图框：拉哪条边裁哪边，框不动
      imgLock: true                          // 默认整体等比缩放：拖角整体缩放、面板宽高联动等比（关锁则自由裁剪）
    };
    if (!content.pages[selected].elements) content.pages[selected].elements = [];
    content.pages[selected].elements.push(el);
    selectOnly(el.id);
    markDirty(); renderEditor();
  }

  function deleteEl() {
    if (!selectedElIds.length) return;
    snapshot();
    var p = content.pages[selected];
    p.elements = (p.elements || []).filter(function (e) { return selectedElIds.indexOf(e.id) < 0; });
    clearSelection();
    markDirty(); renderEditor();
  }

  /* ---------- 跨页复制 / 粘贴 ---------- */
  function toastTip(msg, ok) {
    var t = document.getElementById("edToast");
    if (!t) {
      t = document.createElement("div");
      t.id = "edToast";
      t.className = "ed-toast";
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.style.borderColor = ok === false ? "#a33" : "#2b7fff";
    t.classList.add("on");
    clearTimeout(toastTip._tm);
    toastTip._tm = setTimeout(function () { t.classList.remove("on"); }, 2000);
  }

  function updateClipBtns() {
    var c = document.getElementById("copyEl");
    var pa = document.getElementById("pasteEl");
    var has = !!selectedElIds.length;
    if (c) c.disabled = !has;
    if (pa) {
      pa.disabled = !elClip.length;
      pa.classList.toggle("clip-ready", !!elClip.length);
      pa.title = elClip.length
        ? "粘贴到当前页（剪贴板里 " + elClip.length + " 个元素，可反复粘贴到任意页面）"
        : "剪贴板为空：先选中元素点「复制」";
    }
  }

  // 复制选中元素到剪贴板（不生成副本）
  function copySel() {
    if (!selectedElIds.length) { toastTip("先选中要复制的元素", false); return; }
    var p = content.pages[selected];
    if (!p) return;
    var arr = [];
    selectedElIds.forEach(function (id) {
      var el = (p.elements || []).filter(function (e) { return e.id === id; })[0];
      if (el) arr.push(JSON.parse(JSON.stringify(el)));
    });
    if (!arr.length) { toastTip("没抓到可复制的元素", false); return; }
    elClip = arr;
    elClipPageId = p.id;
    try { localStorage.setItem(CLIP_LS, JSON.stringify({ pageId: p.id, els: arr, t: Date.now() })); } catch (e) {}
    var kinds = arr.map(function (e) { return e.type === "table" ? "表格" : (e.type === "image" ? "图片" : (e.type === "text" ? "文字" : "元素")); });
    var uniq = kinds.filter(function (v, i) { return kinds.indexOf(v) === i; }).join("+");
    toastTip("已复制 " + arr.length + " 个元素（" + uniq + "）→ 切到目标页点「粘贴」", true);
    updateClipBtns();
  }

  // 把剪贴板内容粘贴到当前页
  function pasteEl() {
    if (!elClip.length) { toastTip("剪贴板是空的，先选中元素点「复制」", false); return; }
    var p = content.pages[selected];
    if (!p) return;
    snapshot();
    if (!p.elements) p.elements = [];
    var maxZ = 0;
    p.elements.forEach(function (e) { if ((e.z || 0) > maxZ) maxZ = e.z || 0; });
    var newIds = [];
    elClip.forEach(function (src) {
      var c = JSON.parse(JSON.stringify(src));
      c.id = uid();
      c.z = ++maxZ;
      // 原位落点：粘贴保持原始坐标（跨页版式天然对齐，表格还在原来那半边），粘完全部选中可直接拖走
      c.x = clamp((c.x || 0), 0, 100);
      c.y = clamp((c.y || 0), 0, 100);
      delete c.selR; delete c.selC;      // 粘过来不要带着「选中格」蓝框
      p.elements.push(c);
      newIds.push(c.id);
    });
    clearSelection();
    newIds.forEach(function (id) { selectedElIds.push(id); });
    markDirty();
    renderEditor();
    toastTip("已粘贴 " + newIds.length + " 个元素到「" + (p.nav && p.nav.zh ? p.nav.zh : (p.title || "当前页")) + "」", true);
  }

  function dupEl() {
    if (!selectedElIds.length) return;
    snapshot();
    var p = content.pages[selected];
    var maxZ = 0;
    p.elements.forEach(function (e) { if ((e.z || 0) > maxZ) maxZ = e.z; });
    var newIds = [];
    selectedElIds.forEach(function (id) {
      var el = findEl(id);
      if (!el) return;
      var c = JSON.parse(JSON.stringify(el));
      c.id = uid();
      c.z = maxZ + 1;
      // 副本与原件完全同位（偏移 0、坐标原样），原件位置绝不移动；拖动副本即可分离，原件原样留在原位。
      // 注意：文字图层没有固定 h（高度自适应），旧逻辑用 h=20 去夹 y，会导致 y>80 的文案被错误上移；
      // 原件本身已在画布内，直接保留原坐标即可保证“复制后位置分毫不差”，互不干扰其它图层。
      c.x = clamp(c.x || 0, 0, 100);
      c.y = clamp(c.y || 0, 0, 100);
      p.elements.push(c);
      newIds.push(c.id);
      // 直接把副本节点插入画布，不重建整块画布，避免其它图层被重新排版（杜绝“复制时其它层位移”）。
      // bindOneEl 会一并绑定缩放/旋转/斜拉手柄，行为与原完整渲染一致。
      if (canvasEl) {
        var holder = document.createElement("div");
        holder.innerHTML = elMarkup(c, " selected");
        var node = holder.firstElementChild;
        var guides = canvasEl.querySelector(".ed-guides");
        if (guides) canvasEl.insertBefore(node, guides); else canvasEl.appendChild(node);
        bindOneEl(node, c);
      }
    });
    if (!canvasEl) { clearSelection(); newIds.forEach(function (nid) { selectedElIds.push(nid); }); markDirty(); renderEditor(); return; }
    clearSelection();
    newIds.forEach(function (nid) { selectedElIds.push(nid); });
    syncSelectionUI();
    clearGuides();
    markDirty();
  }

  // 在当前栏目里追加一页（不带 nav，不占顶部目录，直接归到当前栏目）
  function addSubPage() {
    var p = content.pages[selected];
    if (!p) return;
    var cat = categoryOf(selected) || (p.nav && p.nav.zh) || "未分类";
    snapshot();
    var last = selected;
    for (var j = selected; j < content.pages.length; j++) {
      if (categoryOf(j) === cat) last = j; else break;
    }
    var sub = {
      id: uid(), type: "sub", section: cat, title: cat + "（内页）",
      bg: p.bg || "#0f1a26",
      elements: [
        { id: uid(), type: "image", src: "", x: 6, y: 12, w: 44, h: 76 },
        { id: uid(), type: "image", src: "", x: 52, y: 12, w: 44, h: 76 }
      ]
    };
    content.pages.splice(last + 1, 0, sub);
    selected = last + 1; editingBrand = false; clearSelection();
    markDirty(); renderAll();
  }

  function rebuildEl(el) {
    var d = elDom(el.id);
    if (!d) return;
    var sel = isSelected(el.id) ? " selected" : "";
    d.outerHTML = elMarkup(el, sel);
    var nd = elDom(el.id);
    if (nd) bindOneEl(nd, el);
  }

  /* ---------- 层级 ---------- */
  function zOf(el) { return el.z || 0; }
  function layer(op) {
    var id = primaryId();
    if (!id) return;
    var el = findEl(id);
    if (!el) return;
    var arr = content.pages[selected].elements || [];
    var maxZ = arr.reduce(function (m, e) { return Math.max(m, zOf(e)); }, 0);
    var minZ = arr.reduce(function (m, e) { return Math.min(m, zOf(e)); }, 0);
    snapshot();
    if (op === "front") el.z = maxZ + 1;
    else if (op === "back") el.z = minZ - 1;
    else if (op === "up") el.z = zOf(el) + 1;
    else if (op === "down") el.z = zOf(el) - 1;
    markDirty(); renderEditor();
  }

  /* ---------- 双击内联编辑 ---------- */

  function setEditableTable(el, d, focusTd) {
    if (!d) d = elDom(el.id);
    if (!d) return;
    tableCells(el);
    var tds = d.querySelectorAll("td[data-cell-r]");
    if (!tds.length) { rebuildEl(el); d = elDom(el.id); tds = d ? d.querySelectorAll("td[data-cell-r]") : []; }
    snapshot();
    Array.prototype.slice.call(tds).forEach(function (td) {
      td.contentEditable = "true";
      td.classList.add("editing");
      if (td.__tbound) return;
      td.__tbound = true;
      td.addEventListener("input", function () {
        var r = parseInt(td.getAttribute("data-cell-r"), 10);
        var c = parseInt(td.getAttribute("data-cell-c"), 10);
        if (!Array.isArray(el.cells)) el.cells = [];
        if (!Array.isArray(el.cells[r])) el.cells[r] = [];
        el.cells[r][c] = td.innerText;
        markDirty();
      });
      td.addEventListener("blur", function () { td.contentEditable = "false"; td.classList.remove("editing"); markDirty(); });
      td.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.preventDefault(); td.blur(); } });
    });
    if (focusTd && focusTd.focus) focusTd.focus();
    else if (tds.length) tds[0].focus();
  }

  function setEditable(el) {
    var d = elDom(el.id);
    if (!d) return;
    snapshot();
    var zh = d.querySelector(".ed-zh"), en = d.querySelector(".ed-en");
    [zh, en].forEach(function (node) {
      if (!node) return;
      node.contentEditable = "true";
      node.classList.add("editing");
      node.addEventListener("input", function () {
        if (node === zh) el.zh = node.innerText; else el.en = node.innerText;
        markDirty();
      });
      node.addEventListener("blur", function () {
        node.contentEditable = "false";
        node.classList.remove("editing");
        markDirty();
      });
      node.addEventListener("keydown", function (e) {
        if (e.key === "Escape") { e.preventDefault(); node.blur(); }
      });
    });
    if (zh) zh.focus();
  }

  function renderProps() {
    var id = primaryId();
    var el = id ? findEl(id) : null;
    var box = $("edProps");
    if (!el || !box) {
      if (box) box.innerHTML = '<p class="hint">点击画布中的元素进行编辑；<b>Ctrl/⌘+点击</b>或<b>Shift+点击</b>或<b>在空白处拖拽框选</b>可多选，多选后拖动即可<b>整体移动</b>。双击文字可直接在画布上修改。</p>';
      return;
    }
    var html = "";
    if (selectedElIds.length > 1) html += '<p class="hint sel-count">已选中 ' + selectedElIds.length + ' 个元素，拖动即可整体移动；以下修改作用于当前主元素。</p>';

    /* 层级 */
    html += '<div class="layer-row"><span class="lbl">图层：</span>' +
      '<button class="mini" data-layer="up" title="上移一层">⬆ 上一层</button>' +
      '<button class="mini" data-layer="down" title="下移一层">⬇ 下一层</button>' +
      '<button class="mini" data-layer="front" title="置于顶层">🔝 置顶</button>' +
      '<button class="mini" data-layer="back" title="置于底层">🔻 置底</button></div>';

    if (el.type === "image") {
      html += '<div class="field"><label>图片地址（外链网址，分享短链更稳定）</label>' +
        '<input type="text" id="fSrc" value="' + esc(el.src) + '" placeholder="https://...jpg"></div>' +
        '<div class="img-actions"><button class="mini" id="fUpload">本地上传</button><button class="mini" id="fClear">清除图片</button></div>' +
        '<p class="hint">本地上传会转成内嵌数据，文件变大；用于转发短链请改用外链网址。</p>';
      html += '<div class="sub-block"><div class="sb-head"><span>裁剪（原图框固定，拖动四边/四角裁哪边）</span>' +
        '<span class="sb-actions"><button class="mini" id="fUncrop">重置裁剪</button></span></div>' +
        '<p class="hint">直接拖动图片<b>左/右/上/下边或四角</b>即可裁剪：拉哪条边就裁掉哪一边，原图框本身不动。框内即保留区域，所见即所得；点「重置裁剪」可恢复完整原图。<br>右侧「🔒等比 / 🔓自由」锁：<b>等比</b>=拖角整体缩放整图、宽高联动等比；<b>自由</b>=拉哪边裁哪边（新图默认等比）。</p></div>';
    } else if (el.type === "text") {
      if (el.zh) html += '<div class="field"><label>中文文字（也可双击画布直接改）</label><textarea id="fZh">' + esc(el.zh) + "</textarea></div>";
      if (el.en) html += '<div class="field"><label>英文文字</label><textarea id="fEn">' + esc(el.en) + "</textarea></div>";
      var enSizeDef = el.enSize != null ? el.enSize : Math.round((el.fontSize || 3) * 0.62 * 10) / 10;
      if (el.zh) html += '<div class="row">' +
        '<div class="field"><label>中文字号（画布高度 %）· 可斜拉缩放</label>' +
        '<div class="fs-drag-wrap"><input type="number" step="0.2" min="1" max="20" id="fSize" value="' + (el.fontSize || 3) + '">' +
        '<span class="fs-drag" id="fFontDrag" title="按住斜拉缩放中文字号（↑放大 ↓缩小）">⤢</span></div></div>' +
        '<div class="field"><label>颜色</label><input type="color" id="fColor" value="' + esc(el.color || "#1d2b3a") + '"></div>' +
        "</div>";
      else html += '<div class="row"><div class="field"><label>颜色</label><input type="color" id="fColor" value="' + esc(el.color || "#1d2b3a") + '"></div></div>';
      if (el.en) html += '<div class="row">' +
        '<div class="field"><label>英文字号（画布高度 %）· 可斜拉缩放</label>' +
        '<div class="fs-drag-wrap"><input type="number" step="0.2" min="0.5" max="20" id="fEnSize" value="' + enSizeDef + '">' +
        '<span class="fs-drag" id="fEnFontDrag" title="按住斜拉缩放英文字号（↑放大 ↓缩小）">⤢</span></div></div>' +
        '<div class="field"><label>英文行距/留白</label><span class="muted-tip">与中文独立，互不联动</span></div>' +
        "</div>";
      html += '<div class="row">' +
        '<div class="field"><label>字重</label><select id="fWeight"><option value="400">常规</option><option value="600">中粗</option><option value="800">特粗</option></select></div>' +
        '<div class="field"><label>对齐</label><select id="fAlign"><option value="left">左对齐</option><option value="center">居中</option><option value="right">右对齐</option><option value="justify">两端对齐</option></select></div>' +
        "</div>";
      if (el.zh) html += '<div class="row">' +
        '<div class="field"><label>中文字距（画布高度 %，可负，0=默认）</label><input type="number" step="0.1" min="-1" max="6" id="fLetter" value="' + (el.letterSpacing || 0) + '"></div>' +
        '<div class="field"><label>中文行距（倍数，1.35=默认）</label><input type="number" step="0.05" min="1" max="2.5" id="fLine" value="' + (el.lineHeight || 1.35) + '"></div>' +
        "</div>";
      if (el.en) html += '<div class="row">' +
        '<div class="field"><label>英文字距（留空=与中文一致）</label><input type="number" step="0.1" min="-1" max="6" id="fLetterEn" value="' + (el.letterSpacingEn != null ? el.letterSpacingEn : "") + '"></div>' +
        '<div class="field"><label>英文行距（留空=与中文一致）</label><input type="number" step="0.05" min="1" max="2.5" id="fLineEn" value="' + (el.lineHeightEn != null ? el.lineHeightEn : "") + '"></div>' +
        "</div>";
      setTimeout(function () { var w = $("fWeight"); if (w) w.value = String(el.weight || 400); var a = $("fAlign"); if (a) a.value = el.align || "left"; }, 0);
    } else if (el.type === "rect") {
      html += '<div class="field"><label>填充颜色</label><input type="color" id="fBg" value="' + esc(el.bg || "#c9a24b") + '"></div>' +
        '<div class="field"><label>圆角（px）</label><input type="number" step="1" min="0" max="200" id="fRadius" value="' + (el.radius || 0) + '"></div>';
    } else if (el.type === "button") {
      html += '<div class="field"><label>按钮文字</label><input type="text" id="fText" value="' + esc(el.text || el.zh || "") + '"></div>' +
        '<div class="field"><label>点击跳转链接（留空则不跳转）</label><input type="text" id="fLink" value="' + esc(el.link || "") + '" placeholder="https://..."></div>' +
        '<div class="row">' +
        '<div class="field"><label>背景色</label><input type="color" id="fBg" value="' + esc(el.bg || "#c9a24b") + '"></div>' +
        '<div class="field"><label>文字色</label><input type="color" id="fColor" value="' + esc(el.color || "#1a1206") + '"></div>' +
        "</div>" +
        '<div class="field"><label>字号（画布高度 %）· 可斜拉缩放</label>' +
        '<div class="fs-drag-wrap"><input type="number" step="0.2" min="1" max="20" id="fSize" value="' + (el.fontSize || 3) + '">' +
        '<span class="fs-drag" id="fFontDrag" title="按住斜拉缩放字号（↑放大 ↓缩小）">⤢</span></div></div>';
    } else if (el.type === "table") {
      tableCells(el); tableWeights(el); tableBg(el);
      var ts = tableSel(el);
      var cp = tablePct(el.colW), rp = tablePct(el.rowH);
      var curBg = el.bgc[ts.r][ts.c] || ((el.header && ts.r === 0) ? (el.headerBg || "#d9dee6") : "#ffffff");
      html += '<div class="row">' +
        '<div class="field"><label>行数（1-30）</label><input type="number" step="1" min="1" max="30" id="fRows" value="' + (el.rows || 3) + '"></div>' +
        '<div class="field"><label>列数（1-12）</label><input type="number" step="1" min="1" max="12" id="fCols" value="' + (el.cols || 3) + '"></div>' +
        "</div>" +
        '<p class="hint">单击单元格选中它（蓝框），再点下方按钮插行/删行/上色；双击单元格改文字。<b>把鼠标移到表格的横线/竖线上，光标变成 ↔ 双箭头，按住直接拖就能改行高、列宽</b>（只会挤相邻那一格，和 Excel 一样）；<b>双击那条线 = 均分</b>。</p>' +
        '<div class="tb-ops"><span class="tb-cur">当前：第 ' + (ts.r + 1) + ' 行 · 第 ' + (ts.c + 1) + ' 列</span></div>' +
        '<div class="tb-ops"><button class="mini" id="tbFitBox" title="恢复成 45% 宽 × 84% 高，并放回画面右半边">⤢ 重置整表尺寸</button></div>' +
        '<div class="tb-ops">' +
        '<button class="mini" id="tbRowUp">⬆ 上方插行</button>' +
        '<button class="mini" id="tbRowDown">⬇ 下方插行</button>' +
        '<button class="mini danger" id="tbRowDel">✕ 删除本行</button>' +
        "</div>" +
        '<div class="tb-ops">' +
        '<button class="mini" id="tbColLeft">⬅ 左侧插列</button>' +
        '<button class="mini" id="tbColRight">➡ 右侧插列</button>' +
        '<button class="mini danger" id="tbColDel">✕ 删除本列</button>' +
        "</div>" +
        '<div class="row">' +
        '<div class="field"><label>本行高（占表格 %）</label><input type="number" step="1" min="5" max="95" id="fRowH" value="' + Math.round(rp[ts.r]) + '"></div>' +
        '<div class="field"><label>本列宽（占表格 %）</label><input type="number" step="1" min="5" max="95" id="fColW" value="' + Math.round(cp[ts.c]) + '"></div>' +
        "</div>" +
        '<div class="tb-ops"><button class="mini" id="tbRowEven">行高均分</button><button class="mini" id="tbColEven">列宽均分</button></div>' +
        '<div class="row">' +
        '<div class="field"><label>单元格底色</label><input type="color" id="fCellBg" value="' + esc(curBg) + '"></div>' +
        "</div>" +
        '<div class="tb-ops">' +
        '<button class="mini" id="tbBgCell">填充本格</button>' +
        '<button class="mini" id="tbBgRow">填充整行</button>' +
        '<button class="mini" id="tbBgCol">填充整列</button>' +
        '<button class="mini" id="tbBgClear">清除本格</button>' +
        '<button class="mini" id="tbBgClearAll">清除全部底色</button>' +
        "</div>" +
        '<div class="row">' +
        '<div class="field"><label>字号（画布高度 %）</label><input type="number" step="0.2" min="1" max="12" id="fSize" value="' + (el.fontSize || 2.6) + '"></div>' +
        '<div class="field"><label>文字颜色</label><input type="color" id="fColor" value="' + esc(el.color || "#1d2b3a") + '"></div>' +
        "</div>" +
        '<div class="row">' +
        '<div class="field"><label>边框颜色</label><input type="color" id="fBorderColor" value="' + esc(el.borderColor || "#8a94a3") + '"></div>' +
        '<div class="field"><label>对齐</label><select id="fAlign"><option value="left">左</option><option value="center">居中</option><option value="right">右</option></select></div>' +
        "</div>" +
        '<div class="row">' +
        '<div class="field"><label>首行作表头（加粗+底色）</label><select id="fHeader"><option value="1">是</option><option value="0">否</option></select></div>' +
        '<div class="field"><label>首列加粗（参数表用）</label><select id="fHeadCol"><option value="1">是</option><option value="0">否</option></select></div>' +
        "</div>" +
        '<div class="row">' +
        '<div class="field"><label>表头底色</label><input type="color" id="fHeaderBg" value="' + esc(el.headerBg || "#d9dee6") + '"></div>' +
        "</div>";
      setTimeout(function () {
        var a = $("fAlign"); if (a) a.value = el.align || "center";
        var h = $("fHeader"); if (h) h.value = el.header ? "1" : "0";
        var hc = $("fHeadCol"); if (hc) hc.value = el.headCol ? "1" : "0";
      }, 0);
    }

    /* 尺寸（宽/高，画布不再显示缩放手柄，改用面板数值调节） */
    if (el.type === "text") {
      html += '<div class="row"><div class="field"><label>宽度（画布宽 %）</label><input type="number" step="1" min="2" max="100" id="fW" value="' + (el.w || 40) + '"></div></div>';
    } else if (el.type === "image") {
      html += '<div class="row"><div class="field"><label>宽度（画布宽 %）</label><input type="number" step="1" min="2" max="400" id="fW" value="' + (el.w || 20) + '"></div>' +
        '<div class="field"><label>高度（画布高 %）</label><input type="number" step="1" min="2" max="400" id="fH" value="' + (el.h || 20) + '"></div>' +
        '<button class="mini lock-btn" id="fLock" title="整体等比缩放：开=拖角整体缩放且宽高联动等比；关=自由裁剪（拉哪边裁哪边）">' + (el.imgLock ? "🔒 等比" : "🔓 自由") + '</button></div>';
    } else {
      html += '<div class="row"><div class="field"><label>宽度（画布宽 %）</label><input type="number" step="1" min="2" max="100" id="fW" value="' + (el.w || 20) + '"></div>' +
        '<div class="field"><label>高度（画布高 %）</label><input type="number" step="1" min="2" max="100" id="fH" value="' + (el.h || 20) + '"></div></div>';
    }

    /* 旋转角度 */
    html += '<div class="row angle-row"><div class="field"><label>旋转角度</label>' +
      '<input type="number" step="1" min="-180" max="360" id="fRot" value="' + (el.rotate || 0) + '"></div>' +
      '<button class="mini" id="fRot90">旋转 90°</button></div>';

    /* 对齐：1 个选中→对齐画布；2+ 选中→图层之间相互对齐 */
    var alignLbl = selectedElIds.length > 1 ? "图层间对齐：" : "对齐画布：";
    html += '<div class="align-row"><span class="lbl">' + alignLbl + '</span>' +
      '<button class="mini" data-al="left" title="左对齐">⬅ 左</button>' +
      '<button class="mini" data-al="hcenter" title="水平居中">↔ 居中</button>' +
      '<button class="mini" data-al="right" title="右对齐">右 ➡</button>' +
      '<button class="mini" data-al="top" title="顶对齐">⬆ 顶</button>' +
      '<button class="mini" data-al="vcenter" title="垂直居中">↕ 居中</button>' +
      '<button class="mini" data-al="bottom" title="底对齐">底 ⬇</button></div>';
    html += '<p class="hint">提示：拖元素改位置（带对齐辅助线；<b>按住 Shift 拖动可锁定水平/垂直方向</b>，仅点击不移动）；选中后直接拖拽虚线框<b>四角=等比缩放、四边=拉长/拉高</b>（鼠标移到边缘会变缩放箭头），或在右侧面板用<b>宽度/高度</b>精确调尺寸、用<b>旋转角度</b>旋转（图片按内容自适应裁切不变形）；<b>选中图片后拖右下角 ⠿ 手柄</b>可在<b>框尺寸不变</b>的前提下自由拖动画面取景；<b>Ctrl/⌘+点击 / Shift+点击 / 空白处框选</b>多选后可整体移动；方向键微移、Delete 删除、Ctrl/⌘+D 复制元素。</p>';
    box.innerHTML = html;
    bindProps(el);
  }

  function bindProps(el) {
    var box = $("edProps");
    // 撤销快照改由 #edProps 的 focusin/input/change 事件委托在「首次真正改值」时记（见 bindGlobal），
    // 这里不再在焦点时记，避免空操作基线堆积。
    function fs() {}
    var s = $("fSrc"); if (s) {
      s.addEventListener("focus", fs);
      s.addEventListener("input", function () {
        var hadSrc = !!el.src;
        el.src = this.value;
        rebuildEl(el);
        if (!hadSrc && this.value) {
          // 首次填入网址：加载后按原图比例自适应，默认完整显示（不裁剪）
          var tmp = new Image();
          tmp.onload = function () {
            var d = elDom(el.id);
            var rect = d ? d.getBoundingClientRect() : null;
            if (rect && rect.width > 0 && rect.height > 0 && tmp.naturalWidth && tmp.naturalHeight) {
              var coverScale = Math.max(rect.width / tmp.naturalWidth, rect.height / tmp.naturalHeight);
              var containScale = Math.min(rect.width / tmp.naturalWidth, rect.height / tmp.naturalHeight);
              el.scale = Math.min(1, containScale / coverScale); el.ox = 50; el.oy = 50;
              applyPos(el, d); updatePanUI(el); markDirty();
            }
          };
          tmp.onerror = function () {};
          tmp.src = this.value;
        }
        markDirty();
      });
    }
    var zh = $("fZh"); if (zh) { zh.addEventListener("focus", fs); zh.addEventListener("input", function () { el.zh = this.value; refreshElText(el); markDirty(); }); }
    var en = $("fEn"); if (en) { en.addEventListener("focus", fs); en.addEventListener("input", function () { el.en = this.value; refreshElText(el); markDirty(); }); }
    var sz = $("fSize"); if (sz) { sz.addEventListener("focus", fs); sz.addEventListener("input", function () { el.fontSize = parseFloat(this.value) || 3; refreshElText(el); markDirty(); }); }
    var fd = $("fFontDrag"); if (fd) bindFontDrag(fd, el);
    var enSz = $("fEnSize"); if (enSz) { enSz.addEventListener("focus", fs); enSz.addEventListener("input", function () { el.enSize = parseFloat(this.value) || (el.fontSize || 3) * 0.62; refreshElText(el); markDirty(); }); }
    var enFd = $("fEnFontDrag"); if (enFd) bindFontDrag(enFd, el, "enSize", "fEnSize");
    var col = $("fColor"); if (col) { col.addEventListener("focus", fs); col.addEventListener("input", function () { el.color = this.value; refreshElText(el); markDirty(); }); }
    var wg = $("fWeight"); if (wg) { wg.addEventListener("focus", fs); wg.addEventListener("change", function () { el.weight = parseInt(this.value, 10) || 400; refreshElText(el); markDirty(); }); }
    var al = $("fAlign"); if (al) { al.addEventListener("focus", fs); al.addEventListener("change", function () { el.align = this.value; refreshElText(el); markDirty(); }); }
    var lt = $("fLetter"); if (lt) { lt.addEventListener("focus", fs); lt.addEventListener("input", function () { el.letterSpacing = parseFloat(this.value) || 0; refreshElText(el); markDirty(); }); }
    var lh = $("fLine"); if (lh) { lh.addEventListener("focus", fs); lh.addEventListener("input", function () { el.lineHeight = clamp(parseFloat(this.value) || 1.35, 0.8, 3); refreshElText(el); markDirty(); }); }
    var lte = $("fLetterEn"); if (lte) { lte.addEventListener("focus", fs); lte.addEventListener("input", function () { if (this.value === "") delete el.letterSpacingEn; else el.letterSpacingEn = parseFloat(this.value) || 0; refreshElText(el); markDirty(); }); }
    var lhe = $("fLineEn"); if (lhe) { lhe.addEventListener("focus", fs); lhe.addEventListener("input", function () { if (this.value === "") delete el.lineHeightEn; else el.lineHeightEn = clamp(parseFloat(this.value) || 1.35, 0.8, 3); refreshElText(el); markDirty(); }); }
    var bg = $("fBg"); if (bg) { bg.addEventListener("focus", fs); bg.addEventListener("input", function () { el.bg = this.value; updateElDom(el); markDirty(); }); }
    var rad = $("fRadius"); if (rad) { rad.addEventListener("focus", fs); rad.addEventListener("input", function () { el.radius = parseFloat(this.value) || 0; updateElDom(el); markDirty(); }); }
    var bt = $("fText"); if (bt) { bt.addEventListener("focus", fs); bt.addEventListener("input", function () { el.text = this.value; refreshElText(el); markDirty(); }); }
    var lk = $("fLink"); if (lk) { lk.addEventListener("focus", fs); lk.addEventListener("input", function () { el.link = this.value; markDirty(); }); }
    var rot = $("fRot"); if (rot) { rot.addEventListener("focus", fs); rot.addEventListener("input", function () { el.rotate = parseInt(this.value, 10) || 0; updateElDom(el); markDirty(); }); }
    var rot90 = $("fRot90"); if (rot90) rot90.addEventListener("click", function () { snapshot(); el.rotate = ((el.rotate || 0) + 90) % 360; var r = $("fRot"); if (r) r.value = el.rotate; updateElDom(el); markDirty(); });

    if (el.type === "table") {
      function tSync() { tableCells(el); rebuildEl(el); renderProps(); markDirty(); }
      var fr = $("fRows"); if (fr) fr.addEventListener("focus", fs); if (fr) fr.addEventListener("input", function () { el.rows = clamp(parseInt(this.value, 10) || 1, 1, 30); tableCells(el); tableWeights(el); tableBg(el); rebuildEl(el); markDirty(); });
      var fc = $("fCols"); if (fc) fc.addEventListener("focus", fs); if (fc) fc.addEventListener("input", function () { el.cols = clamp(parseInt(this.value, 10) || 1, 1, 12); tableCells(el); tableWeights(el); tableBg(el); rebuildEl(el); markDirty(); });
      var tsz = $("fSize"); if (tsz) tsz.addEventListener("focus", fs); if (tsz) tsz.addEventListener("input", function () { el.fontSize = parseFloat(this.value) || 2.6; updateElDom(el, true); markDirty(); });
      var tcol = $("fColor"); if (tcol) tcol.addEventListener("focus", fs); if (tcol) tcol.addEventListener("input", function () { el.color = this.value; updateElDom(el, true); markDirty(); });
      var tbc = $("fBorderColor"); if (tbc) tbc.addEventListener("focus", fs); if (tbc) tbc.addEventListener("input", function () { el.borderColor = this.value; updateElDom(el, true); markDirty(); });
      var tal = $("fAlign"); if (tal) tal.addEventListener("focus", fs); if (tal) tal.addEventListener("change", function () { el.align = this.value; updateElDom(el, true); markDirty(); });
      var thd = $("fHeader"); if (thd) thd.addEventListener("change", function () { el.header = this.value === "1"; tableCells(el); updateElDom(el, true); markDirty(); });
      var thc = $("fHeadCol"); if (thc) thc.addEventListener("change", function () { el.headCol = this.value === "1"; updateElDom(el, true); markDirty(); });
      var thbg = $("fHeaderBg"); if (thbg) thbg.addEventListener("focus", fs); if (thbg) thbg.addEventListener("input", function () { el.headerBg = this.value; updateElDom(el, true); markDirty(); });

      /* 插入 / 删除行列 */
      var bRowUp = $("tbRowUp"); if (bRowUp) bRowUp.addEventListener("click", function () { snapshot(); if (tableInsertRow(el, el.selR)) tSync(); });
      var bRowDn = $("tbRowDown"); if (bRowDn) bRowDn.addEventListener("click", function () { snapshot(); if (tableInsertRow(el, (el.selR || 0) + 1)) tSync(); });
      var bRowDel = $("tbRowDel"); if (bRowDel) bRowDel.addEventListener("click", function () { snapshot(); if (tableDeleteRow(el, el.selR)) tSync(); });
      var bColL = $("tbColLeft"); if (bColL) bColL.addEventListener("click", function () { snapshot(); if (tableInsertCol(el, el.selC)) tSync(); });
      var bColR = $("tbColRight"); if (bColR) bColR.addEventListener("click", function () { snapshot(); if (tableInsertCol(el, (el.selC || 0) + 1)) tSync(); });
      var bColDel = $("tbColDel"); if (bColDel) bColDel.addEventListener("click", function () { snapshot(); if (tableDeleteCol(el, el.selC)) tSync(); });

      /* 误拖成细条后一键复原（表格常被当成列线拖到元素边框上，w/h 会一起变） */
      var bFit = $("tbFitBox"); if (bFit) bFit.addEventListener("click", function () {
        snapshot();
        el.x = 50; el.y = 8; el.w = 45; el.h = 84;
        updateElDom(el); renderProps(); markDirty();
        toastTip("已恢复为 45% × 84%，放回画面右半边", true);
      });

      /* 行高 / 列宽 */
      var fRowH = $("fRowH"); if (fRowH) {
        fRowH.addEventListener("focus", fs);
        fRowH.addEventListener("input", function () {
          tableResizeRow(el, el.selR, parseFloat(this.value) || 20);
          rebuildEl(el); markDirty();
        });
      }
      var fColW2 = $("fColW"); if (fColW2) {
        fColW2.addEventListener("focus", fs);
        fColW2.addEventListener("input", function () {
          tableResizeCol(el, el.selC, parseFloat(this.value) || 20);
          rebuildEl(el); markDirty();
        });
      }
      var bRowEven = $("tbRowEven"); if (bRowEven) bRowEven.addEventListener("click", function () { snapshot(); el.rowH = []; tableWeights(el); rebuildEl(el); renderProps(); markDirty(); });
      var bColEven = $("tbColEven"); if (bColEven) bColEven.addEventListener("click", function () { snapshot(); el.colW = []; tableWeights(el); rebuildEl(el); renderProps(); markDirty(); });

      /* 单元格底色 */
      var cbx = $("fCellBg");
      var bBgCell = $("tbBgCell"); if (bBgCell) bBgCell.addEventListener("click", function () { snapshot(); tableFillBg(el, "cell", cbx ? cbx.value : "#ffffff"); rebuildEl(el); markDirty(); });
      var bBgRow = $("tbBgRow"); if (bBgRow) bBgRow.addEventListener("click", function () { snapshot(); tableFillBg(el, "row", cbx ? cbx.value : "#ffffff"); rebuildEl(el); markDirty(); });
      var bBgCol = $("tbBgCol"); if (bBgCol) bBgCol.addEventListener("click", function () { snapshot(); tableFillBg(el, "col", cbx ? cbx.value : "#ffffff"); rebuildEl(el); markDirty(); });
      var bBgClear = $("tbBgClear"); if (bBgClear) bBgClear.addEventListener("click", function () { snapshot(); tableFillBg(el, "clearCell"); rebuildEl(el); markDirty(); });
      var bBgClearAll = $("tbBgClearAll"); if (bBgClearAll) bBgClearAll.addEventListener("click", function () { snapshot(); tableFillBg(el, "clearAll"); rebuildEl(el); markDirty(); });
      if (cbx) cbx.addEventListener("input", function () {
        snapshot();
        tableFillBg(el, "cell", this.value);
        rebuildEl(el); markDirty();
      });
    }

    var fw = $("fW"); if (fw) { fw.addEventListener("focus", fs); fw.addEventListener("input", function () {
      var nw = clamp(parseFloat(this.value) || 20, 2, 400);
      if (el.type === "image" && el.imgLock) {
        // 整体等比缩放：宽驱动高，原图框跟随窗口
        var r = (el.bw || el.w || nw) / (el.bh || el.h || nw);
        if (!(r > 0)) r = 1;
        el.w = nw; el.h = clamp(nw / r, 2, 400);
        el.bx = el.x; el.by = el.y; el.bw = el.w; el.bh = el.h;
        var fh2 = $("fH"); if (fh2) fh2.value = Math.round(el.h);
      } else { el.w = nw; }
      updateElDom(el); markDirty();
    }); }
    var fh = $("fH"); if (fh) { fh.addEventListener("focus", fs); fh.addEventListener("input", function () {
      var nh = clamp(parseFloat(this.value) || 20, 2, 400);
      if (el.type === "image" && el.imgLock) {
        var r = (el.bw || el.w || nh) / (el.bh || el.h || nh);
        if (!(r > 0)) r = 1;
        el.h = nh; el.w = clamp(nh * r, 2, 400);
        el.bx = el.x; el.by = el.y; el.bw = el.w; el.bh = el.h;
        var fw2 = $("fW"); if (fw2) fw2.value = Math.round(el.w);
      } else { el.h = nh; }
      updateElDom(el); markDirty();
    }); }
    var up = $("fUpload"); if (up) up.addEventListener("click", function () { pendingInsertImage = false; uploadTargetEl = el; $("fileInput").click(); });
    var cl = $("fClear"); if (cl) cl.addEventListener("click", function () { el.src = ""; rebuildEl(el); markDirty(); });
    var unc = $("fUncrop"); if (unc) unc.addEventListener("click", function () {
      if (el.bx == null) { el.bx = el.x; el.by = el.y; el.bw = el.w; el.bh = el.h; }
      snapshot();
      el.x = el.bx; el.y = el.by; el.w = el.bw; el.h = el.bh;  // 窗口还原为原图框 = 完整原图
      updateElDom(el); markDirty();
    });
    var fLock = $("fLock"); if (fLock) fLock.addEventListener("click", function () {
      snapshot();
      el.imgLock = !el.imgLock;
      if (el.imgLock) {
        // 开启整体等比：立即把窗口还原为完整原图框，之后拖角/改宽高即整体等比缩放
        if (el.bx == null) { el.bx = el.x; el.by = el.y; el.bw = el.w; el.bh = el.h; }
        el.x = el.bx; el.y = el.by; el.w = el.bw; el.h = el.bh;
      }
      updateElDom(el); markDirty(); renderProps(); // 重渲染刷新锁状态文字
    });
    var oxr = $("fOx"); if (oxr) oxr.addEventListener("input", function () { el.ox = clamp(parseInt(this.value, 10) || 0, 0, 100); applyPos(el, elDom(el.id)); markDirty(); });
    var oyr = $("fOy"); if (oyr) oyr.addEventListener("input", function () { el.oy = clamp(parseInt(this.value, 10) || 0, 0, 100); applyPos(el, elDom(el.id)); markDirty(); });
    var fsc = $("fScale"); if (fsc) fsc.addEventListener("input", function () {
      el.scale = clamp(parseFloat(this.value) || 1, 0.5, 3);
      applyPos(el, elDom(el.id));
      var sv = $("scaleVal"); if (sv) sv.textContent = el.scale.toFixed(2);
      markDirty();
    });
    function fitImage() {
      snapshot();
      var d = elDom(el.id); if (!d) return;
      var img = d.querySelector("img"); if (!img || !img.naturalWidth || !img.naturalHeight) return;
      var rect = d.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      var coverScale = Math.max(rect.width / img.naturalWidth, rect.height / img.naturalHeight);
      var containScale = Math.min(rect.width / img.naturalWidth, rect.height / img.naturalHeight);
      el.scale = Math.min(1, containScale / coverScale);
      el.ox = 50; el.oy = 50;
      applyPos(el, d);
      updatePanUI(el);
      markDirty();
    }
    var ffit = $("fFitImage"); if (ffit) ffit.addEventListener("click", fitImage);
    var rpos = $("fResetPos"); if (rpos) rpos.addEventListener("click", function () {
      snapshot();
      el.ox = 50; el.oy = 50; el.scale = 1;
      applyPos(el, elDom(el.id));
      var a = $("fOx"), b = $("fOy"), c = $("fScale"), sv = $("scaleVal");
      if (a) a.value = 50; if (b) b.value = 50; if (c) c.value = 1; if (sv) sv.textContent = "1.00";
      markDirty();
    });
    Array.prototype.slice.call(box.querySelectorAll("[data-al]")).forEach(function (b) {
      b.addEventListener("click", function () { alignEl(b.getAttribute("data-al")); });
    });
    Array.prototype.slice.call(box.querySelectorAll("[data-layer]")).forEach(function (b) {
      b.addEventListener("click", function () { layer(b.getAttribute("data-layer")); });
    });
  }
  function alignEl(type) {
    var ids = selectedElIds.slice();
    if (!ids.length) return;
    // 仅选中 1 个：对齐到画布（保持原行为）
    if (ids.length === 1) {
      snapshot();
      var el = findEl(ids[0]); if (!el) return;
      var w = el.w || 20, h = el.h; // 文字图层 h 为 null（高度自适应），勿当 20 处理
      if (type === "left") el.x = 0;
      else if (type === "right") el.x = 100 - w;
      else if (type === "hcenter") el.x = (100 - w) / 2;
      else if (type === "top") el.y = 0;
      else if (type === "bottom") el.y = (h == null) ? 100 : 100 - h;
      else if (type === "vcenter") el.y = (100 - (h || 0)) / 2;
      updateElDom(el); markDirty(); renderProps();
      return;
    }
    // 选中多个：以实测包围盒相互对齐（文字高度自动取值，支持图片/文字混选）
    snapshot();
    var rect = canvasEl.getBoundingClientRect();
    var boxes = [];
    ids.forEach(function (id) {
      var e2 = findEl(id); if (!e2) return;
      var d = elDom(id); if (!d) return;
      var r = d.getBoundingClientRect();
      boxes.push({
        el: e2,
        left: r.left - rect.left, right: r.right - rect.left,
        top: r.top - rect.top, bottom: r.bottom - rect.top,
        wPct: (r.right - r.left) / rect.width * 100,
        hPct: (r.bottom - r.top) / rect.height * 100
      });
    });
    if (boxes.length < 2) return;
    function applyDelta(getTarget, isX) {
      var targets = boxes.map(getTarget);
      var t = type === "hcenter" || type === "vcenter"
        ? targets.reduce(function (s, v) { return s + v; }, 0) / boxes.length   // 居中=取平均
        : (isX ? Math.min.apply(null, targets) : Math.max.apply(null, targets)); // 端点对齐：左/顶取最小，右/底取最大
      if (type === "hcenter" || type === "vcenter") {
        boxes.forEach(function (b) {
          var cur = isX ? (b.left + b.right) / 2 : (b.top + b.bottom) / 2;
          var delta = (t - cur) / (isX ? rect.width : rect.height) * 100;
          if (isX) b.el.x = clamp(b.el.x + delta, 0, 100 - b.wPct);
          else b.el.y = clamp(b.el.y + delta, 0, 100 - b.hPct);
        });
      } else {
        boxes.forEach(function (b) {
          var cur = isX ? b.left : b.top;
          var delta = (t - cur) / (isX ? rect.width : rect.height) * 100;
          if (isX) b.el.x = clamp(b.el.x + delta, 0, 100 - b.wPct);
          else b.el.y = clamp(b.el.y + delta, 0, 100 - b.hPct);
        });
      }
    }
    if (type === "left") applyDelta(function (b) { return b.left; }, true);
    else if (type === "right") applyDelta(function (b) { return b.right; }, true);
    else if (type === "hcenter") applyDelta(function (b) { return (b.left + b.right) / 2; }, true);
    else if (type === "top") applyDelta(function (b) { return b.top; }, false);
    else if (type === "bottom") applyDelta(function (b) { return b.bottom; }, false);
    else if (type === "vcenter") applyDelta(function (b) { return (b.top + b.bottom) / 2; }, false);
    boxes.forEach(function (b) { updateElDom(b.el); });
    markDirty(); renderProps();
  }
  function refreshElText(el) {
    var d = elDom(el.id);
    if (!d) return;
    var zh = d.querySelector(".ed-zh"), en = d.querySelector(".ed-en"), lab = d.querySelector(".ed-btn-label");
    if (zh) zh.textContent = el.zh || "";
    if (en) { en.textContent = el.en || ""; en.style.fontSize = (el.enSize != null ? el.enSize : Math.round((el.fontSize || 3) * 0.62 * 10) / 10) + "cqh"; }
    if (lab) lab.textContent = el.text || el.zh || "";
    d.style.fontSize = (el.fontSize || 3) + "cqh";
    d.style.color = el.color || "#1d2b3a";
    d.style.fontWeight = el.weight || 400;
    d.style.textAlign = el.align || "left";
    var ls = (el.letterSpacing || 0) + "cqh";
    var lh = (el.lineHeight || 1.35);
    var lse = (el.letterSpacingEn != null ? el.letterSpacingEn : el.letterSpacing || 0) + "cqh";
    var lhe = (el.lineHeightEn != null ? el.lineHeightEn : el.lineHeight || 1.35);
    if (zh) { zh.style.letterSpacing = ls; zh.style.lineHeight = lh; }
    if (en) { en.style.letterSpacing = lse; en.style.lineHeight = lhe; }
  }

  /* ---------- 品牌表单 ---------- */
  function renderBrandForm(ed) {
    var b = content.brand || (content.brand = {});
    ed.innerHTML = '<h2>品牌 / 全局设置</h2><div class="ptype">修改后点「保存」对外生效</div>' +
      field("品牌名称", '<input type="text" id="bName" value="' + esc(b.name) + '">') +
      field("英文名称", '<input type="text" id="bEn" value="' + esc(b.enName) + '">') +
      field("品牌标语", '<input type="text" id="bSlogan" value="' + esc(b.slogan) + '">') +
      field("Logo 图片网址", '<input type="text" id="bLogo" value="' + esc(b.logo) + '" placeholder="https://...png">') +
      '<div class="row">' + field("主色调", '<input type="color" id="bPrimary" value="' + esc(b.primary || "#0d1b2a") + '">') +
      field("点缀色", '<input type="color" id="bAccent" value="' + esc(b.accent || "#c9a24b") + '">') + "</div>";
    bindInput("bName", function (v) { b.name = v; });
    bindInput("bEn", function (v) { b.enName = v; });
    bindInput("bSlogan", function (v) { b.slogan = v; });
    bindInput("bLogo", function (v) { b.logo = v; });
    bindInput("bPrimary", function (v) { b.primary = v; });
    bindInput("bAccent", function (v) { b.accent = v; });
  }
  function field(label, control) { return '<div class="field"><label>' + label + "</label>" + control + "</div>"; }
  function bindInput(id, set) {
    var el = $(id); if (!el) return;
    el.addEventListener("focus", function () { el._needSnap = true; });
    el.addEventListener("input", function () { if (el._needSnap) { snapshot(); el._needSnap = false; } set(this.value); markDirty(); });
  }

  /* ---------- 保存 = 写入数据 + 静默复制自包含分享链接（无弹窗） ---------- */
  function saveAndUpdate() {
    // 防呆：保存前先比对云端，若本次会清空云端某页已有图文（如刚上云的第6页图），
    // 弹确认拦截，避免「空保存」再次把内容覆盖掉。checkCloudWipeRisk 是异步的，
    // 确认通过后才回调 doSave（绝不在确认前同步执行保存）。
    checkCloudWipeRisk(doSave);
  }
  // 保存前清洗：把 content 里遗留的 base64 图重新自适应压缩并上传为云存储 URL，
  // 使整份 content.json 远小于 100KB 网关限制，避免保存 POST 被 413 拒绝导致「云端同步失败」。
  // cb(failedCount)：failedCount=0 表示全部已转成 URL（本机也同步 commit 干净版）。
  function ensureImagesUploaded(cb) {
    var items = [];
    (content.pages || []).forEach(function (p) { (p.elements || []).forEach(function (e) {
      if (e.type === "image" && typeof e.src === "string" && e.src.indexOf("data:") === 0) items.push(e);
    }); });
    if (!items.length) { cb(0); return; }
    $("saveStatus").textContent = "正在把未上传的图片同步到云端…（" + items.length + " 张）";
    var pending = items.length, failed = 0;
    items.forEach(function (el) {
      var img = new Image();
      img.onload = function () {
        compressAndUploadImage(img, img.naturalWidth, img.naturalHeight).then(function (finalSrc) {
          if (finalSrc && finalSrc.indexOf("data:") !== 0) { el.src = finalSrc; }
          else { failed++; }
          if (--pending === 0) finish();
        });
      };
      img.onerror = function () { failed++; if (--pending === 0) finish(); };
      img.src = el.src;
    });
    function finish() { if (failed === 0) commit(); cb(failed); }
  }

  function doSave() {
    commit(); // 先存本机，确保即使云端失败也不丢数据
    content.updatedAt = new Date().toISOString(); // 内容版本号，便于云端比对内容新旧
    ensureImagesUploaded(function (failed) {
      var payload = JSON.stringify(content);
      // 兜底保护：清洗后仍超 92KB（极个别超大图压不进 90KB），明确报错，不静默同步失败、不丢本机数据
      if (payload.length > 92000) {
        var msg = "已保存本机 ✓ 但云端同步失败：有 " + failed + " 张图片过大（超云端 100KB 限制）未能上传。请删除该图或换更小的图后重试；短链已复制可临时发微信。";
        $("saveStatus").textContent = msg;
        offerFallbackDownloads(payload);
        return;
      }
      // 「带内容的短链」：把最新画册压缩进网址，直接发微信给客人，点开即最新版，无需等待重新部署
      var shareUrl = baseViewerUrl() + "album.html#d=" +
        (window.LZString ? LZString.compressToEncodedURIComponent(payload) : encodeURIComponent(payload));
      copyText(shareUrl);
      // 若已配置云端端点：把最新内容推送到云端，客人扫码即最新，二维码永久有效、无需重部署
      if (cloudUrl()) {
        $("saveStatus").textContent = "已保存 ✓ 正在同步到云端…";
        publishToCloud(payload, function (ok, err) {
          if (ok) {
            $("saveStatus").textContent = "已保存 ✓ 已同步到云端，扫码即最新版（二维码永久有效）。短链也已复制，可直接发微信。";
          } else {
            // 云端同步彻底失败：必须给用户一个兜底，避免劳动成果丢失。
            // 方案：自动生成本地可下载的完整画册 HTML，同时提供 content.json 下载。
            var fallbackMsg = "已保存 ✓ 但云端同步失败：" + (err || "未知错误") + "。短链已复制可临时发微信；";
            $("saveStatus").textContent = fallbackMsg + "正在生成离线备份…";
            offerFallbackDownloads(payload);
            $("saveStatus").textContent = fallbackMsg + "已生成离线备份（见页面顶部提示）。你可先下载完整 HTML 发给客人，或把 content.json 发给我手动更新云端。";
          }
        });
      } else {
        $("saveStatus").textContent = "已保存 ✓ 分享短链已复制到剪贴板（直接发微信给客人，点开即最新版）。如需扫码版自动更新，请在「分享」里配置云端同步端点。";
      }
    });
  }

  // 云端同步失败兜底：提供完整画册 HTML + content.json 下载，并给出可转发给助手的 JSON 文本。
  function offerFallbackDownloads(payload) {
    // 1) content.json（可直接发给我更新云端）
    var jsonBlob = new Blob([payload], { type: "application/json" });
    var jsonUrl = URL.createObjectURL(jsonBlob);
    // 2) 完整 standalone HTML（客人可直接打开，不依赖云端）
    buildStandaloneHTML(function (html) {
      var htmlBlob = new Blob([html], { type: "text/html" });
      var htmlUrl = URL.createObjectURL(htmlBlob);
      showFallbackBar(jsonUrl, htmlUrl);
    });
  }
  function showFallbackBar(jsonUrl, htmlUrl) {
    var id = "fallbackBar";
    var bar = $(id);
    if (!bar) {
      bar = document.createElement("div");
      bar.id = id;
      bar.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:10000;background:#fff3cd;color:#856404;padding:12px 16px;font-size:14px;line-height:1.6;border-bottom:2px solid #ffc107;display:flex;align-items:center;justify-content:space-between;gap:12px;";
      document.body.appendChild(bar);
    }
    bar.innerHTML = '<span><strong>⚠️ 云端同步失败，数据已安全保存在本机。</strong> 你可：</span>' +
      '<span style="white-space:nowrap;">' +
      '<a href="' + jsonUrl + '" download="content.json" style="margin-right:10px;color:#856404;font-weight:bold;">① 下载 content.json（发给我手动更新云端）</a>' +
      '<a href="' + htmlUrl + '" download="album-offline.html" style="color:#856404;font-weight:bold;">② 下载完整画册 HTML（直接发给客人）</a>' +
      '</span>';
  }
  // 保存前防呆：比较「云端当前版本」与「本次要保存的本地版本」，若本地会把某页已有的
  // 图文清空（例如刚上云的第6页图被旧缓存覆盖），弹确认拦截，避免「空保存」再次抹掉云端内容。
  // 返回 true 表示已拦截（需用户确认后再调用 doSave）；返回 false 表示无需拦截，可直接保存。
  function checkCloudWipeRisk(afterConfirm) {
    if (!cloudUrl()) return false;
    var ctl = (typeof AbortController !== "undefined") ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
    fetch(cloudUrl() + "?t=" + Date.now(), { method: "GET", cache: "no-store", signal: ctl ? ctl.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (j) {
        clearTimeout(timer);
        var cloudPages = (j && (j.payload && j.payload.pages)) || (j && j.pages) || null;
        if (!cloudPages) { afterConfirm(); return; } // 云端无内容，直接保存
        // 找出被清空的页：云端有图/有文字，本地同页却空了
        var wiped = [];
        for (var i = 0; i < cloudPages.length && i < content.pages.length; i++) {
          var cp = (cloudPages[i].elements || []).filter(function (e) { return e.type === "image" || e.type === "text"; });
          var lp = (content.pages[i].elements || []).filter(function (e) { return e.type === "image" || e.type === "text"; });
          if (cp.length > 0 && lp.length === 0) wiped.push((i + 1) + "（" + (content.pages[i].title || cloudPages[i].title || "未命名") + "）");
        }
        if (wiped.length) {
          if (!confirm("⚠️ 注意：本次保存会把云端以下页面的已有图文清空：\n  " + wiped.join("、") +
            "\n这通常会把刚上云的图覆盖成空白。\n\n确定要继续保存吗？如不确定，请点「取消」，先检查第6页是否真的有图。")) {
            $("saveStatus").textContent = "● 已取消保存（检测到会清空云端已有图文），请检查后再保存";
            return;
          }
        }
        afterConfirm();
      })
      .catch(function () { clearTimeout(timer); afterConfirm(); }); // 云端不可达：不拦截，照常保存
  }

  function buildStandaloneHTML(cb) {
    var cssUrl = "assets/viewer.css", jsUrl = "assets/viewer.js";
    var css = "", js = "";
    function finish() {
      var data = JSON.stringify(content).replace(/<\/script/gi, "<\\/script");
      var name = (content.brand && content.brand.name) || "电子画册";
      var html = "<!DOCTYPE html>\n<html lang=\"zh-CN\">\n<head>\n<meta charset=\"UTF-8\">\n" +
        "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0, viewport-fit=cover, maximum-scale=1.0, user-scalable=no\">\n" +
        "<title>优安纳伞业  全球折叠伞制造专家</title>\n<style>\n" + css + "\n</style>\n</head>\n<body>\n" +
        "<div id=\"stage\"></div>\n" +
        "<div id=\"arrows\"><button class=\"arrow\" id=\"prevBtn\">‹</button><button class=\"arrow\" id=\"nextBtn\">›</button></div>\n" +
        "<div class=\"page-no\" id=\"pageNo\"></div>\n<div id=\"nav\"><div id=\"dots\"></div></div>\n" +
        "<div id=\"rotate\"></div>\n" +
        "<script>window.__EMBED__ = " + data + ";<\/script>\n<script>\n" + js + "\n<\/script>\n</body>\n</html>";
      cb(html);
    }
    var pending = 2;
    function done() { if (--pending === 0) finish(); }
    fetch(cssUrl).then(function (r) { return r.text(); }).then(function (t) { css = t; done(); }).catch(function () { done(); });
    fetch(jsUrl).then(function (r) { return r.text(); }).then(function (t) { js = t; done(); }).catch(function () { done(); });
  }

  /* ---------- 云端同步能力（暂未启用，保留备用） ---------- */
  // 当前采用「方案B」：内容更新走「导出 content.json → 助手重新部署」，故端点留空。
  // 若日后接入腾讯云 CloudBase，只需在下方填入 HTTP 访问服务地址即可自动启用——
  // 客人端 viewer.js 已内置「秒开后静默拉取云端最新版」的逻辑，届时无需再改前端。
  var CLOUD_JSON_URL = "https://youanna-album-d2g77e9hr1805d56d-1478789156.ap-shanghai.app.tcloudbase.com/album-content";
  var CLOUD_TOKEN = "youanna2025"; // 对应云函数环境变量 ALBUM_TOKEN

  // 实际使用的端点：后台里手动填写的优先（存 localStorage），否则用上方默认值。
  // 这样可以让你开通 CloudBase 后自己填地址并测试，不必等助手重新部署。
  function cloudUrl() {
    try { var v = localStorage.getItem("youanna_cloud_url"); if (v) return v.trim(); } catch (e) { /* ignore */ }
    return CLOUD_JSON_URL;
  }
  function cloudToken() {
    try { var v = localStorage.getItem("youanna_cloud_token"); if (v) return v.trim(); } catch (e) { /* ignore */ }
    return CLOUD_TOKEN;
  }

  // 把最新内容推送到云端。带 3 次指数退避重试、30 秒超时、详细错误分类。
  // 这是「永久二维码云端同步」的核心写入通道，必须健壮到能扛住微信内置浏览器、公司 VPN、
  // 冷启动慢等恶劣环境。cb(ok, errMsg)
  function publishToCloud(payload, cb) {
    var url = cloudUrl();
    var tk = cloudToken();
    var attempt = 0;
    var maxAttempt = 3;
    var delays = [1200, 2500, 5000]; // 第 1/2/3 次重试前等待

    function classifyError(e) {
      if (!e) return "未知错误";
      if (e.name === "AbortError") return "请求超时（30 秒）";
      var msg = String(e.message || e);
      if (/Failed to fetch/i.test(msg)) return "网络中断 / 浏览器拦截 / CORS 失败（常见于微信内置浏览器或 VPN）";
      if (/NetworkError|network/i.test(msg)) return "网络异常，请检查网络或 VPN";
      if (/CORS|cors/i.test(msg)) return "跨域被浏览器拦截";
      return msg;
    }

    function tryOnce() {
      attempt++;
      var ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 30000); // 30 秒，扛 CloudBase 体验版冷启动
      var headers = { "Content-Type": "application/json" };
      if (tk) headers["x-album-token"] = tk;
      var opts = { method: "POST", headers: headers, body: payload, mode: "cors" };
      if (ctl) opts.signal = ctl.signal;
      fetch(url, opts)
        .then(function (r) {
          clearTimeout(timer);
          return r.text().then(function (t) {
            var j = null;
            try { j = JSON.parse(t); } catch (e) { /* 非 JSON 响应 */ }
            if (!r.ok) throw new Error((j && j.error) || ("HTTP " + r.status));
            if (j && j.ok === false) throw new Error(j.error || "云端返回失败");
            cb(true);
          });
        })
        .catch(function (e) {
          clearTimeout(timer);
          if (attempt < maxAttempt) {
            $("saveStatus").textContent = "云端同步第 " + attempt + " 次失败，" + (delays[attempt - 1] / 1000) + " 秒后重试…（" + classifyError(e) + "）";
            setTimeout(tryOnce, delays[attempt - 1]);
          } else {
            cb(false, classifyError(e));
          }
        });
    }
    tryOnce();
  }

  // 从云端拉取最新内容到编辑器（让云端成为权威源，避免本地旧缓存覆盖云端）
  function pullFromCloud(cb) {
    var u = cloudUrl();
    if (!u) { if (cb) cb(false, "未配置云端地址"); return; }
    var ctl = (typeof AbortController !== "undefined") ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
    fetch(u + (u.indexOf("?") >= 0 ? "&" : "?") + "t=" + Date.now(), {
      method: "GET", cache: "no-store", signal: ctl ? ctl.signal : undefined
    })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (j) {
        if (!j || j.ok === false) throw new Error((j && j.error) || "云端返回失败");
        var payload = j.payload || j; // 云端 GET 返回 {ok, payload, updatedAt}，payload 即完整画册
        if (!payload || !payload.pages || !payload.pages.length) throw new Error("云端内容格式异常");
        content = payload;
        normalizeSections();
        if (content.fontScale == null) content.fontScale = 1;
        selected = 0; editingBrand = false; clearSelection();
        undoStack = []; redoStack = [];
        renderAll(); updateUndoButtons();
        commit(); // 同步写入本地，下次打开即为云端版本
        if (cb) cb(true);
      })
      .catch(function (e) {
        clearTimeout(timer);
        if (cb) cb(false, String((e && e.message) || e));
      });
  }

  // 开机自动拉取：云端为权威源。成功则覆盖本地/默认内容；失败则静默保留本地，不影响编辑。
  // 关键保护：① 若用户在拉取期间已手动改动（dirty），放弃覆盖，避免把刚编辑/刚加的图冲掉；
  //          ② 不重置当前选中的页面，避免「用户已点开第6页，拉取回来却跳回首页」导致图加错页。
  function autoPullFromCloud() {
    var u = cloudUrl();
    if (!u) return;
    var ctl = (typeof AbortController !== "undefined") ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
    fetch(u + (u.indexOf("?") >= 0 ? "&" : "?") + "t=" + Date.now(), {
      method: "GET", cache: "no-store", signal: ctl ? ctl.signal : undefined
    })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (j) {
        if (!j || j.ok === false) throw new Error((j && j.error) || "云端返回失败");
        var payload = j.payload || j;
        if (!payload || !payload.pages || !payload.pages.length) throw new Error("云端内容格式异常");
        if (dirty) {
          // 用户已编辑，云端拉取不覆盖，避免冲掉刚加的图
          $("saveStatus").textContent = "云端有更新，但本机已有未保存改动，已保留你的版本（点保存将以本机为准）";
          return;
        }
        var keepSel = selected; // 保留用户当前所在页，避免拉取后跳回首页
        content = payload;
        normalizeSections();
        if (content.fontScale == null) content.fontScale = 1;
        if (keepSel >= content.pages.length) keepSel = content.pages.length - 1;
        if (keepSel < 0) keepSel = 0;
        selected = keepSel; editingBrand = false; clearSelection();
        undoStack = []; redoStack = [];
        renderAll(); updateUndoButtons();
        commit();
        $("saveStatus").textContent = "已从云端加载最新内容 ✓";
      })
      .catch(function () { /* 云端不可达：保留本地，不影响编辑 */ });
  }

  // 后台「分享」弹窗里的云端端点配置：用户粘贴 CloudBase 的 HTTP 触发地址（与可选令牌），
  // 存 localStorage 供 publishToCloud 使用；并支持「测试连接」自检 GET 是否可达、返回是否合法。
  function initCloudEndpoint() {
    var urlInput = $("cloudUrl"), tokenInput = $("cloudToken"), testBtn = $("cloudTest"), status = $("cloudStatus");
    if (!urlInput) return;
    try {
      var su = localStorage.getItem("youanna_cloud_url"); if (su) urlInput.value = su;
      var st = localStorage.getItem("youanna_cloud_token"); if (st) tokenInput.value = st;
    } catch (e) { /* ignore */ }
    function persist() {
      try {
        if (urlInput.value.trim()) localStorage.setItem("youanna_cloud_url", urlInput.value.trim());
        else localStorage.removeItem("youanna_cloud_url");
        if (tokenInput.value.trim()) localStorage.setItem("youanna_cloud_token", tokenInput.value.trim());
        else localStorage.removeItem("youanna_cloud_token");
      } catch (e) { /* ignore */ }
    }
    urlInput.addEventListener("change", persist);
    urlInput.addEventListener("blur", persist);
    tokenInput.addEventListener("change", persist);
    tokenInput.addEventListener("blur", persist);
    if (testBtn && status) {
      testBtn.addEventListener("click", function () {
        var u = urlInput.value.trim();
        if (!u) { status.textContent = "请先填写云端地址"; status.style.color = "#ffb4b4"; return; }
        status.textContent = "测试中…"; status.style.color = "";
        var ctl = (typeof AbortController !== "undefined") ? new AbortController() : null;
        var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
        fetch(u + (u.indexOf("?") >= 0 ? "&" : "?") + "t=" + Date.now(), { signal: ctl ? ctl.signal : undefined })
          .then(function (r) { clearTimeout(timer); return r.text().then(function (t) {
            var ok = r.ok && /pages/i.test(t); // 期望返回含 pages 的 JSON
            status.textContent = ok ? "✓ 连接成功，云端返回有效内容" : ("返回异常（HTTP " + r.status + "）：" + t.slice(0, 80));
            status.style.color = ok ? "#9fe6b0" : "#ffb4b4";
          }); })
          .catch(function (e) { clearTimeout(timer); status.textContent = "✗ 连接失败：" + (e && e.name === "AbortError" ? "超时(8秒)" : (e && e.message)); status.style.color = "#ffb4b4"; });
      });
    }
    // 「从云端拉取」：把云端最新内容载入编辑器，覆盖本地旧缓存（云端不受影响）
    var pullBtn = $("cloudPull");
    if (pullBtn) {
      pullBtn.addEventListener("click", function () {
        if (dirty) {
          if (!confirm("⚠️ 你当前有未保存的改动！\n\n点「确定」会用云端版本覆盖编辑器，\n你刚加的图片/文字会全部丢失。\n\n建议先点「保存」把改动推上云端，再拉取。\n\n仍然要覆盖吗？")) return;
        } else {
          if (!confirm("确定用云端最新内容覆盖当前编辑器吗？\n当前未保存的本地改动会丢失，但云端内容不受影响。\n（覆盖后已写入本地，下次打开即为云端版本）")) return;
        }
        status.textContent = "正在从云端拉取…"; status.style.color = "";
        pullFromCloud(function (ok, err) {
          if (ok) { status.textContent = "✓ 已从云端拉取最新内容到编辑器（共 " + content.pages.length + " 页）。现在可编辑后点「保存」推回云端。"; status.style.color = "#9fe6b0"; }
          else { status.textContent = "✗ 拉取失败：" + (err || "未知错误"); status.style.color = "#ffb4b4"; }
        });
      });
    }
  }

  /* ---------- 分享 ---------- */
  // 代码版本号：仅在前端代码（admin.js / viewer.js）变更时手动 +1，用于破除浏览器缓存。
  // 注意：内容更新不再需要升号、也不需要重新部署——内容改走云端同步，故二维码可永久固定。
  var ALBUM_VER = "20260904a";
  function baseViewerUrl() {
    // 去掉 hash 与查询参数（如 ?v=20260828m），再去除 admin.html，保证生成的分享/二维码 URL 干净
    var base = location.href.split("#")[0].split("?")[0];
    if (base.indexOf("admin.html") !== -1) base = base.replace(/admin\.html$/, "");
    return base;
  }
  // 二维码/分享首选的「可信查看页」地址：优先用用户自部署的干净域名（localStorage 中的 customDomain，
  // 例如 Netlify/Vercel 部署的 youanna-album.html），其次回退云函数网关（*.app.tcloudbase.com）。
  // 自部署域名是正规托管地址，微信与 WhatsApp 均可直接扫开，规避网关域名被拦截的问题。
  function cloudViewerUrl() {
    try {
      var c = localStorage.getItem("albumCustomDomain");
      if (c && /^https?:\/\//i.test(c.trim())) return c.trim();
    } catch (e) {}
    if (cloudUrl()) {
      var u = cloudUrl().replace(/\/?(\?.*)?$/, "");
      return u + "?view=1";
    }
    return baseViewerUrl() + "album.html";
  }
  function showShare() {
    // 预览 = 你当前编辑的真实内容（含照片），生成可转发的自包含短链
    var payload = JSON.stringify(content);
    var url = baseViewerUrl() + "index.html#d=" +
      (window.LZString ? LZString.compressToEncodedURIComponent(payload) : encodeURIComponent(payload));
    $("shareUrl").value = url;
    $("openShare").href = url;
    // 回填已保存的自部署域名（若有），方便用户核对
    try { if ($("customDomain") && localStorage.getItem("albumCustomDomain")) $("customDomain").value = localStorage.getItem("albumCustomDomain"); } catch (e) {}
    $("shareModal").style.display = "flex";
    $("shareUrl").select();
    copyText(url);
  }

  function copyText(t) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t).catch(function () { fallbackCopy(t); });
    } else { fallbackCopy(t); }
  }
  function fallbackCopy(t) {
    var ta = document.createElement("textarea");
    ta.value = t; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch (e) {}
    document.body.removeChild(ta);
  }

  /* ---------- 导入 / 导出 ---------- */
  function exportFile() {
    var blob = new Blob([JSON.stringify(content, null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "content.json"; a.click();
    URL.revokeObjectURL(a.href);
  }
  function importFile(file) {
    var rd = new FileReader();
    rd.onload = function () {
      try {
        var d = JSON.parse(rd.result);
        if (!d.pages) throw new Error("格式错误");
        content = d; selected = 0; editingBrand = false; clearSelection();
        undoStack = []; redoStack = [];
        commit(); renderAll(); updateUndoButtons(); alert("导入成功");
      } catch (e) { alert("导入失败：" + e.message); }
    };
    rd.readAsText(file);
  }

  /* ---------- 绑定 ---------- */
  function bindGlobal() {
    if (window.__adminGlobalBound) return;   // 幂等：防止任何情况下（如重复 bootstrap）按钮/快捷键被绑两次，避免「一次点击触发两次 undo」
    window.__adminGlobalBound = true;
    // 属性面板撤销：焦点进入任意输入框时标记「待记」，首次真正 input/change 才记一条撤销基线，
    // 避免「点一下输入框没改值」也塞一条空操作基线（那样撤销要白按好几下）。
    var propsBox = $("edProps");
    if (propsBox) {
      propsBox.addEventListener("focusin", function (e) {
        if (e.target && e.target.matches && e.target.matches("input,textarea,select")) e.target._needSnap = true;
      });
      function snapOnEdit(e) {
        if (e.target && e.target._needSnap) { snapshot(); e.target._needSnap = false; }
      }
      propsBox.addEventListener("input", snapOnEdit);
      propsBox.addEventListener("change", snapOnEdit);
      propsBox.addEventListener("focusout", function (e) { if (e.target) e.target._needSnap = false; });
    }

    $("btnSave").addEventListener("click", saveAndUpdate);
    $("btnShare").addEventListener("click", showShare);
    $("btnExport").addEventListener("click", exportFile);
    // 导出 PDF：新开查看器（?export=1 模式）触发逐页截图拼装，所见即所得
    $("btnPdf").addEventListener("click", function () { window.open(baseViewerUrl() + "album.html?export=1", "_blank"); });
    $("btnImport").addEventListener("click", function () { $("importInput").click(); });
    $("btnUndo").addEventListener("click", undo);
    $("btnRedo").addEventListener("click", redo);

    $("importInput").addEventListener("change", function (e) {
      if (e.target.files && e.target.files[0]) importFile(e.target.files[0]);
      e.target.value = "";
    });
    // 自适应压缩：循环降边/降质，确保 base64 长度 <= 90KB，使「图片上传请求体(base64 + JSON 包裹)」
    // 稳定低于 CloudBase HTTP 网关 100KB 限制（实测 90KB OK、120KB 被 413 拒绝），上传必成功。
    function compressImageToDataUrl(srcImg, w, h) {
      try {
        var ow = w || (srcImg && srcImg.naturalWidth) || 0, oh = h || (srcImg && srcImg.naturalHeight) || 0;
        if (!(ow > 0 && oh > 0)) return null;
        var MAX_B64 = 90000; // base64 上限，留余量给 JSON 包裹不超过 100KB 网关
        var sizes = [1600, 1280, 1024, 860, 720, 600, 480];
        var quals = [0.85, 0.75, 0.65, 0.55, 0.45, 0.38, 0.3];
        for (var si = 0; si < sizes.length; si++) {
          var scale = Math.min(1, sizes[si] / Math.max(ow, oh));
          var cw = Math.max(1, Math.round(ow * scale)), ch = Math.max(1, Math.round(oh * scale));
          for (var qi = 0; qi < quals.length; qi++) {
            var canvas = document.createElement("canvas");
            canvas.width = cw; canvas.height = ch;
            var ctx = canvas.getContext("2d");
            // PNG 透明区黑底修复：canvas 初始为全透明，直接 toDataURL("image/jpeg") 会丢弃 alpha，
            // 透明像素被当作黑色 → 导入的透明 PNG 出现黑底。先铺白底再绘制，透明区即呈白色，
            // 与原图透明区 RGB(255,255,255) 的视觉效果一致。
            ctx.fillStyle = "#FFFFFF";
            ctx.fillRect(0, 0, cw, ch);
            ctx.drawImage(srcImg, 0, 0, cw, ch);
            var du = canvas.toDataURL("image/jpeg", quals[qi]);
            if (du.length <= MAX_B64) return du;
          }
        }
        // 兜底：最小档（极超大图，仍可能压不进 90KB，由保存前清洗与明确报错兜底）
        var cv2 = document.createElement("canvas");
        cv2.width = 480; cv2.height = Math.max(1, Math.round(480 * oh / ow));
        var ctx2 = cv2.getContext("2d");
        // 同主循环：铺白底，避免透明 PNG 兜底导出 JPEG 后透明区变黑
        ctx2.fillStyle = "#FFFFFF";
        ctx2.fillRect(0, 0, cv2.width, cv2.height);
        ctx2.drawImage(srcImg, 0, 0, 480, Math.max(1, Math.round(480 * oh / ow)));
        return cv2.toDataURL("image/jpeg", 0.3);
      } catch (e) { return null; }
    }

    // 把（自适应压缩的）图片 base64 上传到云端存储，返回公开读 URL。
    // 失败重试 2 次（指数退避）以恢复偶发网络失败；仍失败则回退 base64（图不丢），
    // 但保存前 ensureImagesUploaded 会再次尝试清洗，若还失败保存时给明确报错而非静默同步失败。
    function uploadImageToCloud(dataUrl) {
      return new Promise(function (resolve) {
        if (!cloudUrl()) { resolve(dataUrl); return; }
        var attempt = 0, maxA = 3, delays = [800, 1800];
        function tryOnce() {
          attempt++;
          var ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
          var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 30000);
          var headers = { "Content-Type": "application/json" };
          var tk = cloudToken();
          if (tk) headers["x-album-token"] = tk;
          var opts = { method: "POST", headers: headers, body: JSON.stringify({ _action: "upload-image", image: dataUrl }), mode: "cors" };
          if (ctl) opts.signal = ctl.signal;
          fetch(cloudUrl(), opts)
            .then(function (r) {
              return r.text().then(function (t) {
                var j = null; try { j = JSON.parse(t); } catch (e) {}
                if (!r.ok || !j || !j.ok || !j.url) throw new Error("upload failed");
                return j.url;
              });
            })
            .then(function (url) { clearTimeout(timer); resolve(url); })
            .catch(function () { clearTimeout(timer); if (attempt < maxA && dataUrl.indexOf("data:") === 0) { setTimeout(tryOnce, delays[attempt - 1]); } else { resolve(dataUrl); } });
        }
        tryOnce();
      });
    }

    // 压缩 + 上传一体化：返回 Promise(url 或 base64)
    function compressAndUploadImage(srcImg, w, h) {
      var dataUrl = compressImageToDataUrl(srcImg, w, h) || (srcImg && srcImg.src) || "";
      if (!dataUrl) return Promise.resolve("");
      return uploadImageToCloud(dataUrl);
    }

    $("fileInput").addEventListener("change", function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) { pendingInsertImage = false; e.target.value = ""; return; }
      var rd = new FileReader();
      rd.onload = function () {
        var dataUrl = rd.result;
        var tmp = new Image();
        tmp.onload = function () {
          // 压缩并上传到云端存储，拿到公开读 URL（content.json 只存 URL，整份极小，绝不过 100KB 网关）
          compressAndUploadImage(tmp, tmp.naturalWidth, tmp.naturalHeight).then(function (finalSrc) {
            if (pendingInsertImage) {
              // 直接插入模式：新建图片元素，按原图真实比例、默认完整显示（不裁剪）
              pendingInsertImage = false;
              insertImageElement(finalSrc, tmp.naturalWidth, tmp.naturalHeight);
            } else if (uploadTargetEl) {
              // 替换现有图片：默认完整显示（contain），框尺寸不变
              uploadTargetEl.src = finalSrc;
              uploadTargetEl.ox = 50; uploadTargetEl.oy = 50;
              var d = elDom(uploadTargetEl.id);
              var rect = d ? d.getBoundingClientRect() : null;
              if (rect && rect.width > 0 && rect.height > 0 && tmp.naturalWidth && tmp.naturalHeight) {
                var coverScale = Math.max(rect.width / tmp.naturalWidth, rect.height / tmp.naturalHeight);
                var containScale = Math.min(rect.width / tmp.naturalWidth, rect.height / tmp.naturalHeight);
                uploadTargetEl.scale = Math.min(1, containScale / coverScale);
              }
              rebuildEl(uploadTargetEl); selectOnly(uploadTargetEl.id);
              uploadTargetEl = null;
            }
            e.target.value = "";
            markDirty();
          });
        };
        tmp.onerror = function () {
          if (pendingInsertImage) {
            pendingInsertImage = false;
            insertImageElement(dataUrl, 0, 0);
          } else if (uploadTargetEl) {
            uploadTargetEl.src = dataUrl; rebuildEl(uploadTargetEl); selectOnly(uploadTargetEl.id); uploadTargetEl = null;
          }
          e.target.value = "";
          markDirty();
        };
        tmp.src = dataUrl;
      };
      rd.readAsDataURL(f);
    });

    // 分享弹窗
    $("copyShare").addEventListener("click", function () { copyText($("shareUrl").value); $("copyTip").textContent = "已复制"; });
    $("closeShare").addEventListener("click", function () { $("shareModal").style.display = "none"; });
    $("shareModal").addEventListener("click", function (e) { if (e.target === this) this.style.display = "none"; });

    $("genShort").addEventListener("click", function () {
      var url = baseViewerUrl() + "index.html#d=" +
        (window.LZString ? LZString.compressToEncodedURIComponent(JSON.stringify(content)) : encodeURIComponent(JSON.stringify(content)));
      $("shareUrl").value = url;
      $("copyTip").style.color = "";
      $("copyTip").textContent = "可转发短链已生成并填入上方，点「复制」即可发微信（图片请用外链网址）。";
      copyText(url);
    });

    $("genQR").addEventListener("click", function () {
      var box = $("qrcodeBox"); box.innerHTML = "";
      // 二维码指向：优先用户自部署的干净域名（WhatsApp 可扫），否则回退云函数网关（?view=1）。
      // 内容由云端实时同步，故后台每次「保存」即更新云端，客人扫同一个码永远是最新版——可放心印刷、永久有效。
      var url = cloudViewerUrl();
      // 白底卡片 + 容错 M(15%) + 放大到 320px：M 密度低、易被 WhatsApp 内置弱扫码器识别；白底保证 quiet zone。
      box.style.background = "#fff";
      box.style.padding = "16px";
      box.style.borderRadius = "12px";
      box.style.display = "inline-block";
      box.style.boxShadow = "0 4px 16px rgba(0,0,0,.18)";
      if (window.QRCode) {
        new QRCode(box, { text: url, width: 320, height: 320, correctLevel: QRCode.CorrectLevel.M, colorDark: "#000000", colorLight: "#ffffff" });
      }
      if ($("shareUrl")) $("shareUrl").value = url;
      $("qrWrap").style.display = "block";
      $("copyTip").style.color = "#9fe6b0";
      // 动态提示：根据当前二维码实际指向的地址给出说明
      var customDom = null;
      try { customDom = localStorage.getItem("albumCustomDomain"); } catch (e) {}
      var tip;
      if (customDom && /^https?:\/\//i.test(customDom)) {
        tip = "✓ 此码指向您自部署的域名（" + customDom + "），为正规托管地址，微信与 WhatsApp 均可直接扫码打开，且内容随后台「保存」实时更新。";
      } else if (cloudUrl()) {
        tip = "✓ 此码为永久固定地址（腾讯云域名），微信可直接扫。若 WhatsApp 扫码后打不开，多为其对 app.tcloudbase.com 网关域名信任偏低——可在上方④「自部署观看域名」填入您部署到 Netlify 等的网址，二维码即改指该干净域名；或点上方链接「复制」后直接发到 WhatsApp 聊天（比扫码更稳）。";
      } else {
        tip = "⚠ 尚未配置云端同步端点：此码暂时指向当前部署内容，内容更新后需重新生成。请先在③填写云端端点并测试连接。";
      }
      $("copyTip").textContent = tip;
    });

    // ④ 自部署观看域名：保存到 localStorage，二维码随之指向该干净域名（WhatsApp 兼容）
    $("saveCustomDomain").addEventListener("click", function () {
      var v = ($("customDomain").value || "").trim();
      var st = $("customDomainStatus");
      if (!v) {
        try { localStorage.removeItem("albumCustomDomain"); } catch (e) {}
        st.style.color = ""; st.textContent = "已清除，二维码将回退云端地址。";
        return;
      }
      if (!/^https?:\/\//i.test(v)) {
        st.style.color = "#ffb4b4"; st.textContent = "请填写以 http(s):// 开头的完整网址";
        return;
      }
      try { localStorage.setItem("albumCustomDomain", v); } catch (e) {}
      st.style.color = "#9fe6b0";
      st.textContent = "✓ 已保存，生成的二维码将指向：" + v;
    });
    $("downloadQR").addEventListener("click", function () {
      var c = $("qrcodeBox").querySelector("canvas");
      if (!c) return;
      var a = document.createElement("a"); a.href = c.toDataURL("image/png"); a.download = "youanna-qr.png"; a.click();
    });

    $("shareStandalone").addEventListener("click", function () {
      buildStandaloneHTML(function (html) {
        var blob = new Blob([html], { type: "text/html" });
        var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "youanna-album.html"; a.click();
        URL.revokeObjectURL(a.href);
        $("copyTip").style.color = "#9fe6b0";
        $("copyTip").textContent = "✓ 已下载独立画册，用微信发客户即可直接打开（含当前修改）。";
      });
    });

    // 键盘：撤销/重做 + 元素操作（输入框内不拦截，保留原生）
    document.addEventListener("keydown", function (e) {
      var t = e.target && e.target.tagName;
      var editing = t === "INPUT" || t === "TEXTAREA" || t === "SELECT" || (e.target && e.target.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); if (!e.repeat) { e.shiftKey ? redo() : undo(); } return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
      if (editing) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") { if (primaryId()) { e.preventDefault(); copySel(); } return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") { if (elClip.length) { e.preventDefault(); pasteEl(); } return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") { if (primaryId()) { e.preventDefault(); dupEl(); } return; }
      if (!primaryId()) return;
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); deleteEl(); return; }
      if (e.key.indexOf("Arrow") === 0) {
        e.preventDefault();
        var step = e.shiftKey ? 2 : 0.5;
        selectedElIds.forEach(function (id) {
          var el = findEl(id); if (!el) return;
          if (e.key === "ArrowLeft") el.x = clamp((el.x || 0) - step, 0, 100 - (el.w || 20));
          else if (e.key === "ArrowRight") el.x = clamp((el.x || 0) + step, 0, 100 - (el.w || 20));
          else           if (e.key === "ArrowUp") el.y = clamp((el.y || 0) - step, 0, (el.h == null) ? 100 : 100 - (el.h || 0));
          else if (e.key === "ArrowDown") el.y = clamp((el.y || 0) + step, 0, (el.h == null) ? 100 : 100 - (el.h || 0));
          updateElDom(el);
        });
        applyGuides(findEl(primaryId()), canvasEl.getBoundingClientRect());
        markDirty();
      }
    });

    window.addEventListener("beforeunload", function (e) { if (dirty) { e.preventDefault(); e.returnValue = ""; } });
  }

  // 记住密码：用 localStorage 持久化（base64 模糊化，非加密；仅本机单密码后台场景）
  var REMEMBER_KEY = "youanna_pw_remember";

  function tryLogin() {
    if ($("pw").value === ADMIN_PASSWORD) {
      if ($("remember") && $("remember").checked) {
        try { localStorage.setItem(REMEMBER_KEY, btoa(unescape(encodeURIComponent($("pw").value)))); } catch (e) {}
      } else {
        try { localStorage.removeItem(REMEMBER_KEY); } catch (e) {}
      }
      $("login").style.display = "none";
      sessionStorage.setItem("youanna_admin", "1");
      bootstrap();
    } else { $("pwErr").textContent = "密码错误，请重试"; }
  }

  function init() {
    $("loginBtn").addEventListener("click", tryLogin);
    $("pw").addEventListener("keydown", function (e) { if (e.key === "Enter") tryLogin(); });
    var resetBtn = $("resetTplBtn");
    if (resetBtn) resetBtn.addEventListener("click", function () {
      if (!confirm("⚠️ 确定要恢复为默认 9 页模板吗？\n当前所有编辑内容将被覆盖，且无法撤销。")) return;
      snapshot();
      content = defaultContent();
      selected = 0; editingBrand = false; clearSelection();
      commit(); markDirty(); renderAll();
    });
    // 恢复线上内容：用内联的已发布完整内容覆盖当前后台（换域名/localStorage 丢失时的自救）
    var restoreBtn = $("btnRestore");
    if (restoreBtn) restoreBtn.addEventListener("click", function () {
      if (!window.__ALBUM_DEFAULT__) { alert("后台未内置线上内容，无法恢复"); return; }
      if (!confirm("确定用线上已发布的完整内容覆盖当前后台吗？\n当前未保存的改动会丢失。\n（覆盖后已写入本地，下次打开即为该内容）")) return;
      content = JSON.parse(JSON.stringify(window.__ALBUM_DEFAULT__));
      normalizeSections();
      if (content.fontScale == null) content.fontScale = 1;
      selected = 0; editingBrand = false; clearSelection();
      undoStack = []; redoStack = [];
      renderAll(); updateUndoButtons();
      commit();
    });
    if (sessionStorage.getItem("youanna_admin") === "1") {
      $("login").style.display = "none";
      bootstrap();
    } else {
      // 记住密码：自动填回并勾选，且因密码已知正确，直接进入后台
      var saved = null;
      try { saved = localStorage.getItem(REMEMBER_KEY); } catch (e) {}
      if (saved) {
        var pw = "";
        try { pw = decodeURIComponent(escape(atob(saved))); } catch (e) { pw = ""; }
        if (pw) {
          $("pw").value = pw;
          if ($("remember")) $("remember").checked = true;
          tryLogin();
        }
      }
    }
    bindGlobal();
    var types = [
      ["home", "首页"], ["about", "优安纳简介"], ["rd", "科研创新"], ["honors", "资质荣誉"],
      ["new", "新品"], ["folding", "折叠伞"], ["straight", "直骨伞"], ["kids", "童伞"], ["contact", "联系我们"]
    ];
    $("addMenu").innerHTML = types.map(function (t) { return '<button class="mini" data-t="' + t[0] + '">+ ' + t[1] + "</button>"; }).join("");
    Array.prototype.slice.call($("addMenu").querySelectorAll(".mini")).forEach(function (b) {
      b.addEventListener("click", function () {
        snapshot();
        content.pages.push(template(b.getAttribute("data-t")));
        selected = content.pages.length - 1; editingBrand = false; clearSelection();
        markDirty(); renderAll();
      });
    });
    initCloudEndpoint();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
