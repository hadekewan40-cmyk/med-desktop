// MED desktop, online section: the laboratory's settings and safety screens (the test list with result lines and normal ranges,
// critical values with the notification log, result corrections, and critical limits). Read and written live through
// /api/sync/v1/online/lab with the website's own checks; never kept for later. Running samples (collect, results, verify) stays in
// the offline laboratory screen.
(function () {
  "use strict";
  var M = window.MED, O = M && M.online;
  if (!O) return;
  var $ = function (id) { return document.getElementById(id); };
  var el = M.el;
  // A number or code shown left to right inside the Arabic line.
  function ltr(t) { var x = el("span", null, String(t)); x.dir = "ltr"; return x; }
  var form = O.form, select = O.select, formRow = O.formRow, quick = O.quick, stepForm = O.stepForm;

  var SECTION = "lab";
  var S = { v: "", b: "", c: "", data: null, acct: false };
  var VIEWS = { tests: "قائمة التحاليل", critical: "القيم الحرجة", amendments: "التصحيحات", limits: "الحدود" };
  var CATS = { haematology: "أمراض الدم", chemistry: "الكيمياء", microbiology: "الأحياء الدقيقة", immunology: "المناعة", urinalysis: "البول", other: "أخرى" };
  var DIR = { low: "منخفضة حرجة", high: "مرتفعة حرجة", text: "إجابة حرجة" };
  var STATE = { open: "لم يُبلَّغ", notified: "أُبلغ، بانتظار الاستلام", acknowledged: "استُلمت" };
  var STONE = { open: "crit", notified: "warn", acknowledged: "ok" };
  var METHODS = [["phone", "هاتف"], ["in_person", "شخصيًا"], ["secure_message", "رسالة آمنة"], ["pager", "جهاز نداء"], ["other", "غير ذلك"]];
  var OUTCOMES = [["reached", "تم الوصول إليه"], ["no_answer", "لم يرد"], ["left_message", "تُركت رسالة"]];
  var CONTEXTS = [["all", "الكل"], ["adult", "البالغون (18+)"], ["child", "الأطفال (<18)"]];
  var ASTATE = { pending: "بانتظار المراجعة", approved: "معتمد", rejected: "مرفوض" };
  var ATONE = { pending: "warn", approved: "ok", rejected: null };
  var label = function (list, k) { var x = list.find(function (p) { return p[0] === k; }); return x ? x[1] : k; };

  O.addSection({ id: "lab", icon: "lab", title: "إعدادات المختبر والقيم الحرجة", sub: "قائمة التحاليل ونطاقاتها، القيم الحرجة وسجل الإبلاغ، تصحيح النتائج، وحدود القيم الحرجة.", open: function () { S.v = ""; S.c = ""; open(); } });
  function open() { O.openSection("التشخيص", "القيم الحرجة وتصحيح النتائج", "حدود القيم الحرجة يضعها المختبر بنفسه وفق سياسته المعتمدة. MED لا يأتي بحدود جاهزة. كل قيمة حرجة تبقى ظاهرة حتى يستلمها طبيب ويسجّل ما فعل.", load); }
  function load() {
    var q = {};
    if (S.v) q.v = S.v;
    if (S.b) q.b = S.b;
    if (S.c && (S.v === "tests" || !S.v)) q.c = S.c;
    $("sc-err").hidden = true;
    return M.call("account_status").catch(function () { return { step: "none" }; }).then(function (a) {
      S.acct = a.step === "ok";
      O.setFull(SECTION, S.acct);
      return O.read(SECTION, q);
    }).then(function (d) { S.data = d; S.v = d.view; S.b = d.branch; paint(); }).catch(function (e) {
      // The full account ended (timed out or signed out): carry on as the code session.
      if (e && e.code === "account" && S.acct) { S.acct = false; O.setFull(SECTION, false); return load(); }
      O.problem($("sc-err"), e);
    });
  }
  function chip(text, tone) { return el("span", "chip" + (tone ? " " + tone : ""), text); }
  function line(main, t, s) { main.appendChild(el("span", "sx-li-t", t)); if (s) main.appendChild(el("span", "sx-li-s", s)); }
  function stamp(iso) {
    if (!iso) return "—";
    try { return new Date(iso).toLocaleString("ar", { timeZone: S.data.timezone || "UTC", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); }
    catch (e) { return new Date(iso).toLocaleString("ar"); }
  }
  function textArea(max) { var t = el("textarea", "sx-input"); t.maxLength = max; t.rows = 2; return t; }
  function check(text) { var c = O.input({ type: "checkbox" }); c.className = ""; var l = el("label", "check-l", text); l.prepend(c); return { label: l, input: c, err: el("small") }; }

  function paint() {
    var d = S.data, body = $("sc-body");
    O.seg($("sc-tabs"), d.views.map(function (v) { return [v, VIEWS[v]]; }), S.v, function (v) { S.v = v; load(); });
    $("sc-sub").textContent = ""; $("sc-sub").hidden = true;
    O.seg($("sc-branch"), d.view === "tests" ? [] : d.branches.map(function (b) { return [b.id, b.name]; }), S.b, function (id) { S.b = id; load(); });
    body.textContent = "";
    if (!d.full) body.appendChild(el("p", "warn-box", "اشتراك المختبر للعرض فقط، فلا يمكن الحفظ."));
    ({ tests: tests, critical: critical, amendments: corrections, limits: limits }[d.view] || tests)(body, d);
    M.paintIcons(body);
  }

  // ---------------------------------------------------------------- the test list
  function tests(body, d) {
    var count = function (c) { return d.tests.filter(function (x) { return !c || x.category === c; }).length; };
    var cats = [["", "الكل (" + count() + ")"]].concat(d.cats.filter(function (c) { return count(c) > 0 || c === d.cat; }).map(function (c) { return [c, CATS[c] + " (" + count(c) + ")"]; }));
    O.seg($("sc-sub"), cats, d.cat || "", function (c) { S.c = c; load(); });
    $("sc-sub").hidden = false;
    var t = el("div", "sx-row"), host = el("div");
    t.style.marginBottom = "12px";
    if (d.full) t.appendChild(M.action("إضافة تحليل", function () { testForm(host, d); }, "plus"));
    body.appendChild(t); body.appendChild(host);
    var list = d.tests.filter(function (x) { return !d.cat || x.category === d.cat; }).sort(function (a, b) { return Number(b.active) - Number(a.active); });
    var p = O.panel("التحاليل (" + list.length + ")", "lab"), ul = el("ul", "sx-list");
    list.forEach(function (x) {
      var li = el("li", "sx-li test-li" + (x.active ? "" : " off")), main = el("div", "sx-li-main");
      line(main, x.name + " · " + x.code, CATS[x.category] + (x.container ? " · " + x.container : "") + (x.pointOfCare ? " · فحص سريع" : "") + " · المكونات: " + x.analytes.length);
      var refs = el("div", "refs");
      x.analytes.forEach(function (a) {
        var r = el("span", "ref");
        r.appendChild(el("b", null, a.name));
        var range = a.refText != null ? a.refText : a.refLow != null && a.refHigh != null ? a.refLow + "–" + a.refHigh : a.refHigh != null ? "≤ " + a.refHigh : a.refLow != null ? "≥ " + a.refLow : "";
        if (range || a.unit) { r.appendChild(document.createTextNode(" ")); r.appendChild(ltr(range + (a.unit ? " " + a.unit : ""))); }
        refs.appendChild(r);
      });
      main.appendChild(refs);
      li.appendChild(main);
      if (!x.active) li.appendChild(chip("موقوف", null));
      if (d.full) {
        var b = el("button", "sx-btn sx-btn-ghost", x.active ? "إيقاف" : "تفعيل");
        b.type = "button"; b.dataset.size = "sm";
        b.addEventListener("click", function () { quick(SECTION, { op: "test_active", id: x.id, active: !x.active }, function () { M.say(x.active ? "✓ أُوقف التحليل." : "✓ فُعّل التحليل."); load(); }, b); });
        li.appendChild(b);
      }
      ul.appendChild(li);
    });
    if (!list.length) ul.appendChild(el("li", "sx-empty", "لا تحاليل في هذه الفئة بعد."));
    p.appendChild(ul);
    body.appendChild(p);
  }
  // A new test with its result lines. Codes and lines are fixed after saving, because old results point to them.
  function testForm(host, d) {
    if (host.firstChild) { host.textContent = ""; return; }
    var p = O.panel("إضافة تحليل", "plus"), f = form("sx-panel-b test-form"), key = O.newKey();
    p.appendChild(el("p", "sx-li-s pad", "الرمز والمكونات لا تتغير بعد الحفظ، لأن النتائج القديمة تشير إليها. لتغييرها أوقف التحليل وأضف واحدًا جديدًا."));
    var fields = {
      code: O.field("الرمز", O.input({ maxlength: "20", dir: "ltr" })),
      name: O.field("اسم التحليل", O.input({ maxlength: "120" })),
      category: O.field("الفئة", select(Object.keys(CATS).map(function (c) { return [c, CATS[c]]; }), d.cat || "chemistry")),
      container: O.field("الأنبوب أو الوعاء (اختياري)", O.input({ maxlength: "60" }))
    };
    var poc = check("فحص سريع بجانب السرير");
    var grid = el("div", "vgrid");
    Object.keys(fields).forEach(function (k) { grid.appendChild(fields[k].label); });
    f.appendChild(grid); f.appendChild(poc.label);
    f.appendChild(el("h3", "sx-h3", "مكونات النتيجة"));
    var rows = el("div", "line-rows"), lineErr = el("small", "err");
    f.appendChild(rows); f.appendChild(lineErr);
    var lines = [];
    function addLine() {
      if (lines.length >= 40) return;
      var r = el("div", "line-row"), ln = {
        code: O.field("الرمز", O.input({ maxlength: "20", dir: "ltr" })), name: O.field("الاسم", O.input({ maxlength: "120" })),
        kind: O.field("النوع", select([["numeric", "رقم"], ["text", "نص"]], "numeric")), unit: O.field("الوحدة", O.input({ maxlength: "30", dir: "ltr" })),
        low: O.field("الحد الأدنى", O.input({ inputmode: "decimal", dir: "ltr", maxlength: "12" })), high: O.field("الحد الأعلى", O.input({ inputmode: "decimal", dir: "ltr", maxlength: "12" })),
        ref: O.field("القيمة الطبيعية", O.input({ maxlength: "60" }))
      };
      Object.keys(ln).forEach(function (k) { r.appendChild(ln[k].label); });
      var kindSync = function () { var text = ln.kind.input.value === "text"; ln.low.label.hidden = text; ln.high.label.hidden = text; ln.ref.label.hidden = !text; };
      ln.kind.input.addEventListener("change", kindSync); kindSync();
      var rm = el("button", "sx-btn sx-btn-ghost", "حذف المكوّن"); rm.type = "button"; rm.dataset.size = "sm";
      rm.addEventListener("click", function () { if (lines.length < 2) return; lines.splice(lines.indexOf(ln), 1); r.remove(); });
      r.appendChild(rm);
      ln.row = r;
      lines.push(ln); rows.appendChild(r);
    }
    addLine();
    var more = el("button", "sx-btn sx-btn-ghost", "إضافة مكوّن"); more.type = "button"; more.dataset.size = "sm";
    more.addEventListener("click", addLine);
    f.appendChild(more);
    var err = formRow(f, "إضافة إلى القائمة", true);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var body = { op: "test_create", idem: key, code: fields.code.input.value.trim().toUpperCase(), name: fields.name.input.value.trim(), category: fields.category.input.value, container: fields.container.input.value.trim(), poc: poc.input.checked };
      var all = Object.assign({ lines: { err: lineErr } }, fields);
      lines.forEach(function (ln, i) {
        ["code", "name", "kind", "unit", "low", "high", "ref"].forEach(function (k) { body["l" + i + "_" + k] = ln[k].input.value.trim(); all["l" + i + "_" + k] = ln[k]; });
      });
      O.submit(f, body, all, err, function () { M.say("✓ أُضيف التحليل إلى القائمة."); host.textContent = ""; load(); }, SECTION);
    });
    p.appendChild(f);
    host.appendChild(p);
    fields.code.input.focus();
  }

  // ---------------------------------------------------------------- critical values
  function critical(body, d) {
    var notify = d.full && d.can["lab.critical.notify"], prescriber = d.full && d.can["orders.orders.create"];
    var p = O.panel("القيم الحرجة (" + d.events.length + ")", "alert"), ul = el("ul", "sx-list");
    d.events.forEach(function (e) {
      var li = el("li", "sx-li crit-li"), main = el("div", "sx-li-main");
      line(main, e.patient + " · #" + e.mrn, "");
      var v = el("span", "crit-v");
      v.appendChild(el("span", null, e.analyte + ": "));
      v.appendChild(ltr(e.value + (e.unit ? " " + e.unit : "")));
      v.appendChild(el("span", null, " · " + DIR[e.direction] + (e.corrected ? " · مُصحَّحة" : "")));
      main.appendChild(v);
      main.appendChild(el("span", "sx-li-s", "اكتُشفت " + stamp(e.detectedAt) + (e.escalations ? " · " + e.escalations + " تصعيدات" : "")));
      var log = el("ol", "call-log");
      e.calls.forEach(function (x) {
        log.appendChild(el("li", null, stamp(x.at) + " · " + (x.kind === "escalate" ? "تصعيد" : "إبلاغ") + " · " + label(METHODS, x.method) + " · " + x.recipient + " · " + label(OUTCOMES, x.outcome) + (x.readBack ? " ✓" : "") + (x.by ? " · " + x.by : "") + (x.note ? " · " + x.note : "")));
      });
      if (!e.calls.length) log.appendChild(el("li", "sx-li-s", "لم يُسجّل أي إبلاغ بعد."));
      main.appendChild(log);
      li.appendChild(main);
      var side = el("div", "crit-side");
      side.appendChild(chip(STATE[e.status], STONE[e.status]));
      if (e.overdue) side.appendChild(chip("تجاوز مهلة الإبلاغ", "crit"));
      li.appendChild(side);
      if (e.status !== "acknowledged") {
        var acts = el("div", "sx-li-acts");
        if (notify) {
          acts.appendChild(M.action("تسجيل الإبلاغ", function () { callForm(li, e, "crit.notify"); }, "send"));
          acts.appendChild(M.action("تصعيد", function () { callForm(li, e, "crit.escalate"); }, "warn"));
        }
        if (prescriber) acts.appendChild(M.action("استلام القيمة", function () {
          var fields = { action: O.field("ما الذي فُعل", textArea(1000), true) };
          stepForm(li, fields, "استلام", SECTION, function () { return { op: "crit.ack", event: e.id, action: fields.action.input.value.trim() }; }, function () { M.say("✓ استُلمت القيمة الحرجة."); load(); });
        }, "check"));
        if (acts.childNodes.length) li.appendChild(acts);
      }
      ul.appendChild(li);
    });
    if (!d.events.length) ul.appendChild(el("li", "sx-empty", "لا توجد قيم حرجة مفتوحة."));
    p.appendChild(ul);
    body.appendChild(p);
  }
  function callForm(li, e, op) {
    var esc = op === "crit.escalate";
    var fields = ({
      method: O.field("الطريقة", select(METHODS, "phone")), recipient: O.field("اسم من أُبلغ", O.input({ maxlength: "120" })),
      outcome: O.field("النتيجة", select(OUTCOMES, "reached")), note: O.field(esc ? "سبب التصعيد" : "ملاحظة", textArea(500), true)
    });
    var rb = check("أعاد المُبلَّغ قراءة اسم المريض والفحص والقيمة");
    fields.readBack = rb;
    stepForm(li, fields, esc ? "تصعيد" : "تسجيل الإبلاغ", SECTION, function () {
      return { op: op, event: e.id, method: fields.method.input.value, recipient: fields.recipient.input.value.trim(), outcome: fields.outcome.input.value, readBack: rb.input.checked, note: fields.note.input.value.trim() };
    }, function () { M.say(esc ? "✓ سُجّل التصعيد." : "✓ سُجّل الإبلاغ."); load(); });
  }

  // ---------------------------------------------------------------- corrections
  function corrections(body, d) {
    var amend = d.full && d.can["lab.results.amend"], verify = d.full && d.can["lab.results.verify"], clinician = d.full && (d.can["orders.orders.create"] || d.can["orders.orders.read"]);
    var p = O.panel("التصحيحات (" + d.list.length + ")", "lab"), ul = el("ul", "sx-list");
    d.list.forEach(function (m) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      line(main, m.patient + " · #" + m.mrn + " · " + m.analyte + " · النسخة " + m.version, "");
      var v = el("span", "crit-v");
      v.appendChild(el("span", null, "السابقة: ")); var old = ltr(m.prev); old.className = "struck"; v.appendChild(old);
      v.appendChild(el("span", null, " ← المصحّحة: ")); v.appendChild(ltr(m.next + (m.unit ? " " + m.unit : "")));
      main.appendChild(v);
      main.appendChild(el("span", "sx-li-s", m.reason));
      main.appendChild(el("span", "sx-li-s", stamp(m.requestedAt) + (m.requestedBy ? " · " + m.requestedBy : "") + (m.reviewedBy ? " · مراجعة: " + m.reviewedBy : "") + (m.reviewNote ? " · " + m.reviewNote : "")));
      li.appendChild(main);
      li.appendChild(chip(ASTATE[m.status], ATONE[m.status]));
      var acts = el("div", "sx-li-acts");
      if (verify && m.status === "pending" && !m.mine) {
        acts.appendChild(M.action("اعتماد التصحيح", function () { review(li, m, true); }, "check"));
        acts.appendChild(M.action("رفض", function () { review(li, m, false); }, "x"));
      }
      if (clinician && m.status === "approved" && !m.acked) acts.appendChild(M.action("اطّلعت على التصحيح", function () {
        var fields = ({ note: O.field("ملاحظة", textArea(500), true) });
        stepForm(li, fields, "تأكيد", SECTION, function () { return { op: "amend.ack", amendment: m.id, note: fields.note.input.value.trim() }; }, function () { M.say("✓ سُجّل اطّلاعك."); load(); });
      }, "check"));
      if (acts.childNodes.length) li.appendChild(acts);
      ul.appendChild(li);
    });
    if (!d.list.length) ul.appendChild(el("li", "sx-empty", "لا توجد تصحيحات."));
    p.appendChild(ul);
    body.appendChild(p);
    if (!amend) return;
    var rp = O.panel("نتائج معتمدة حديثة (للتصحيح)", "check"), rl = el("ul", "sx-list");
    rp.appendChild(el("p", "sx-li-s pad", "النتيجة الأصلية تبقى محفوظة. يراجع التصحيح شخص آخر قبل اعتماده، ويُبلَّغ الأطباء."));
    d.results.forEach(function (r) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      line(main, r.patient + " · #" + r.mrn + " · " + r.test, "");
      var v = el("span", "crit-v");
      v.appendChild(el("span", null, r.analyte + ": ")); v.appendChild(ltr(r.value + (r.unit ? " " + r.unit : "")));
      if (r.corrected) v.appendChild(el("span", null, " · مُصحَّحة"));
      main.appendChild(v);
      li.appendChild(main);
      if (r.pending) li.appendChild(chip("بانتظار المراجعة", "warn"));
      else {
        var b = el("button", "sx-btn sx-btn-ghost", "طلب تصحيح"); b.type = "button"; b.dataset.size = "sm";
        b.addEventListener("click", function () {
          var fields = { value: O.field("القيمة المصحّحة", O.input({ maxlength: "200", dir: "ltr" })), reason: O.field("السبب", textArea(500), true) };
          stepForm(li, fields, "طلب التصحيح", SECTION, function () { return { op: "amend.request", result: r.resultId, value: fields.value.input.value.trim(), reason: fields.reason.input.value.trim() }; }, function () { M.say("✓ أُرسل التصحيح للمراجعة."); load(); });
        });
        li.appendChild(b);
      }
      rl.appendChild(li);
    });
    if (!d.results.length) rl.appendChild(el("li", "sx-empty", "لا توجد نتائج معتمدة في آخر 7 أيام."));
    rp.appendChild(rl);
    body.appendChild(rp);
  }
  function review(li, m, approve) {
    var fields = { note: O.field(approve ? "ملاحظة" : "السبب", textArea(500), true) };
    stepForm(li, fields, approve ? "اعتماد" : "رفض", SECTION, function () { return { op: "amend.review", amendment: m.id, approve: approve, note: fields.note.input.value.trim() }; }, function () { M.say(approve ? "✓ اعتُمد التصحيح." : "✓ رُفض التصحيح."); load(); });
  }

  // ---------------------------------------------------------------- critical limits (full account)
  function limits(body, d) {
    var allowed = d.full && d.can["lab.critical.manage"], manage = allowed && d.account;
    body.appendChild(el("p", "warn-box", "تنبيه: الحدود قرار سريري يعتمده مدير المختبر. لا تستخدم أرقامًا غير معتمدة."));
    if (allowed && !d.account && M.online.full) {
      var row = el("div", "sx-row acct-hint");
      row.appendChild(el("span", "sx-stat-s", "وضع الحدود وإيقافها وتعديل مهلة الإبلاغ تحتاج حسابك الكامل."));
      var g = el("button", "sx-btn sx-btn-ghost", "الدخول بالحساب الكامل"); g.type = "button"; g.dataset.size = "sm";
      g.addEventListener("click", function () { M.online.full.gate(load); });
      row.appendChild(g);
      body.appendChild(row);
    }
    var tp = el("div", "sx-panel tgt-panel"), tli = el("div", "sx-li");
    var tm = el("div", "sx-li-main"); line(tm, "مهلة الإبلاغ: " + d.minutes + " دقيقة", "القيمة الحرجة التي لا يُبلَّغ عنها خلال هذه المهلة تُعلَّم بأنها متأخرة.");
    tli.appendChild(tm);
    if (manage) {
      var tb = el("button", "sx-btn sx-btn-ghost", "تعديل المهلة"); tb.type = "button"; tb.dataset.size = "sm";
      tb.addEventListener("click", function () {
        var fields = { minutes: O.field("مهلة الإبلاغ (دقائق)", O.input({ inputmode: "numeric", dir: "ltr", maxlength: "4", value: String(d.minutes) })) };
        stepForm(tli, fields, "حفظ", SECTION, function () { return { op: "crit.target", minutes: fields.minutes.input.value.trim() }; }, function () { M.say("✓ حُفظت المهلة."); load(); });
      });
      tli.appendChild(tb);
    }
    tp.appendChild(tli);
    body.appendChild(tp);
    var host = el("div");
    if (manage) {
      var t = el("div", "sx-row"); t.style.margin = "12px 0";
      t.appendChild(M.action("وضع حد", function () { limitForm(host, d); }, "plus"));
      body.appendChild(t);
    }
    body.appendChild(host);
    var p = O.panel("الحدود (" + d.limits.length + ")", "alert"), ul = el("ul", "sx-list");
    d.limits.forEach(function (l) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      line(main, l.test + " · " + l.analyte + " · " + label(CONTEXTS, l.context), "");
      var range = l.texts && l.texts.length ? l.texts.join("، ") : (l.low !== null ? "< " + l.low : "") + (l.low !== null && l.high !== null ? "  ·  " : "") + (l.high !== null ? "> " + l.high : "") + (l.unit ? " " + l.unit : "");
      var v = el("span", "crit-v"); v.appendChild(ltr(range));
      if (l.refLow !== null || l.refHigh !== null) v.appendChild(el("span", "sx-li-s", " (المرجعي " + (l.refLow || "") + "–" + (l.refHigh || "") + ")"));
      main.appendChild(v);
      main.appendChild(el("span", "sx-li-s", l.source + " · " + stamp(l.createdAt)));
      li.appendChild(main);
      if (manage) {
        var b = el("button", "sx-btn sx-btn-ghost", "إيقاف"); b.type = "button"; b.dataset.size = "sm";
        b.addEventListener("click", function () {
          var fields = { reason: O.field("السبب", textArea(300), true) };
          stepForm(li, fields, "إيقاف الحد", SECTION, function () { return { op: "crit.retire", limit: l.id, reason: fields.reason.input.value.trim() }; }, function () { M.say("✓ أُوقف الحد."); load(); });
        });
        li.appendChild(b);
      }
      ul.appendChild(li);
    });
    if (!d.limits.length) ul.appendChild(el("li", "sx-empty", "لا توجد حدود. لن تُكتشف أي قيمة حرجة حتى يضع المختبر حدوده المعتمدة."));
    p.appendChild(ul);
    body.appendChild(p);
  }
  function limitForm(host, d) {
    if (host.firstChild) { host.textContent = ""; return; }
    var p = O.panel("وضع حد", "plus"), f = form("sx-panel-b"), key = O.newKey();
    p.appendChild(el("p", "sx-li-s pad", "يجب أن يقع الحد خارج المدى المرجعي. يحل الحد الجديد محل السابق ويُحفظ السابق للتدقيق."));
    var fields = {
      analyte: O.field("المكوّن", select(d.analytes.map(function (a) { return [a.id, a.label]; }), "")),
      context: O.field("الفئة", select(CONTEXTS, "all")),
      low: O.field("الحد الأدنى الحرج", O.input({ inputmode: "decimal", dir: "ltr", maxlength: "12" })),
      high: O.field("الحد الأعلى الحرج", O.input({ inputmode: "decimal", dir: "ltr", maxlength: "12" })),
      texts: O.field("إجابات حرجة (للنتائج النصية، مفصولة بفاصلة)", O.input({ maxlength: "400" }), true),
      source: O.field("مصدر الاعتماد (سياسة المختبر/الشخص)", O.input({ maxlength: "300" }), true)
    };
    var grid = el("div", "vgrid");
    Object.keys(fields).forEach(function (k) { grid.appendChild(fields[k].label); });
    f.appendChild(grid);
    var err = formRow(f, "حفظ الحد", true);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var body = { idem: key, op: "crit.limit" };
      Object.keys(fields).forEach(function (k) { body[k] = fields[k].input.value.trim(); });
      O.submit(f, body, fields, err, function () { M.say("✓ حُفظ الحد."); host.textContent = ""; load(); }, SECTION);
    });
    p.appendChild(f);
    host.appendChild(p);
  }
})();
