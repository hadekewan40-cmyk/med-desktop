// MED desktop, online section: supplier invoices and payments (enter the supplier's invoice against a purchase order and see how it
// matches, post it, pay suppliers with or without withholding tax, refunds from suppliers, ageing, withholding tax paid to the tax
// office). Read and written live through /api/sync/v1/online/payables with the website's own checks; never kept for later.
(function () {
  "use strict";
  var M = window.MED, O = M && M.online;
  if (!O) return;
  var $ = function (id) { return document.getElementById(id); };
  var el = M.el;
  var form = O.form, select = O.select, formRow = O.formRow, quick = O.quick, stepForm = O.stepForm;

  var SECTION = "payables";
  var S = { v: "", f: "open", inv: null, m: null, data: null };
  var VIEWS = { invoices: "الفواتير", ageing: "أعمار الذمم", payments: "المدفوعات", withholding: "ضريبة الاستقطاع" };
  var STATUS = { draft: "مسودة", posted: "مرحّلة", void: "ملغاة" };
  var TONE = { draft: null, posted: "accent", void: "crit" };
  var FLAGS = { price: "السعر يختلف عن أمر الشراء", not_on_order: "ليس على أمر الشراء", over_received: "أكثر مما استُلم", wrong_order: "من أمر آخر" };
  var METHODS = { transfer: "تحويل", cash: "نقدًا", card: "بطاقة" };

  O.addSection({ id: "payables", icon: "invoice", title: "فواتير الموردين والمدفوعات", sub: "فاتورة المورّد ومطابقتها بأمر الشراء، الترحيل، الدفع للمورّدين، الأعمار، وضريبة الاستقطاع.", open: function () { S.v = ""; S.inv = null; open(); } });
  function open() { O.openSection("الإمداد", "فواتير الموردين والمدفوعات", "كما في الموقع: كل فاتورة ودفعة تُسجَّل في دفتر الأستاذ وتُفحص في المستشفى لحظتها.", load); }
  function load() {
    var q = {};
    if (S.v) q.v = S.v;
    if (S.v === "invoices" || !S.v) { q.f = S.f; if (S.inv) q.inv = S.inv; }
    if (S.v === "withholding" && S.m) q.m = S.m;
    $("sc-err").hidden = true;
    return O.read(SECTION, q).then(function (d) { S.data = d; S.v = d.view; paint(); }).catch(function (e) { O.problem($("sc-err"), e); });
  }
  function cur(v, c) { return O.money(Number(v).toFixed(2), c == null ? S.data.currency : c); }
  function chip(text, tone) { return el("span", "chip" + (tone ? " " + tone : ""), text); }
  function today() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function money2(raw) { return String(raw).replace(/[٠-٩]/g, function (x) { return String(x.charCodeAt(0) - 0x660); }).replace(/[٫,]/g, ".").trim(); }
  function line(main, t, s) { main.appendChild(el("span", "sx-li-t", t)); if (s) main.appendChild(el("span", "sx-li-s", s)); }

  function paint() {
    var d = S.data, body = $("sc-body");
    $("sc-branch").hidden = true;
    O.seg($("sc-tabs"), d.views.map(function (v) { return [v, VIEWS[v]]; }), S.v, function (v) { S.v = v; S.inv = null; load(); });
    $("sc-sub").textContent = ""; $("sc-sub").hidden = true;
    body.textContent = "";
    if (!d.full) body.appendChild(el("p", "warn-box", "اشتراك المخزون للعرض فقط، فلا يمكن الحفظ."));
    ({ invoices: invoices, ageing: ageing, payments: payments, withholding: withholding }[d.view] || invoices)(body, d);
    M.paintIcons(body);
  }
  function top(body) { var t = el("div", "sx-row"); t.style.marginBottom = "12px"; body.appendChild(t); return t; }
  function moneyActions(host, d, supplier) {
    var acts = el("div", "sx-li-acts");
    if (d.full && d.pa.pay) {
      acts.appendChild(M.action("دفع لمورّد", function () { moneyForm(host, d, "pay", supplier); }, "money"));
      if (d.owedBack.length) acts.appendChild(M.action("استرداد من مورّد", function () { moneyForm(host, d, "refund", supplier); }, "cash"));
    }
    return acts;
  }

  // ---------------------------------------------------------------- invoices
  function invoices(body, d) {
    O.seg($("sc-sub"), [["open", "المفتوحة"], ["draft", "المسودات"], ["all", "الكل"]], d.filter, function (v) { S.f = v; S.inv = null; load(); });
    $("sc-sub").hidden = false;
    var t = top(body), host = el("div");
    if (d.full && d.pa.enter) t.appendChild(M.action("فاتورة مورّد جديدة", function () { invoiceForm(host, d, null); }, "plus"));
    t.appendChild(moneyActions(host, d, null));
    body.appendChild(host);
    if (d.tolerance !== null && d.tolerance !== undefined) body.appendChild(toleranceRow(d));
    var grid = el("div", "split");
    var lp = O.panel("الفواتير (" + d.list.length + ")", "invoice"), ul = el("ul", "sx-list");
    d.list.forEach(function (i) {
      var li = el("li", "sx-li pick" + (d.inv && i.id === d.inv.id ? " on" : "")), main = el("div", "sx-li-main");
      var late = i.daysLate !== null && i.daysLate > 0 ? " · متأخرة " + i.daysLate + " يومًا" : "";
      line(main, i.supplierName + " · " + i.ref, "الاستحقاق " + O.day(i.dueOn) + late);
      li.appendChild(main);
      li.appendChild(chip(STATUS[i.status], TONE[i.status]));
      li.appendChild(el("span", "amt", cur(i.balance, i.currency)));
      li.tabIndex = 0; li.setAttribute("role", "button");
      var pick = function () { S.inv = i.id; load(); };
      li.addEventListener("click", pick);
      li.addEventListener("keydown", function (ev) { if (ev.key === "Enter") pick(); });
      ul.appendChild(li);
    });
    if (!d.list.length) ul.appendChild(el("li", "sx-empty", "لا فواتير هنا."));
    lp.appendChild(ul);
    grid.appendChild(lp);
    if (d.inv) grid.appendChild(invoicePanel(d));
    body.appendChild(grid);
  }
  function toleranceRow(d) {
    var f = form("inline-form tol-form"), pct = O.field("هامش اختلاف السعر المقبول %", O.input({ inputmode: "decimal", dir: "ltr", maxlength: "5", value: String(Number(d.tolerance)) }));
    f.appendChild(pct.label);
    f.appendChild(el("p", "sx-li-s", "فرق السعر عن أمر الشراء ضمن هذا الهامش لا يُعدّ عدم مطابقة."));
    var err = formRow(f, "حفظ الهامش", false);
    f.addEventListener("submit", function (ev) { ev.preventDefault(); O.submit(f, { op: "tolerance", pct: money2(pct.input.value) }, { pct: pct }, err, function () { M.say("✓ حُفظ."); load(); }, SECTION); });
    if (!d.full) f.querySelector("button").disabled = true;
    return f;
  }
  function invoiceForm(host, d, inv) {
    var old = host.querySelector("form");
    if (old) { old.remove(); return; }
    var f = form("sx-panel-b receive-form"), fields = {}, g = el("div", "vgrid");
    var sup = null, po = null, branch = null;
    if (!inv) {
      var active = d.suppliers.filter(function (s) { return s.active; });
      sup = O.field("المورّد", select([["", "اختر المورّد"]].concat(active.map(function (s) { return [s.id, s.name]; })), ""));
      po = O.field("أمر الشراء", select([["", "بدون أمر شراء (رسم أو خدمة)"]], ""));
      branch = O.field("الفرع", select(d.branches.map(function (b) { return [b.id, b.name]; }), d.branches[0] ? d.branches[0].id : ""));
      var fill = function () {
        po.input.textContent = "";
        po.input.appendChild(new Option("بدون أمر شراء (رسم أو خدمة)", ""));
        d.orders.filter(function (o) { return o.supplierId === sup.input.value; }).forEach(function (o) { po.input.appendChild(new Option("أمر شراء " + o.number, o.id)); });
        branch.label.hidden = !!po.input.value;
      };
      sup.input.addEventListener("change", fill);
      po.input.addEventListener("change", function () { branch.label.hidden = !!po.input.value; });
      fields.supplier = sup; fields.po = po; fields.branch = branch;
      g.appendChild(sup.label); g.appendChild(po.label); g.appendChild(branch.label);
    }
    var ref = O.field("رقم فاتورة المورّد", O.input({ dir: "ltr", maxlength: "60", value: inv ? inv.ref : "" }));
    var date = O.dateFields("تاريخ الفاتورة", inv ? inv.invoiceDate : today()), due = O.dateFields("الاستحقاق (فارغ: حسب مهلة المورّد)", inv ? inv.dueOn : "");
    var currency = O.field("العملة", O.input({ dir: "ltr", maxlength: "3", value: inv ? inv.currency : d.currency || "", placeholder: "USD" }));
    var note = O.field("ملاحظة", O.input({ maxlength: "300", value: inv && inv.note ? inv.note : "" }));
    fields.ref = ref; fields.date = date; fields.due = due; fields.currency = currency; fields.note = note;
    [ref, date, due, currency].forEach(function (x) { g.appendChild(x.label); });
    note.label.classList.add("wide"); g.appendChild(note.label);
    f.appendChild(g);
    f.appendChild(el("p", "sx-li-s", "رمز العملة من ثلاثة أحرف مثل USD. سعر الصرف يُؤخذ من يوم الترحيل. تبقى الفاتورة مسودة حتى تُرحَّل."));
    var err = formRow(f, inv ? "حفظ" : "إنشاء المسودة", true), key = O.newKey();
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var b = { op: inv ? "invoice_update" : "invoice_create", ref: ref.input.value.trim(), date: date.value(), due: due.value(), currency: currency.input.value.trim().toUpperCase(), note: note.input.value.trim(), idem: key };
      if (inv) b.invoice = inv.id;
      else { b.supplier = sup.input.value; b.po = po.input.value; b.branch = po.input.value ? "" : branch.input.value; }
      O.submit(f, b, fields, err, function (r) { M.say("✓ حُفظت."); if (!inv && r.data && r.data.id) { S.inv = r.data.id; S.f = "draft"; } load(); }, SECTION);
    });
    host.appendChild(f);
  }
  function invoicePanel(d) {
    var inv = d.inv, pa = d.pa, full = d.full, draft = inv.status === "draft", posted = inv.status === "posted";
    var enter = full && pa.enter, approve = full && pa.approve, pay = full && pa.pay;
    var p = O.panel("فاتورة مورّد " + inv.number + " · " + STATUS[inv.status], "invoice"), b = el("div", "sx-panel-b");
    var chips = el("div", "sx-li-acts");
    chips.appendChild(chip(STATUS[inv.status], TONE[inv.status]));
    if (inv.matchStatus) chips.appendChild(chip(inv.matchStatus === "matched" ? "مطابقة" : "قُبلت رغم عدم المطابقة", inv.matchStatus === "matched" ? "ok" : "crit"));
    b.appendChild(chips);
    var branchName = (d.branches.filter(function (x) { return x.id === inv.branchId; })[0] || {}).name;
    b.appendChild(el("p", "sx-li-s", [inv.supplierName, "رقم فاتورة المورّد " + inv.ref, inv.poNumber ? "أمر شراء " + inv.poNumber : "بدون أمر شراء", d.branches.length > 1 && branchName ? branchName : ""].filter(Boolean).join(" · ")));
    b.appendChild(el("p", "sx-li-s", ["تاريخ الفاتورة " + O.day(inv.invoiceDate), "الاستحقاق " + O.day(inv.dueOn), inv.currency, inv.postedOn ? "رُحّلت في " + O.day(inv.postedOn) : ""].filter(Boolean).join(" · ")));
    if (inv.note) b.appendChild(el("p", "sx-li-s", inv.note));
    if (inv.overrideReason) b.appendChild(el("p", "sx-li-s", "سبب القبول: " + inv.overrideReason));
    if (inv.voidReason) b.appendChild(el("p", "sx-li-s", "سبب الإلغاء: " + inv.voidReason));

    var flagged = inv.lines.some(function (l) { return l.flags.length > 0; });
    var hard = inv.lines.some(function (l) { return l.flags.indexOf("over_received") >= 0 || l.flags.indexOf("wrong_order") >= 0; });
    var host = el("div"), acts = el("div", "sx-li-acts");
    acts.style.margin = "10px 0";
    if (draft && enter) {
      acts.appendChild(M.action("تعديل الفاتورة", function () { invoiceForm(host, d, inv); }, "tag"));
      acts.appendChild(M.action("إضافة بند", function () { lineForm(host, d, inv); }, "plus"));
      if (inv.poId) acts.appendChild(M.action("إضافة كل المستلم", function (ev) { quick(SECTION, { op: "add_received", invoice: inv.id }, function () { M.say("✓ أُضيف ما استُلم ولم يُفوتر."); load(); }, ev.currentTarget); }, "truck"));
      if (!hard && inv.lines.length) acts.appendChild(M.action("ترحيل الفاتورة", function () {
        if (!flagged) { var f0 = {}; stepForm(host, f0, "ترحيل", SECTION, function () { return { op: "invoice_post", invoice: inv.id }; }, function () { M.say("✓ رُحّلت إلى دفتر الأستاذ."); load(); }); return; }
        if (!approve) { M.say("فيها اختلاف: تحتاج صلاحية الموافقة."); return; }
        var f = { override: O.field("سبب قبول عدم المطابقة", O.input({ maxlength: "300" })) };
        stepForm(host, f, "ترحيل رغم الاختلاف", SECTION, function () { return { op: "invoice_post", invoice: inv.id, override: f.override.input.value.trim() }; }, function () { M.say("✓ رُحّلت إلى دفتر الأستاذ."); load(); });
      }, "check"));
    }
    if ((draft && enter) || (posted && approve && Number(inv.paid) === 0 && Number(inv.credited) === 0)) acts.appendChild(M.action("إلغاء الفاتورة", function () {
      var f = { reason: O.field("السبب", O.input({ maxlength: "300" })) };
      stepForm(host, f, "إلغاء الفاتورة", SECTION, function () { return { op: "invoice_void", invoice: inv.id, reason: f.reason.input.value.trim() }; }, function () { M.say("✓ أُلغيت."); load(); });
    }, "x"));
    if (posted && pay && Number(inv.balance) > 0) acts.appendChild(M.action("دفع", function () { moneyForm(host, d, "pay", inv.supplierId); }, "money"));
    if (posted && pay && Number(inv.balance) < 0) acts.appendChild(M.action("استرداد", function () { moneyForm(host, d, "refund", inv.supplierId); }, "cash"));
    if (acts.children.length) b.appendChild(acts);
    if (draft && hard) { var w = el("p", "sx-li-s crit", "الفاتورة بكمية أكبر مما استُلم ولم يُفوتر أو يُرجَع، أو فيها بند من أمر آخر: صحّح البنود قبل الترحيل."); w.setAttribute("role", "alert"); b.appendChild(w); }
    b.appendChild(host);

    var ul = el("ul", "sx-list");
    inv.lines.forEach(function (l) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      line(main, l.description + (l.poLineId ? "" : " · رسم" + (l.accountName ? " · " + l.accountName : "")),
        [l.quantity + " × " + cur(l.unitCost, inv.currency), Number(l.taxPct) ? "ضريبة " + Number(l.taxPct) + "%" : "", draft && l.openQty !== null ? "المتاح للفوترة " + l.openQty : "", draft && l.poCost ? "سعر الأمر " + cur(l.poCost) : "", l.returnedQty ? "مردود " + l.returnedQty : ""].filter(Boolean).join(" · "));
      if (l.flags.length) { var fl = el("span", "sx-li-acts"); l.flags.forEach(function (x) { fl.appendChild(chip(FLAGS[x] || x, "crit")); }); main.appendChild(fl); }
      li.appendChild(main);
      li.appendChild(el("span", "amt", cur(l.amount, inv.currency)));
      if (draft && enter) {
        var x = el("button", "sx-btn sx-btn-ghost danger", "حذف");
        x.type = "button"; x.dataset.size = "sm";
        x.addEventListener("click", function () { quick(SECTION, { op: "line_remove", line: l.id }, function () { load(); }, x); });
        li.appendChild(x);
      }
      ul.appendChild(li);
    });
    if (!inv.lines.length) ul.appendChild(el("li", "sx-empty", "لا بنود بعد."));
    b.appendChild(ul);

    var tot = el("div", "totals");
    var row = function (t, v, strong) { var r = el("div", "tot" + (strong ? " strong" : "")); r.appendChild(el("span", null, t)); r.appendChild(el("span", "amt", cur(v, inv.currency))); tot.appendChild(r); };
    row("قبل الضريبة", inv.subtotal); row("الضريبة", inv.taxTotal); row("الإجمالي", inv.total, true);
    if (posted) {
      row("المدفوع", inv.paid);
      if (Number(inv.credited)) row("المردود", inv.credited);
      if (Number(inv.refunded)) row("المسترد من المورّد", inv.refunded);
      row("المتبقي", inv.balance, true);
    }
    b.appendChild(tot);
    if (inv.payments.length) b.appendChild(history("المدفوعات على هذه الفاتورة", inv.payments.map(function (x) { return { t: "دفعة " + x.number + " · " + O.day(x.paidOn) + " · " + METHODS[x.method], a: x.amount, off: x.voided }; }), inv.currency));
    if (inv.refunds.length) b.appendChild(history("الاستردادات على هذه الفاتورة", inv.refunds.map(function (x) { return { t: "استرداد " + x.number + " · " + O.day(x.receivedOn) + " · " + METHODS[x.method], a: x.amount, off: x.voided }; }), inv.currency));
    p.appendChild(b);
    return p;
  }
  function history(title, rows, c) {
    var box = el("div");
    box.appendChild(el("p", "sx-li-t", title));
    var ul = el("ul", "sx-list");
    rows.forEach(function (r) {
      var li = el("li", "sx-li" + (r.off ? " off" : "")), main = el("div", "sx-li-main");
      line(main, r.t + (r.off ? " · ملغاة" : ""));
      li.appendChild(main);
      li.appendChild(el("span", "amt", cur(r.a, c)));
      ul.appendChild(li);
    });
    box.appendChild(ul);
    return box;
  }
  // A line of a draft: goods from the order's open lines, or a charge on an expense account.
  function lineForm(host, d, inv) {
    var old = host.querySelector("form");
    if (old) { old.remove(); return; }
    var f = form("sx-panel-b receive-form"), g = el("div", "vgrid");
    var kind = O.field("النوع", select(inv.poId ? [["goods", "بند من الأمر"], ["charge", "رسم إضافي"]] : [["charge", "رسم إضافي"]], inv.poId ? "goods" : "charge"));
    var poLine = O.field("البضاعة", select([["", "اختر بندًا من الأمر"]].concat(d.poLines.map(function (x) { return [x.id, x.name + " · المتاح " + x.open]; })), ""));
    var desc = O.field("وصف الرسم (شحن، خدمة…)", O.input({ maxlength: "200" }));
    var account = O.field("حساب المصروف", select([["", "اختر"]].concat(d.accounts.map(function (a) { return [a.id, a.code + " · " + a.name]; })), ""));
    var qty = O.field("الكمية", O.input({ inputmode: "numeric", dir: "ltr", value: "1" })), price = O.field("السعر (" + inv.currency + ")", O.input({ inputmode: "decimal", dir: "ltr" }));
    var tax = O.field("الضريبة %", O.input({ inputmode: "decimal", dir: "ltr", value: "0", maxlength: "6" }));
    var sync = function () { var goods = kind.input.value === "goods"; poLine.label.hidden = !goods; desc.label.hidden = goods; account.label.hidden = goods; };
    kind.input.addEventListener("change", sync);
    poLine.input.addEventListener("change", function () {
      var c = d.poLines.filter(function (x) { return x.id === poLine.input.value; })[0];
      if (c) { qty.input.value = String(c.open); if (!price.input.value) price.input.value = c.unitCost; }
    });
    [kind, poLine, desc, account, qty, price, tax].forEach(function (x) { g.appendChild(x.label); });
    f.appendChild(g);
    sync();
    var err = formRow(f, "إضافة البند", true);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      O.submit(f, { op: "line_set", invoice: inv.id, kind: kind.input.value, po_line: poLine.input.value, description: desc.input.value.trim(), account: account.input.value, qty: money2(qty.input.value), price: money2(price.input.value), tax: money2(tax.input.value) },
        { po_line: poLine, description: desc, account: account, qty: qty, price: price, tax: tax }, err, function () { M.say("✓ أُضيف البند."); load(); }, SECTION);
    });
    host.appendChild(f);
  }
  // Paying a supplier or a refund from one: amounts per invoice of one supplier, in one currency (as the web's sheet).
  function moneyForm(host, d, op, supplierId) {
    var old = host.querySelector("form");
    if (old) { old.remove(); return; }
    var pay = op === "pay", pool = pay ? d.owing : d.owedBack;
    var owing = d.suppliers.filter(function (s) { return pool.some(function (i) { return i.supplierId === s.id; }); });
    if (!owing.length) { M.say(pay ? "لا فواتير مفتوحة للدفع." : "لا فواتير يدين فيها مورّد بمال."); return; }
    var first = supplierId && owing.some(function (s) { return s.id === supplierId; }) ? supplierId : owing[0].id;
    var f = form("sx-panel-b receive-form"), fields = {};
    f.appendChild(el("p", "sx-li-t", pay ? "دفع لمورّد" : "استرداد من مورّد"));
    f.appendChild(el("p", "sx-li-s", pay ? "اختر الفواتير وما تدفعه من كل واحدة. كل دفعة بعملة واحدة." : "سجّل مالًا أعاده المورّد عن فواتير صار رصيدها بالسالب بعد إرجاع بضاعة مدفوعة."));
    var head = el("div", "vgrid");
    var sup = O.field("المورّد", select(owing.map(function (s) { return [s.id, s.name]; }), first));
    var method = O.field("طريقة الدفع", select(Object.keys(METHODS).map(function (k) { return [k, METHODS[k]]; }), "transfer"));
    var date = O.dateFields(pay ? "تاريخ الدفع" : "تاريخ الاستلام", today());
    var ref = O.field("مرجع الدفع (رقم الحوالة…)", O.input({ dir: "ltr", maxlength: "80" }));
    var wht = pay ? O.field("ضريبة الاستقطاع %", O.input({ inputmode: "decimal", dir: "ltr", maxlength: "5" })) : null;
    [sup, method, date, ref].forEach(function (x) { head.appendChild(x.label); });
    if (wht) head.appendChild(wht.label);
    f.appendChild(head);
    fields.method = method; fields.date = date; fields.ref = ref;
    if (wht) fields.wht = wht;
    var rows = el("div", "pay-rows"), total = el("p", "sx-li-t"), list = [];
    f.appendChild(rows); f.appendChild(total);
    var sum = function () {
      var c = (list.filter(function (x) { return x.amount.input.value.trim(); })[0] || list[0] || {}).cur || "";
      var t = list.filter(function (x) { return x.cur === c; }).reduce(function (a, x) { return a + (Number(money2(x.amount.input.value)) || 0); }, 0);
      total.textContent = (pay ? "إجمالي الدفعة: " : "إجمالي الاسترداد: ") + cur(t, c);
    };
    var fill = function () {
      rows.textContent = ""; list = [];
      Object.keys(fields).filter(function (k) { return k.indexOf("a_") === 0; }).forEach(function (k) { delete fields[k]; });
      var s = d.suppliers.filter(function (x) { return x.id === sup.input.value; })[0];
      if (wht) wht.input.value = s ? String(Number(s.withholdingPct)) : "0";
      pool.filter(function (i) { return i.supplierId === sup.input.value; }).forEach(function (i) {
        var owed = pay ? Number(i.balance) : -Number(i.balance);
        var r = el("div", "vgrid pay-row");
        r.appendChild(el("p", "sx-li-t wide", i.ref + " · الاستحقاق " + O.day(i.dueOn) + " · " + (pay ? "المتبقي " : "يدين به المورّد ") + cur(owed, i.currency)));
        var a = O.field((pay ? "المدفوع" : "المسترد") + " (" + i.currency + ")", O.input({ inputmode: "decimal", dir: "ltr", maxlength: "16" }));
        a.input.addEventListener("input", sum);
        var all = el("button", "sx-btn sx-btn-ghost", pay ? "تسديد كامل المتبقي" : "كامل ما يدين به");
        all.type = "button"; all.dataset.size = "sm";
        all.addEventListener("click", function () { a.input.value = owed.toFixed(2); sum(); });
        r.appendChild(a.label); r.appendChild(all);
        rows.appendChild(r);
        list.push({ id: i.id, cur: i.currency, amount: a });
        fields["a_" + i.id] = a;
      });
      sum();
    };
    sup.input.addEventListener("change", fill);
    fill();
    var err = formRow(f, pay ? "تسجيل الدفعة" : "تسجيل الاسترداد", true), key = O.newKey();
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var b = { op: op, supplier: sup.input.value, method: method.input.value, date: date.value(), ref: ref.input.value.trim(), invoices: list.map(function (x) { return x.id; }).join(","), idem: key };
      if (wht) b.wht = money2(wht.input.value);
      list.forEach(function (x) { b["a_" + x.id.replace(/-/g, "")] = money2(x.amount.input.value); });
      O.submit(f, b, fields, err, function () { M.say(pay ? "✓ سُجّلت الدفعة في دفتر الأستاذ." : "✓ سُجّل الاسترداد."); load(); }, SECTION);
    });
    host.appendChild(f);
  }

  // ---------------------------------------------------------------- ageing
  function ageing(body, d) {
    body.appendChild(el("p", "sx-li-s", "ما يزال مستحقًا لكل مورّد بعملة المستشفى الأساسية، مقسّمًا حسب أيام التأخر عن الاستحقاق."));
    var cols = [["notDue", "غير مستحقة"], ["d1", "1–30 يومًا"], ["d31", "31–60"], ["d61", "61–90"], ["over90", "أكثر من 90"], ["total", "الإجمالي"]];
    var sum = function (k) { return d.rows.reduce(function (a, x) { return a + Number(x[k]); }, 0); };
    var g = el("div", "sx-grid sx-stats");
    g.appendChild(O.tile("المستحق للمورّدين", cur(sum("total"))));
    g.appendChild(O.tile("متأخر أكثر من 60 يومًا", cur(sum("d61") + sum("over90")), sum("d61") + sum("over90") ? "crit" : null));
    body.appendChild(g);
    var p = O.panel("أعمار الذمم", "report");
    p.style.marginTop = "14px";
    if (!d.rows.length) { p.appendChild(el("p", "sx-empty", "لا شيء مستحق للمورّدين.")); body.appendChild(p); return; }
    var wrap = el("div", "roster-wrap"), t = el("table", "ledger ageing"), hr = el("tr");
    hr.appendChild(el("th", null, "المورّد"));
    cols.forEach(function (c) { hr.appendChild(el("th", null, c[1])); });
    var th = el("thead"); th.appendChild(hr); t.appendChild(th);
    var tb = el("tbody");
    d.rows.forEach(function (x) {
      var tr = el("tr");
      tr.appendChild(el("td", null, x.supplierName));
      cols.forEach(function (c, i) {
        var v = Number(x[c[0]]), td = el("td", "n" + ((i === 3 || i === 4) && v ? " crit" : "") + (i === 5 ? " strong" : ""));
        td.textContent = v ? cur(v) : "—";
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    var ft = el("tfoot"), fr = el("tr");
    fr.appendChild(el("td", "strong", "الإجمالي العام"));
    cols.forEach(function (c) { var td = el("td", "n strong"); td.textContent = cur(sum(c[0])); fr.appendChild(td); });
    ft.appendChild(fr); t.appendChild(ft);
    wrap.appendChild(t); p.appendChild(wrap); body.appendChild(p);
  }

  // ---------------------------------------------------------------- payments and refunds
  function payments(body, d) {
    var t = top(body), host = el("div");
    t.appendChild(moneyActions(host, d, null));
    body.appendChild(host);
    var voidRow = function (li, label, op, key, id) {
      var a = el("div", "sx-li-acts");
      a.appendChild(M.action(label, function () {
        var f = { reason: O.field("السبب", O.input({ maxlength: "300" })) };
        stepForm(li, f, label, SECTION, function () { var b = { op: op, reason: f.reason.input.value.trim() }; b[key] = id; return b; }, function () { M.say("✓ أُلغي، وعُكس قيده."); load(); });
      }, "x"));
      li.appendChild(a);
    };
    var p = O.panel("المدفوعات للمورّدين (" + d.list.length + ")", "money"), ul = el("ul", "sx-list");
    d.list.forEach(function (x) {
      var li = el("li", "sx-li" + (x.voided ? " off" : "")), main = el("div", "sx-li-main");
      line(main, "دفعة " + x.number + " · " + x.supplierName + (x.voided ? " · ملغاة" : ""), [O.day(x.paidOn), METHODS[x.method], x.reference || "", "الفواتير: " + x.invoices.join("، ")].filter(Boolean).join(" · "));
      if (Number(x.withheld)) main.appendChild(el("span", "sx-li-s", "المستقطع " + Number(x.withholdingPct) + "%: " + cur(x.withheld, x.currency) + " · يُدفع للمورّد " + cur(Number(x.amount) - Number(x.withheld), x.currency)));
      if (x.voidReason) main.appendChild(el("span", "sx-li-s", "سبب الإلغاء: " + x.voidReason));
      li.appendChild(main);
      li.appendChild(el("span", "amt", cur(x.amount, x.currency)));
      if (d.full && d.pa.pay && !x.voided) voidRow(li, "إلغاء الدفعة", "payment_void", "payment", x.id);
      ul.appendChild(li);
    });
    if (!d.list.length) ul.appendChild(el("li", "sx-empty", "لا مدفوعات للمورّدين بعد."));
    p.appendChild(ul); body.appendChild(p);
    if (!d.refs.length) return;
    var rp = O.panel("الاستردادات من المورّدين (" + d.refs.length + ")", "cash"), rl = el("ul", "sx-list");
    rp.style.marginTop = "14px";
    d.refs.forEach(function (x) {
      var li = el("li", "sx-li" + (x.voided ? " off" : "")), main = el("div", "sx-li-main");
      line(main, "استرداد " + x.number + " · " + x.supplierName + (x.voided ? " · ملغى" : ""), [O.day(x.receivedOn), METHODS[x.method], x.reference || "", "الفواتير: " + x.invoices.join("، ")].filter(Boolean).join(" · "));
      if (x.voidReason) main.appendChild(el("span", "sx-li-s", "سبب الإلغاء: " + x.voidReason));
      li.appendChild(main);
      li.appendChild(el("span", "amt", cur(x.amount, x.currency)));
      if (d.full && d.pa.pay && !x.voided) voidRow(li, "إلغاء الاسترداد", "refund_void", "refund", x.id);
      rl.appendChild(li);
    });
    rp.appendChild(rl); body.appendChild(rp);
  }

  // ---------------------------------------------------------------- withholding tax
  function monthName(m) { return new Date(m + "-01T00:00:00Z").toLocaleDateString("ar", { month: "long", year: "numeric", timeZone: "UTC" }); }
  function shift(m, n) { var d = new Date(m + "-01T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); }
  function withholding(body, d) {
    var w = d.w, t = top(body), host = el("div");
    body.appendChild(el("p", "sx-li-s", "ما اقتُطع من مدفوعات المورّدين لمصلحة الضرائب، بعملة المستشفى الأساسية. يبقى مستحقًا حتى يُسجَّل دفعه."));
    if (d.full && d.pa.pay) t.appendChild(M.action("دفع لمصلحة الضرائب", function () { remitForm(host, d); }, "money"));
    body.appendChild(host);
    var g = el("div", "sx-grid sx-stats");
    g.appendChild(O.tile("مستحق لمصلحة الضرائب ولم يُدفع", cur(w.due), Number(w.due) ? "warn" : null));
    g.appendChild(O.tile("المستقطع في " + monthName(d.month), cur(w.bySupplier.reduce(function (a, x) { return a + Number(x.withheld); }, 0))));
    body.appendChild(g);
    var nav = el("div", "sx-row");
    nav.style.margin = "14px 0 8px";
    nav.appendChild(el("span", "sx-li-t", "المستقطع حسب المورّد · " + monthName(d.month)));
    var na = el("div", "sx-li-acts");
    na.appendChild(M.action("الشهر السابق", function () { S.m = shift(d.month, -1); load(); }));
    if (d.month < d.thisMonth) na.appendChild(M.action("الشهر التالي", function () { S.m = shift(d.month, 1); load(); }));
    nav.appendChild(na);
    body.appendChild(nav);
    var p = O.panel("حسب المورّد", "report"), ul = el("ul", "sx-list");
    w.bySupplier.forEach(function (x) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      line(main, x.supplierName, x.payments + " دفعة · المدفوع " + cur(x.paid));
      li.appendChild(main);
      li.appendChild(el("span", "amt", cur(x.withheld)));
      ul.appendChild(li);
    });
    if (!w.bySupplier.length) ul.appendChild(el("li", "sx-empty", "لا استقطاع في هذا الشهر."));
    p.appendChild(ul); body.appendChild(p);
    var rp = O.panel("مدفوعات ضريبة الاستقطاع", "money"), rl = el("ul", "sx-list");
    rp.style.marginTop = "14px";
    w.remittances.forEach(function (x) {
      var li = el("li", "sx-li" + (x.voided ? " off" : "")), main = el("div", "sx-li-main");
      line(main, "دفع " + x.number + " · عن " + monthName(x.period.slice(0, 7)) + (x.voided ? " · ملغى" : ""), [O.day(x.paidOn), METHODS[x.method], x.reference || ""].filter(Boolean).join(" · "));
      if (x.voidReason) main.appendChild(el("span", "sx-li-s", "سبب الإلغاء: " + x.voidReason));
      li.appendChild(main);
      li.appendChild(el("span", "amt", cur(x.amount)));
      if (d.full && d.pa.pay && !x.voided) {
        var a = el("div", "sx-li-acts");
        a.appendChild(M.action("إلغاء الدفع", function () {
          var f = { reason: O.field("السبب", O.input({ maxlength: "300" })) };
          stepForm(li, f, "إلغاء الدفع", SECTION, function () { return { op: "remit_void", remit: x.id, reason: f.reason.input.value.trim() }; }, function () { M.say("✓ أُلغي، وعاد المبلغ مستحقًا."); load(); });
        }, "x"));
        li.appendChild(a);
      }
      rl.appendChild(li);
    });
    if (!w.remittances.length) rl.appendChild(el("li", "sx-empty", "لا مدفوعات بعد."));
    rp.appendChild(rl); body.appendChild(rp);
  }
  function remitForm(host, d) {
    var months = [];
    for (var i = 0; i < 12; i++) months.push(shift(d.thisMonth, -i));
    var date = O.dateFields("تاريخ الدفع", today());
    var f = { branch: O.field("الفرع", select(d.branches.map(function (b) { return [b.id, b.name]; }), d.branches[0] ? d.branches[0].id : "")),
      period: O.field("عن شهر", select(months.map(function (m) { return [m, monthName(m)]; }), shift(d.thisMonth, -1))),
      method: O.field("طريقة الدفع", select(Object.keys(METHODS).map(function (k) { return [k, METHODS[k]]; }), "transfer")), date: date,
      amount: O.field("المبلغ (" + d.currency + ")", O.input({ inputmode: "decimal", dir: "ltr", value: Number(d.w.due) ? Number(d.w.due).toFixed(2) : "" })),
      ref: O.field("المرجع (اختياري)", O.input({ dir: "ltr", maxlength: "80" })) };
    stepForm(host, f, "تسجيل الدفع", SECTION, function () {
      return { op: "remit", branch: f.branch.input.value, period: f.period.input.value, method: f.method.input.value, date: date.value(), amount: money2(f.amount.input.value), ref: f.ref.input.value.trim() };
    }, function () { M.say("✓ سُجّل الدفع لمصلحة الضرائب."); load(); });
  }
})();
