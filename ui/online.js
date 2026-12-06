// MED desktop: the ONLINE sections (billing, then claims, finance, administration…). They are read and written live with the hospital
// through the app's own commands (online_read / online_write), as the signed-in person, with the website's own checks at the moment of
// each write. Nothing here is kept for later: without the internet these screens say so, and the patient sections keep working offline.
(function () {
  "use strict";
  var M = window.MED;
  if (!M) return;
  var $ = function (id) { return document.getElementById(id); };
  var el = M.el, ltr = M.ltr;
  M.addViews(["v-online", "v-bill", "v-inv", "v-sec"], "p-more");

  // A section switched to the person's full account (useFull) reads and writes as that account: payroll approval, payment and rates.
  var FULL = {};
  function useFull(section, on) { FULL[section] = !!on; }
  function read(section, query) { return M.call("online_read", { section: section, query: query || {}, full: !!FULL[section] }); }
  function write(section, body) { return M.call("online_write", { section: section, body: body, full: !!FULL[section] }); }
  function newKey() { return window.crypto.randomUUID(); }
  function money(v, cur) { return v == null ? "—" : ltr(Number(v).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + (cur ? " " + cur : "")); }
  function cents(v) { return v == null ? 0 : Math.round(Number(v) * 100); }
  function day(iso) { if (!iso || Number.isNaN(new Date(iso).getTime())) return "—"; return new Date(iso).toLocaleDateString("ar", { day: "numeric", month: "short", year: "numeric" }); }
  function problem(box, e) {
    var code = e && e.code;
    box.textContent = code === "offline" ? "لا يوجد اتصال بالمستشفى الآن. هذا القسم يعمل مع الاتصال فقط، وما يظهر قد لا يكون آخر حالة."
      : code === "no_access" ? "دورك لا يسمح بهذا القسم في هذا الفرع." : M.words(e);
    box.hidden = false;
    if (code === "ended") M.call("status").then(M.render);
  }
  function seg(box, items, current, pick) {
    box.textContent = "";
    items.forEach(function (it) {
      var b = el("button", null, it[1]);
      b.type = "button";
      if (it[0] === current) b.setAttribute("aria-current", "true");
      b.addEventListener("click", function () { pick(it[0]); });
      box.appendChild(b);
    });
    box.hidden = items.length < 2;
  }
  // A figure tile; amounts get the smaller "money" size so long sums stay on one line.
  function tile(t, v, tone, sub) {
    var d = M.stat(t, v, tone, sub);
    if (typeof v === "string" && /\d\.\d\d/.test(v)) d.classList.add("money");
    return d;
  }
  function panel(title, icon) {
    var p = el("div", "sx-panel list-panel"), h = el("div", "sx-panel-h"), t = el("h2", "sx-h2");
    if (icon) { var i = el("span"); i.dataset.icon = icon; t.appendChild(i); }
    t.appendChild(el("span", null, title));
    h.appendChild(t); p.appendChild(h);
    M.paintIcons(p);
    return p;
  }
  function field(label, input, wide) {
    var l = el("label", "sx-label-f" + (wide ? " wide" : ""), label);
    l.appendChild(input);
    var err = el("small");
    l.appendChild(err);
    input.setAttribute("aria-label", label);
    return { label: l, input: input, err: err };
  }
  function input(attrs) {
    var i = el("input", "sx-input");
    Object.keys(attrs || {}).forEach(function (k) { i.setAttribute(k, attrs[k]); });
    return i;
  }
  // Sends one write and paints the answer: the website's own message and field errors, or `done` on success.
  function submit(form, body, fields, errBox, done, section) {
    Object.keys(fields).forEach(function (k) { fields[k].err.textContent = ""; });
    errBox.textContent = "";
    body.locale = "ar";
    M.busy(form, true);
    return write(section || "billing", body).then(function (r) {
      if (r && r.status === "ok") { done(r); return; }
      errBox.textContent = (r && r.message) || "لم يُحفظ.";
      Object.keys((r && r.fields) || {}).forEach(function (k) { if (fields[k]) fields[k].err.textContent = r.fields[k]; });
    }).catch(function (e) {
      errBox.textContent = e && e.code === "offline" ? "لا يوجد اتصال، فلم يُحفظ شيء. حاول عند عودة الاتصال." : M.words(e);
      if (e && e.code === "ended") M.call("status").then(M.render);
    }).finally(function () { M.busy(form, false); });
  }

  // ---------------------------------------------------------------- the hub
  var SECTIONS = [
    { id: "billing", icon: "invoice", title: "الفوترة", sub: "لوحة المالية، الفواتير وإصدارها، الدفعات، والأسعار.", open: function () { M.area(VIEWS, "d-cash"); openBilling("overview"); } },
    { id: "claims", icon: "shield", title: "التأمين والمطالبات", sub: "مطالبات شركات التأمين وردودها ودفعاتها، وخطط التغطية.", open: function () { M.area(VIEWS, "d-cash"); openBilling("claims"); } }
  ];
  var HUB_HOOKS = [];
  function showHub() {
    M.area(VIEWS, "p-more");
    $("bl-back").hidden = $("sc-back").hidden = false;
    HUB_HOOKS.forEach(function (f) { f(); });
    var box = $("on-cards");
    box.textContent = "";
    SECTIONS.forEach(function (s) {
      var b = el("button", "sx-panel on-card");
      b.type = "button";
      var i = el("span", "on-ic"); i.dataset.icon = s.icon;
      b.appendChild(i);
      b.appendChild(el("span", "on-t", s.title));
      b.appendChild(el("span", "on-s", s.sub));
      b.addEventListener("click", function () { openById(s.id, true); });
      box.appendChild(b);
    });
    M.paintIcons(box);
    M.call("status").then(function (st) { $("on-offline").hidden = !st.offline; }).catch(function () {});
    M.say("");
    M.show("v-online");
  }
  // The side panel row each section belongs to (the website's page for it); the rest sit under "أقسام أخرى".
  var ROW = { lab: "p-labc", finance: "p-fin", payroll: "p-pay", roster: "p-ros", reports: "p-rep", audit: "p-aud", staff: "p-staff", subscription: "p-sub", billing: "d-cash", claims: "d-cash", inventory: "d-st", payables: "p-fin" };
  var VIEWS = ["v-online", "v-bill", "v-inv", "v-sec"];
  function openById(id, fromHub) {
    var s = SECTIONS.filter(function (x) { return x.id === id; })[0];
    if (!s) { showHub(); return; }
    M.area(VIEWS, ROW[id] || "p-more");
    s.open();
    // Opened from the side panel, a section is a page of its own as on the website: no way back to the hub.
    $("bl-back").hidden = $("sc-back").hidden = !fromHub && !!ROW[id];
  }

  // A date as day / month / year fields (the app never uses the browser's date picker), defaulting to the hospital's today.
  function dateFields(label, iso) {
    var box = el("div", "sx-label-f date-f"), row = el("div", "dmy"), err = el("small");
    box.appendChild(el("span", null, label));
    var p = (iso || "").split("-");
    var d = input({ inputmode: "numeric", dir: "ltr", maxlength: "2", value: p[2] ? String(Number(p[2])) : "" }), m = input({ inputmode: "numeric", dir: "ltr", maxlength: "2", value: p[1] ? String(Number(p[1])) : "" }), y = input({ inputmode: "numeric", dir: "ltr", maxlength: "4", value: p[0] || "" });
    d.setAttribute("aria-label", label + ": اليوم"); m.setAttribute("aria-label", label + ": الشهر"); y.setAttribute("aria-label", label + ": السنة");
    d.placeholder = "يوم"; m.placeholder = "شهر"; y.placeholder = "سنة";
    row.appendChild(d); row.appendChild(m); row.appendChild(y);
    box.appendChild(row); box.appendChild(err);
    return { label: box, err: err, value: function () {
      var dd = Number(d.value), mm = Number(m.value), yy = Number(y.value);
      if (!Number.isInteger(dd) || !Number.isInteger(mm) || !Number.isInteger(yy) || yy < 2000 || mm < 1 || mm > 12 || dd < 1 || dd > 31) return "";
      return yy + "-" + String(mm).padStart(2, "0") + "-" + String(dd).padStart(2, "0");
    } };
  }
  // Small form helpers shared by the section files.
  function form(cls) { var f = el("form", cls || "sx-panel-b"); f.noValidate = true; f.setAttribute("autocomplete", "off"); return f; }
  function select(options, value) {
    var s = el("select", "sx-input");
    options.forEach(function (o) { var op = new Option(o[1], o[0]); if (o[0] === value) op.selected = true; s.appendChild(op); });
    return s;
  }
  function formRow(f, text, primary) {
    var row = el("div", "sx-row"), err = el("small", "err"), go = el("button", "sx-btn " + (primary ? "sx-btn-primary" : "sx-btn-ghost"), text);
    go.type = "submit";
    row.appendChild(err); row.appendChild(go); f.appendChild(row);
    return err;
  }
  // A one-click write (no form): the button stays disabled until the answer, and the hospital's message is shown on a refusal.
  function quick(section, body, then, btn) {
    if (btn) btn.disabled = true;
    write(section, Object.assign({ locale: "ar", idem: newKey() }, body)).then(function (r) {
      if (r && r.status === "ok") then(r); else { if (btn) btn.disabled = false; M.say((r && r.message) || "لم يُحفظ."); }
    }).catch(function (e) { if (btn) btn.disabled = false; M.say(M.words(e)); });
  }
  // A short form opened under a row (a second press closes it); `makeBody` builds the write from the fields.
  function stepForm(li, fields, label, section, makeBody, done) {
    var old = li.querySelector("form");
    if (old) { old.remove(); return; }
    var f = form("inline-form"), err = el("small", "err"), key = newKey();
    Object.keys(fields).forEach(function (k) { f.appendChild(fields[k].label); });
    var go = el("button", "sx-btn sx-btn-primary", label); go.type = "submit"; go.dataset.size = "sm";
    f.appendChild(go); f.appendChild(err);
    f.addEventListener("submit", function (ev) { ev.preventDefault(); submit(f, Object.assign({ idem: key }, makeBody()), fields, err, done, section); });
    li.appendChild(f);
    var first = f.querySelector("input, select");
    if (first) first.focus();
  }
  // Shared with the other online-section files (online-*.js): each adds itself to the hub and uses the generic section screen.
  var SEC = { load: null };
  M.online = {
    read: read, write: write, submit: submit, seg: seg, panel: panel, field: field, input: input, tile: tile, money: money, cents: cents, day: day,
    newKey: newKey, useFull: useFull, setFull: useFull, form: form, select: select, formRow: formRow, quick: quick, stepForm: stepForm, splitRow: splitRow, problem: problem, showHub: showHub, dateFields: dateFields,
    addSection: function (s) { SECTIONS.push(s); },
    open: openById, hub: function () { showHub(); },
    onHub: function (f) { HUB_HOOKS.push(f); },
    /** Opens the generic section screen: titles, then `load` paints it (and is called again on "back" from inner steps). */
    openSection: function (eyebrow, title, lead, load) {
      $("sc-eyebrow").textContent = eyebrow; $("sc-title").textContent = title; $("sc-lead").textContent = lead;
      $("sc-err").hidden = true; $("sc-body").textContent = ""; $("sc-tabs").textContent = ""; $("sc-sub").hidden = true; $("sc-branch").hidden = true;
      SEC.load = load;
      M.say("");
      M.show("v-sec");
      load();
    }
  };
  $("sc-back").addEventListener("click", showHub);

  // ---------------------------------------------------------------- billing
  var B = { b: null, v: "overview", f: "open", r: "30", c: "open", data: null, inv: null };
  var CLAIM = { submitted: "بانتظار الرد", approved: "موافق عليها", rejected: "مرفوضة", paid: "مدفوعة" };
  var CLAIM_TONE = { submitted: "warn", approved: null, rejected: "crit", paid: "ok" };
  var STATUS = { draft: "مسودة", issued: "صادرة", void: "ملغاة" };
  var METHOD = { cash: "نقدًا", card: "بطاقة", transfer: "تحويل", insurer: "شركة التأمين" };
  var SOURCE = { consultation: "معاينة", lab: "مختبر", medication: "أدوية", manual: "بند يدوي", service: "خدمة", lab_test: "تحليل", other: "أخرى", blood_product: "دم" };
  var KIND = { service: "خدمة", lab_test: "تحليل", medication: "دواء", other: "أخرى", blood_product: "منتج دم" };
  var AGING = { d7: "حتى 7 أيام", d30: "8 إلى 30 يومًا", d60: "31 إلى 60 يومًا", older: "أكثر من 60 يومًا" };

  function openBilling(v) {
    if (v) B.v = v;
    M.say("");
    M.show("v-bill");
    loadBilling();
  }
  $("bl-back").addEventListener("click", showHub);

  function loadBilling() {
    var q = { v: B.v };
    if (B.b) q.b = B.b;
    if (B.v === "overview") q.r = B.r;
    $("bl-err").hidden = true;
    $("bl-body").setAttribute("aria-busy", "true");
    return read("billing", q).then(function (d) {
      B.data = d;
      if (d.branch) B.b = d.branch.id;
      paintBilling();
    }).catch(function (e) { problem($("bl-err"), e); if (!B.data) $("bl-body").textContent = ""; })
      .finally(function () { $("bl-body").removeAttribute("aria-busy"); });
  }

  function paintBilling() {
    var d = B.data, can = d.can || {};
    seg($("bl-branch"), (d.branches || []).map(function (b) { return [b.id, b.name]; }), B.b, function (id) { B.b = id; loadBilling(); });
    var tabs = [["overview", "لوحة المالية"], ["invoices", "الفواتير"]];
    if (can["billing.prices.manage"]) tabs.push(["prices", "الأسعار"]);
    tabs.push(["claims", "المطالبات"]);
    if (can["billing.insurance.manage"]) tabs.push(["plans", "خطط التأمين"]);
    seg($("bl-tabs"), tabs, B.v, function (v) { B.v = v; loadBilling(); });
    $("bl-title").textContent = B.v === "claims" || B.v === "plans" ? "التأمين والمطالبات" : "الفوترة والصندوق";
    var body = $("bl-body");
    body.textContent = "";
    if (!d.branch) { body.appendChild(el("p", "sx-empty", "لا يوجد فرع بعد.")); return; }
    if (B.v === "invoices") { seg($("bl-sub"), [["open", "المفتوحة"], ["paid", "المدفوعة"], ["all", "الكل"]], B.f, function (f) { B.f = f; paintBilling(); }); return paintInvoices(body, d); }
    if (B.v === "prices") { $("bl-sub").hidden = true; return paintPrices(body, d); }
    if (B.v === "plans") { $("bl-sub").hidden = true; return paintPlans(body, d); }
    if (B.v === "claims") {
      seg($("bl-sub"), [["open", "المفتوحة"], ["submitted", "بانتظار الرد"], ["approved", "موافق عليها"], ["rejected", "مرفوضة"], ["paid", "مدفوعة"], ["all", "الكل"]], B.c, function (c) { B.c = c; paintBilling(); });
      return paintClaims(body, d);
    }
    seg($("bl-sub"), [["7", "7 أيام"], ["30", "30 يومًا"], ["90", "90 يومًا"]], B.r, function (r) { B.r = r; loadBilling(); });
    paintOverview(body, d.dashboard);
  }

  function paintOverview(body, x) {
    if (!x) return;
    var cur = x.currency;
    // The website's six tiles, three to a row (billing overview).
    var g = el("div", "sx-grid sx-stats");
    g.appendChild(tile("الصادر", money(x.invoiced, cur), null, x.issuedCount + " فاتورة صدرت"));
    g.appendChild(tile("المحصّل", money(x.collected, cur), "ok", x.collectedCount + " دفعة"));
    g.appendChild(tile("المستحق للتحصيل", money(x.outstanding, cur), cents(x.outstanding) > 0 ? "warn" : null, x.owedCount + " فاتورة غير مسددة"));
    g.appendChild(tile("نسبة التحصيل", x.rate == null ? "—" : ltr(x.rate + "%"), null, "المحصّل من الصادر في الفترة"));
    g.appendChild(tile("متوسط الفاتورة", money(x.avgInvoice, cur)));
    var dv = tile("مسودات · ملغاة", ltr(x.drafts + " · " + x.voided));
    g.appendChild(dv);
    body.appendChild(g);
    var sp = el("div"); sp.style.height = "16px"; body.appendChild(sp);

    var days = panel("المُفوتَر والمحصَّل يوميًا", "report");
    var max = Math.max.apply(null, (x.perDay || []).map(function (p) { return Math.max(p.invoiced, p.collected); }).concat([1]));
    var chart = el("div", "bars");
    chart.setAttribute("role", "img");
    chart.setAttribute("aria-label", "المُفوتَر والمحصَّل لكل يوم");
    (x.perDay || []).forEach(function (p) {
      var col = el("div", "bar-col");
      col.title = p.day + ": " + p.invoiced.toFixed(2) + " / " + p.collected.toFixed(2);
      var a = el("span", "bar bar-a"), c = el("span", "bar bar-c");
      a.style.height = Math.round((p.invoiced / max) * 100) + "%";
      c.style.height = Math.round((p.collected / max) * 100) + "%";
      col.appendChild(a); col.appendChild(c);
      chart.appendChild(col);
    });
    days.appendChild(chart);
    var key = el("p", "bars-key");
    key.appendChild(el("span", "k-a", "المُفوتَر"));
    key.appendChild(el("span", "k-c", "المحصَّل"));
    days.appendChild(key);
    body.appendChild(days);

    var two = el("div", "two-col");
    var aging = panel("أعمار المستحقات", "warn"), ul = el("ul", "sx-list");
    (x.aging || []).forEach(function (a) { ul.appendChild(splitRow(AGING[a.bucket], money(a.amount, cur), a.n + " فاتورة")); });
    aging.appendChild(ul);
    two.appendChild(aging);
    var src = panel("مصدر الإيراد", "invoice"), ul2 = el("ul", "sx-list");
    (x.bySource || []).forEach(function (s) { ul2.appendChild(splitRow(SOURCE[s.key] || s.key, money(s.amount, cur))); });
    if (!(x.bySource || []).length) ul2.appendChild(el("li", "sx-empty", "لا إيراد في هذه المدة."));
    src.appendChild(ul2);
    two.appendChild(src);
    body.appendChild(two);

    var old = panel("أقدم الفواتير غير المدفوعة", "cash"), ul3 = el("ul", "sx-list");
    (x.oldest || []).forEach(function (o) {
      var li = splitRow(o.patientName, money(o.balance, cur), "فاتورة " + ltr("#" + o.number) + " · منذ " + o.days + " يوم");
      li.querySelector(".sx-li-acts").appendChild(M.action("فتح", function () { openInvoice(o.id); }));
      ul3.appendChild(li);
    });
    if (!(x.oldest || []).length) ul3.appendChild(el("li", "sx-empty", "لا فواتير مستحقة."));
    old.appendChild(ul3);
    body.appendChild(old);
  }
  function splitRow(title, amount, sub) {
    var li = el("li", "sx-li"), main = el("div", "sx-li-main");
    main.appendChild(el("span", "sx-li-t", title));
    if (sub) main.appendChild(el("span", "sx-li-s", sub));
    li.appendChild(main);
    li.appendChild(el("span", "amt", amount));
    li.appendChild(el("div", "sx-li-acts"));
    return li;
  }

  function isOpen(i) { return i.status === "draft" || cents(i.total) > cents(i.paid); }
  function tagOf(i) {
    if (i.status === "draft") return ["مسودة", null];
    if (cents(i.paid) >= cents(i.total)) return ["مدفوعة", "ok"];
    return [cents(i.paid) > 0 ? "مدفوعة جزئيًا" : "مستحقة", "warn"];
  }
  function paintInvoices(body, d) {
    var list = (d.invoices || []).filter(function (i) { return B.f === "all" ? true : B.f === "open" ? isOpen(i) : !isOpen(i); });
    var p = el("div", "sx-panel list-panel"), ul = el("ul", "sx-list");
    list.forEach(function (i) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main"), tag = tagOf(i);
      main.appendChild(el("span", "sx-li-t", i.patientName));
      main.appendChild(el("span", "sx-li-s", "فاتورة " + ltr("#" + i.number) + " · ملف " + ltr(i.mrn) + " · " + day(i.issuedAt || i.createdAt)));
      li.appendChild(main);
      var b = el("span", "sx-badge", tag[0]);
      if (tag[1]) b.dataset.tone = tag[1];
      li.appendChild(b);
      li.appendChild(el("span", "amt", i.total == null ? "—" : money(i.total, i.currency)));
      var acts = el("div", "sx-li-acts");
      acts.appendChild(M.action("فتح", function () { openInvoice(i.id); }, "invoice"));
      li.appendChild(acts);
      ul.appendChild(li);
    });
    if (!list.length) ul.appendChild(el("li", "sx-empty", B.f === "open" ? "لا فواتير مفتوحة في هذا الفرع." : "لا فواتير هنا."));
    p.appendChild(ul);
    body.appendChild(p);
  }

  // ---------------------------------------------------------------- one invoice
  function openInvoice(id) {
    B.inv = id;
    $("iv-err").hidden = true;
    $("iv-body").textContent = "";
    $("iv-who").textContent = "فاتورة";
    $("iv-where").textContent = "";
    $("iv-status").textContent = "";
    M.say("");
    M.show("v-inv");
    return read("billing", { v: "invoices", b: B.b || "", i: id }).then(function (d) {
      B.data = d;
      if (!d.invoice) { problem($("iv-err"), { code: "failed" }); return; }
      paintInvoice(d.invoice, d.can || {}, d.currencies);
    }).catch(function (e) { problem($("iv-err"), e); });
  }
  $("iv-back").addEventListener("click", function () { B.inv = null; openBilling("invoices"); });

  function paintInvoice(x, can, currencies) {
    var cur = x.currency, draft = x.status === "draft", issued = x.status === "issued";
    $("iv-who").textContent = x.patientName;
    $("iv-where").textContent = ["فاتورة " + ltr("#" + x.number), "ملف " + ltr(x.mrn), x.billTo === "payer" && x.payerName ? "على " + x.payerName + (x.policyNumber ? " · بوليصة " + ltr(x.policyNumber) : "") : "على المريض", day(x.issuedAt || x.createdAt)].join(" · ");
    var st = $("iv-status");
    st.textContent = STATUS[x.status] || x.status;
    st.dataset.tone = issued ? (cents(x.balance) > 0 ? "warn" : "ok") : x.status === "void" ? "crit" : "";
    var body = $("iv-body");
    body.textContent = "";
    if (x.voidReason) { var vb = el("p", "warn-box", "أُلغيت: " + x.voidReason); vb.dataset.tone = "crit"; body.appendChild(vb); }

    var g = el("div", "sx-grid sx-stats");
    g.appendChild(tile("الإجمالي", money(x.total, cur)));
    g.appendChild(tile("قبل الضريبة", money(x.subtotal, cur)));
    g.appendChild(tile("المدفوع", money(x.paid, cur), "ok"));
    g.appendChild(tile("المتبقي", issued ? money(x.balance, cur) : "—", cents(x.balance) > 0 ? "warn" : null));
    body.appendChild(g);
    if (x.baseTotal) body.appendChild(el("p", "sx-stat-s fx", "بالعملة الأساسية: " + money(x.baseTotal, x.baseCurrency) + " · سعر الصرف " + ltr(x.fxRate)));

    // Lines, with the price and removal on a draft.
    var lines = panel("البنود", "invoice"), ul = el("ul", "sx-list");
    var canEdit = draft && can["billing.invoices.write"];
    x.lines.forEach(function (l) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", l.description));
      main.appendChild(el("span", "sx-li-s", [SOURCE[l.source] || l.source, "الكمية " + ltr(l.quantity), l.unitPrice != null ? "سعر الوحدة " + money(l.unitPrice, cur) : "بلا سعر", l.taxAmount != null ? (l.taxName || "ضريبة") + " " + ltr(l.taxPct + "%") + " = " + money(l.taxAmount, cur) : ""].filter(Boolean).join(" · ")));
      li.appendChild(main);
      li.appendChild(el("span", "amt", l.amount == null ? "—" : money(l.amount, cur)));
      var acts = el("div", "sx-li-acts");
      if (canEdit) {
        acts.appendChild(M.action(l.unitPrice == null ? "تحديد السعر" : "تعديل السعر", function () { linePrice(li, l, cur); }, "tag"));
        if (l.source === "manual") acts.appendChild(M.action("حذف", function (ev) { removeLine(ev.currentTarget, l); }, "x"));
      }
      li.appendChild(acts);
      ul.appendChild(li);
    });
    if (!x.lines.length) ul.appendChild(el("li", "sx-empty", "لا بنود بعد."));
    lines.appendChild(ul);
    if (canEdit) lines.appendChild(addLineForm(x));
    body.appendChild(lines);

    if (x.insurance) {
      var ins = x.insurance, ip = panel("التأمين: " + ins.planName + " (" + ins.coveragePct + "%)", "check"), iu = el("ul", "sx-list");
      iu.appendChild(splitRow("حصة شركة التأمين", money(ins.insurerShare, cur), "المتوقَّع منها الآن " + money(ins.insurerDue, cur) + " · وصل " + money(ins.insurerPaid, cur)));
      iu.appendChild(splitRow("حصة المريض", money(ins.patientShare, cur), "دفع " + money(ins.patientPaid, cur) + " · المتبقي عليه " + money(ins.patientLeft, cur)));
      ins.claims.forEach(function (c) { iu.appendChild(splitRow("مطالبة " + ltr("CLM-" + c.number), money(c.claimed, cur), { submitted: "بانتظار الرد", approved: "موافق عليها", rejected: "مرفوضة", paid: "مدفوعة" }[c.status] + (c.rejectReason ? " · " + c.rejectReason : ""))); });
      ip.appendChild(iu);
      body.appendChild(ip);
    }

    if (x.payments.length) {
      var pp = panel("الدفعات", "cash"), pu = el("ul", "sx-list");
      x.payments.forEach(function (p) { pu.appendChild(splitRow("إيصال " + ltr("#" + p.receipt), money(p.amount, cur), [METHOD[p.method] || p.method, M.clock(p.receivedAt), p.receivedBy, p.reference ? "مرجع " + p.reference : ""].filter(Boolean).join(" · "))); });
      pp.appendChild(pu);
      body.appendChild(pp);
    }

    if (issued && x.insurance && can["billing.claims.manage"] && cents(x.insurance.insurerShare) > 0 && !x.insurance.claims.some(function (c) { return c.status !== "rejected"; })
      && cents(x.total) - cents(x.insurance.patientPaid) > 0) body.appendChild(claimForm(x));
    if (draft && can["billing.invoices.write"]) body.appendChild(issueForm(x, currencies));
    if (issued && cents(x.balance) > 0 && can["billing.payments.record"]) body.appendChild(payForm(x));
    if (x.status !== "void" && can["billing.invoices.void"] && !x.payments.length) body.appendChild(voidForm(x));
    M.paintIcons(body);
  }

  function linePrice(li, l, cur) {
    if (li.querySelector("form")) return;
    var f = el("form", "inline-form"), price = field("سعر الوحدة (" + cur + ")", input({ inputmode: "decimal", dir: "ltr", value: l.unitPrice || "" })), err = el("small", "err");
    f.appendChild(price.label);
    var go = el("button", "sx-btn sx-btn-primary", "حفظ"); go.type = "submit"; go.dataset.size = "sm";
    f.appendChild(go); f.appendChild(err);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      submit(f, { op: "price", id: l.id, price: price.input.value.trim() }, { price: price }, err, function () { openInvoice(B.inv); });
    });
    li.appendChild(f);
    price.input.focus();
  }
  function removeLine(btn, l) {
    btn.disabled = true;
    write("billing", { op: "remove", id: l.id, locale: "ar" }).then(function (r) {
      if (r && r.status === "ok") openInvoice(B.inv); else { btn.disabled = false; M.say((r && r.message) || "لم يُحذف."); }
    }).catch(function (e) { btn.disabled = false; M.say(M.words(e)); });
  }
  function addLineForm(x) {
    var f = el("form", "sx-panel-b"), key = newKey();
    f.setAttribute("autocomplete", "off");
    f.noValidate = true;
    f.appendChild(el("p", "sx-label", "إضافة بند يدوي"));
    var g = el("div", "vgrid");
    var desc = field("ما هو البند", input({ maxlength: "200" }), true), qty = field("الكمية", input({ inputmode: "numeric", dir: "ltr", value: "1" })), price = field("سعر الوحدة (" + x.currency + ")", input({ inputmode: "decimal", dir: "ltr" }));
    [desc, qty, price].forEach(function (k) { g.appendChild(k.label); });
    f.appendChild(g);
    var row = el("div", "sx-row"), err = el("small", "err"), go = el("button", "sx-btn sx-btn-ghost", "إضافة البند");
    go.type = "submit";
    row.appendChild(err); row.appendChild(go); f.appendChild(row);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      submit(f, { op: "add", id: x.id, idem: key, description: desc.input.value.trim(), quantity: qty.input.value.trim(), price: price.input.value.trim() },
        { description: desc, quantity: qty, price: price }, err, function () { openInvoice(B.inv); });
    });
    return f;
  }
  function issueForm(x, currencies) {
    var p = panel("إصدار الفاتورة", "check"), f = el("form", "sx-panel-b");
    f.noValidate = true;
    if (currencies && currencies.options && currencies.options.length) {
      var sel = el("select", "sx-input");
      [{ code: currencies.base, rate: "1" }].concat(currencies.options).forEach(function (o) { var op = new Option(o.code + (o.rate !== "1" ? " (" + o.rate + ")" : ""), o.code); if (o.code === x.currency) op.selected = true; sel.appendChild(op); });
      var c = field("عملة الفاتورة", sel);
      var g = el("div", "vgrid"); g.appendChild(c.label); f.appendChild(g);
      sel.addEventListener("change", function () {
        submit(f, { op: "invoice_currency", id: x.id, currency: sel.value }, { currency: c }, err, function () { openInvoice(B.inv); });
      });
    }
    f.appendChild(el("p", "sx-stat-s", x.unpricedLines ? x.unpricedLines + " بند بلا سعر بعد: حدّد أسعارها قبل الإصدار." : "بعد الإصدار تُثبَّت البنود والأسعار والضريبة، ويمكن قبض الدفعات."));
    var row = el("div", "sx-row"), err = el("small", "err"), go = el("button", "sx-btn sx-btn-primary", "إصدار الفاتورة");
    go.type = "submit";
    go.disabled = !x.lines.length || x.unpricedLines > 0;
    row.appendChild(err); row.appendChild(go); f.appendChild(row);
    f.addEventListener("submit", function (ev) { ev.preventDefault(); submit(f, { op: "issue", id: x.id }, {}, err, function () { M.say("✓ صدرت الفاتورة."); openInvoice(B.inv); }); });
    p.appendChild(f);
    return p;
  }
  function payForm(x) {
    var p = panel("قبض دفعة", "money"), f = el("form", "sx-panel-b"), key = newKey();
    f.noValidate = true;
    f.setAttribute("autocomplete", "off");
    var left = x.insurance ? x.insurance.patientLeft : x.balance;
    var g = el("div", "vgrid");
    var amount = field("المبلغ (" + x.currency + ")", input({ inputmode: "decimal", dir: "ltr", value: cents(left) > 0 ? left : "" }));
    var sel = el("select", "sx-input");
    ["cash", "card", "transfer"].forEach(function (m) { sel.appendChild(new Option(METHOD[m], m)); });
    var method = field("طريقة الدفع", sel), ref = field("مرجع (اختياري)", input({ maxlength: "80", dir: "auto" }), true);
    [amount, method, ref].forEach(function (k) { g.appendChild(k.label); });
    f.appendChild(g);
    if (x.insurance) f.appendChild(el("p", "sx-stat-s", "دفعة شركة التأمين تُسجَّل على مطالبتها، من قسم المطالبات."));
    var row = el("div", "sx-row"), err = el("small", "err"), go = el("button", "sx-btn sx-btn-primary", "حفظ الدفعة");
    go.type = "submit";
    row.appendChild(err); row.appendChild(go); f.appendChild(row);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      submit(f, { op: "pay", id: x.id, idem: key, amount: amount.input.value.trim(), method: sel.value, reference: ref.input.value.trim() },
        { amount: amount, method: method }, err, function () { M.say("✓ سُجّلت الدفعة وأُعطي رقم إيصال."); openInvoice(B.inv); });
    });
    p.appendChild(f);
    return p;
  }
  function voidForm(x) {
    var p = panel("إلغاء الفاتورة", "x"), f = el("form", "sx-panel-b");
    f.noValidate = true;
    var reason = field("السبب", input({ maxlength: "500" }), true);
    var g = el("div", "vgrid"); g.appendChild(reason.label); f.appendChild(g);
    var row = el("div", "sx-row"), err = el("small", "err"), go = el("button", "sx-btn sx-btn-ghost danger", "إلغاء الفاتورة");
    go.type = "submit";
    row.appendChild(err); row.appendChild(go); f.appendChild(row);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      submit(f, { op: "void", id: x.id, reason: reason.input.value.trim() }, { reason: reason }, err, function () { M.say("أُلغيت الفاتورة."); openInvoice(B.inv); });
    });
    p.appendChild(f);
    return p;
  }

  // ---------------------------------------------------------------- prices
  function paintPrices(body, d) {
    var pl = d.prices || { currency: "", prices: [] }, cur = pl.currency;
    var cp = panel("العملة الأساسية", "money"), cf = el("form", "sx-panel-b inline-form");
    cf.noValidate = true;
    var c = field("رمز العملة", input({ maxlength: "3", dir: "ltr", value: cur }));
    var cgo = el("button", "sx-btn sx-btn-ghost", "حفظ"); cgo.type = "submit"; cgo.dataset.size = "sm";
    var cerr = el("small", "err");
    cf.appendChild(c.label); cf.appendChild(cgo); cf.appendChild(cerr);
    cf.addEventListener("submit", function (ev) { ev.preventDefault(); submit(cf, { op: "currency", currency: c.input.value.trim() }, { currency: c }, cerr, function () { M.say("✓ حُفظت العملة."); loadBilling(); }); });
    cp.appendChild(cf);
    body.appendChild(cp);

    var p = panel("قائمة الأسعار", "tag"), ul = el("ul", "sx-list");
    pl.prices.forEach(function (x) {
      var li = el("li", "sx-li" + (x.active ? "" : " off")), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", x.name));
      main.appendChild(el("span", "sx-li-s", (KIND[x.kind] || x.kind) + (x.active ? "" : " · موقوف")));
      li.appendChild(main);
      li.appendChild(el("span", "amt", money(x.price, cur)));
      var acts = el("div", "sx-li-acts");
      if (x.kind !== "blood_product") acts.appendChild(M.action("تعديل السعر", function () { itemPrice(li, x, cur); }, "tag"));
      acts.appendChild(M.action(x.active ? "إيقاف" : "تفعيل", function (ev) {
        var btn = ev.currentTarget; btn.disabled = true;
        write("billing", { op: "price_active", id: x.id, active: !x.active, locale: "ar" }).then(function (r) { if (r && r.status === "ok") loadBilling(); else { btn.disabled = false; M.say((r && r.message) || "لم يُحفظ."); } })
          .catch(function (e) { btn.disabled = false; M.say(M.words(e)); });
      }));
      li.appendChild(acts);
      ul.appendChild(li);
    });
    if (!pl.prices.length) ul.appendChild(el("li", "sx-empty", "لا أسعار بعد. أسعار الخدمات والتحاليل والأدوية تُضاف من الموقع، والبنود الأخرى من هنا."));
    p.appendChild(ul);
    // A free item (kind "other") by name; services, tests and medicines keep their own lists on the website.
    var f = el("form", "sx-panel-b");
    f.noValidate = true;
    f.appendChild(el("p", "sx-label", "إضافة بند آخر بسعره"));
    var g = el("div", "vgrid"), name = field("اسم البند", input({ maxlength: "120" }), true), price = field("السعر (" + cur + ")", input({ inputmode: "decimal", dir: "ltr" }));
    g.appendChild(name.label); g.appendChild(price.label); f.appendChild(g);
    var row = el("div", "sx-row"), err = el("small", "err"), go = el("button", "sx-btn sx-btn-ghost", "إضافة");
    go.type = "submit";
    row.appendChild(err); row.appendChild(go); f.appendChild(row);
    f.addEventListener("submit", function (ev) { ev.preventDefault(); submit(f, { op: "other_price", name: name.input.value.trim(), price: price.input.value.trim() }, { name: name, price: price }, err, function () { M.say("✓ أُضيف."); loadBilling(); }); });
    p.appendChild(f);
    body.appendChild(p);
    M.paintIcons(body);
  }
  function itemPrice(li, x, cur) {
    if (li.querySelector("form")) return;
    var f = el("form", "inline-form"), price = field("السعر (" + cur + ")", input({ inputmode: "decimal", dir: "ltr", value: x.price })), err = el("small", "err");
    var go = el("button", "sx-btn sx-btn-primary", "حفظ"); go.type = "submit"; go.dataset.size = "sm";
    f.appendChild(price.label); f.appendChild(go); f.appendChild(err);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var body = x.kind === "other" ? { op: "other_price", name: x.name, price: price.input.value.trim() } : { op: "item_price", id: x.refId, kind: x.kind, price: price.input.value.trim() };
      submit(f, body, { price: price }, err, function () { M.say("✓ حُفظ السعر."); loadBilling(); });
    });
    li.appendChild(f);
    price.input.focus();
  }

  // ---------------------------------------------------------------- insurance claims and plans
  function claimForm(x) {
    var ins = x.insurance, amount = Math.min(cents(ins.insurerShare), cents(x.total) - cents(ins.patientPaid)) / 100;
    var p = panel(ins.claims.length ? "مطالبة جديدة بعد الرفض" : "مطالبة شركة التأمين", "shield"), f = el("form", "sx-panel-b"), key = newKey();
    f.noValidate = true;
    f.appendChild(el("p", "sx-stat-s", "تُرسَل مطالبة بمبلغ " + money(amount.toFixed(2), x.currency) + " إلى " + (x.payerName || "شركة التأمين") + "."));
    var note = field("ملاحظة (اختياري)", input({ maxlength: "500" }), true), g = el("div", "vgrid");
    g.appendChild(note.label); f.appendChild(g);
    var row = el("div", "sx-row"), err = el("small", "err"), go = el("button", "sx-btn sx-btn-primary", "إرسال المطالبة");
    go.type = "submit";
    row.appendChild(err); row.appendChild(go); f.appendChild(row);
    f.addEventListener("submit", function (ev) { ev.preventDefault(); submit(f, { op: "claim_submit", id: x.id, idem: key, note: note.input.value.trim() }, {}, err, function () { M.say("✓ أُرسلت المطالبة."); openInvoice(B.inv); }); });
    p.appendChild(f);
    return p;
  }

  function paintClaims(body, d) {
    var data = d.claims || { rows: [], totals: null }, cur = d.currency, t = data.totals, can = d.can || {};
    if (t) {
      var g = el("div", "sx-grid sx-stats");
      ["submitted", "approved", "paid", "rejected"].forEach(function (k) {
        var tl = tile(CLAIM[k] + " (" + t.counts[k] + ")", money(t[k], cur), CLAIM_TONE[k]);
        g.appendChild(tl);
      });
      body.appendChild(g);
    }
    var rows = data.rows.filter(function (c) { return B.c === "all" ? true : B.c === "open" ? c.status === "submitted" || c.status === "approved" : c.status === B.c; });
    var p = el("div", "sx-panel list-panel"), ul = el("ul", "sx-list");
    rows.forEach(function (c) {
      var li = el("li", "sx-li claim"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", c.patientName + " · " + c.payerName));
      main.appendChild(el("span", "sx-li-s", [ltr("CLM-" + c.number), "فاتورة " + ltr("#" + c.invoiceNumber), "ملف " + ltr(c.mrn), c.planName, c.policyNumber ? "بوليصة " + ltr(c.policyNumber) : "", "منذ " + c.ageDays + " يوم"].filter(Boolean).join(" · ")));
      var figs = ["المطلوب " + money(c.claimed, cur)];
      if (c.approved != null) figs.push("الموافق عليه " + money(c.approved, cur));
      if (c.paid != null) figs.push("المدفوع " + money(c.paid, cur));
      main.appendChild(el("span", "sx-li-s", figs.join(" · ")));
      if (c.rejectReason) main.appendChild(el("span", "sx-li-s crit", "سبب الرفض: " + c.rejectReason));
      if (c.insurerRef) main.appendChild(el("span", "sx-li-s", "مرجع الشركة: " + c.insurerRef));
      li.appendChild(main);
      var b = el("span", "sx-badge", CLAIM[c.status]);
      if (CLAIM_TONE[c.status]) b.dataset.tone = CLAIM_TONE[c.status];
      li.appendChild(b);
      var acts = el("div", "sx-li-acts");
      acts.appendChild(M.action("الفاتورة", function () { openInvoice(c.invoiceId); }, "invoice"));
      if (can["billing.claims.manage"] && c.status === "submitted") {
        acts.appendChild(M.action("موافقة", function () { claimStep(li, c, "approve", cur); }, "check"));
        acts.appendChild(M.action("رفض", function () { claimStep(li, c, "reject", cur); }, "x"));
      }
      if (can["billing.claims.manage"] && c.status === "approved") acts.appendChild(M.action("تسجيل الدفعة", function () { claimStep(li, c, "pay", cur); }, "money"));
      li.appendChild(acts);
      ul.appendChild(li);
    });
    if (!rows.length) ul.appendChild(el("li", "sx-empty", "لا مطالبات هنا."));
    p.appendChild(ul);
    body.appendChild(p);
    body.appendChild(el("p", "sx-stat-s fx", "تُرسَل المطالبة من الفاتورة الصادرة على شركة تأمين. لا تُرسَل بيانات المرضى خارج المستشفى."));
    M.paintIcons(body);
  }
  function claimStep(li, c, mode, cur) {
    var old = li.querySelector("form");
    if (old) old.remove();
    var f = el("form", "inline-form"), key = newKey(), fields = {}, err = el("small", "err");
    f.noValidate = true;
    if (mode === "approve") {
      fields.amount = field("المبلغ الموافق عليه (" + cur + ") اتركه فارغًا للمبلغ كاملًا", input({ inputmode: "decimal", dir: "ltr", placeholder: c.claimed }));
      fields.ref = field("مرجع الشركة (اختياري)", input({ maxlength: "80", dir: "auto" }));
    } else if (mode === "reject") {
      fields.reason = field("سبب الرفض", input({ maxlength: "500" }));
      fields.ref = field("مرجع الشركة (اختياري)", input({ maxlength: "80", dir: "auto" }));
    } else {
      fields.amount = field("المبلغ المستلم (" + cur + ")", input({ inputmode: "decimal", dir: "ltr", value: c.approved || "" }));
      fields.reference = field("مرجع التحويل (اختياري)", input({ maxlength: "80", dir: "auto" }));
    }
    Object.keys(fields).forEach(function (k) { f.appendChild(fields[k].label); });
    var go = el("button", "sx-btn sx-btn-primary", mode === "approve" ? "حفظ الموافقة" : mode === "reject" ? "حفظ الرفض" : "حفظ الدفعة");
    go.type = "submit"; go.dataset.size = "sm";
    f.appendChild(go); f.appendChild(err);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var body = { op: "claim_" + mode, id: c.id };
      Object.keys(fields).forEach(function (k) { body[k] = fields[k].input.value.trim(); });
      if (mode === "pay") body.idem = key;
      submit(f, body, fields, err, function () { M.say(mode === "pay" ? "✓ سُجّلت دفعة شركة التأمين على الفاتورة." : "✓ حُفظ رد الشركة."); loadBilling(); });
    });
    li.appendChild(f);
    var first = f.querySelector("input");
    if (first) first.focus();
  }

  function paintPlans(body, d) {
    var cur = d.currency;
    (d.plans || []).forEach(function (ins) {
      var p = panel(ins.payerName + (ins.payerActive ? "" : " (موقوفة)"), "shield"), ul = el("ul", "sx-list");
      ins.plans.forEach(function (pl) {
        var li = el("li", "sx-li" + (pl.active ? "" : " off")), main = el("div", "sx-li-main");
        main.appendChild(el("span", "sx-li-t", pl.name + (pl.isDefault ? " · الافتراضية" : "")));
        main.appendChild(el("span", "sx-li-s", ["تغطية " + pl.coveragePct + "٪", pl.visitLimit ? "حد الزيارة " + money(pl.visitLimit, cur) : "بلا حد للزيارة", pl.annualLimit ? "الحد السنوي " + money(pl.annualLimit, cur) : "بلا حد سنوي", pl.active ? "" : "موقوفة"].filter(Boolean).join(" · ")));
        li.appendChild(main);
        var acts = el("div", "sx-li-acts");
        acts.appendChild(M.action("تعديل", function () { planForm(li, ins, pl, cur); }, "tag"));
        acts.appendChild(M.action(pl.active ? "إيقاف" : "تفعيل", function (ev) {
          var btn = ev.currentTarget; btn.disabled = true;
          write("billing", { op: "plan_active", id: pl.id, active: !pl.active, locale: "ar" }).then(function (r) { if (r && r.status === "ok") loadBilling(); else { btn.disabled = false; M.say((r && r.message) || "لم يُحفظ."); } })
            .catch(function (e) { btn.disabled = false; M.say(M.words(e)); });
        }));
        li.appendChild(acts);
        ul.appendChild(li);
      });
      if (!ins.plans.length) ul.appendChild(el("li", "sx-empty", "لا خطط لهذه الشركة بعد."));
      var addLi = el("li", "sx-li"), addActs = el("div", "sx-li-acts");
      addActs.appendChild(M.action("إضافة خطة", function () { planForm(addLi, ins, null, cur); }, "plus"));
      addLi.appendChild(addActs);
      ul.appendChild(addLi);
      p.appendChild(ul);
      body.appendChild(p);
    });
    if (!(d.plans || []).length) body.appendChild(el("p", "sx-empty", "لا شركات تأمين بعد. تُضاف شركات التأمين من الموقع."));
    M.paintIcons(body);
  }
  function planForm(li, ins, pl, cur) {
    var old = li.querySelector("form");
    if (old) { old.remove(); return; }
    var f = el("form", "sx-panel-b plan-form"), key = newKey(), err = el("small", "err");
    f.noValidate = true;
    var g = el("div", "vgrid");
    var name = field("اسم الخطة", input({ maxlength: "120", value: pl ? pl.name : "" })), pct = field("نسبة التغطية %", input({ inputmode: "decimal", dir: "ltr", value: pl ? pl.coveragePct : "" }));
    var visit = field("حد الزيارة (" + cur + ") اختياري", input({ inputmode: "decimal", dir: "ltr", value: pl && pl.visitLimit ? pl.visitLimit : "" })), year = field("الحد السنوي (" + cur + ") اختياري", input({ inputmode: "decimal", dir: "ltr", value: pl && pl.annualLimit ? pl.annualLimit : "" }));
    [name, pct, visit, year].forEach(function (k) { g.appendChild(k.label); });
    var def = input({ type: "checkbox" });
    def.checked = !!(pl && pl.isDefault);
    def.className = "";
    var dl = el("label", "check-l wide", "الخطة الافتراضية لهذه الشركة");
    dl.prepend(def);
    g.appendChild(dl);
    f.appendChild(g);
    var row = el("div", "sx-row"), go = el("button", "sx-btn sx-btn-primary", pl ? "حفظ الخطة" : "إضافة الخطة");
    go.type = "submit";
    row.appendChild(err); row.appendChild(go); f.appendChild(row);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var body = { op: pl ? "plan_edit" : "plan_new", id: pl ? pl.id : "", payer: ins.payerId, idem: key, name: name.input.value.trim(), pct: pct.input.value.trim(), visitLimit: visit.input.value.trim(), annualLimit: year.input.value.trim(), default: def.checked };
      submit(f, body, { name: name, pct: pct, visitLimit: visit, annualLimit: year }, err, function () { M.say("✓ حُفظت الخطة."); loadBilling(); });
    });
    li.appendChild(f);
    name.input.focus();
  }
})();
