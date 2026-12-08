/* ===== 优安纳伞业 H5 电子画册 · 静态预览海报 ===== */
(function () {
  "use strict";
  function loadContent() {
    var hash = location.hash || "";
    if (hash.indexOf("#c=") === 0) { try { return JSON.parse(decodeURIComponent(hash.slice(3))); } catch (e) {} }
    var ls = localStorage.getItem("youanna_brochure");
    if (ls) { try { return JSON.parse(ls); } catch (e) {} }
    return null;
  }
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

  function card(p, brand) {
    var bg = (p.bg || brand.primary || "#13283f");
    var accent = brand.accent || "#c9a24b";
    var inner = "";
    if (p.type === "cover") {
      inner = '<div class="c-title">' + esc(p.title || brand.name) + "</div>" +
        '<div class="c-sub" style="color:' + accent + '">' + esc(p.subtitle || brand.slogan) + "</div>" +
        (p.slogan ? '<div class="c-slogan">' + esc(p.slogan) + "</div>" : "");
    } else if (p.type === "about") {
      inner = '<div class="c-title sm">' + esc(p.title || "企业简介") + "</div>" +
        '<div class="c-text">' + esc((p.text || "").slice(0, 80)) + (p.text && p.text.length > 80 ? "…" : "") + "</div>";
    } else if (p.type === "concept") {
      inner = '<div class="c-title sm">' + esc(p.title || "品牌理念") + "</div>" +
        (p.blocks || []).slice(0, 2).map(function (b) { return '<div class="c-text">· ' + esc(b.heading || "") + "</div>"; }).join("");
    } else if (p.type === "contact") {
      inner = '<div class="c-title sm">' + esc(p.title || "联系我们") + "</div>" +
        '<div class="c-text">' + esc(p.website || "") + "</div>";
    } else {
      inner = '<div class="c-title sm">' + esc(p.title || p.type) + "</div>";
    }
    var media = (p.image || (p.products && p.products[0]) || (p.items && p.items[0]) || (p.blocks && p.blocks[0] && p.blocks[0].image))
      ? '<div class="c-media" style="background-image:url(\'' + (p.image || (p.products && p.products[0]) || (p.items && p.items[0]) || (p.blocks && p.blocks[0].image)) + "')\"></div>"
      : '<div class="c-media ph">图片占位</div>';
    return '<div class="card" style="background:' + bg + '">' +
      '<div class="c-type">' + esc(({ cover: "封面", about: "简介", concept: "理念", contact: "联系", product: "产品", investment: "招商", case: "案例", certificate: "资质" }[p.type] || p.type)) + "</div>" +
      media + '<div class="c-body">' + inner + "</div></div>";
  }

  function build() {
    var c = loadContent();
    if (c) render(c);
    else fetch("content.json").then(function (r) { return r.json(); }).then(render).catch(function () {
      document.getElementById("posterPages").innerHTML = "<p>未找到内容</p>";
    });
    function render(content) {
      var brand = content.brand || {};
      document.getElementById("posterBrand").textContent = brand.name || "优安纳伞业";
      document.getElementById("posterPages").innerHTML = content.pages.map(function (p) { return card(p, brand); }).join("");
    }
  }
  build();
  document.getElementById("printBtn").addEventListener("click", function () { window.print(); });
})();
