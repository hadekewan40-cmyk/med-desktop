// MED desktop, online section: controlled medicines (the dispenses waiting for a second person, and the controlled drug register with
// its running balance). Read and written live through /api/sync/v1/online/controlled with the website's own checks; never kept for
// later, because a controlled dispense must never be witnessed offline.
(function () {
  "use strict";
  var M = window.MED, O = M && M.online;
  if (!O) return;
  var $ = function (id) { return document.getElementById(id); };
  var el = M.el;
  var form = O.form, quick = O.quick, stepForm = O.stepForm;

  var SECTION = "controlled";
  var S = { b: "", m: "", from: "", to: "", data: null };
  var CLASS = { narcotic: "مخدّر", psychotropic: "مؤثر عقلي", precursor: "سلائف" };
  var KINDS = { opening: "افتتاح السجل", receive: "استلام", dispense: "صرف", adjust: "تصحيح جرد", closing: "إغلاق السجل" };

  O.addSection({ id: "controlled", icon: "pharmacy", title: "الأدوية المراقبة", sub: "الصرف بانتظار شاهد، وسجل الأدوية المراقبة بالرصيد الجاري ومن أدخل ومن شهد.", open: function () { S.m = ""; S.from = ""; S.to = ""; open(); } });
  function open() { O.openSection("الإمداد", "الأدوية المراقبة", "كما في الموقع: كل حركة لدواء مراقب بالرصيد الجاري ومن أدخل ومن شهد. السجل لا يُعدَّل ولا يُحذف، والشهادة على الصرف مع الاتصال فقط.", load); }
  function load() {
    var q = {};
    if (S.b) q.b = S.b;
    if (S.m) q.m = S.m;
    if (S.from) q.from = S.from;
    if (S.to) q.to = S.to;
    $("sc-err").hidden = true;
    return O.read(SECTION, q).then(function (d) { S.data = d; S.b = d.branch; paint(); }).catch(function (e) { O.problem($("sc-err"), e); });
  }
  function ltr(t) { var x = el("span", null, String(t)); x.dir = "ltr"; return x; }
  function chip(text, tone) { return el("span", "chip" + (tone ? " " + tone : ""), text); }
  function when(iso) { return iso ? new Date(iso).toLocaleString("ar", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—"; }
  function cell(tr, v, cls) { var td = el("td", cls || null); if (v instanceof Node) td.appendChild(v); else td.textContent = v == null ? "—" : String(v); tr.appendChild(td); return td; }

  function paint() {
    var d = S.data, body = $("sc-body");
    $("sc-tabs").textContent = ""; $("sc-tabs").hidden = true;
    $("sc-sub").textContent = ""; $("sc-sub").hidden = true;
    O.seg($("sc-branch"), d.branches.map(function (b) { return [b.id, b.name]; }), S.b, function (id) { S.b = id; S.m = ""; load(); });
    body.textContent = "";
    if (d.can["pharmacy.controlled.witness"] || d.can["pharmacy.dispense.perform"]) body.appendChild(pendingPanel(d));
    if (d.can["pharmacy.controlled.read"]) register(body, d);
    M.paintIcons(body);
  }

  // ---------------------------------------------------------------- waiting for a witness
  function pendingPanel(d) {
    var p = O.panel("صرف مراقب بانتظار شاهد (" + d.pending.length + ")", "lock"), ul = el("ul", "sx-list");
    d.pending.forEach(function (r) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", r.medication + " · الكمية " + r.quantity));
      main.appendChild(el("span", "sx-li-s", r.patientName + (r.mrn ? " · #" + r.mrn : "") + " · جهّزه " + (r.requestedBy || "—") + " · " + when(r.requestedAt)));
      if (r.note) main.appendChild(el("span", "sx-li-s", r.note));
      li.appendChild(main);
      li.appendChild(chip("بانتظار شاهد", "warn"));
      var mine = r.requestedById === d.me;
      if (d.full && mine) {
        li.appendChild(el("span", "sx-li-s", "جهّزتَ هذا الصرف، ويلزم شاهد آخر."));
        var w = el("button", "sx-btn sx-btn-ghost", "سحب الطلب"); w.type = "button"; w.dataset.size = "sm";
        w.addEventListener("click", function () { quick(SECTION, { op: "cd_withdraw", id: r.id }, function () { M.say("✓ سُحب الطلب."); load(); }, w); });
        li.appendChild(w);
      } else if (d.full && d.can["pharmacy.controlled.witness"]) {
        var acts = el("div", "sx-li-acts");
        acts.appendChild(M.action("رفض", function () {
          var fields = { reason: O.field("سبب الرفض", O.input({ maxlength: "500" }), true) };
          stepForm(li, fields, "رفض الصرف", SECTION, function () { return { op: "cd_decline", id: r.id, reason: fields.reason.input.value.trim() }; }, function () { M.say("✓ رُفض الصرف."); load(); });
        }, "x"));
        var ok = el("button", "sx-btn sx-btn-primary", "أشهد على الصرف"); ok.type = "button"; ok.dataset.size = "sm";
        ok.addEventListener("click", function () { quick(SECTION, { op: "cd_witness", id: r.id }, function () { M.say("✓ سُجّلت الشهادة وصُرف الدواء."); load(); }, ok); });
        acts.appendChild(ok);
        li.appendChild(acts);
      }
      ul.appendChild(li);
    });
    if (!d.pending.length) ul.appendChild(el("li", "sx-empty", "لا صرف مراقب بانتظار شاهد."));
    p.appendChild(ul);
    return p;
  }

  // ---------------------------------------------------------------- the register
  function register(body, d) {
    var f = form("inline-form period-form"), from = O.dateFields("من", d.from), to = O.dateFields("إلى", d.to), err = el("small", "err");
    f.appendChild(from.label); f.appendChild(to.label);
    var go = el("button", "sx-btn sx-btn-ghost", "عرض"); go.type = "submit"; go.dataset.size = "sm";
    f.appendChild(go); f.appendChild(err);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var a = from.value(), b = to.value();
      if (!a || !b) { err.textContent = "اكتب التاريخين كاملين."; return; }
      if (a > b) { err.textContent = "تاريخ البداية بعد تاريخ النهاية."; return; }
      S.from = a; S.to = b; load();
    });
    body.appendChild(f);
    var p = O.panel("سجل الأدوية المراقبة", "book");
    if (!d.rows.length) {
      var e = el("ul", "sx-list"); e.appendChild(el("li", "sx-empty", "لا أدوية مراقبة بعد. يحدّد مسؤول قائمة الأدوية الدواء المراقب من صفحة الصيدلية."));
      p.appendChild(e); body.appendChild(p); return;
    }
    var wrap = el("div", "roster-wrap"), t = el("table", "ledger cd-sum"), hr = el("tr");
    ["الدواء", "رصيد أول المدة", "الوارد", "المصروف", "التصحيح", "رصيد آخر المدة", "المتوفر الآن"].forEach(function (h) { hr.appendChild(el("th", null, h)); });
    var th = el("thead"); th.appendChild(hr); t.appendChild(th);
    var tb = el("tbody"), live = d.to >= d.today;
    d.rows.forEach(function (m) {
      var tr = el("tr", "pick" + (m.medicationId === d.sel ? " on" : ""));
      var name = el("span", null, m.name + " ");
      name.appendChild(ltr(m.strength));
      if (m.controlled) { name.appendChild(document.createTextNode(" ")); name.appendChild(chip(CLASS[m.controlled] || m.controlled, null)); }
      cell(tr, name);
      [m.opening, m.received, m.dispensed, m.adjusted].forEach(function (v) { cell(tr, ltr(v), "n"); });
      cell(tr, ltr(m.closing), "n strong");
      var off = live && m.onHand !== m.closing;
      var oh = cell(tr, ltr(m.onHand), "n" + (off ? " crit" : ""));
      if (off) oh.title = "الرصيد في السجل لا يطابق المخزون. راجع الجرد.";
      tr.tabIndex = 0;
      var pick = function () { S.m = m.medicationId; load(); };
      tr.addEventListener("click", pick);
      tr.addEventListener("keydown", function (ev) { if (ev.key === "Enter") pick(); });
      tb.appendChild(tr);
    });
    t.appendChild(tb); wrap.appendChild(t); p.appendChild(wrap);
    if (d.rows.some(function (m) { return live && m.onHand !== m.closing; })) p.appendChild(el("p", "warn-box cd-warn", "الرصيد في السجل لا يطابق المخزون لدواء واحد على الأقل (بالأحمر). راجع الجرد."));
    body.appendChild(p);
    var sel = d.rows.find(function (m) { return m.medicationId === d.sel; });
    if (sel) body.appendChild(linesPanel(sel, d.lines));
  }
  function linesPanel(sel, lines) {
    var p = O.panel("حركات " + sel.name + " (" + lines.length + ")", "pharmacy");
    if (!lines.length) { var e = el("ul", "sx-list"); e.appendChild(el("li", "sx-empty", "لا حركات في هذه الفترة.")); p.appendChild(e); return p; }
    var wrap = el("div", "roster-wrap"), t = el("table", "ledger cd-lines"), hr = el("tr");
    ["التاريخ", "الحركة", "الكمية", "الرصيد", "الدفعة", "المريض", "أدخلها", "الشاهد", "ملاحظة"].forEach(function (h) { hr.appendChild(el("th", null, h)); });
    var th = el("thead"); th.appendChild(hr); t.appendChild(th);
    var tb = el("tbody");
    lines.forEach(function (l) {
      var tr = el("tr");
      cell(tr, when(l.at));
      cell(tr, KINDS[l.kind] || l.kind);
      cell(tr, ltr(l.quantity > 0 ? "+" + l.quantity : l.quantity), "n");
      cell(tr, ltr(l.balance), "n strong");
      cell(tr, l.lot ? ltr(l.lot) : "—");
      cell(tr, l.patientName ? l.patientName + " #" + l.mrn + (l.orderNumber ? " · وصفة " + l.orderNumber : "") : "—");
      cell(tr, l.enteredBy || "—");
      cell(tr, l.witnessedBy || "—");
      cell(tr, l.note || "");
      tb.appendChild(tr);
    });
    t.appendChild(tb); wrap.appendChild(t); p.appendChild(wrap);
    return p;
  }
})();
