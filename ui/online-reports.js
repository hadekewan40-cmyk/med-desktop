// MED desktop, online sections: the reports (activity, morning report, Ministry of Health monthly report) and the audit log. Both read
// live through /api/sync/v1/online/reports and /online/audit, as the signed-in person; nothing is kept for later. The registers with
// names and the audit export stay on the website.
(function () {
  "use strict";
  var M = window.MED, O = M && M.online;
  if (!O) return;
  var $ = function (id) { return document.getElementById(id); };
  var el = M.el, ltr = M.ltr;

  function n(v) { return v == null ? "—" : ltr(String(v)); }
  function pct(v) { return v == null ? "—" : ltr(v + "٪"); }
  function grid(cls) { return el("div", "sx-grid sx-stats" + (cls ? " " + cls : "")); }
  function rows(title, icon, list) {
    var p = O.panel(title, icon), ul = el("ul", "sx-list");
    list.forEach(function (r) { ul.appendChild(O.splitRow(r[0], typeof r[1] === "string" ? r[1] : n(r[1]), r[2] || "")); });
    if (!list.length) ul.appendChild(el("li", "sx-empty", "لا شيء."));
    p.appendChild(ul);
    return p;
  }
  function gap(node) { node.style.marginTop = "12px"; return node; }

  // ================================================================ reports
  var R = { v: "activity", b: null, r: "30", d: null, m: null, mb: null, data: null };
  var VIEWS = { activity: "تقارير النشاط", morning: "التقرير الصباحي", moh: "تقرير وزارة الصحة" };
  var KINDS = { outpatient: "عيادات", emergency: "إسعاف", inpatient: "تنويم" };
  var METHOD = { cash: "نقدًا", card: "بطاقة", transfer: "تحويل", insurer: "شركة التأمين" };

  O.addSection({ id: "reports", icon: "report", title: "التقارير", sub: "تقارير النشاط، التقرير الصباحي، وتقرير وزارة الصحة الشهري.", open: function () { R.v = "activity"; R.d = null; openReports(); } });
  function openReports() { O.openSection("الإدارة", "التقارير", "أرقام هذا الفرع خلال الفترة المختارة. يظهر كل قسم لمن لديه صلاحية قراءة بياناته فقط.", loadReports); }

  function loadReports() {
    var q = { v: R.v };
    if (R.v === "moh") { if (R.m) q.m = R.m; if (R.mb) q.b = R.mb; }
    else { if (R.b) q.b = R.b; }
    if (R.v === "activity") q.r = R.r;
    if (R.v === "morning" && R.d) q.d = R.d;
    $("sc-err").hidden = true;
    return O.read("reports", q).then(function (d) {
      R.data = d;
      R.v = d.view || R.v;
      if (d.branch && R.v !== "moh") R.b = d.branch.id;
      if (R.v === "moh") { R.m = d.month || R.m; R.mb = d.branch ? d.branch.id : (d.whole ? "all" : null); }
      paintReports();
    }).catch(function (e) { O.problem($("sc-err"), e); });
  }

  function paintReports() {
    var d = R.data, body = $("sc-body");
    O.seg($("sc-tabs"), (d.views || ["activity"]).map(function (v) { return [v, VIEWS[v]]; }), R.v, function (v) { R.v = v; loadReports(); });
    body.textContent = "";
    if (R.v === "moh") {
      var opts = (d.branches || []).map(function (b) { return [b.id, b.name]; });
      if (d.whole) opts.unshift(["all", "المستشفى كله"]);
      O.seg($("sc-branch"), opts, R.mb, function (id) { R.mb = id; loadReports(); });
    } else {
      O.seg($("sc-branch"), (d.branches || []).map(function (b) { return [b.id, b.name]; }), R.b, function (id) { R.b = id; loadReports(); });
    }
    if (R.v === "activity") O.seg($("sc-sub"), [["7", "7 أيام"], ["30", "30 يومًا"], ["90", "90 يومًا"]], R.r, function (r) { R.r = r; loadReports(); });
    else if (R.v === "morning" && d.morning) O.seg($("sc-sub"), lastDays(d.morning.window.today), d.morning.day, function (x) { R.d = x; loadReports(); });
    else if (R.v === "moh" && d.months) O.seg($("sc-sub"), d.months.slice(0, 6).map(function (x) { return [x, monthName(x)]; }), R.m, function (x) { R.m = x; loadReports(); });
    else $("sc-sub").hidden = true;
    if (R.v !== "moh" && !d.branch) { body.appendChild(el("p", "sx-empty", "لا يوجد فرع بعد.")); return; }
    if (d.allowed === false) { body.appendChild(el("p", "sx-empty", "دورك لا يسمح بقراءة هذا التقرير.")); return; }
    ({ activity: activity, morning: morning, moh: moh }[R.v] || activity)(body, d);
    M.paintIcons(body);
  }
  function lastDays(today) {
    var out = [], t = new Date(today + "T12:00:00Z");
    for (var i = 0; i < 4; i++) {
      var x = new Date(t.getTime() - i * 86400000).toISOString().slice(0, 10);
      out.push([x, i === 0 ? "اليوم" : i === 1 ? "أمس" : new Date(x + "T12:00:00Z").toLocaleDateString("ar", { weekday: "long", timeZone: "UTC" })]);
    }
    return out;
  }
  function monthName(ym) { return new Date(ym + "-01T00:00:00Z").toLocaleDateString("ar", { month: "long", year: "numeric", timeZone: "UTC" }); }

  // ---------------------------------------------------------------- activity
  function activity(body, d) {
    var v = d.visits;
    if (v) {
      var g = grid();
      g.appendChild(O.tile("زيارات فُتحت", n(v.opened)));
      g.appendChild(O.tile("زيارات أُغلقت", n(v.closed)));
      (v.byKind || []).forEach(function (k) { g.appendChild(O.tile(KINDS[k.kind] || k.kind, n(k.n))); });
      body.appendChild(g);
      var p = gap(O.panel("الزيارات يوميًا", "report"));
      var max = Math.max.apply(null, (v.perDay || []).map(function (x) { return x.n; }).concat([1]));
      var chart = el("div", "bars");
      chart.setAttribute("role", "img");
      chart.setAttribute("aria-label", "الزيارات لكل يوم");
      (v.perDay || []).forEach(function (x) {
        var col = el("div", "bar-col"), b = el("span", "bar bar-a");
        col.title = x.day + ": " + x.n;
        b.style.height = Math.max(x.n ? 4 : 1, Math.round((x.n / max) * 100)) + "%";
        if (!x.n) b.style.opacity = "0.3";
        col.appendChild(b); chart.appendChild(col);
      });
      p.appendChild(chart);
      body.appendChild(p);
    }
    var two = el("div", "two-col");
    if (d.lab) {
      var l = d.lab;
      two.appendChild(rows("المختبر", "lab", [
        ["طلبات التحاليل", l.ordered], ["نتائج معتمدة", l.verified], ["عينات مرفوضة", l.rejected],
        ["متوسط زمن الإنجاز", l.avgTurnaroundMinutes == null ? "—" : ltr(l.avgTurnaroundMinutes) + " دقيقة"],
        ["نتائج غير طبيعية", l.results ? ltr(l.abnormal + " / " + l.results) : "—"]
      ]));
    }
    if (d.pharm) {
      var list = [["وصفات صُرفت", d.pharm.dispensed], ["بانتظار الصرف", d.pharm.waiting]];
      if (d.low != null) list.push(["أصناف تحت الحد الأدنى", d.low]);
      if (d.expiring != null) list.push(["أصناف تنتهي خلال 60 يومًا", d.expiring]);
      two.appendChild(rows("الصيدلية", "pharmacy", list));
    }
    if (two.childNodes.length) body.appendChild(two);
    if (d.bill) {
      var b = d.bill, cur = b.currency, g2 = gap(grid());
      g2.appendChild(O.tile("المُفوتَر", O.money(b.invoiced, cur)));
      g2.appendChild(O.tile("المحصَّل", O.money(b.collected, cur), "ok"));
      g2.appendChild(O.tile("المستحق", O.money(b.outstanding, cur), O.cents(b.outstanding) > 0 ? "warn" : null));
      g2.appendChild(O.tile("مسودات", n(b.drafts)));
      body.appendChild(g2);
      if ((b.byMethod || []).length) body.appendChild(gap(rows("التحصيل حسب طريقة الدفع", "money", b.byMethod.map(function (m) { return [METHOD[m.method] || m.method, O.money(m.amount, cur)]; }))));
    }
    if (d.unbilled) {
      var u = d.unbilled, p2 = gap(O.panel("زيارات مغلقة بلا فاتورة (" + u.total + ")", "invoice")), ul = el("ul", "sx-list");
      u.rows.forEach(function (x) { ul.appendChild(O.splitRow(x.name || "—", O.day(x.ended), ltr("#" + x.mrn) + " · " + (KINDS[x.kind] || x.kind))); });
      if (!u.rows.length) ul.appendChild(el("li", "sx-empty", "كل الزيارات المغلقة في هذه المدة لها فاتورة."));
      if (u.total > u.rows.length) ul.appendChild(el("li", "sx-empty", "و" + (u.total - u.rows.length) + " زيارة أخرى في الموقع."));
      p2.appendChild(ul);
      body.appendChild(p2);
    }
  }

  // ---------------------------------------------------------------- morning
  function morning(body, d) {
    var m = d.morning, w = m.window, live = m.day === w.today;
    var fmt = function (iso) { return new Date(iso).toLocaleString("ar", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: w.timezone }); };
    body.appendChild(el("p", "sx-li-s", "من " + fmt(w.from) + " إلى " + fmt(w.to) + (w.live ? " (حتى الآن)" : "")));
    if (m.totals) {
      var t = m.totals, g = gap(grid());
      [["قبولات", t.admissions], ["خروج", t.discharges], ["إسعاف", t.emergency], ["عيادات", t.outpatient], ["زيارات أُغلقت", t.closed], ["المنوَّمون الآن", t.inHouse]]
        .forEach(function (x) { g.appendChild(O.tile(x[0], n(x[1]))); });
      body.appendChild(g);
    }
    var two = el("div", "two-col");
    if (m.beds) {
      var bd = m.beds, list = [["الإشغال", pct(bd.percent) + " · " + ltr(bd.occupied + "/" + bd.total)], ["أسرّة شاغرة", bd.free], ["بانتظار سرير", bd.waiting]];
      (bd.wards || []).forEach(function (x) { list.push([x.name, ltr(x.occupied + "/" + x.total)]); });
      two.appendChild(rows("إشغال الأسرّة", "bed", list));
    }
    var clin = [];
    if (m.appointments) { clin.push(["مواعيد اليوم", m.appointments.total]); clin.push(["بانتظار الدخول", m.appointments.waiting]); }
    if (m.lab) { clin.push(["نتائج معتمدة", m.lab.verified]); clin.push(["غير طبيعية", m.lab.abnormal]); clin.push(["حرجة جديدة", m.lab.critical]); clin.push(["حرجة لم يُبلَّغ عنها", m.lab.criticalOpen]); }
    if (m.icuOpen != null) clin.push(["تنبيهات العناية المركزة المفتوحة", m.icuOpen]);
    if (clin.length) two.appendChild(rows("المواعيد والمختبر", "lab", clin));
    if (m.billing) {
      var bl = m.billing, c = bl.currency;
      two.appendChild(rows("المال", "money", [["المحصَّل", O.money(bl.collected, c)], ["المُفوتَر", O.money(bl.invoiced, c)], ["فواتير مفتوحة", bl.openCount], ["مبلغ الفواتير المفتوحة", O.money(bl.openAmount, c)], ["مسودات", bl.drafts]]));
    }
    two.appendChild(items("المخزون", "store", live ? m.stock : null, live, "لا نقص في المخزون."));
    two.appendChild(items("يحتاج انتباهًا الآن", "alert", live ? m.alerts : null, live, "لا شيء يحتاج انتباهًا."));
    body.appendChild(two);
  }
  function items(title, icon, list, live, empty) {
    var p = O.panel(title, icon), ul = el("ul", "sx-list");
    if (!live || !list) ul.appendChild(el("li", "sx-empty", live ? "دورك لا يسمح بهذا الجزء." : "يُعرض لتقرير اليوم فقط."));
    else if (!list.length) ul.appendChild(el("li", "sx-empty", empty));
    else list.forEach(function (i) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main"), t = el("span", "sx-li-t", i.label);
      if (i.tone === "crit" || i.tone === "warn") t.style.color = "var(--sx-" + i.tone + "-fg)";
      main.appendChild(t); li.appendChild(main); ul.appendChild(li);
    });
    p.appendChild(ul);
    return p;
  }

  // ---------------------------------------------------------------- Ministry of Health
  function moh(body, d) {
    var r = d.report, place = d.branch ? d.branch.name : "المستشفى كله";
    body.appendChild(el("p", "sx-li-s", place + " · " + monthName(d.month) + ". تُحسب كل زيارة مرة واحدة بتشخيصها الأساسي، ويُسجَّل الاطلاع على التقرير في سجل التدقيق."));
    var bad = r.quality.withoutPrimary + r.quality.primaryUncoded;
    if (bad) { var w = el("p", "err block", bad + " زيارة بلا تشخيص أساسي مرمَّز، فلا تدخل في جدول الأمراض. أكملها من الزيارات قبل إرسال التقرير."); body.appendChild(w); }
    var g = gap(grid());
    [["العيادات", r.visits.outpatient], ["الإسعاف", r.visits.emergency], ["الخروج", r.visits.discharges], ["الوفيات", r.mortality.total],
      ["ولادات حية", r.births.live], ["مواليد أموات", r.births.stillbirths], ["الإشغال", pct(r.inpatient.occupancy)], ["زيارات مرمَّزة", r.quality.coded]]
      .forEach(function (x) { g.appendChild(O.tile(x[0], typeof x[1] === "string" ? x[1] : n(x[1]))); });
    body.appendChild(g);
    var p = gap(O.panel("الأمراض حسب الرمز (ICD-10)", "report")), wrap = el("div", "roster-wrap"), tb = el("table", "ledger moh");
    var head = el("tr");
    ["الرمز", "المرض", "عيادات", "إسعاف", "تنويم", "ذكور", "إناث", "المجموع"].forEach(function (h) { head.appendChild(el("th", null, h)); });
    var thead = el("thead"); thead.appendChild(head); tb.appendChild(thead);
    var tbody = el("tbody");
    (r.morbidity || []).slice(0, 30).forEach(function (x) {
      var tr = el("tr"), code = el("td", "code", x.code);
      tr.appendChild(code); tr.appendChild(el("td", null, x.description));
      [x.outpatient, x.emergency, x.inpatient, x.male, x.female, x.total].forEach(function (v) { tr.appendChild(el("td", "n", n(v))); });
      tbody.appendChild(tr);
    });
    tb.appendChild(tbody); wrap.appendChild(tb); p.appendChild(wrap);
    if (!(r.morbidity || []).length) p.appendChild(el("p", "sx-empty", "لا تشخيصات مرمَّزة في هذا الشهر."));
    else if (r.morbidity.length > 30) p.appendChild(el("p", "sx-empty", "أعلى 30 من " + r.morbidity.length + ". الجدول كاملًا في ملف الموقع."));
    body.appendChild(p);
    var two = el("div", "two-col");
    two.appendChild(rows("فصول التصنيف", "book", (r.chapters || []).map(function (c) { return [c.name, c.total, "ذكور " + c.male + " · إناث " + c.female]; })));
    var mo = r.mortality;
    two.appendChild(rows("الوفيات", "warn", [["المجموع", mo.total], ["ذكور", mo.male], ["إناث", mo.female], ["داخل المستشفى", mo.inpatient], ["خلال 48 ساعة", mo.within48h], ["بعد 48 ساعة", mo.after48h],
      ["في الإسعاف", mo.emergency], ["وصل متوفى", mo.arrivedDead], ["وفيات أمهات", mo.maternal], ["وفيات حديثي الولادة", mo.neonatal], ["دون الخامسة", mo.underFive]]
      .concat((mo.causes || []).map(function (c) { return [c.description, c.total, ltr(c.code)]; }))));
    var b = r.births;
    two.appendChild(rows("الولادات", "birth", [["ولادات حية", b.live], ["ذكور", b.male], ["إناث", b.female], ["مواليد أموات", b.stillbirths], ["عمليات الولادة", b.deliveries], ["طبيعية", b.spontaneous],
      ["مساعدة", b.assisted], ["قيصرية", b.caesarean], ["وزن منخفض", b.lowWeight], ["وزن منخفض جدًا", b.veryLowWeight], ["خدَّج", b.preterm], ["توائم", b.multiple], ["أبغار منخفض بعد 5 دقائق", b.lowApgar5]]));
    var s = r.inpatient;
    two.appendChild(rows("التنويم", "bed", [["قبولات", s.admissions], ["خروج", s.discharges], ["وفيات", s.deaths], ["أيام المرضى", s.patientDays], ["متوسط الإقامة (يوم)", s.averageStay], ["الأسرّة", s.beds], ["أيام الشهر", r.days], ["الإشغال", pct(s.occupancy)]]));
    body.appendChild(two);
    body.appendChild(gap(el("p", "sx-li-s", "سجلّا الوفيات والولادات بالأسماء، وملف التقرير، في الموقع.")));
  }

  // ================================================================ audit log
  var A = { f: {}, before: null, data: null };
  O.addSection({ id: "audit", icon: "lock", title: "سجل التدقيق", sub: "من غيّر ماذا ومتى، مع التحقق من سلامة السلسلة.", open: function () { A.f = {}; A.before = null; openAudit(); } });
  function openAudit() { O.openSection("الإدارة", "سجل التدقيق", "كل تغيير في النظام مسجَّل هنا بترتيبه: من فعله ومتى وعلى أي سجل. السجل لا يُعدَّل ولا يُحذف، وكل حدث مربوط ببصمة الحدث الذي قبله.", loadAudit); }

  function loadAudit() {
    var q = Object.assign({}, A.f);
    if (A.before) q.before = String(A.before);
    $("sc-err").hidden = true;
    return O.read("audit", q).then(function (d) { A.data = d; paintAudit(); }).catch(function (e) { O.problem($("sc-err"), e); });
  }

  function who(d, id) { return id ? (d.names[id] || id.slice(0, 8)) : "النظام"; }
  function paintAudit() {
    var d = A.data, body = $("sc-body");
    $("sc-tabs").hidden = true;
    body.textContent = "";
    if (!d.allowed) { body.appendChild(el("p", "sx-empty", "دورك لا يسمح بقراءة سجل التدقيق.")); return; }
    var tz = d.timezone;
    var when = function (iso) { return new Date(iso).toLocaleString("ar", { timeZone: tz, dateStyle: "medium", timeStyle: "short" }); };
    var two = el("div", "two-col");
    var chain = O.panel("سلامة السلسلة", "shield"), cb = el("div", "sx-panel-b"), h = d.head || {};
    var last = h.last;
    var res = el("p", "sx-li-t", last ? "آخر تحقق " + when(last.at) + " بواسطة " + who(d, last.actor) + ": " + (last.ok ? "السلسلة سليمة." : "السلسلة مكسورة عند الحدث " + last.brokenSeq + ".") : "لم يُتحقق منها بعد.");
    if (last && !last.ok) res.style.color = "var(--sx-crit-fg)";
    cb.appendChild(res);
    var go = el("button", "sx-btn sx-btn-primary", "تحقق الآن"), err = el("small", "err block");
    go.type = "button"; go.dataset.size = "sm"; go.style.marginTop = "10px";
    go.addEventListener("click", function () {
      go.disabled = true; err.textContent = "";
      O.write("audit", { op: "check", locale: "ar" }).then(function (r) {
        if (r && r.status === "ok") { M.say(r.result.ok ? "✓ السلسلة سليمة (" + r.result.checked + " حدث)." : "السلسلة مكسورة عند الحدث " + r.result.brokenSeq + "."); loadAudit(); }
        else { go.disabled = false; err.textContent = (r && r.message) || "لم يتم التحقق."; }
      }).catch(function (e) { go.disabled = false; err.textContent = M.words(e); });
    });
    cb.appendChild(go); cb.appendChild(err); chain.appendChild(cb);
    two.appendChild(chain);
    var fp = O.panel("آخر بصمة" + (h.latestSeq ? " (الحدث " + h.latestSeq + ")" : ""), "lock"), fb = el("div", "sx-panel-b");
    fb.appendChild(el("p", "sx-li-s", "احتفظ بها خارج النظام (ورقة أو بريد). إذا تغيّر أي حدث قديم لن تطابق البصمة."));
    var code = el("p", "ledger-code", h.latestHash || "—");
    code.dir = "ltr"; code.style.cssText = "font-family: ui-monospace, monospace; font-size: 12px; word-break: break-all; margin-top: 8px;";
    fb.appendChild(code); fp.appendChild(fb);
    two.appendChild(fp);
    body.appendChild(two);
    body.appendChild(filters(d));
    var count = el("p", "sx-li-s", d.total + " حدث · الوقت بتوقيت المستشفى (" + tz + ")");
    gap(count);
    body.appendChild(count);
    var groups = [], dayOf = function (iso) { return new Date(iso).toLocaleDateString("en-CA", { timeZone: tz }); };
    d.events.forEach(function (e) { var k = dayOf(e.at), g = groups[groups.length - 1]; if (g && g.day === k) g.list.push(e); else groups.push({ day: k, list: [e] }); });
    groups.forEach(function (g) {
      var p = gap(O.panel(new Date(g.day + "T12:00:00Z").toLocaleDateString("ar", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }))), ul = el("ul", "sx-list");
      g.list.forEach(function (e) { ul.appendChild(eventRow(d, e, tz)); });
      p.appendChild(ul); body.appendChild(p);
    });
    if (!d.events.length) body.appendChild(gap(el("p", "sx-empty", Object.keys(A.f).length || A.before ? "لا أحداث تطابق البحث." : "السجل فارغ.")));
    var nav = el("div", "sx-row");
    nav.style.marginTop = "12px";
    if (A.before) { var first = el("button", "sx-btn sx-btn-ghost", "الأحدث"); first.type = "button"; first.addEventListener("click", function () { A.before = null; loadAudit(); }); nav.appendChild(first); }
    if (d.more && d.events.length) { var more = el("button", "sx-btn sx-btn-ghost", "أقدم"); more.type = "button"; more.addEventListener("click", function () { A.before = d.events[d.events.length - 1].seq; loadAudit(); }); nav.appendChild(more); }
    if (nav.childNodes.length) body.appendChild(nav);
  }
  function eventRow(d, e, tz) {
    var li = el("li", "sx-li"), main = el("div", "sx-li-main");
    var t = el("button", "sx-li-t link", e.label);
    t.type = "button";
    var target = e.entity === "staff" && e.entityId && d.names[e.entityId] ? " · " + d.names[e.entityId] : "";
    if (target) t.textContent += target;
    main.appendChild(t);
    main.appendChild(el("span", "sx-li-s", new Date(e.at).toLocaleTimeString("ar", { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }) + " · بواسطة " + who(d, e.actor) + (e.category ? " · " + e.category : "")));
    li.appendChild(main);
    li.appendChild(el("span", "sx-li-s", "#" + e.seq));
    t.addEventListener("click", function () {
      var old = li.querySelector(".audit-d");
      if (old) { old.remove(); return; }
      var box = el("div", "sx-panel-b audit-d"), tb = el("table", "ledger"), tbody = el("tbody");
      var add = function (k, v, mono) { var tr = el("tr"), c = el("td", mono ? "code" : null, v); tr.appendChild(el("td", null, k)); tr.appendChild(c); tbody.appendChild(tr); };
      add("السجل", e.entityName + (e.entityId ? " · " + e.entityId.slice(0, 8) : ""));
      add("الرمز", e.action, true);
      e.details.forEach(function (x) { add(x.key, show(d, x.value)); });
      add("البصمة", e.hash, true);
      add("البصمة السابقة", e.prevHash, true);
      tb.appendChild(tbody); box.appendChild(tb);
      if (e.entityId) {
        var only = el("button", "sx-btn sx-btn-ghost", "أحداث هذا السجل فقط");
        only.type = "button"; only.dataset.size = "sm";
        only.addEventListener("click", function () { A.f = { entity: e.entity, id: e.entityId }; A.before = null; loadAudit(); });
        box.appendChild(only);
      }
      li.appendChild(box);
    });
    return li;
  }
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function show(d, v) {
    if (v === null || v === undefined || v === "") return "—";
    if (typeof v === "boolean") return v ? "نعم" : "لا";
    if (typeof v === "string") return UUID.test(v) ? (d.names[v] || v.slice(0, 8)) : v;
    if (Array.isArray(v)) return v.map(function (x) { return show(d, x); }).join("، ");
    return typeof v === "number" ? String(v) : JSON.stringify(v);
  }
  function filters(d) {
    var f = el("form", "sx-panel sx-panel-b");
    f.noValidate = true; f.setAttribute("autocomplete", "off"); gap(f);
    var row = el("div", "vgrid");
    var from = O.dateFields("من يوم", A.f.from), to = O.dateFields("إلى يوم", A.f.to);
    var people = el("select", "sx-input");
    people.appendChild(new Option("الجميع", ""));
    people.appendChild(new Option("النظام", "system"));
    Object.keys(d.names).map(function (id) { return [id, d.names[id]]; }).sort(function (a, b) { return a[1].localeCompare(b[1], "ar"); })
      .forEach(function (p) { var o = new Option(p[1], p[0]); if (p[0] === A.f.who) o.selected = true; people.appendChild(o); });
    if (A.f.who === "system") people.value = "system";
    var cat = el("select", "sx-input");
    cat.appendChild(new Option("كل المجالات", ""));
    Object.keys(d.categories).forEach(function (k) { var o = new Option(d.categories[k], k); if (k === A.f.cat) o.selected = true; cat.appendChild(o); });
    var q = O.field("بحث في الأحداث", O.input({ maxlength: "80", value: A.f.q || "" }));
    var wf = O.field("الشخص", people), cf = O.field("المجال", cat);
    [from.label, to.label, wf.label, cf.label, q.label].forEach(function (x) { row.appendChild(x); });
    f.appendChild(row);
    var acts = el("div", "sx-row"), go = el("button", "sx-btn sx-btn-primary", "عرض"), clear = el("button", "sx-btn sx-btn-ghost", "مسح البحث");
    go.type = "submit"; clear.type = "button";
    acts.appendChild(clear); acts.appendChild(go); f.appendChild(acts);
    if (A.f.entity) acts.insertBefore(el("span", "sx-li-s", "أحداث سجل واحد فقط"), clear);
    clear.addEventListener("click", function () { A.f = {}; A.before = null; loadAudit(); });
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var nf = {};
      if (from.value()) nf.from = from.value();
      if (to.value()) nf.to = to.value();
      if (people.value) nf.who = people.value;
      if (cat.value) nf.cat = cat.value;
      if (q.input.value.trim()) nf.q = q.input.value.trim();
      if (A.f.entity) { nf.entity = A.f.entity; nf.id = A.f.id; }
      A.f = nf; A.before = null; loadAudit();
    });
    return f;
  }
})();
