// MED desktop, online sections: the staff roster (week, my shifts and clocking, leave, shift types) and payroll (the month's
// payroll, pay rates, my payslips). Read and written live through /api/sync/v1/online/roster and /online/payroll with the website's
// own checks. Approving, paying and voiding payroll and pay rates are refused to a code session by the database: with the person's
// full account signed in (online-admin.js) the payroll section reads and writes as that account, and offers them.
(function () {
  "use strict";
  var M = window.MED, O = M && M.online;
  if (!O) return;
  var $ = function (id) { return document.getElementById(id); };
  var el = M.el, ltr = M.ltr;
  var form = O.form, select = O.select, formRow = O.formRow, quick = O.quick, stepForm = O.stepForm;

  function dayName(iso, opt) { return new Date(iso.slice(0, 10) + "T00:00:00Z").toLocaleDateString("ar", Object.assign({ timeZone: "UTC" }, opt || { weekday: "long", day: "numeric", month: "short" })); }
  // 24-hour times (08:00–14:00), as shift types are written, so a range reads cleanly inside Arabic text.
  function hhmm(iso, tz) { try { return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: tz || undefined }); } catch (e) { return ""; } }

  // ================================================================ roster
  var R = { b: null, v: null, w: null, data: null };
  var VIEWS = { week: "جدول الأسبوع", mine: "مناوباتي وإجازاتي", leave: "الإجازات", types: "أنواع المناوبات" };
  var LEAVE = { annual: "سنوية", sick: "مرضية", unpaid: "بلا راتب", other: "أخرى" };
  var LSTAT = { requested: "بانتظار القرار", approved: "موافق عليها", rejected: "مرفوضة", cancelled: "ملغاة" };
  var LTONE = { requested: "warn", approved: "ok", rejected: "crit", cancelled: null };

  O.addSection({ id: "roster", icon: "calendar", title: "المناوبات والإجازات", sub: "جدول الأسبوع، تسجيل الحضور والانصراف، طلبات الإجازة وقراراتها، وأنواع المناوبات.", open: function () { R.v = null; openRoster(); } });
  function openRoster() { O.openSection("الكوادر", "المناوبات والإجازات", "كما في الموقع: كل مناوبة وإجازة تُفحص في المستشفى لحظة الحفظ (التعارض، الإجازات، الأيام الماضية).", loadRoster); }
  function loadRoster() {
    var q = {};
    if (R.v) q.v = R.v;
    if (R.b) q.b = R.b;
    if (R.w) q.w = R.w;
    $("sc-err").hidden = true;
    return O.read("roster", q).then(function (d) {
      R.data = d;
      if (d.branch) R.b = d.branch.id;
      R.v = d.view;
      paintRoster();
    }).catch(function (e) { O.problem($("sc-err"), e); });
  }
  function paintRoster() {
    var d = R.data;
    O.seg($("sc-branch"), (d.branches || []).map(function (b) { return [b.id, b.name]; }), R.b, function (id) { R.b = id; loadRoster(); });
    O.seg($("sc-tabs"), (d.views || []).map(function (v) { return [v, VIEWS[v]]; }), R.v, function (v) { R.v = v; loadRoster(); });
    var sub = $("sc-sub");
    sub.textContent = "";
    if (d.view === "week") {
      [["›", -7, "الأسبوع السابق"], ["هذا الأسبوع", 0, "هذا الأسبوع"], ["‹", 7, "الأسبوع التالي"]].forEach(function (x) {
        var b = el("button", null, x[0]);
        b.type = "button"; b.setAttribute("aria-label", x[2]);
        b.addEventListener("click", function () { R.w = x[1] ? addDays(d.week, x[1]) : null; loadRoster(); });
        sub.appendChild(b);
      });
      sub.hidden = false;
    } else sub.hidden = true;
    var body = $("sc-body");
    body.textContent = "";
    if (!d.branch) { body.appendChild(el("p", "sx-empty", "لا يوجد فرع بعد.")); return; }
    if (!d.full) body.appendChild(el("p", "warn-box", "اشتراك هذا القسم للعرض فقط، فلا يمكن الحفظ."));
    ({ week: week, mine: mine, leave: leaveBoard, types: types }[R.v] || mine)(body, d);
    M.paintIcons(body);
  }
  function addDays(iso, n) { var x = new Date(iso + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }

  function week(body, d) {
    var manage = d.full && d.can["workforce.roster.manage"], types = (d.types || []).filter(function (t) { return t.active; });
    var typeOf = {}; (d.types || []).forEach(function (t) { typeOf[t.id] = t; });
    body.appendChild(el("p", "sx-stat-s fx", "أسبوع " + dayName(d.week, { day: "numeric", month: "long" }) + " إلى " + dayName(addDays(d.week, 6), { day: "numeric", month: "long", year: "numeric" })));
    if (manage) {
      var p = O.panel("إضافة مناوبة", "plus"), f = form(), key = O.newKey(), g = el("div", "vgrid");
      var people = d.people.filter(function (x) { return x.status === "active"; }).map(function (x) { return [x.userId, x.name]; });
      var who = O.field("الموظف", select(people)), type = O.field("المناوبة", select(types.map(function (t) { return [t.id, t.name + " · " + ltr(t.starts + "–" + t.ends)]; })));
      var day = O.field("اليوم", select(d.days.map(function (x) { return [x, dayName(x)]; }), d.days.indexOf(d.today) >= 0 ? d.today : d.days[0])), unit = O.field("القسم (اختياري)", O.input({ maxlength: "60" }));
      [who, type, day, unit].forEach(function (k) { g.appendChild(k.label); });
      f.appendChild(g);
      var row = el("div", "sx-row"), err = el("small", "err"), copy = el("button", "sx-btn sx-btn-ghost", "نسخ الأسبوع السابق"), go = el("button", "sx-btn sx-btn-primary", "إضافة");
      copy.type = "button"; go.type = "submit";
      row.appendChild(err); row.appendChild(copy); row.appendChild(go); f.appendChild(row);
      copy.addEventListener("click", function () {
        quick("roster", { op: "copy", branch: R.b, week: d.week }, function (r) { M.say("✓ نُسخت " + ((r.data && r.data.copied) || 0) + " مناوبة" + (r.data && r.data.skipped ? "، وتُخطّيت " + r.data.skipped : "") + "."); loadRoster(); }, copy);
      });
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        O.submit(f, { op: "assign", idem: key, type: type.input.value, user: who.input.value, day: day.input.value, unit: unit.input.value.trim() }, { type: type, user: who, day: day }, err, function () { M.say("✓ أُضيفت المناوبة."); loadRoster(); }, "roster");
      });
      p.appendChild(f);
      body.appendChild(p);
    }
    var wrap = el("div", "sx-panel list-panel roster-wrap"), tb = el("table", "roster"), hr = el("tr");
    hr.appendChild(el("th", null, "الموظف"));
    d.days.forEach(function (x) { var th = el("th", x === d.today ? "today" : null, dayName(x, { weekday: "short", day: "numeric" })); hr.appendChild(th); });
    var th = el("thead"); th.appendChild(hr); tb.appendChild(th);
    var tbody = el("tbody");
    d.people.forEach(function (person) {
      var tr = el("tr");
      var nm = el("td", "who", person.name);
      if (person.roles && person.roles.length) nm.appendChild(el("small", null, person.roles.join("، ")));
      tr.appendChild(nm);
      d.days.forEach(function (x) {
        var td = el("td", x === d.today ? "today" : null);
        d.shifts.filter(function (s) { return s.userId === person.userId && s.day === x; }).forEach(function (s) {
          var t = typeOf[s.typeId] || { name: "", kind: "regular" };
          var chip = el("div", "shift" + (s.status === "cancelled" ? " off" : "") + (t.kind === "on_call" ? " call" : ""));
          chip.appendChild(el("b", null, t.name));
          chip.appendChild(el("span", null, ltr(hhmm(s.startsAt, d.timezone) + "–" + hhmm(s.endsAt, d.timezone))));
          if (s.unit) chip.appendChild(el("span", null, s.unit));
          if (s.clockIn) chip.appendChild(el("span", "ok", "حضر " + ltr(hhmm(s.clockIn, d.timezone)) + (s.clockOut ? " · انصرف " + ltr(hhmm(s.clockOut, d.timezone)) : "")));
          if (s.status === "cancelled") chip.title = "أُلغيت: " + (s.cancelReason || "");
          if (manage && s.status === "scheduled" && !s.clockIn) {
            var x2 = el("button", "chip-x", "×");
            x2.type = "button"; x2.setAttribute("aria-label", "إلغاء المناوبة");
            x2.addEventListener("click", function () { cancelShift(s, person.name); });
            chip.appendChild(x2);
          }
          td.appendChild(chip);
        });
        (d.leave || []).filter(function (l) { return l.userId === person.userId && l.status === "approved" && l.from <= x && l.to >= x; }).forEach(function (l) { td.appendChild(el("div", "shift leave", "إجازة " + LEAVE[l.kind])); });
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    tb.appendChild(tbody);
    wrap.appendChild(tb);
    if (!d.people.length) wrap.appendChild(el("p", "sx-empty", "لا موظفين في هذا الفرع."));
    body.appendChild(wrap);
    var cancelBox = el("div", "cancel-box");
    body.appendChild(cancelBox);
    function cancelShift(s, name) {
      cancelBox.textContent = "";
      var p = O.panel("إلغاء مناوبة " + name + " يوم " + dayName(s.day), "x"), li = el("div", "sx-li");
      p.appendChild(li); cancelBox.appendChild(p);
      stepForm(li, { reason: O.field("السبب", O.input({ maxlength: "300" })) }, "إلغاء المناوبة", "roster", function () { return { op: "cancel", shift: s.id, reason: li.querySelector("input").value.trim() }; }, function () { M.say("أُلغيت المناوبة."); loadRoster(); });
      p.scrollIntoView({ block: "center" });
    }
  }

  function mine(body, d) {
    var data = d.mine || { shifts: [], leave: [] };
    var p = O.panel("مناوباتي القادمة", "calendar"), ul = el("ul", "sx-list");
    data.shifts.forEach(function (s) {
      var li = el("li", "sx-li" + (s.status === "cancelled" ? " off" : "")), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", (s.day === d.today ? "اليوم" : dayName(s.day)) + " · " + s.typeName));
      main.appendChild(el("span", "sx-li-s", [ltr(hhmm(s.startsAt, d.timezone) + "–" + hhmm(s.endsAt, d.timezone)), s.branchName, s.unit, s.kind === "on_call" ? "مناوبة استدعاء" : "", s.clockIn ? "حضرت " + hhmm(s.clockIn, d.timezone) : "", s.clockOut ? "انصرفت " + hhmm(s.clockOut, d.timezone) : "", s.status === "cancelled" ? "أُلغيت" + (s.cancelReason ? ": " + s.cancelReason : "") : ""].filter(Boolean).join(" · ")));
      li.appendChild(main);
      var acts = el("div", "sx-li-acts");
      if (d.full && s.status === "scheduled" && !s.clockIn && s.day <= d.today) acts.appendChild(M.action("تسجيل الحضور", function (ev) { quick("roster", { op: "clock", shift: s.id, dir: "in" }, function () { M.say("✓ سُجّل حضورك."); loadRoster(); }, ev.currentTarget); }, "check"));
      if (d.full && s.clockIn && !s.clockOut) acts.appendChild(M.action("تسجيل الانصراف", function (ev) { quick("roster", { op: "clock", shift: s.id, dir: "out" }, function () { M.say("✓ سُجّل انصرافك."); loadRoster(); }, ev.currentTarget); }));
      li.appendChild(acts);
      ul.appendChild(li);
    });
    if (!data.shifts.length) ul.appendChild(el("li", "sx-empty", "لا مناوبات قادمة لك."));
    p.appendChild(ul);
    body.appendChild(p);
    body.appendChild(leaveList("إجازاتي", data.leave, d, false));
    if (d.full) body.appendChild(leaveForm(d, null));
  }
  function leaveList(title, list, d, decide) {
    var p = O.panel(title, "calendar"), ul = el("ul", "sx-list");
    list.forEach(function (l) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", (decide && l.name ? l.name + " · " : "") + "إجازة " + LEAVE[l.kind]));
      main.appendChild(el("span", "sx-li-s", [dayName(l.from, { day: "numeric", month: "short" }) + " إلى " + dayName(l.to, { day: "numeric", month: "short", year: "numeric" }), l.note, l.decidedBy ? "القرار: " + l.decidedBy : "", l.decisionNote].filter(Boolean).join(" · ")));
      li.appendChild(main);
      var b = el("span", "sx-badge", LSTAT[l.status]);
      if (LTONE[l.status]) b.dataset.tone = LTONE[l.status];
      li.appendChild(b);
      var acts = el("div", "sx-li-acts");
      if (d.full && decide && l.status === "requested") {
        acts.appendChild(M.action("موافقة", function (ev) { quick("roster", { op: "leave_decide", leave: l.id, decision: "approve" }, function (r) { M.say("✓ وُوفق على الإجازة" + (r.data && r.data.cancelled ? "، وأُلغيت " + r.data.cancelled + " مناوبة فيها" : "") + "."); loadRoster(); }, ev.currentTarget); }, "check"));
        acts.appendChild(M.action("رفض", function () {
          stepForm(li, { reason: O.field("سبب الرفض", O.input({ maxlength: "300" })) }, "رفض", "roster", function () { return { op: "leave_decide", leave: l.id, decision: "reject", reason: li.querySelector("form input").value.trim() }; }, function () { M.say("رُفضت الإجازة."); loadRoster(); });
        }, "x"));
      }
      if (d.full && !decide && (l.status === "requested" || (l.status === "approved" && l.from > d.today))) acts.appendChild(M.action("إلغاء", function (ev) { quick("roster", { op: "leave_cancel", leave: l.id }, function () { M.say("أُلغيت الإجازة."); loadRoster(); }, ev.currentTarget); }, "x"));
      li.appendChild(acts);
      ul.appendChild(li);
    });
    if (!list.length) ul.appendChild(el("li", "sx-empty", "لا إجازات."));
    p.appendChild(ul);
    return p;
  }
  function leaveForm(d, staff) {
    var p = O.panel(staff ? "إجازة لموظف" : "طلب إجازة", "plus"), f = form(), key = O.newKey(), g = el("div", "vgrid"), fields = {};
    if (staff) { fields.user = O.field("الموظف", select(staff.map(function (x) { return [x.userId, x.name]; }))); g.appendChild(fields.user.label); }
    fields.kind = O.field("النوع", select(Object.keys(LEAVE).map(function (k) { return [k, LEAVE[k]]; })));
    fields.from = O.dateFields("من", d.today); fields.to = O.dateFields("إلى", d.today);
    fields.note = O.field("ملاحظة (اختياري)", O.input({ maxlength: "300" }), true);
    ["kind", "from", "to", "note"].forEach(function (k) { g.appendChild(fields[k].label); });
    f.appendChild(g);
    var err = formRow(f, staff ? "حفظ الإجازة" : "إرسال الطلب", true);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      O.submit(f, { op: "leave_request", idem: key, user: fields.user ? fields.user.input.value : "", kind: fields.kind.input.value, from: fields.from.value(), to: fields.to.value(), note: fields.note.input.value.trim() }, fields, err, function () { M.say("✓ حُفظ طلب الإجازة."); loadRoster(); }, "roster");
    });
    p.appendChild(f);
    return p;
  }
  function leaveBoard(body, d) {
    body.appendChild(leaveList("طلبات الإجازة", (d.leave || []).filter(function (l) { return l.status === "requested"; }), d, true));
    body.appendChild(leaveList("الإجازات القادمة والأخيرة", (d.leave || []).filter(function (l) { return l.status !== "requested"; }), d, true));
    if (d.full && d.staff && d.staff.length) body.appendChild(leaveForm(d, d.staff));
  }
  function types(body, d) {
    var p = O.panel("أنواع المناوبات في " + d.branch.name, "calendar"), ul = el("ul", "sx-list");
    (d.types || []).forEach(function (t) {
      var li = el("li", "sx-li" + (t.active ? "" : " off")), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", t.name));
      main.appendChild(el("span", "sx-li-s", [ltr(t.starts + "–" + t.ends), t.hours + " ساعة", t.kind === "on_call" ? "استدعاء" : "عادية", t.active ? "" : "موقوفة"].filter(Boolean).join(" · ")));
      li.appendChild(main);
      var acts = el("div", "sx-li-acts");
      if (d.full) acts.appendChild(M.action("تعديل", function () { typeForm(li, t); }, "tag"));
      li.appendChild(acts);
      ul.appendChild(li);
    });
    if (d.full) { var add = el("li", "sx-li"), aa = el("div", "sx-li-acts"); aa.appendChild(M.action("نوع جديد", function () { typeForm(add, null); }, "plus")); add.appendChild(aa); ul.appendChild(add); }
    p.appendChild(ul);
    body.appendChild(p);
    function typeForm(li, t) {
      var old = li.querySelector("form");
      if (old) { old.remove(); return; }
      var f = form(), key = O.newKey(), g = el("div", "vgrid");
      var name = O.field("الاسم", O.input({ maxlength: "40", value: t ? t.name : "" })), starts = O.field("يبدأ (س:د)", O.input({ dir: "ltr", maxlength: "5", placeholder: "08:00", value: t ? t.starts : "" })), ends = O.field("ينتهي (س:د)", O.input({ dir: "ltr", maxlength: "5", placeholder: "16:00", value: t ? t.ends : "" }));
      var kind = O.field("النوع", select([["regular", "عادية"], ["on_call", "استدعاء"]], t ? t.kind : "regular"));
      [name, starts, ends, kind].forEach(function (k) { g.appendChild(k.label); });
      var act = O.input({ type: "checkbox" }); act.className = ""; act.checked = t ? t.active : true;
      var al = el("label", "check-l wide", "مستعملة"); al.prepend(act); g.appendChild(al);
      f.appendChild(g);
      var err = formRow(f, t ? "حفظ" : "إضافة", true);
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        O.submit(f, { op: "type_save", idem: key, branch: R.b, type: t ? t.id : "", name: name.input.value.trim(), starts: starts.input.value.trim(), ends: ends.input.value.trim(), kind: kind.input.value, active: act.checked }, { name: name, starts: starts }, err, function () { M.say("✓ حُفظ نوع المناوبة."); loadRoster(); }, "roster");
      });
      li.appendChild(f);
      name.input.focus();
    }
  }

  // ================================================================ payroll
  var P = { v: null, m: null, data: null };
  var PVIEWS = { run: "رواتب الشهر", rates: "الأجور", mine: "قسائمي" };
  var RSTAT = { draft: "مسودة", approved: "معتمدة", paid: "مدفوعة", void: "ملغاة" };
  var RTONE = { draft: null, approved: "warn", paid: "ok", void: "crit" };
  O.addSection({ id: "payroll", icon: "money", title: "الرواتب", sub: "تحضير رواتب الشهر من المناوبات، المكافآت والخصومات، الأجور، وقسائم الراتب.", open: function () { P.v = null; P.m = null; openPayroll(); } });
  function openPayroll() { O.openSection("المالية", "الرواتب", "تُحسب من مناوبات الشهر وأجر كل موظف. الاعتماد والصرف وتعديل الأجور تحتاج حسابك الكامل.", loadPayroll); }
  function loadPayroll() {
    var q = {};
    if (P.v) q.v = P.v;
    if (P.m) q.m = P.m;
    $("sc-err").hidden = true;
    return M.call("account_status").catch(function () { return { step: "none" }; }).then(function (a) {
      P.acct = a.step === "ok";
      O.useFull("payroll", P.acct);
      return O.read("payroll", q);
    }).then(function (d) { P.data = d; P.v = d.view; paintPayroll(); }).catch(function (e) {
      // The full account ended (timed out or signed out): carry on as the code session.
      if (e && e.code === "account" && P.acct) { P.acct = false; O.useFull("payroll", false); return loadPayroll(); }
      O.problem($("sc-err"), e);
    });
  }
  // Approving, paying, voiding and pay rates need the person's full account: offered here when it is not signed in.
  function accountHint(body) {
    if (P.acct || !M.online.full) return;
    var row = el("div", "sx-row acct-hint");
    row.appendChild(el("span", "sx-stat-s", "اعتماد الرواتب وصرفها وإلغاؤها وتعديل الأجور تحتاج حسابك الكامل."));
    var b = el("button", "sx-btn sx-btn-ghost", "الدخول بالحساب الكامل");
    b.type = "button"; b.dataset.size = "sm";
    b.addEventListener("click", function () { M.online.full.gate(loadPayroll); });
    row.appendChild(b);
    body.appendChild(row);
  }
  function cur(v) { return O.money(Number(v).toFixed(2), P.data.currency); }
  function monthName(iso) { return dayName(iso, { month: "long", year: "numeric" }); }
  function shiftMonth(iso, n) { var x = new Date(iso + "T00:00:00Z"); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 7); }
  function paintPayroll() {
    var d = P.data;
    $("sc-branch").hidden = true;
    O.seg($("sc-tabs"), d.views.map(function (v) { return [v, PVIEWS[v]]; }), P.v, function (v) { P.v = v; loadPayroll(); });
    var sub = $("sc-sub");
    sub.textContent = "";
    if (d.view === "run") {
      var prev = el("button", null, "›"), now = el("button", null, monthName(d.period)), next = el("button", null, "‹");
      [prev, now, next].forEach(function (b) { b.type = "button"; sub.appendChild(b); });
      prev.setAttribute("aria-label", "الشهر السابق"); next.setAttribute("aria-label", "الشهر التالي");
      now.setAttribute("aria-current", "true");
      prev.addEventListener("click", function () { P.m = shiftMonth(d.period, -1); loadPayroll(); });
      next.addEventListener("click", function () { P.m = shiftMonth(d.period, 1); loadPayroll(); });
      next.disabled = d.period >= d.thisMonth;
      sub.hidden = false;
    } else sub.hidden = true;
    var body = $("sc-body");
    body.textContent = "";
    if (!d.full) body.appendChild(el("p", "warn-box", "اشتراك الرواتب للعرض فقط، فلا يمكن الحفظ."));
    ({ run: run, rates: rates, mine: slips }[P.v] || slips)(body, d);
    M.paintIcons(body);
  }
  function run(body, d) {
    var r = d.run, can = d.can, edit = d.full && can["payroll.runs.prepare"] && (!r || r.status === "draft");
    if (r) {
      var g = el("div", "sx-grid sx-stats");
      g.appendChild(O.tile("صافي الرواتب", cur(r.totalNet)));
      g.appendChild(O.tile("الموظفون", r.people));
      var st = O.tile("الحالة", RSTAT[r.status], RTONE[r.status]);
      g.appendChild(st);
      g.appendChild(O.tile("القيد", r.entryNumber ? ltr("#" + r.entryNumber) : "—"));
      body.appendChild(g);
      var who = [r.preparedBy ? "حضّره " + r.preparedBy + " · " + O.day(r.preparedAt) : "", r.approvedBy ? "اعتمده " + r.approvedBy + " · " + O.day(r.approvedAt) : "", r.paidBy ? "دفعه " + r.paidBy + " · " + O.day(r.paidOn || r.paidAt) + (r.paidWith ? " (" + (r.paidWith === "cash" ? "نقدًا" : "تحويل") + ")" : "") : ""].filter(Boolean).join(" · ");
      if (who) body.appendChild(el("p", "sx-stat-s fx", who));
    } else body.appendChild(el("p", "sx-panel sx-empty list-panel", "لم تُحضَّر رواتب " + monthName(d.period) + " بعد."));
    if (edit) {
      var bar = el("div", "sx-row");
      var b = el("button", "sx-btn sx-btn-primary", r ? "إعادة الحساب" : "تحضير الرواتب");
      b.type = "button";
      b.addEventListener("click", function () { quick("payroll", { op: "prepare", month: d.period }, function () { M.say("✓ حُسبت الرواتب من مناوبات الشهر."); loadPayroll(); }, b); });
      bar.appendChild(b);
      bar.appendChild(el("span", "sx-stat-s", "تبقى المكافآت والخصومات عند إعادة الحساب."));
      body.appendChild(bar);
    }
    if (r && r.status === "draft" && d.full && can["payroll.runs.approve"]) body.appendChild(simpleAction("اعتماد الرواتب", function (btn) { quick("payroll", { op: "approve", run: r.id }, function () { M.say("✓ اعتُمدت."); loadPayroll(); }, btn); }));
    if (r && d.full) runActions(body, d, r);
    if (r && r.status !== "void" && r.status !== "paid") accountHint(body);
    var lines = d.lines || [];
    if (lines.length) {
      var p = O.panel("الموظفون", "user"), ul = el("ul", "sx-list");
      lines.forEach(function (l) {
        var li = el("li", "sx-li"), main = el("div", "sx-li-main");
        main.appendChild(el("span", "sx-li-t", l.name));
        main.appendChild(el("span", "sx-li-s", [(l.basis === "hourly" ? "بالساعة " : "شهري ") + cur(l.rate), l.shifts + " مناوبة", l.hours + " ساعة", l.overtimeHours ? "إضافي " + l.overtimeHours + " ساعة" : "", l.notClocked ? l.notClocked + " بلا تسجيل حضور" : "", l.unpaidDays ? l.unpaidDays + " يوم بلا راتب" : ""].filter(Boolean).join(" · ")));
        main.appendChild(el("span", "sx-li-s", ["أساسي " + cur(l.basePay), l.overtimePay ? "إضافي " + cur(l.overtimePay) : "", l.allowance ? "بدلات " + cur(l.allowance) : "", l.leaveDeduction ? "خصم إجازة " + cur(l.leaveDeduction) : "", l.bonuses ? "مكافآت " + cur(l.bonuses) : "", l.deductions ? "خصومات " + cur(l.deductions) : ""].filter(Boolean).join(" · ")));
        l.adjustments.forEach(function (a) {
          var row = el("span", "sx-li-s adj", (a.kind === "bonus" ? "مكافأة " : "خصم ") + cur(a.amount) + " · " + a.reason);
          if (edit) {
            var x = el("button", "chip-x", "×"); x.type = "button"; x.setAttribute("aria-label", "حذف");
            x.addEventListener("click", function () { quick("payroll", { op: "adjust_remove", adjustment: a.id }, function () { loadPayroll(); }, x); });
            row.appendChild(x);
          }
          main.appendChild(row);
        });
        li.appendChild(main);
        li.appendChild(el("span", "amt", cur(l.net)));
        var acts = el("div", "sx-li-acts");
        if (edit && r) acts.appendChild(M.action("مكافأة أو خصم", function () {
          stepForm(li, { kind: O.field("النوع", select([["bonus", "مكافأة"], ["deduction", "خصم"]])), amount: O.field("المبلغ", O.input({ inputmode: "decimal", dir: "ltr" })), reason: O.field("السبب", O.input({ maxlength: "200" })) },
            "حفظ", "payroll", function () { var i = li.querySelectorAll("form select, form input"); return { op: "adjust", line: l.lineId, kind: i[0].value, amount: i[1].value.trim(), reason: i[2].value.trim() }; }, function () { M.say("✓ حُفظ."); loadPayroll(); });
        }, "plus"));
        li.appendChild(acts);
        ul.appendChild(li);
      });
      p.appendChild(ul);
      body.appendChild(p);
    }
    if ((d.recent || []).length) {
      var hp = O.panel("آخر الأشهر", "report"), hu = el("ul", "sx-list");
      d.recent.forEach(function (x) {
        var li = O.splitRow(monthName(x.period), cur(x.totalNet), RSTAT[x.status] + " · " + x.people + " موظف");
        li.querySelector(".sx-li-acts").appendChild(M.action("فتح", function () { P.m = x.period.slice(0, 7); loadPayroll(); }));
        hu.appendChild(li);
      });
      hp.appendChild(hu);
      body.appendChild(hp);
    }
  }
  function simpleAction(text, fn) {
    var row = el("div", "sx-row"), b = el("button", "sx-btn sx-btn-ghost", text);
    b.type = "button"; b.addEventListener("click", function () { fn(b); });
    row.appendChild(b);
    return row;
  }
  function rates(body, d) {
    var p = O.panel("أجور الموظفين", "money"), ul = el("ul", "sx-list");
    (d.rates || []).forEach(function (x) {
      var li = el("li", "sx-li" + (x.status === "active" ? "" : " off")), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", x.name));
      main.appendChild(el("span", "sx-li-s", x.rateId ? [(x.basis === "hourly" ? "بالساعة" : "شهري"), x.standardHours ? x.standardHours + " ساعة قياسية" : "", "إضافي ×" + x.overtimeRate, x.allowance ? "بدلات " + cur(x.allowance) : "", "من " + O.day(x.from), x.nextFrom ? "تغيير قادم " + O.day(x.nextFrom) : ""].filter(Boolean).join(" · ") : "لا أجر محدّد بعد"));
      li.appendChild(main);
      li.appendChild(el("span", "amt", x.amount == null ? "—" : cur(x.amount)));
      if (d.full && d.can["payroll.rates.manage"]) { var acts = el("div", "sx-li-acts"); acts.appendChild(M.action(x.rateId ? "تغيير الأجر" : "تحديد الأجر", function () { rateForm(li, d, x); }, "money")); li.appendChild(acts); }
      ul.appendChild(li);
    });
    if (!(d.rates || []).length) ul.appendChild(el("li", "sx-empty", "لا موظفين."));
    p.appendChild(ul);
    body.appendChild(p);
    if (!d.can["payroll.rates.manage"]) accountHint(body);
  }
  // Paying an approved payroll (one ledger entry) and voiding one (kept on record; a paid one is reversed in the ledger).
  function runActions(body, d, r) {
    var can = d.can, host = el("div", "sx-panel sx-panel-b run-acts"), bar = el("div", "sx-row");
    host.style.marginBottom = "14px";
    host.appendChild(bar);
    if (r.status === "approved" && can["payroll.runs.pay"]) bar.appendChild(M.action("صرف الرواتب", function () {
      var on = O.dateFields("تاريخ الصرف", d.today);
      stepForm(host, { method: O.field("طريقة الصرف", select([["transfer", "تحويل بنكي"], ["cash", "نقدًا"]])), on: on }, "تسجيل الصرف", "payroll",
        function () { return { op: "pay", run: r.id, method: host.querySelector("form select").value, on: on.value() }; }, function () { M.say("✓ سُجّل الصرف وقيده في الحسابات."); loadPayroll(); });
    }, "cash"));
    if ((r.status === "approved" && can["payroll.runs.approve"]) || (r.status === "paid" && can["payroll.runs.pay"])) bar.appendChild(M.action("إلغاء الكشف", function () {
      stepForm(host, { reason: O.field("السبب", O.input({ maxlength: "300" })) }, "إلغاء الكشف", "payroll",
        function () { return { op: "void", run: r.id, reason: host.querySelector("form input").value.trim() }; }, function () { M.say("أُلغي الكشف. يمكن تحضير الشهر من جديد."); loadPayroll(); });
    }, "x"));
    if (!bar.children.length) return;
    host.appendChild(el("p", "sx-stat-s", r.status === "approved" ? "الصرف يسجّل قيدًا واحدًا: مصروف الرواتب مقابل الصندوق أو البنك." : "إلغاء كشف مصروف يعكس قيده في الحسابات، ويبقى الكشف في السجل."));
    body.appendChild(host);
  }
  // A pay change starts from a date; the earlier pay stays for earlier months.
  function rateForm(li, d, x) {
    var from = O.dateFields("يبدأ من", d.today);
    var basis = O.field("طريقة الأجر", select([["monthly", "شهري"], ["hourly", "بالساعة"]], x.basis || "monthly"));
    var fields = {
      basis: basis, amount: O.field("الأجر", O.input({ inputmode: "decimal", dir: "ltr", value: x.amount == null ? "" : String(x.amount) })),
      hours: O.field("الساعات القياسية في الشهر", O.input({ inputmode: "numeric", dir: "ltr", maxlength: "3", value: x.standardHours ? String(x.standardHours) : "" })),
      overtime: O.field("معامل الإضافي", O.input({ inputmode: "decimal", dir: "ltr", maxlength: "4", value: String(x.overtimeRate || 1.5) })),
      allowance: O.field("البدلات الشهرية", O.input({ inputmode: "decimal", dir: "ltr", value: x.allowance ? String(x.allowance) : "" })),
      from: from,
    };
    stepForm(li, fields, "حفظ الأجر", "payroll", function () {
      var i = li.querySelectorAll("form input");
      return { op: "rate", user: x.userId, basis: li.querySelector("form select").value, amount: i[0].value.trim(), hours: i[1].value.trim(), overtime: i[2].value.trim(), allowance: i[3].value.trim(), from: from.value() };
    }, function () { M.say("✓ حُفظ الأجر."); loadPayroll(); });
  }
  function slips(body, d) {
    var p = O.panel("قسائم راتبي", "money"), ul = el("ul", "sx-list");
    (d.slips || []).forEach(function (s) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", monthName(s.period) + " · " + RSTAT[s.status] + (s.paidOn ? " " + O.day(s.paidOn) : "")));
      main.appendChild(el("span", "sx-li-s", ["أساسي " + O.money(s.basePay.toFixed(2), s.currency), s.overtimePay ? "إضافي " + O.money(s.overtimePay.toFixed(2), s.currency) : "", s.allowance ? "بدلات " + O.money(s.allowance.toFixed(2), s.currency) : "", s.bonuses ? "مكافآت " + O.money(s.bonuses.toFixed(2), s.currency) : "", (s.deductions + s.leaveDeduction) ? "خصومات " + O.money((s.deductions + s.leaveDeduction).toFixed(2), s.currency) : "", s.shifts + " مناوبة"].filter(Boolean).join(" · ")));
      li.appendChild(main);
      li.appendChild(el("span", "amt", O.money(s.net.toFixed(2), s.currency)));
      ul.appendChild(li);
    });
    if (!(d.slips || []).length) ul.appendChild(el("li", "sx-empty", "لا قسائم بعد."));
    p.appendChild(ul);
    body.appendChild(p);
  }
})();
