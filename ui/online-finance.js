// MED desktop, online section: the general ledger (overview, expenses, journal, chart of accounts, monthly close, tax, exchange
// rates). Read and written live through /api/sync/v1/online/finance with the website's own checks; never kept for later.
(function () {
  "use strict";
  var M = window.MED, O = M && M.online;
  if (!O) return;
  var $ = function (id) { return document.getElementById(id); };
  var el = M.el, ltr = M.ltr;
  var form = O.form, select = O.select, formRow = O.formRow;

  var F = { b: null, t: "overview", p: "month", a: null, data: null };
  var TABS = [["overview", "الملخص"], ["expenses", "المصروفات"], ["journal", "القيود"], ["accounts", "دليل الحسابات"], ["periods", "الإقفال الشهري"], ["tax", "الضريبة"], ["currencies", "العملات"]];
  var PERIODS = [["month", "هذا الشهر"], ["d30", "30 يومًا"], ["d90", "90 يومًا"], ["year", "هذه السنة"]];
  var TYPES = { asset: "الأصول", liability: "الخصوم", equity: "حقوق الملكية", income: "الإيرادات", expense: "المصروفات" };
  var PAID = { cash: "نقدًا", transfer: "تحويل", card: "بطاقة", credit: "آجل (على الحساب)" };
  var SOURCE = { manual: "قيد يدوي", invoice: "فاتورة", payment: "دفعة", expense: "مصروف", claim: "مطالبة", payroll: "رواتب", purchase: "مشتريات" };
  var TAX_KINDS = { consultation: "المعاينات", lab: "المختبر", medication: "الأدوية", manual: "البنود اليدوية" };
  var SYS = { cash: "الصندوق", bank: "البنك", card: "مقبوضات البطاقات", receivable_patient: "ذمم المرضى", receivable_insurer: "ذمم شركات التأمين", payable: "ذمم الموردين", equity: "رأس المال",
    revenue_consultation: "إيرادات الكشوفات", revenue_lab: "إيرادات المختبر", revenue_medication: "إيرادات الصيدلية", revenue_other: "إيرادات أخرى",
    exp_salaries: "الرواتب والأجور", exp_rent: "الإيجار", exp_utilities: "الكهرباء والماء والاتصالات", exp_supplies: "المستلزمات الطبية", exp_medicines: "مشتريات الأدوية",
    exp_maintenance: "الصيانة والإصلاحات", exp_admin: "مصروفات إدارية", exp_other: "مصروفات أخرى", tax_payable: "الضريبة المستحقة", fx_difference: "فروق الصرف",
    grni: "بضاعة مستلمة لم تُفوتر", input_tax: "ضريبة المدخلات القابلة للاسترداد", purchase_variance: "فروق أسعار الشراء", wht_payable: "ضريبة الاستقطاع المستحقة" };
  function label(a) { return (a.systemKey && SYS[a.systemKey]) || a.name; }
  function num(v) { return ltr(Number(v).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 })); }
  function amount(v) { return O.money(v, F.data && F.data.currency); }
  function monthName(iso) { return new Date(iso + "T00:00:00Z").toLocaleDateString("ar", { month: "long", year: "numeric", timeZone: "UTC" }); }
  function send(form, body, fields, err, done) { return O.submit(form, body, fields, err, done, "finance"); }

  var dateFields = O.dateFields;
  function toggle(btn, body) {
    btn.disabled = true;
    O.write("finance", Object.assign({ locale: "ar" }, body)).then(function (r) { if (r && r.status === "ok") load(); else { btn.disabled = false; M.say((r && r.message) || "لم يُحفظ."); } })
      .catch(function (e) { btn.disabled = false; M.say(M.words(e)); });
  }
  // A one-field step under a row (a reason, a note), sent as `op`.
  function reasonStep(li, title, op, id, extra) {
    var old = li.querySelector("form");
    if (old) { old.remove(); return; }
    var f = form("inline-form"), r = O.field(title, O.input({ maxlength: "300" }));
    var go = el("button", "sx-btn sx-btn-primary", "تأكيد"); go.type = "submit"; go.dataset.size = "sm";
    var err = el("small", "err");
    f.appendChild(r.label); f.appendChild(go); f.appendChild(err);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var body = Object.assign({ op: op, id: id }, extra || {});
      body.reason = r.input.value.trim();
      send(f, body, { reason: r }, err, function () { M.say("✓ حُفظ."); load(); });
    });
    li.appendChild(f);
    r.input.focus();
  }

  function open() { O.openSection("المالية", "الحسابات العامة", "الدفتر العام بالقيد المزدوج: الإيرادات من الفواتير والمقبوضات تُسجَّل تلقائيًا، والمصروفات والقيود اليدوية من هنا.", load); }
  O.addSection({ id: "finance", icon: "book", title: "الحسابات العامة", sub: "الإيرادات والمصروفات، القيود، دليل الحسابات، الإقفال الشهري، الضريبة والعملات.", open: function () { F.t = "overview"; open(); } });

  function load() {
    var q = { t: F.t, p: F.p };
    if (F.b) q.b = F.b;
    if (F.t === "journal" && F.a) q.a = F.a;
    $("sc-err").hidden = true;
    return O.read("finance", q).then(function (d) {
      F.data = d;
      if (d.branch) F.b = d.branch.id;
      if (d.tab) F.t = d.tab;
      paint();
    }).catch(function (e) { O.problem($("sc-err"), e); });
  }

  function paint() {
    var d = F.data, can = d.can || {}, read = can["finance.ledger.read"];
    O.seg($("sc-branch"), (d.branches || []).map(function (b) { return [b.id, b.name]; }), F.b, function (id) { F.b = id; load(); });
    O.seg($("sc-tabs"), TABS.filter(function (t) { return read || t[0] === "expenses"; }), F.t, function (t) { F.t = t; F.a = null; load(); });
    if (F.t === "accounts" || F.t === "periods") $("sc-sub").hidden = true;
    else O.seg($("sc-sub"), PERIODS, F.p, function (p) { F.p = p; load(); });
    var body = $("sc-body");
    body.textContent = "";
    if (!d.branch) { body.appendChild(el("p", "sx-empty", "لا يوجد فرع بعد.")); return; }
    ({ overview: overview, expenses: expenses, journal: journal, accounts: accounts, periods: periods, tax: tax, currencies: currencies }[F.t] || overview)(body, d, can);
    M.paintIcons(body);
  }

  // ---------------------------------------------------------------- overview
  function overview(body, d) {
    var rows = d.inPeriod || [], chart = d.chart || [];
    var sum = function (list) { return list.reduce(function (s, a) { return s + a.balance; }, 0); };
    var inc = rows.filter(function (a) { return a.type === "income"; }), exp = rows.filter(function (a) { return a.type === "expense"; });
    var tin = sum(inc), tout = sum(exp), net = tin - tout;
    var bal = function (keys) { return sum(chart.filter(function (a) { return a.systemKey && keys.indexOf(a.systemKey) >= 0; })); };
    var g = el("div", "sx-grid sx-stats"), per = (PERIODS.filter(function (x) { return x[0] === F.p; })[0] || [0, ""])[1];
    g.appendChild(O.tile("الإيرادات", amount(tin.toFixed(2)), null, per));
    g.appendChild(O.tile("المصروفات", amount(tout.toFixed(2)), null, per));
    g.appendChild(O.tile(net >= 0 ? "صافي الربح" : "صافي الخسارة", amount(Math.abs(net).toFixed(2)), net >= 0 ? "ok" : "crit", per));
    g.appendChild(O.tile("النقد والبنك", amount(bal(["cash", "bank", "card"]).toFixed(2)), null, "الرصيد حتى اليوم"));
    g.appendChild(O.tile("ذمم مدينة", amount(bal(["receivable_patient", "receivable_insurer"]).toFixed(2)), null, "الرصيد حتى اليوم"));
    g.appendChild(O.tile("ذمم دائنة", amount(bal(["payable"]).toFixed(2)), null, "الرصيد حتى اليوم"));
    body.appendChild(g);
    var gap = el("div"); gap.style.height = "16px"; body.appendChild(gap);
    var two = el("div", "two-col");
    two.appendChild(bars("الإيرادات حسب الحساب", inc));
    two.appendChild(bars("المصروفات حسب الحساب", exp));
    body.appendChild(two);
  }
  function bars(title, rows) {
    var p = O.panel(title, "report"), ul = el("ul", "sx-list");
    var shown = rows.filter(function (a) { return a.balance !== 0; }).sort(function (a, b) { return b.balance - a.balance; });
    var max = Math.max.apply(null, shown.map(function (a) { return a.balance; }).concat([0.01]));
    shown.forEach(function (a) {
      var li = el("li", "sx-li hbar"), main = el("div", "sx-li-main");
      var t = el("button", "sx-li-t link", label(a));
      t.type = "button";
      t.addEventListener("click", function () { F.t = "journal"; F.a = a.id; load(); });
      main.appendChild(t);
      var track = el("span", "track"), fill = el("span", "fill");
      fill.style.width = Math.max(3, (a.balance / max) * 100) + "%";
      track.appendChild(fill); main.appendChild(track);
      li.appendChild(main);
      li.appendChild(el("span", "amt", amount(a.balance.toFixed(2))));
      ul.appendChild(li);
    });
    if (!shown.length) ul.appendChild(el("li", "sx-empty", "لا حركة في هذه المدة."));
    p.appendChild(ul);
    return p;
  }

  // ---------------------------------------------------------------- expenses
  function expenses(body, d, can) {
    if (can["finance.expenses.record"]) body.appendChild(expenseForm(d));
    var list = d.expenses || [], live = list.filter(function (x) { return !x.voided; });
    var p = O.panel("المصروفات" + (live.length ? " · المجموع " + amount(live.reduce(function (s, x) { return s + x.amount; }, 0).toFixed(2)) : ""), "money"), ul = el("ul", "sx-list");
    list.forEach(function (x) {
      var li = el("li", "sx-li" + (x.voided ? " off" : "")), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", x.payee + " · " + label({ systemKey: x.systemKey, name: x.accountName })));
      main.appendChild(el("span", "sx-li-s", [ltr("#" + x.number), O.day(x.spentOn), PAID[x.paidBy] || x.paidBy, x.reference ? "مرجع " + x.reference : "", x.createdBy].filter(Boolean).join(" · ")));
      if (x.note) main.appendChild(el("span", "sx-li-s", x.note));
      if (x.voided) main.appendChild(el("span", "sx-li-s crit", "أُلغي" + (x.voidReason ? ": " + x.voidReason : "")));
      li.appendChild(main);
      li.appendChild(el("span", "amt", amount(x.amount.toFixed(2))));
      var acts = el("div", "sx-li-acts");
      if (!x.voided && can["finance.expenses.void"]) acts.appendChild(M.action("إلغاء", function () { reasonStep(li, "سبب الإلغاء", "expense_void", x.id); }, "x"));
      li.appendChild(acts);
      ul.appendChild(li);
    });
    if (!list.length) ul.appendChild(el("li", "sx-empty", "لا مصروفات في هذه المدة."));
    p.appendChild(ul);
    body.appendChild(p);
  }
  function expenseForm(d) {
    var p = O.panel("تسجيل مصروف", "plus"), f = form(), key = O.newKey(), g = el("div", "vgrid");
    var accs = (d.chart || []).filter(function (a) { return a.active && a.type === "expense"; }).map(function (a) { return [a.id, ltr(a.code) + " · " + label(a)]; });
    var date = dateFields("التاريخ", d.today), acc = O.field("الحساب", select(accs)), amt = O.field("المبلغ (" + d.currency + ")", O.input({ inputmode: "decimal", dir: "ltr" }));
    var paid = O.field("طريقة الدفع", select(Object.keys(PAID).map(function (k) { return [k, PAID[k]]; }))), payee = O.field("المستفيد", O.input({ maxlength: "120" }));
    var ref = O.field("مرجع (اختياري)", O.input({ maxlength: "80", dir: "auto" })), note = O.field("ملاحظة (اختياري)", O.input({ maxlength: "300" }), true);
    [date, acc, amt, paid, payee, ref, note].forEach(function (k) { g.appendChild(k.label); });
    f.appendChild(g);
    var err = formRow(f, "حفظ المصروف", true);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      send(f, { op: "expense", idem: key, branch: F.b, date: date.value(), account: acc.input.value, amount: amt.input.value.trim(), paid_by: paid.input.value, payee: payee.input.value.trim(), reference: ref.input.value.trim(), note: note.input.value.trim() },
        { date: date, account: acc, amount: amt, paid_by: paid, payee: payee }, err, function () { M.say("✓ سُجّل المصروف وقيده."); load(); });
    });
    p.appendChild(f);
    return p;
  }

  // ---------------------------------------------------------------- journal
  function journal(body, d, can) {
    var acc = (d.chart || []).filter(function (a) { return a.id === d.account; })[0];
    if (acc) {
      var bar = el("p", "sx-row tight filter-l");
      bar.appendChild(el("span", null, "قيود حساب " + ltr(acc.code) + " · " + label(acc)));
      bar.appendChild(M.action("كل القيود", function () { F.a = null; load(); }, "x"));
      body.appendChild(bar);
    }
    if (can["finance.journal.write"]) body.appendChild(entryForm(d));
    (d.entries || []).forEach(function (e) {
      var p = el("div", "sx-panel list-panel entry"), h = el("div", "sx-panel-h"), t = el("div", "sx-li-main");
      t.appendChild(el("span", "sx-li-t", e.memo));
      t.appendChild(el("span", "sx-li-s", [ltr("#" + e.number), O.day(e.date), SOURCE[e.source] || e.source, e.createdBy, e.reversedBy ? "عُكس بالقيد " + ltr("#" + e.reversedBy) : "", e.reversalOf ? "عكس للقيد " + ltr("#" + e.reversalOf) : ""].filter(Boolean).join(" · ")));
      h.appendChild(t);
      var acts = el("div", "sx-li-acts");
      acts.appendChild(el("span", "amt", amount(e.total.toFixed(2))));
      h.appendChild(acts);
      p.appendChild(h);
      var tb = el("table", "ledger"), hr = el("tr");
      ["الحساب", "مدين", "دائن"].forEach(function (x) { hr.appendChild(el("th", null, x)); });
      var th = el("thead"); th.appendChild(hr); tb.appendChild(th);
      var tbody = el("tbody");
      e.lines.forEach(function (l) {
        var tr = el("tr"), a = el("td", l.credit ? "cr" : null);
        a.appendChild(el("span", "code", l.code)); a.appendChild(document.createTextNode(" " + label(l) + (l.note ? " · " + l.note : "")));
        tr.appendChild(a); tr.appendChild(el("td", "n", l.debit ? num(l.debit) : "")); tr.appendChild(el("td", "n", l.credit ? num(l.credit) : ""));
        tbody.appendChild(tr);
      });
      tb.appendChild(tbody);
      p.appendChild(tb);
      if (e.source === "manual" && !e.reversedBy && can["finance.journal.write"]) {
        var li = el("div", "sx-li");
        var ra = el("div", "sx-li-acts"); ra.appendChild(M.action("عكس القيد", function () { reasonStep(li, "سبب العكس", "entry_reverse", e.id); }, "x"));
        li.appendChild(ra); p.appendChild(li);
      }
      body.appendChild(p);
    });
    if (!(d.entries || []).length) body.appendChild(el("p", "sx-panel sx-empty list-panel", "لا قيود في هذه المدة."));
  }
  function entryForm(d) {
    var p = O.panel("قيد يدوي", "plus"), f = form(), key = O.newKey(), g = el("div", "vgrid");
    var accs = [["", "اختر الحساب"]].concat((d.chart || []).filter(function (a) { return a.active; }).map(function (a) { return [a.id, ltr(a.code) + " · " + label(a)]; }));
    var date = dateFields("التاريخ", d.today), memo = O.field("البيان", O.input({ maxlength: "300" }), true);
    g.appendChild(date.label); g.appendChild(memo.label);
    f.appendChild(g);
    var lines = el("div", "entry-lines"), rows = [];
    function addRow() {
      var r = el("div", "entry-line"), i = rows.length;
      var a = O.field("الحساب", select(accs)), dr = O.field("مدين", O.input({ inputmode: "decimal", dir: "ltr" })), cr = O.field("دائن", O.input({ inputmode: "decimal", dir: "ltr" }));
      [a, dr, cr].forEach(function (k) { r.appendChild(k.label); });
      rows.push({ a: a, dr: dr, cr: cr, i: i });
      lines.appendChild(r);
      [dr.input, cr.input].forEach(function (x) { x.addEventListener("input", totals); });
    }
    var tot = el("p", "sx-stat-s entry-tot");
    function totals() {
      var s = rows.reduce(function (t, r) { t[0] += Number(r.dr.input.value.replace(",", ".")) || 0; t[1] += Number(r.cr.input.value.replace(",", ".")) || 0; return t; }, [0, 0]);
      var even = Math.round(s[0] * 100) === Math.round(s[1] * 100), empty = !s[0] && !s[1];
      tot.textContent = "مدين " + s[0].toFixed(2) + " · دائن " + s[1].toFixed(2) + (empty ? "" : even ? " · متوازن" : " · غير متوازن");
      tot.dataset.tone = empty ? "" : even ? "ok" : "warn";
    }
    addRow(); addRow();
    f.appendChild(lines);
    var more = M.action("سطر آخر", function () { if (rows.length < 30) addRow(); }, "plus");
    f.appendChild(more); f.appendChild(tot);
    totals();
    var linesErr = el("small", "err block");
    f.appendChild(linesErr);
    var err = formRow(f, "حفظ القيد", true);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var fields = { date: date, memo: memo, lines: { err: linesErr } };
      var out = rows.map(function (r) {
        fields["l" + r.i + "_account"] = r.a; fields["l" + r.i + "_debit"] = r.dr; fields["l" + r.i + "_credit"] = r.cr;
        return { account: r.a.input.value, debit: r.dr.input.value.trim(), credit: r.cr.input.value.trim() };
      });
      send(f, { op: "entry", idem: key, branch: F.b, date: date.value(), memo: memo.input.value.trim(), lines: JSON.stringify(out) }, fields, err, function () { M.say("✓ حُفظ القيد."); load(); });
    });
    p.appendChild(f);
    return p;
  }

  // ---------------------------------------------------------------- chart of accounts
  function accounts(body, d, can) {
    var chart = d.chart || [];
    if (can["finance.accounts.manage"]) {
      var ap = O.panel("حساب جديد", "plus"), f = form(), key = O.newKey(), g = el("div", "vgrid");
      var code = O.field("الرقم (3 إلى 6 أرقام)", O.input({ inputmode: "numeric", dir: "ltr", maxlength: "6" })), name = O.field("الاسم", O.input({ maxlength: "120" })), type = O.field("النوع", select(Object.keys(TYPES).map(function (k) { return [k, TYPES[k]]; })));
      [code, name, type].forEach(function (k) { g.appendChild(k.label); });
      f.appendChild(g);
      var err = formRow(f, "إضافة الحساب");
      f.addEventListener("submit", function (ev) { ev.preventDefault(); send(f, { op: "account_create", idem: key, code: code.input.value.trim(), name: name.input.value.trim(), type: type.input.value }, { code: code, name: name, type: type }, err, function () { M.say("✓ أُضيف الحساب."); load(); }); });
      ap.appendChild(f);
      body.appendChild(ap);
    }
    var dr = chart.reduce(function (s, a) { return s + a.debit; }, 0), crt = chart.reduce(function (s, a) { return s + a.credit; }, 0);
    var p = O.panel("ميزان المراجعة · مدين " + num(dr) + " · دائن " + num(crt), "book");
    Object.keys(TYPES).forEach(function (type) {
      var rows = chart.filter(function (a) { return a.type === type; });
      if (!rows.length) return;
      p.appendChild(el("p", "branch-h", TYPES[type]));
      var ul = el("ul", "sx-list");
      rows.forEach(function (a) {
        var li = el("li", "sx-li" + (a.active ? "" : " off")), main = el("div", "sx-li-main");
        var t = el("button", "sx-li-t link", ltr(a.code) + " · " + label(a));
        t.type = "button";
        t.addEventListener("click", function () { F.t = "journal"; F.a = a.id; load(); });
        main.appendChild(t);
        main.appendChild(el("span", "sx-li-s", "مدين " + num(a.debit) + " · دائن " + num(a.credit) + (a.active ? "" : " · موقوف") + (a.systemKey ? " · حساب أساسي" : "")));
        li.appendChild(main);
        li.appendChild(el("span", "amt", amount(a.balance.toFixed(2))));
        var acts = el("div", "sx-li-acts");
        if (can["finance.accounts.manage"]) acts.appendChild(M.action("تعديل", function () { accountEdit(li, a); }, "tag"));
        li.appendChild(acts);
        ul.appendChild(li);
      });
      p.appendChild(ul);
    });
    body.appendChild(p);
  }
  function accountEdit(li, a) {
    var old = li.querySelector("form");
    if (old) { old.remove(); return; }
    var f = form("inline-form"), name = O.field("الاسم", O.input({ maxlength: "120", value: a.name })), act = O.input({ type: "checkbox" }), err = el("small", "err");
    act.className = ""; act.checked = a.active;
    var al = el("label", "check-l", "فعّال"); al.prepend(act);
    if (a.systemKey) act.disabled = true;
    var go = el("button", "sx-btn sx-btn-primary", "حفظ"); go.type = "submit"; go.dataset.size = "sm";
    f.appendChild(name.label); f.appendChild(al); f.appendChild(go); f.appendChild(err);
    f.addEventListener("submit", function (ev) { ev.preventDefault(); send(f, { op: "account_update", id: a.id, name: name.input.value.trim(), active: act.checked }, { name: name }, err, function () { M.say("✓ حُفظ الحساب."); load(); }); });
    li.appendChild(f);
    name.input.focus();
  }

  // ---------------------------------------------------------------- monthly close
  function periods(body, d, can) {
    var data = d.periods || { months: [], events: [] };
    body.appendChild(el("p", "sx-stat-s fx", "يُقفل الشهر بعد انتهائه، والأشهر تُقفل بالترتيب وتُفتح من الأحدث. لا يُسجَّل أي قيد في شهر مقفل حتى يُعاد فتحه."));
    var p = O.panel("الأشهر", "lock"), ul = el("ul", "sx-list");
    data.months.forEach(function (m) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", monthName(m.month)));
      main.appendChild(el("span", "sx-li-s", [m.entries + " قيد", "إيرادات " + num(m.income), "مصروفات " + num(m.expense)].join(" · ")));
      if (m.closed) main.appendChild(el("span", "sx-li-s", "أُقفل " + O.day(m.closedAt) + (m.closedBy ? " بواسطة " + m.closedBy : "") + (m.closeNote ? " · " + m.closeNote : "")));
      else if (m.reopenedAt) main.appendChild(el("span", "sx-li-s", "أُعيد فتحه " + O.day(m.reopenedAt) + (m.reopenReason ? ": " + m.reopenReason : "")));
      li.appendChild(main);
      var b = el("span", "sx-badge", m.closed ? "مقفل" : "مفتوح");
      if (m.closed) b.dataset.tone = "ok";
      li.appendChild(b);
      var acts = el("div", "sx-li-acts");
      if (!m.closed && can["finance.periods.close"]) acts.appendChild(M.action("إقفال", function () { reasonStep(li, "ملاحظة (اختياري)", "period_close", "", { month: m.month }); }, "lock"));
      if (m.closed && can["finance.periods.reopen"]) acts.appendChild(M.action("إعادة فتح", function () { reasonStep(li, "سبب إعادة الفتح", "period_reopen", "", { month: m.month }); }));
      li.appendChild(acts);
      ul.appendChild(li);
    });
    p.appendChild(ul);
    body.appendChild(p);
    if (data.events.length) {
      var hp = O.panel("سجل الإقفال", "report"), hu = el("ul", "sx-list");
      data.events.slice(0, 20).forEach(function (e) { hu.appendChild(O.splitRow((e.action === "close" ? "إقفال " : "إعادة فتح ") + monthName(e.month), "", [M.clock(e.at), e.by, e.note].filter(Boolean).join(" · "))); });
      hp.appendChild(hu);
      body.appendChild(hp);
    }
  }

  // ---------------------------------------------------------------- tax
  function tax(body, d, can) {
    var rep = d.report;
    if (rep) {
      var g = el("div", "sx-grid sx-stats");
      g.appendChild(O.tile("الضريبة على الفواتير", amount(rep.rows.reduce(function (s, r) { return s + r.tax; }, 0).toFixed(2))));
      g.appendChild(O.tile("مبيعات بلا ضريبة", amount(rep.untaxed.toFixed(2))));
      g.appendChild(O.tile("رصيد الضريبة المستحقة", amount(rep.balance.toFixed(2))));
      g.appendChild(O.tile("فواتير ملغاة في المدة", rep.voided));
      body.appendChild(g);
    }
    var p = O.panel("أنواع الضريبة", "tag"), ul = el("ul", "sx-list");
    (d.rates || []).forEach(function (r) {
      var li = el("li", "sx-li" + (r.active ? "" : " off")), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", r.name + " · " + r.rate + "٪"));
      main.appendChild(el("span", "sx-li-s", "على " + r.appliesTo.map(function (k) { return TAX_KINDS[k] || k; }).join("، ") + (r.active ? "" : " · موقوفة")));
      var row = ((rep && rep.rows) || []).filter(function (x) { return x.name === r.name; })[0];
      if (row) main.appendChild(el("span", "sx-li-s", "في المدة: " + row.invoices + " فاتورة · خاضع " + num(row.taxable) + " · ضريبة " + num(row.tax)));
      li.appendChild(main);
      var acts = el("div", "sx-li-acts");
      if (can["billing.tax.manage"]) {
        acts.appendChild(M.action("تعديل", function () { taxForm(li, r); }, "tag"));
        acts.appendChild(M.action(r.active ? "إيقاف" : "تفعيل", function (ev) { toggle(ev.currentTarget, { op: "tax_active", id: r.id, active: !r.active }); }));
      }
      li.appendChild(acts);
      ul.appendChild(li);
    });
    if (!(d.rates || []).length) ul.appendChild(el("li", "sx-empty", "لا ضريبة مفعّلة: الفواتير تصدر بلا ضريبة."));
    if (can["billing.tax.manage"]) {
      var addLi = el("li", "sx-li"), aa = el("div", "sx-li-acts");
      aa.appendChild(M.action("ضريبة جديدة", function () { taxForm(addLi, null); }, "plus"));
      addLi.appendChild(aa); ul.appendChild(addLi);
    }
    p.appendChild(ul);
    body.appendChild(p);
  }
  function taxForm(li, r) {
    var old = li.querySelector("form");
    if (old) { old.remove(); return; }
    var f = form(), g = el("div", "vgrid");
    var name = O.field("الاسم", O.input({ maxlength: "80", value: r ? r.name : "" })), rate = O.field("النسبة %", O.input({ inputmode: "decimal", dir: "ltr", value: r ? r.rate : "" }));
    g.appendChild(name.label); g.appendChild(rate.label);
    var kinds = el("div", "sx-label-f wide kinds"), kerr = el("small"), boxes = {};
    kinds.appendChild(el("span", null, "تُطبَّق على"));
    var kr = el("div", "sx-row tight");
    Object.keys(TAX_KINDS).forEach(function (k) {
      var c = O.input({ type: "checkbox" }); c.className = ""; c.checked = !!(r && r.appliesTo.indexOf(k) >= 0); boxes[k] = c;
      var l = el("label", "check-l", TAX_KINDS[k]); l.prepend(c); kr.appendChild(l);
    });
    kinds.appendChild(kr); kinds.appendChild(kerr);
    g.appendChild(kinds);
    f.appendChild(g);
    var err = formRow(f, r ? "حفظ الضريبة" : "إضافة الضريبة", true);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var picked = Object.keys(boxes).filter(function (k) { return boxes[k].checked; }).join(",");
      send(f, { op: "tax_save", id: r ? r.id : "", name: name.input.value.trim(), rate: rate.input.value.trim(), kinds: picked }, { name: name, rate: rate, kinds: { err: kerr } }, err, function () { M.say("✓ حُفظت الضريبة."); load(); });
    });
    li.appendChild(f);
    name.input.focus();
  }

  // ---------------------------------------------------------------- exchange rates
  function currencies(body, d, can) {
    var c = d.currencies || { latest: [], history: [], usage: [], fxDiff: 0 };
    if (can["finance.rates.manage"]) {
      var rp = O.panel("سعر صرف", "money"), f = form(), g = el("div", "vgrid");
      var cur = O.field("العملة (3 أحرف)", O.input({ maxlength: "3", dir: "ltr" })), date = dateFields("التاريخ", d.today), rate = O.field("قيمة الوحدة بـ " + d.currency, O.input({ inputmode: "decimal", dir: "ltr" }));
      [cur, date, rate].forEach(function (k) { g.appendChild(k.label); });
      f.appendChild(g);
      var err = formRow(f, "حفظ السعر", true);
      f.addEventListener("submit", function (ev) { ev.preventDefault(); send(f, { op: "rate_set", currency: cur.input.value.trim(), date: date.value(), rate: rate.input.value.trim() }, { currency: cur, date: date, rate: rate }, err, function () { M.say("✓ حُفظ سعر الصرف."); load(); }); });
      rp.appendChild(f);
      body.appendChild(rp);
    }
    var lp = O.panel("آخر الأسعار (العملة الأساسية " + d.currency + ")", "money"), lu = el("ul", "sx-list");
    c.latest.forEach(function (r) { lu.appendChild(O.splitRow(r.currency, ltr("1 " + r.currency + " = " + r.rate + " " + d.currency), [O.day(r.date), r.by].filter(Boolean).join(" · "))); });
    if (!c.latest.length) lu.appendChild(el("li", "sx-empty", "لا أسعار صرف بعد: كل الفواتير بالعملة الأساسية."));
    lp.appendChild(lu);
    body.appendChild(lp);
    if (c.usage.length) {
      var up = O.panel("الفواتير بعملات أخرى في المدة · فروق الصرف " + num(c.fxDiff), "invoice"), uu = el("ul", "sx-list");
      c.usage.forEach(function (u) { uu.appendChild(O.splitRow(u.currency + " · " + u.invoices + " فاتورة", O.money(u.total.toFixed(2), u.currency), "بالأساسية " + num(u.base) + " · محصّل " + num(u.collected) + " (" + num(u.collectedBase) + ")")); });
      up.appendChild(uu);
      body.appendChild(up);
    }
  }
})();
