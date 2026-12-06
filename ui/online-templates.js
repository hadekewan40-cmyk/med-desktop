// MED desktop, online section: print templates (the design of each kind of paper: fonts, colours, header, tables, parts and paper,
// for the whole hospital or one branch). Administration permissions, so it needs the person's full account. Read and written live
// through /api/sync/v1/online/templates with the website's own checks; the database checks every key and value again.
(function () {
  "use strict";
  var M = window.MED, O = M && M.online;
  if (!O || !O.addSection) return;
  var $ = function (id) { return document.getElementById(id); };
  var el = M.el;

  var SECTION = "templates";
  var S = { b: "", kind: "invoice", data: null, dirty: false };
  var KINDS = { invoice: "الفاتورة", prescription: "الوصفة", lab: "تقرير المختبر", imaging: "تقرير الأشعة", visit: "ملخص الزيارة", discharge: "ملخص الخروج", summary: "ملخص المريض" };
  var COLORS = { accent: "اللون الأساسي", ink: "النص", muted: "النص الخافت", soft: "خلفية فاتحة", line: "الخطوط", head_fg: "نص الترويسة الملونة" };
  var LAYOUTS = { start: "في البداية", end: "في النهاية", center: "في الوسط" };
  var RULES = { none: "بلا", line: "رفيع", thick: "سميك", band: "شريط ملوّن" };
  var TITLES = { plain: "نص", band: "شريط", pill: "إطار دائري" };
  var TABLES = { lines: "خطوط", zebra: "أشرطة متبادلة", grid: "شبكة", minimal: "مبسّط" };
  var PATIENTS = { soft: "خلفية", outline: "إطار", none: "بلا" };
  var PAPERS = { a4: "A4", a5: "A5", thermal80: "رول حراري 80 مم", thermal58: "رول حراري 58 مم" };
  var ORIENT = { portrait: "طولي", landscape: "عرضي" };
  var FLAGS = { show_logo: "إظهار الشعار", show_barcode: "باركود رقم الملف", show_signatures: "خطوط التوقيع", show_footer: "تذييل الورقة", show_printed_by: "من طبع ومتى", show_confidential: "عبارة السرّية" };
  var MARGINS = { margin_top: "أعلى", margin_right: "يمين", margin_bottom: "أسفل", margin_left: "يسار" };
  var HEX = /^#[0-9a-f]{6}$/i;

  O.addSection({ id: "templates", icon: "report", title: "قوالب الطباعة", sub: "شكل كل ورقة تطبعها المنشأة: خطوط وألوان وترويسة وجداول وهوامش، للمستشفى كله أو لفرع. يحتاج حسابك الكامل.", open: function () { S.b = ""; S.kind = "invoice"; S.dirty = false; open(); } });
  function open() { M.online.full.openAdmin("الإدارة", "قوالب الطباعة", "صمّم شكل كل ورقة تطبعها منشأتك، مع معاينة تقريبية. كل خيار هنا قائمة محددة أو رقم أو نص قصير يُطبع كما هو.", load); }
  function load() {
    $("sc-err").hidden = true;
    O.useFull(SECTION, true);
    var q = {}; if (S.b) q.b = S.b;
    return O.read(SECTION, q).then(function (d) { S.data = d; S.b = d.branch || ""; S.dirty = false; paint(); }).catch(function (e) { M.online.full.problem(e, load); });
  }
  function opts(list, names, blank) { return (blank ? [["", blank]] : []).concat(list.map(function (x) { return [x, names[x] || x]; })); }
  function savedOf(d, kind) {
    var base = d.rows.find(function (r) { return r.kind === kind && r.branchId === null; });
    var mine = S.b ? d.rows.find(function (r) { return r.kind === kind && r.branchId === S.b; }) : null;
    return { config: Object.assign({}, base ? base.config : {}, mine ? mine.config : {}), own: !!mine, base: !!base };
  }

  function paint() {
    var d = S.data, body = $("sc-body");
    $("sc-sub").hidden = true;
    O.seg($("sc-branch"), [["", "المستشفى كله"]].concat(d.branches.map(function (b) { return [b.id, b.name]; })), S.b, function (id) { S.b = id; load(); });
    $("sc-branch").hidden = d.branches.length === 0;
    O.seg($("sc-tabs"), d.kinds.map(function (k) { return [k, KINDS[k] || k]; }), S.kind, function (k) { S.kind = k; paint(); });
    $("sc-tabs").hidden = false;
    body.textContent = "";
    var s = savedOf(d, S.kind), v = Object.assign({}, s.config);
    var state = S.b ? (s.own ? ["تصميم خاص بالفرع", "accent"] : ["من المستشفى", null]) : (s.base ? ["تصميم محفوظ", "accent"] : ["التصميم الأساسي", null]);
    var top = el("div", "sx-row tpl-top");
    top.appendChild(el("b", null, KINDS[S.kind]));
    top.appendChild(el("span", "chip" + (state[1] ? " " + state[1] : ""), state[0]));
    body.appendChild(top);
    if (S.b) body.appendChild(el("p", "warn-box", "لهذا الفرع تصميم خاص يغلب تصميم المستشفى. «إعادة» ترجعه لتصميم المستشفى."));

    var grid = el("div", "split print-split"), p = O.panel("التصميم", "report"), f = O.form("sx-panel-b tpl-form");
    var pv = O.panel("معاينة", "print"), prev = el("div", "tpl-sheet");
    pv.appendChild(prev); pv.appendChild(el("p", "sx-li-s pad", "بيانات المعاينة وهمية. الورقة الحقيقية تُرسم على الموقع بنفس القيم."));
    var fields = {};
    function group(title) { f.appendChild(el("h3", "sx-h3", title)); var g = el("div", "vgrid"); f.appendChild(g); return g; }
    function pick(g, key, label, list) {
      var x = O.field(label, O.select(list, v[key] || ""));
      x.input.addEventListener("change", function () { if (x.input.value) v[key] = x.input.value; else delete v[key]; touch(); });
      g.appendChild(x.label); fields[key] = x; return x;
    }
    function num(g, key, label, lo, hi, hint) {
      var x = O.field(label + " (" + M.ltr(lo + "–" + hi) + ")", O.input({ inputmode: "decimal", dir: "ltr", maxlength: "4", value: v[key] != null ? String(v[key]) : "", placeholder: hint || "" }));
      x.input.addEventListener("input", function () {
        var t = x.input.value.trim(), n = Number(t);
        x.err.textContent = "";
        if (!t) delete v[key];
        else if (Number.isFinite(n) && n >= lo && n <= hi) v[key] = n;
        else { delete v[key]; x.err.textContent = "رقم بين " + lo + " و" + hi + "."; }
        touch();
      });
      g.appendChild(x.label); fields[key] = x; return x;
    }
    function words(g, key, label, max, hint) {
      var x = O.field(label, O.input({ maxlength: String(max), value: v[key] || "", placeholder: hint }), true);
      x.input.addEventListener("input", function () { var t = x.input.value.trim(); if (t) v[key] = t; else delete v[key]; touch(); });
      g.appendChild(x.label); fields[key] = x;
    }

    var fonts = d.fonts.map(function (x) { return [x.id, x.name]; });
    var g1 = group("الخطوط");
    pick(g1, "body_font", "خط النص", [["", "الأساسي"]].concat(fonts));
    pick(g1, "head_font", "خط العناوين", [["", "نفس خط النص"]].concat(fonts));
    num(g1, "font_pt", "حجم الخط", 7, 16, "10");
    num(g1, "line_height", "تباعد الأسطر", 1.1, 2.2, "1.45");

    f.appendChild(el("h3", "sx-h3", "الألوان"));
    var cg = el("div", "tpl-colors"); f.appendChild(cg);
    Object.keys(COLORS).forEach(function (k) {
      var row = el("div", "tpl-color"), dot = el("span", "swatch"), x = O.field(COLORS[k], O.input({ maxlength: "7", dir: "ltr", value: v[k] || "", placeholder: "تلقائي" }));
      dot.setAttribute("aria-hidden", "true");
      var paintDot = function () { dot.style.background = HEX.test(x.input.value.trim()) ? x.input.value.trim() : "transparent"; dot.classList.toggle("auto", !HEX.test(x.input.value.trim())); };
      x.input.addEventListener("input", function () {
        var t = x.input.value.trim(); x.err.textContent = "";
        if (!t) delete v[k]; else if (HEX.test(t)) v[k] = t.toLowerCase(); else { delete v[k]; x.err.textContent = "6 خانات مثل #0A5C5C"; }
        paintDot(); touch();
      });
      paintDot();
      row.appendChild(dot); row.appendChild(x.label); cg.appendChild(row); fields[k] = x;
    });
    f.appendChild(el("p", "sx-li-s", "اترك الخانة فارغة ليُحسب اللون تلقائيًا من اللون الأساسي أو من هوية الطباعة."));

    var g3 = group("الترويسة");
    pick(g3, "head_layout", "موضع الاسم والشعار", opts(d.layouts, LAYOUTS, "الأساسي"));
    pick(g3, "head_rule", "الخط تحت الترويسة", opts(d.rules, RULES, "الأساسي"));
    pick(g3, "title_style", "شكل عنوان الورقة", opts(d.titles, TITLES, "الأساسي"));
    var g4 = group("الجداول والمريض");
    pick(g4, "table_style", "شكل الجداول", opts(d.tables, TABLES, "الأساسي"));
    pick(g4, "patient_style", "خانة المريض", opts(d.patients, PATIENTS, "الأساسي"));
    num(g4, "radius_mm", "استدارة الزوايا (مم)", 0, 10, "2");

    f.appendChild(el("h3", "sx-h3", "الأجزاء"));
    var flags = el("div", "tpl-flags"); f.appendChild(flags);
    d.flags.forEach(function (k) {
      var x = O.field(FLAGS[k] || k, O.select([["", "الأساسي"], ["1", "نعم"], ["0", "لا"]], v[k] === true ? "1" : v[k] === false ? "0" : ""));
      x.input.addEventListener("change", function () { if (x.input.value === "") delete v[k]; else v[k] = x.input.value === "1"; touch(); });
      flags.appendChild(x.label); fields[k] = x;
    });
    var g5 = el("div", "vgrid"); f.appendChild(g5);
    words(g5, "watermark", "علامة مائية (نص)", 40, "مثل: نسخة أو مسودة");
    words(g5, "note", "سطر تحت الترويسة", 240, "مثل: الدوام من الثامنة إلى الثامنة");

    var g6 = group("الورقة");
    pick(g6, "paper", "المقاس", opts(["a4", "a5", "thermal80", "thermal58"], PAPERS, "من هوية الطباعة"));
    pick(g6, "orientation", "الاتجاه", opts(d.orientations, ORIENT, "الأساسي"));
    d.margins.forEach(function (k) { num(g6, k, "هامش " + MARGINS[k] + " (مم)", 3, 40, ""); });

    // actions
    var err = el("small", "err"), row = el("div", "sx-row tpl-acts");
    var save = el("button", "sx-btn sx-btn-primary", "حفظ هذه الورقة"); save.type = "submit";
    var all = el("button", "sx-btn sx-btn-ghost", "حفظ لكل الأوراق"); all.type = "button";
    var reset = el("button", "sx-btn sx-btn-ghost", S.b ? "إعادة لتصميم المستشفى" : "إعادة للتصميم الأساسي"); reset.type = "button";
    var dirty = el("span", "chip warn", "تعديلات لم تُحفظ"); dirty.hidden = true;
    row.appendChild(err); row.appendChild(dirty); row.appendChild(reset); row.appendChild(all); row.appendChild(save);
    f.appendChild(row);
    if (!d.manage) { f.querySelectorAll("input, select, button").forEach(function (x) { x.disabled = true; }); f.prepend(el("p", "warn-box", "لا تملك صلاحية تعديل قوالب الطباعة.")); }

    // A second press confirms a step that replaces more than this paper (no browser dialog).
    function confirmTwice(btn, text, run) {
      var first = btn.textContent, armed = false, timer = 0;
      btn.addEventListener("click", function () {
        if (!armed) { armed = true; btn.textContent = text; btn.classList.add("sx-btn-danger"); timer = setTimeout(function () { armed = false; btn.textContent = first; btn.classList.remove("sx-btn-danger"); }, 4000); return; }
        clearTimeout(timer); armed = false; btn.textContent = first; btn.classList.remove("sx-btn-danger"); run();
      });
    }
    function send(op, kinds, said) {
      O.submit(f, { op: op, branch: S.b, kinds: kinds, config: op === "save" ? v : undefined }, fields, err, function () { M.say(said); load(); }, SECTION);
    }
    f.addEventListener("submit", function (ev) { ev.preventDefault(); send("save", [S.kind], "✓ حُفظ. يظهر على الأوراق التالية."); });
    confirmTwice(all, "اضغط مرة ثانية: يُستبدل تصميم كل الأوراق", function () { send("save", d.kinds.slice(), "✓ حُفظ لكل أنواع الأوراق."); });
    confirmTwice(reset, "اضغط مرة ثانية للتأكيد", function () { send("reset", [S.kind], "✓ أُعيد التصميم."); });

    function touch() { S.dirty = true; dirty.hidden = false; refresh(); }
    function fontOf(id) { var x = d.fonts.find(function (q) { return q.id === id; }); return x ? x.stack : ""; }
    function refresh() {
      var accent = v.accent || d.profile.accent || d.colors.accent;
      var st = prev.style;
      st.setProperty("--tp-accent", accent);
      st.setProperty("--tp-ink", v.ink || d.colors.ink);
      st.setProperty("--tp-muted", v.muted || d.colors.muted);
      st.setProperty("--tp-soft", v.soft || "color-mix(in srgb, " + accent + " 7%, white)");
      st.setProperty("--tp-line", v.line || "color-mix(in srgb, " + accent + " 20%, white)");
      st.setProperty("--tp-head-fg", v.head_fg || "#ffffff");
      st.setProperty("--tp-font", fontOf(v.body_font) || "inherit");
      st.setProperty("--tp-head-font", fontOf(v.head_font || v.body_font) || "inherit");
      st.setProperty("--tp-fs", (v.font_pt || 10) * 1.25 + "px");
      st.setProperty("--tp-lh", String(v.line_height || 1.45));
      st.setProperty("--tp-radius", (v.radius_mm != null ? v.radius_mm : 2) * 3 + "px");
      ["margin_top", "margin_right", "margin_bottom", "margin_left"].forEach(function (k) { st.setProperty("--tp-" + k.slice(7), (v[k] || 12) * 2 + "px"); });
      var paper = v.paper || d.profile.paper || "a4";
      prev.dataset.paper = paper;
      prev.dataset.orient = (paper === "a4" || paper === "a5") && v.orientation === "landscape" ? "landscape" : "portrait";
      prev.dataset.head = v.head_layout || "start";
      prev.dataset.rule = v.head_rule || "line";
      prev.dataset.title = v.title_style || "plain";
      prev.dataset.table = v.table_style || "lines";
      prev.dataset.patient = v.patient_style || "soft";
      prev.textContent = "";
      if (v.watermark) prev.appendChild(el("div", "tp-wm", v.watermark));
      var head = el("div", "tp-head");
      if (v.show_logo !== false && d.profile.logo) { var im = el("img"); im.src = d.profile.logo; im.alt = ""; head.appendChild(im); }
      var nm = el("div", "tp-name"); nm.appendChild(el("b", null, d.profile.name || d.hospital || "—"));
      if (d.profile.tagline) nm.appendChild(el("span", null, d.profile.tagline));
      head.appendChild(nm); prev.appendChild(head);
      if (v.note) prev.appendChild(el("div", "tp-note", v.note));
      prev.appendChild(el("div", "tp-title", KINDS[S.kind]));
      var pt = el("div", "tp-patient");
      pt.appendChild(el("span", null, "المريض: مريض (وهمي)")); pt.appendChild(el("span", null, "رقم الملف: " + M.ltr("100234")));
      if (v.show_barcode) pt.appendChild(el("span", "tp-bar", "||| || ||| |"));
      prev.appendChild(pt);
      var t = el("table", "tp-table"), hr = el("tr");
      ["البند", "الكمية", "القيمة"].forEach(function (h) { hr.appendChild(el("th", null, h)); });
      var th = el("thead"); th.appendChild(hr); t.appendChild(th);
      var tb = el("tbody");
      [["بند تجريبي أول", "1", "25.000"], ["بند تجريبي ثانٍ", "2", "10.000"], ["بند تجريبي ثالث", "1", "7.500"]].forEach(function (r) {
        var tr = el("tr"); r.forEach(function (c, i) { var td = el("td", i ? "n" : null, i ? M.ltr(c) : c); tr.appendChild(td); }); tb.appendChild(tr);
      });
      t.appendChild(tb); prev.appendChild(t);
      if (v.show_signatures !== false) { var sg = el("div", "tp-sign"); sg.appendChild(el("span", null, "التوقيع")); sg.appendChild(el("span", null, "الختم")); prev.appendChild(sg); }
      if (v.show_footer !== false) {
        var ft = el("div", "tp-foot");
        if (v.show_confidential !== false) ft.appendChild(el("span", null, "سري: معلومات طبية"));
        if (v.show_printed_by !== false) ft.appendChild(el("span", null, "طبعه: موظف (وهمي)"));
        prev.appendChild(ft);
      }
    }
    refresh();

    p.appendChild(f);
    grid.appendChild(p); grid.appendChild(pv);
    body.appendChild(grid);
    M.paintIcons(body);
  }
})();
