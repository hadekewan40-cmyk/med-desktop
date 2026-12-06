// MED desktop, online section: stores and purchasing (stock in each store, purchase orders and deliveries, suppliers, expiry, stock
// value). Read and written live through /api/sync/v1/online/inventory with the website's own checks; never kept for later. Issuing
// stock and receiving a delivery also work offline from the home screen; this section is the full, live version.
(function () {
  "use strict";
  var M = window.MED, O = M && M.online;
  if (!O) return;
  var $ = function (id) { return document.getElementById(id); };
  var el = M.el;
  var form = O.form, select = O.select, formRow = O.formRow, quick = O.quick, stepForm = O.stepForm;

  var S = { v: "", s: null, i: null, low: false, po: null, f: "open", d: null, data: null };
  var VIEWS = { stock: "المستودعات", orders: "أوامر الشراء", suppliers: "الموردون", expiry: "الصلاحية", value: "قيمة المخزون" };
  var CATS = { consumable: "مستهلكات", ppe: "معدات وقاية", fluids: "محاليل", dressing: "ضمادات", instrument: "أدوات", linen: "مفروشات", cleaning: "تنظيف", office: "قرطاسية", other: "أخرى" };
  var STORE_KINDS = { main: "رئيسي", ward: "جناح", theatre: "عمليات", emergency: "طوارئ", other: "آخر" };
  var MOVES = { receive: "استلام", issue: "صرف", transfer_out: "نقل إلى", transfer_in: "نقل من", adjust: "تصحيح جرد" };
  var PO_STATUS = { draft: "مسودة", sent: "مُرسل", partly_received: "مستلم جزئيًا", received: "مستلم", closed: "مغلق", cancelled: "ملغى" };
  var PO_TONE = { draft: null, sent: "accent", partly_received: "warn", received: "ok", closed: null, cancelled: "crit" };
  var SECTION = "inventory";

  O.addSection({ id: "inventory", icon: "store", title: "المخزون والمشتريات", sub: "المستودعات والأصناف، أوامر الشراء والاستلام، الموردون، الصلاحية، وقيمة المخزون.", open: function () { S.v = ""; S.po = null; S.i = null; open(); } });
  function open() { O.openSection("الصيدلية والمخزون", "المخازن", "المستلزمات في المستودع الرئيسي ومستودعات الأقسام: المتوفر وحد إعادة الطلب، والاستلام والنقل والصرف، وكل حركة مسجّلة.", load); }
  function load() {
    var q = {};
    if (S.v) q.v = S.v;
    if (S.v === "stock") { if (S.s) q.s = S.s; if (S.i) q.i = S.i; }
    if (S.v === "orders") { q.f = S.f; if (S.po) q.po = S.po; }
    if (S.v === "expiry" && S.d) q.d = String(S.d);
    $("sc-err").hidden = true;
    return O.read(SECTION, q).then(function (d) { S.data = d; S.v = d.view; paint(); }).catch(function (e) { O.problem($("sc-err"), e); });
  }
  function nf(n) { return Number(n).toLocaleString("en"); }
  function cur(v) { return O.money(Number(v).toFixed(2), S.data.currency); }
  function tag(text, tone) { var t = el("span", "chip" + (tone ? " " + tone : ""), text); return t; }
  function sub(items, current, pick) { O.seg($("sc-sub"), items, current, pick); }

  function paint() {
    var d = S.data, body = $("sc-body");
    $("sc-branch").hidden = true;
    O.seg($("sc-tabs"), d.views.map(function (v) { return [v, VIEWS[v]]; }), S.v, function (v) { S.v = v; load(); });
    $("sc-sub").textContent = ""; $("sc-sub").hidden = true;
    body.textContent = "";
    if (!d.full) body.appendChild(el("p", "warn-box", "اشتراك المخزون للعرض فقط، فلا يمكن الحفظ."));
    ({ stock: stock, orders: orders, suppliers: suppliers, expiry: expiry, value: value }[d.view] || stock)(body, d);
    M.paintIcons(body);
  }

  // ---------------------------------------------------------------- stock
  function stock(body, d) {
    var can = d.can || {}, catalog = d.full && can["inventory.catalog.manage"];
    var many = {};
    d.stores.forEach(function (x) { many[x.branchId] = true; });
    var multi = Object.keys(many).length > 1;
    var branchName = function (id) { var b = d.branches.filter(function (x) { return x.id === id; })[0]; return b ? b.name : ""; };
    var storeLabel = function (x) { return x.name + (multi ? " · " + branchName(x.branchId) : "") + (!x.active ? " · مغلق" : x.below ? " · " + x.below + " تحت الحد" : ""); };
    if (d.stores.length > 1) { sub(d.stores.map(function (x) { return [x.id, storeLabel(x)]; }), d.store && d.store.id, function (id) { S.s = id; S.i = null; load(); }); }
    var top = el("div", "sx-row");
    top.style.marginBottom = "12px";
    if (d.store) top.appendChild(el("span", "sx-li-t", d.store.name + " · " + STORE_KINDS[d.store.kind]));
    var acts = el("div", "sx-li-acts");
    var low = M.action(S.low ? "كل الأصناف" : "تحت حد الطلب فقط", function () { S.low = !S.low; paint(); }, "warn");
    acts.appendChild(low);
    if (catalog && d.branchId) acts.appendChild(M.action("مستودع جديد", function () { storeForm(top, d, null); }, "plus"));
    if (catalog && d.store) acts.appendChild(M.action("تعديل المستودع", function () { storeForm(top, d, d.store); }, "tag"));
    if (catalog) acts.appendChild(M.action("صنف جديد", function () { itemForm(top, null); }, "plus"));
    top.appendChild(acts);
    body.appendChild(top);
    if (!d.store) { body.appendChild(el("p", "sx-panel sx-empty list-panel", catalog ? "لا توجد مستودعات بعد. أضف مستودعًا للبدء." : "لا توجد مستودعات تراها.")); return; }
    if (!can["inventory.stock.read"]) { body.appendChild(el("p", "sx-panel sx-empty list-panel", "ليست لديك صلاحية عرض هذا المستودع.")); return; }

    var seeCost = can["inventory.costs.read"];
    var rows = d.rows.filter(function (x) { return !S.low || x.low; });
    var p = O.panel("الأصناف (" + d.rows.length + ")", "store"), ul = el("ul", "sx-list");
    rows.forEach(function (x) {
      var li = el("li", "sx-li pick" + (x.id === d.item ? " on" : "") + (x.active ? "" : " off")), main = el("div", "sx-li-main");
      var t = el("span", "sx-li-t", x.name);
      main.appendChild(t);
      var tags = [CATS[x.category] || x.category];
      if (x.trackExpiry) tags.push("بتاريخ صلاحية");
      if (!x.active) tags.push("متوقف");
      var v = seeCost && d.values[x.id] ? " · متوسط الكلفة " + cur(d.values[x.id].avgCost) + " · القيمة " + cur(d.values[x.id].value) : "";
      main.appendChild(el("span", "sx-li-s", tags.join(" · ") + " · حد الطلب " + nf(x.reorderLevel) + v));
      li.appendChild(main);
      var q = el("span", "amt", nf(x.onHand) + " " + x.unit);
      if (x.low) q.style.color = "var(--sx-crit-fg)";
      li.appendChild(q);
      li.appendChild(el("span", "sx-li-s", x.low ? "تحت الحد" : "جيد"));
      li.tabIndex = 0;
      li.setAttribute("role", "button");
      var pick = function () { S.i = x.id === d.item ? null : x.id; load(); };
      li.addEventListener("click", function (ev) { if (!ev.target.closest("form, button")) pick(); });
      li.addEventListener("keydown", function (ev) { if (ev.key === "Enter" && ev.target === li) pick(); });
      ul.appendChild(li);
      if (x.id === d.item) ul.appendChild(itemPanel(d, x));
    });
    if (!rows.length) ul.appendChild(el("li", "sx-empty", d.rows.length ? "كل الأصناف فوق حد الطلب." : "لا أصناف في هذا المستودع بعد."));
    p.appendChild(ul);
    body.appendChild(p);
    body.appendChild(movesPanel(d));
  }
  // The chosen item: receive, issue, correct the count, reorder level, move to another store, expiry tracking, its lots.
  function itemPanel(d, x) {
    var can = d.can, full = d.full, store = d.store;
    var box = el("li", "sx-li item-panel"), wrap = el("div", "sx-li-main"), acts = el("div", "sx-li-acts");
    wrap.appendChild(acts);
    var host = el("div");
    wrap.appendChild(host);
    var reload = function (text) { return function () { M.say(text); load(); }; };
    if (full && can["inventory.stock.manage"] && x.active && store.active) acts.appendChild(M.action("استلام", function () {
      var exp = O.dateFields("تاريخ الانتهاء", "");
      var f = { qty: O.field("الكمية", O.input({ inputmode: "numeric", dir: "ltr" })), cost: O.field("كلفة الوحدة (اختياري)", O.input({ inputmode: "decimal", dir: "ltr" })),
        lot: O.field(x.trackExpiry ? "رقم الدفعة" : "رقم الدفعة (اختياري)", O.input({ dir: "ltr", maxlength: "60" })), expires: exp,
        reference: O.field("المرجع (اختياري)", O.input({ maxlength: "80" })), note: O.field("ملاحظة (اختياري)", O.input({ maxlength: "300" })) };
      stepForm(host, f, "حفظ الاستلام", SECTION, function () {
        return { op: "receive", store: store.id, item: x.id, qty: f.qty.input.value.trim(), cost: f.cost.input.value.trim(), lot: f.lot.input.value.trim(), expires: exp.value(), reference: f.reference.input.value.trim(), note: f.note.input.value.trim() };
      }, reload("✓ سُجّل الاستلام."));
    }, "plus"));
    if (full && can["inventory.stock.move"] && x.onHand > 0) acts.appendChild(M.action("صرف", function () {
      var f = { qty: O.field("الكمية", O.input({ inputmode: "numeric", dir: "ltr" })), note: O.field("إلى أين أو لماذا (اختياري)", O.input({ maxlength: "300" })) };
      stepForm(host, f, "حفظ الصرف", SECTION, function () { return { op: "issue", store: store.id, item: x.id, qty: f.qty.input.value.trim(), note: f.note.input.value.trim() }; }, reload("✓ سُجّل الصرف."));
    }));
    var others = d.stores.filter(function (s) { return s.active && s.id !== store.id; });
    if (full && can["inventory.stock.move"] && x.active && x.onHand > 0 && others.length) acts.appendChild(M.action("نقل", function () {
      var f = { to: O.field("إلى المستودع", select([["", "اختر"]].concat(others.map(function (s) { var n = (d.levels[s.id] || {})[x.id]; return [s.id, s.name + (n != null ? " (فيه " + nf(n) + ")" : "")]; })), "")),
        qty: O.field("الكمية", O.input({ inputmode: "numeric", dir: "ltr" })), note: O.field("ملاحظة (اختياري)", O.input({ maxlength: "300" })) };
      stepForm(host, f, "حفظ النقل", SECTION, function () { return { op: "transfer", item: x.id, from: store.id, to: f.to.input.value, qty: f.qty.input.value.trim(), note: f.note.input.value.trim() }; }, reload("✓ نُقل."));
    }));
    if (full && can["inventory.stock.manage"]) {
      acts.appendChild(M.action("تصحيح الجرد", function () {
        var f = { qty: O.field("العدد الفعلي", O.input({ inputmode: "numeric", dir: "ltr", value: String(x.onHand) })), reason: O.field("السبب", O.input({ maxlength: "300" })) };
        stepForm(host, f, "حفظ", SECTION, function () { return { op: "adjust", store: store.id, item: x.id, qty: f.qty.input.value.trim(), reason: f.reason.input.value.trim() }; }, reload("✓ صُحّح الجرد."));
      }));
      acts.appendChild(M.action("حد الطلب", function () {
        var f = { level: O.field("حد الطلب", O.input({ inputmode: "numeric", dir: "ltr", value: String(x.reorderLevel) })) };
        stepForm(host, f, "حفظ", SECTION, function () { return { op: "level", store: store.id, item: x.id, level: f.level.input.value.trim() }; }, reload("✓ حُفظ."));
      }));
    }
    if (full && can["inventory.catalog.manage"]) {
      if (x.active) acts.appendChild(M.action(x.trackExpiry ? "إيقاف تتبّع الصلاحية" : "تتبّع الصلاحية", function (ev) { quick(SECTION, { op: "track_expiry", item: x.id, on: x.trackExpiry ? "0" : "1" }, reload("✓ حُفظ."), ev.currentTarget); }));
      acts.appendChild(M.action("تعديل الصنف", function () { itemForm(host, x); }, "tag"));
    }
    if (d.lots.length || x.trackExpiry) {
      var lp = el("div", "lots");
      lp.appendChild(el("span", "sx-li-t", "الدفعات"));
      if (!d.lots.length) lp.appendChild(el("span", "sx-li-s", "لا دفعات فيها كمية."));
      d.lots.forEach(function (l) {
        var row = el("div", "sx-li lot");
        var m = el("div", "sx-li-main");
        m.appendChild(el("span", "sx-li-t", l.lot + " · " + nf(l.onHand) + " " + x.unit));
        var left = el("span", "sx-li-s", "ينتهي " + O.day(l.expiresOn) + " · " + (l.daysLeft <= 0 ? "منتهي" : "بعد " + l.daysLeft + " يوم"));
        if (l.daysLeft <= 60) left.style.color = "var(--sx-crit-fg)";
        m.appendChild(left);
        row.appendChild(m);
        if (full && can["inventory.stock.manage"]) row.appendChild(M.action("جرد الدفعة", function () {
          var f = { qty: O.field("العدد الفعلي", O.input({ inputmode: "numeric", dir: "ltr", value: String(l.onHand) })), reason: O.field("السبب", O.input({ maxlength: "300", value: l.daysLeft <= 0 ? "منتهي الصلاحية" : "" })) };
          stepForm(row, f, "حفظ", SECTION, function () { return { op: "lot_adjust", lot: l.id, qty: f.qty.input.value.trim(), reason: f.reason.input.value.trim() }; }, reload("✓ حُفظ."));
        }));
        lp.appendChild(row);
      });
      wrap.appendChild(lp);
    }
    box.appendChild(wrap);
    return box;
  }
  function movesPanel(d) {
    var p = O.panel("آخر الحركات", "report"), ul = el("ul", "sx-list");
    p.style.marginTop = "14px";
    d.moves.forEach(function (m) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", m.itemName));
      main.appendChild(el("span", "sx-li-s", [MOVES[m.kind] + (m.otherStore ? " " + m.otherStore : ""), m.lot ? "دفعة " + m.lot : "", m.reference || "", m.note || "", O.day(m.at), m.by || ""].filter(Boolean).join(" · ")));
      li.appendChild(main);
      var q = el("span", "amt", (m.quantity > 0 ? "+" : "−") + nf(Math.abs(m.quantity)) + " " + m.unit);
      q.style.color = m.quantity < 0 ? "var(--sx-crit-fg)" : "var(--sx-ok-fg)";
      li.appendChild(q);
      ul.appendChild(li);
    });
    if (!d.moves.length) ul.appendChild(el("li", "sx-empty", "لا حركات بعد."));
    p.appendChild(ul);
    return p;
  }
  function storeForm(host, d, s) {
    var f = { name: O.field("اسم المستودع", O.input({ maxlength: "80", value: s ? s.name : "" })) };
    if (!s) {
      f.kind = O.field("النوع", select(Object.keys(STORE_KINDS).map(function (k) { return [k, STORE_KINDS[k]]; }), "main"));
      f.branch = O.field("الفرع", select(d.branches.map(function (b) { return [b.id, b.name]; }), d.branchId));
    } else f.active = O.field("الحالة", select([["1", "مفتوح"], ["0", "مغلق"]], s.active ? "1" : "0"));
    stepForm(host, f, s ? "حفظ" : "إضافة المستودع", SECTION, function () {
      return s ? { op: "store_update", store: s.id, name: f.name.input.value.trim(), active: f.active.input.value }
        : { op: "store_create", name: f.name.input.value.trim(), kind: f.kind.input.value, branch: f.branch.input.value };
    }, function (r) { M.say("✓ حُفظ."); if (!s && r.data && r.data.id) { S.s = r.data.id; S.i = null; } load(); });
  }
  function itemForm(host, x) {
    var f = { name: O.field("اسم الصنف", O.input({ maxlength: "120", value: x ? x.name : "" })) };
    if (!x) f.unit = O.field("الوحدة", O.input({ maxlength: "30", placeholder: "علبة، قطعة…" }));
    f.category = O.field("الفئة", select(Object.keys(CATS).map(function (k) { return [k, CATS[k]]; }), x ? x.category : "consumable"));
    if (x) f.active = O.field("الحالة", select([["1", "مستخدم"], ["0", "متوقف"]], x.active ? "1" : "0"));
    stepForm(host, f, x ? "حفظ" : "إضافة الصنف", SECTION, function () {
      return x ? { op: "item_update", item: x.id, name: f.name.input.value.trim(), category: f.category.input.value, active: f.active.input.value }
        : { op: "item_create", name: f.name.input.value.trim(), unit: f.unit.input.value.trim(), category: f.category.input.value };
    }, function (r) { M.say("✓ حُفظ."); if (!x && r.data && r.data.id) S.i = r.data.id; load(); });
  }

  // ---------------------------------------------------------------- purchase orders
  function orders(body, d) {
    sub([["open", "المفتوحة"], ["all", "الكل"]], d.filter, function (v) { S.f = v; S.po = null; load(); });
    var top = el("div", "sx-row");
    top.style.marginBottom = "12px";
    if (d.full && d.acc.manageOrders) {
      if (d.suppliers.length) top.appendChild(M.action("أمر شراء جديد", function () { poForm(top, d, null); }, "plus"));
      else top.appendChild(el("span", "sx-li-s", "أضف موردًا أولًا من تبويب الموردين."));
    }
    body.appendChild(top);
    var grid = el("div", "split");
    var lp = O.panel("الأوامر (" + d.list.length + ")", "order"), ul = el("ul", "sx-list");
    d.list.forEach(function (o) {
      var li = el("li", "sx-li pick" + (d.po && o.id === d.po.id ? " on" : "")), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", "أمر " + o.number + " · " + PO_STATUS[o.status]));
      main.appendChild(el("span", "sx-li-s", [o.supplierName, o.storeName, O.day(o.createdAt), o.ordered ? "استُلم " + nf(o.received) + " من " + nf(o.ordered) : "بلا بنود", o.expectedOn ? "متوقع " + O.day(o.expectedOn) : ""].filter(Boolean).join(" · ")));
      li.appendChild(main);
      li.appendChild(el("span", "amt", cur(o.total)));
      li.tabIndex = 0; li.setAttribute("role", "button");
      var pick = function () { S.po = o.id; load(); };
      li.addEventListener("click", pick);
      li.addEventListener("keydown", function (ev) { if (ev.key === "Enter") pick(); });
      ul.appendChild(li);
    });
    if (!d.list.length) ul.appendChild(el("li", "sx-empty", "لا أوامر شراء."));
    lp.appendChild(ul);
    grid.appendChild(lp);
    if (d.po) grid.appendChild(poPanel(d));
    body.appendChild(grid);
  }
  function poForm(host, d, po) {
    var exp = O.dateFields("الاستلام المتوقع (اختياري)", po && po.expectedOn ? po.expectedOn : "");
    var f = { supplier: O.field("المورد", select([["", "اختر"]].concat(d.suppliers.map(function (s) { return [s.id, s.name]; })), po ? po.supplierId : "")),
      store: O.field("يُستلم في", select([["", "اختر"]].concat(d.stores.map(function (s) { return [s.id, s.name]; })), po ? po.storeId : "")),
      expected: exp, note: O.field("ملاحظة (اختياري)", O.input({ maxlength: "300", value: po && po.note ? po.note : "" })) };
    stepForm(host, f, po ? "حفظ" : "إنشاء المسودة", SECTION, function () {
      var b = { op: po ? "po_update" : "po_create", supplier: f.supplier.input.value, store: f.store.input.value, expected: exp.value(), note: f.note.input.value.trim() };
      if (po) b.po = po.id;
      return b;
    }, function (r) { M.say("✓ حُفظ."); if (!po && r.data && r.data.id) { S.po = r.data.id; S.f = "open"; } load(); });
  }
  function poPanel(d) {
    var po = d.po, can = d.can || {}, full = d.full;
    var manage = full && can["inventory.purchasing.manage"], receive = full && can["inventory.purchasing.receive"];
    var p = O.panel("أمر " + po.number + " · " + PO_STATUS[po.status], "order"), b = el("div", "sx-panel-b");
    var g = el("div", "sx-grid sx-stats");
    g.appendChild(O.tile("الإجمالي", cur(po.total)));
    g.appendChild(O.tile("المستلم", nf(po.received) + " من " + nf(po.ordered)));
    g.appendChild(O.tile("الحالة", PO_STATUS[po.status], PO_TONE[po.status]));
    b.appendChild(g);
    b.appendChild(el("p", "sx-li-s", [po.supplierName, "يُستلم في " + po.storeName, po.expectedOn ? "متوقع " + O.day(po.expectedOn) : "", po.createdBy ? "أنشأه " + po.createdBy : "", po.sentBy ? "أرسله " + po.sentBy + " · " + O.day(po.sentAt) : "", po.endReason ? "أُنهي: " + po.endReason : ""].filter(Boolean).join(" · ")));
    if (po.note) b.appendChild(el("p", "sx-li-s", po.note));
    var host = el("div");
    var acts = el("div", "sx-li-acts");
    acts.style.margin = "10px 0";
    var draft = po.status === "draft", open = po.status === "sent" || po.status === "partly_received";
    if (draft && manage) {
      acts.appendChild(M.action("تعديل", function () { poForm(host, d, po); }, "tag"));
      if (po.items.length) acts.appendChild(M.action("تعليم كمُرسل", function (ev) { quick(SECTION, { op: "po_send", po: po.id }, function () { M.say("✓ أُرسل. يمكن استلامه الآن."); load(); }, ev.currentTarget); }, "send"));
    }
    if (open && receive) acts.appendChild(M.action("استلام شحنة", function () { receiveForm(host, po); }, "truck"));
    var returns = full && can["inventory.returns.manage"];
    if (returns && (d.retLines || []).length) acts.appendChild(M.action("إرجاع للمورّد", function () { returnForm(host, po, d.retLines); }, "back"));
    if ((draft || open) && manage) acts.appendChild(M.action(draft ? "إلغاء الأمر" : "إغلاق الأمر", function () {
      var f = { reason: O.field("السبب", O.input({ maxlength: "300" })) };
      stepForm(host, f, draft ? "إلغاء الأمر" : "إغلاق الأمر", SECTION, function () { return { op: "po_end", po: po.id, reason: f.reason.input.value.trim() }; }, function () { M.say("✓ أُنهي الأمر."); load(); });
    }, "x"));
    if (acts.children.length) b.appendChild(acts);
    b.appendChild(host);

    var ul = el("ul", "sx-list");
    po.items.forEach(function (l) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", l.name + (l.kind === "medication" ? " · دواء" : "")));
      main.appendChild(el("span", "sx-li-s", nf(l.quantity) + " " + l.unit + " × " + cur(l.unitCost) + " · استُلم " + nf(l.received) + (l.needsLot ? " · بدفعة وتاريخ" : "")));
      li.appendChild(main);
      li.appendChild(el("span", "amt", cur(l.lineTotal)));
      if (draft && manage) {
        var x = el("button", "sx-btn sx-btn-ghost danger", "حذف");
        x.type = "button"; x.dataset.size = "sm";
        x.addEventListener("click", function () { quick(SECTION, { op: "po_line_remove", line: l.id }, function () { load(); }, x); });
        li.appendChild(x);
      }
      ul.appendChild(li);
    });
    if (!po.items.length) ul.appendChild(el("li", "sx-empty", "لا بنود بعد."));
    b.appendChild(ul);
    if (draft && manage) b.appendChild(lineForm(d, po));
    if (po.receipts.length) {
      b.appendChild(el("p", "sx-li-t", "الشحنات المستلمة"));
      var rl = el("ul", "sx-list");
      po.receipts.forEach(function (r) {
        var li = el("li", "sx-li"), main = el("div", "sx-li-main");
        main.appendChild(el("span", "sx-li-t", "استلام " + r.number + " · " + O.day(r.at) + (r.by ? " · " + r.by : "")));
        r.lines.forEach(function (x) { main.appendChild(el("span", "sx-li-s", x.name + " · " + nf(x.quantity) + " × " + cur(x.unitCost) + (x.lot ? " · دفعة " + x.lot + " · ينتهي " + O.day(x.expiresOn) : ""))); });
        if (r.deliveryRef || r.note) main.appendChild(el("span", "sx-li-s", [r.deliveryRef, r.note].filter(Boolean).join(" · ")));
        li.appendChild(main);
        rl.appendChild(li);
      });
      b.appendChild(rl);
    }
    if ((d.rets || []).length) {
      b.appendChild(el("p", "sx-li-t", "المرتجعات للمورّد"));
      var tl = el("ul", "sx-list");
      d.rets.forEach(function (x) {
        var li = el("li", "sx-li" + (x.voided ? " off" : "")), main = el("div", "sx-li-main");
        main.appendChild(el("span", "sx-li-t", "مرتجع " + x.number + " · " + x.lines + " قطعة" + (x.creditRef ? " · " + x.creditRef : "") + (x.voided ? " · ملغى" : "")));
        main.appendChild(el("span", "sx-li-s", [O.day(x.at), x.reason, x.credited && Number(x.credited) ? "خُصم من الفواتير: " + cur(x.credited) : ""].filter(Boolean).join(" · ")));
        if (x.voidReason) main.appendChild(el("span", "sx-li-s", "سبب الإلغاء: " + x.voidReason));
        li.appendChild(main);
        if (returns && !x.voided) {
          var a = el("div", "sx-li-acts");
          a.appendChild(M.action("إلغاء المرتجع", function () {
            var f = { reason: O.field("السبب", O.input({ maxlength: "300" })) };
            stepForm(li, f, "إلغاء المرتجع", SECTION, function () { return { op: "return_void", ret: x.id, reason: f.reason.input.value.trim() }; }, function () { M.say("✓ أُلغي المرتجع، وعادت البضاعة إلى المخزون."); load(); });
          }, "x"));
          li.appendChild(a);
        }
        tl.appendChild(li);
      });
      b.appendChild(tl);
    }
    p.appendChild(b);
    return p;
  }
  // Goods back to the supplier: the quantity per received line, the reason, and the supplier's credit note number.
  function returnForm(host, po, lines) {
    var old = host.querySelector("form");
    if (old) { old.remove(); return; }
    var f = form("sx-panel-b receive-form"), fields = {}, qs = [];
    f.appendChild(el("p", "sx-li-s", "ينقص المخزون فورًا، ويُعكس في دفتر الأستاذ ما لم يُفوتر من «بضاعة مستلمة لم تُفوتر» وما فُوتر من ذمم المورّد (يُخصم من الفاتورة)."));
    lines.forEach(function (l) {
      var row = el("div", "vgrid");
      row.appendChild(el("p", "sx-li-t wide", l.name + (l.lot ? " · تشغيلة " + l.lot : "") + " · استلام " + l.receiptNumber + " · حتى " + nf(l.returnable)));
      var q = O.field("الكمية العائدة", O.input({ inputmode: "numeric", dir: "ltr", maxlength: "7" }));
      row.appendChild(q.label);
      f.appendChild(row);
      fields["q_" + l.receiptLineId] = q;
      qs.push({ id: l.receiptLineId, q: q });
    });
    var reason = O.field("سبب الإرجاع", O.input({ maxlength: "300" })), credit = O.field("رقم إشعار دائن المورّد (اختياري)", O.input({ dir: "ltr", maxlength: "80" }));
    var tail = el("div", "vgrid");
    tail.appendChild(reason.label); tail.appendChild(credit.label);
    f.appendChild(tail);
    fields.reason = reason;
    var err = formRow(f, "تسجيل الإرجاع", true), key = O.newKey();
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var b = { op: "return", po: po.id, lines: qs.map(function (x) { return x.id; }).join(","), reason: reason.input.value.trim(), credit: credit.input.value.trim(), idem: key };
      qs.forEach(function (x) { b["q_" + x.id.replace(/-/g, "")] = x.q.input.value.trim(); });
      O.submit(f, b, fields, err, function () { M.say("✓ سُجّل الإرجاع، ونقص المخزون."); load(); }, SECTION);
    });
    host.appendChild(f);
  }
  // A line of a draft: an item or a medication from the catalog, quantity, and the unit cost (the supplier's last cost proposed).
  function lineForm(d, po) {
    var f = form("inline-form");
    var ref = O.field("الصنف", select([["", "اختر"]].concat(d.catalog.map(function (c) { return [c.kind + ":" + c.id, c.name + " (" + c.unit + ")" + (c.kind === "medication" ? " · دواء" : "")]; })), ""));
    var qty = O.field("الكمية", O.input({ inputmode: "numeric", dir: "ltr" })), cost = O.field("كلفة الوحدة", O.input({ inputmode: "decimal", dir: "ltr" }));
    ref.input.addEventListener("change", function () { var id = ref.input.value.split(":")[1]; if (id && d.costs[id] && !cost.input.value) cost.input.value = d.costs[id]; });
    f.appendChild(ref.label); f.appendChild(qty.label); f.appendChild(cost.label);
    var err = formRow(f, "إضافة البند", true);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      O.submit(f, { op: "po_line", po: po.id, ref: ref.input.value, qty: qty.input.value.trim(), cost: cost.input.value.trim() }, { ref: ref, qty: qty, cost: cost }, err, function () { M.say("✓ أُضيف البند."); load(); }, SECTION);
    });
    return f;
  }
  // A delivery: the quantity that arrived on each open line, its cost, and the lot and expiry date where needed.
  function receiveForm(host, po) {
    var old = host.querySelector("form");
    if (old) { old.remove(); return; }
    var f = form("sx-panel-b receive-form"), fields = {}, ids = [];
    po.items.filter(function (l) { return l.received < l.quantity; }).forEach(function (l) {
      var hex = l.id.replace(/-/g, ""), left = l.quantity - l.received;
      var row = el("div", "vgrid");
      row.appendChild(el("p", "sx-li-t wide", l.name + " · باقٍ " + nf(left) + " " + l.unit));
      var q = O.field("الكمية المستلمة", O.input({ inputmode: "numeric", dir: "ltr", value: String(left) }));
      var c = O.field("كلفة الوحدة", O.input({ inputmode: "decimal", dir: "ltr", value: l.unitCost }));
      row.appendChild(q.label); row.appendChild(c.label);
      var lot = null, exp = null;
      if (l.needsLot || l.kind === "medication") {
        lot = O.field("رقم الدفعة", O.input({ dir: "ltr", maxlength: "60" }));
        exp = O.dateFields("تاريخ الانتهاء", "");
        row.appendChild(lot.label); row.appendChild(exp.label);
      }
      f.appendChild(row);
      ids.push(l.id);
      fields["q_" + l.id] = q; fields["c_" + l.id] = c;
      if (lot) { fields["l_" + l.id] = lot; fields["e_" + l.id] = exp; }
      fields["_" + hex] = { l: l, q: q, c: c, lot: lot, exp: exp, hex: hex };
    });
    var ref = O.field("رقم إيصال المورد (اختياري)", O.input({ maxlength: "80" })), note = O.field("ملاحظة (اختياري)", O.input({ maxlength: "300" }));
    var tail = el("div", "vgrid");
    tail.appendChild(ref.label); tail.appendChild(note.label);
    f.appendChild(tail);
    var err = formRow(f, "حفظ الاستلام", true);
    var key = O.newKey();
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var b = { op: "po_receive", po: po.id, lines: ids.join(","), ref: ref.input.value.trim(), note: note.input.value.trim(), idem: key };
      Object.keys(fields).filter(function (k) { return k.charAt(0) === "_"; }).forEach(function (k) {
        var x = fields[k];
        b["q_" + x.hex] = x.q.input.value.trim();
        b["c_" + x.hex] = x.c.input.value.trim();
        if (x.lot) { b["l_" + x.hex] = x.lot.input.value.trim(); b["e_" + x.hex] = x.exp.value(); b["n_" + x.hex] = "1"; }
      });
      var shown = {};
      Object.keys(fields).forEach(function (k) { if (k.charAt(0) !== "_") shown[k] = fields[k]; });
      O.submit(f, b, shown, err, function () { M.say("✓ سُجّل الاستلام، وأُضيف إلى المخزون."); load(); }, SECTION);
    });
    host.appendChild(f);
  }

  // ---------------------------------------------------------------- suppliers
  function suppliers(body, d) {
    var manage = d.full && d.acc.manageSuppliers;
    var top = el("div", "sx-row");
    top.style.marginBottom = "12px";
    if (manage) top.appendChild(M.action("مورد جديد", function () { supplierForm(top, null); }, "plus"));
    body.appendChild(top);
    var p = O.panel("الموردون (" + d.suppliers.length + ")", "truck"), ul = el("ul", "sx-list");
    d.suppliers.forEach(function (s) {
      var li = el("li", "sx-li" + (s.active ? "" : " off")), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", s.name + (s.active ? "" : " · متوقف")));
      main.appendChild(el("span", "sx-li-s", [s.contact, s.phone, s.email, s.taxNumber ? "الرقم الضريبي " + s.taxNumber : ""].filter(Boolean).join(" · ") || "—"));
      main.appendChild(el("span", "sx-li-s", ["الدفع خلال " + s.termsDays + " يوم", Number(s.withholdingPct) ? "استقطاع " + Number(s.withholdingPct) + "%" : "", s.openOrders ? s.openOrders + " أمر مفتوح" : ""].filter(Boolean).join(" · ")));
      li.appendChild(main);
      if (manage) { var a = el("div", "sx-li-acts"); a.appendChild(M.action("تعديل", function () { supplierForm(li, s); }, "tag")); li.appendChild(a); }
      ul.appendChild(li);
    });
    if (!d.suppliers.length) ul.appendChild(el("li", "sx-empty", "لا موردين بعد."));
    p.appendChild(ul);
    body.appendChild(p);
  }
  function supplierForm(host, s) {
    var v = function (k) { return s && s[k] != null ? String(s[k]) : ""; };
    var f = { name: O.field("اسم المورد", O.input({ maxlength: "120", value: v("name") })), contact: O.field("الشخص المسؤول", O.input({ maxlength: "120", value: v("contact") })),
      phone: O.field("الهاتف", O.input({ dir: "ltr", maxlength: "40", value: v("phone") })), email: O.field("البريد الإلكتروني", O.input({ dir: "ltr", maxlength: "120", value: v("email") })),
      tax: O.field("الرقم الضريبي", O.input({ dir: "ltr", maxlength: "40", value: v("taxNumber") })), address: O.field("العنوان", O.input({ maxlength: "300", value: v("address") })),
      terms: O.field("مدة الدفع (أيام)", O.input({ inputmode: "numeric", dir: "ltr", maxlength: "3", value: s ? String(s.termsDays) : "0" })),
      wht: O.field("نسبة الاستقطاع %", O.input({ inputmode: "decimal", dir: "ltr", maxlength: "6", value: s ? String(Number(s.withholdingPct)) : "0" })),
      note: O.field("ملاحظة", O.input({ maxlength: "300", value: v("note") })) };
    if (s) f.active = O.field("الحالة", select([["1", "مستخدم"], ["0", "متوقف"]], s.active ? "1" : "0"));
    stepForm(host, f, s ? "حفظ" : "إضافة المورد", SECTION, function () {
      var b = { op: "supplier_save" };
      Object.keys(f).forEach(function (k) { b[k] = f[k].input.value.trim(); });
      if (s) b.supplier = s.id; else b.active = "1";
      return b;
    }, function () { M.say("✓ حُفظ."); load(); });
  }

  // ---------------------------------------------------------------- expiry and value
  function expiry(body, d) {
    sub(d.windows.map(function (n) { return [String(n), "خلال " + n + " يومًا"]; }), String(d.days), function (v) { S.d = Number(v); load(); });
    var expired = d.rows.filter(function (x) { return x.daysLeft <= 0; }).length;
    var g = el("div", "sx-grid sx-stats");
    g.appendChild(O.tile("دفعات تنتهي قريبًا", String(d.rows.length - expired), d.rows.length - expired ? "warn" : null));
    g.appendChild(O.tile("منتهية وما زالت في المخزون", String(expired), expired ? "crit" : null));
    body.appendChild(g);
    var p = O.panel("الدفعات حسب تاريخ الانتهاء", "calendar"), ul = el("ul", "sx-list");
    d.rows.forEach(function (x) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", x.name + " · " + (x.kind === "medicine" ? "دواء" : "مستلزم")));
      main.appendChild(el("span", "sx-li-s", x.place + " · دفعة " + x.lot + " · " + nf(x.onHand) + " " + x.unit));
      li.appendChild(main);
      var left = el("span", "sx-li-s", O.day(x.expiresOn) + " · " + (x.daysLeft <= 0 ? "منتهي" : "بعد " + x.daysLeft + " يوم"));
      left.style.color = x.daysLeft <= 0 ? "var(--sx-crit-fg)" : x.daysLeft <= 30 ? "var(--sx-warn-fg)" : "";
      li.appendChild(left);
      ul.appendChild(li);
    });
    if (!d.rows.length) ul.appendChild(el("li", "sx-empty", "لا شيء ينتهي في هذه المدة."));
    p.appendChild(ul);
    body.appendChild(p);
    body.appendChild(el("p", "sx-stat-s fx", "لإتلاف دفعة منتهية: صحّح جردها من تبويب المستودعات (المستلزمات) أو من الصيدلية (الأدوية)."));
  }
  function value(body, d) {
    var grand = d.groups.reduce(function (a, g) { return a + Number(g.total); }, 0);
    var g = el("div", "sx-grid sx-stats");
    g.appendChild(O.tile("قيمة كل المخزون", cur(grand)));
    g.appendChild(O.tile("المستودعات والصيدليات", String(d.groups.length)));
    body.appendChild(g);
    d.groups.forEach(function (grp) {
      var p = O.panel(grp.name + " · " + (grp.kind === "pharmacy" ? "صيدلية" : "مستودع") + " · " + cur(grp.total), grp.kind === "pharmacy" ? "pharmacy" : "store"), ul = el("ul", "sx-list");
      p.style.marginTop = "14px";
      grp.rows.forEach(function (x) {
        var li = el("li", "sx-li"), main = el("div", "sx-li-main");
        main.appendChild(el("span", "sx-li-t", x.name));
        main.appendChild(el("span", "sx-li-s", nf(x.onHand) + " " + x.unit + " · متوسط الكلفة " + cur(x.avgCost) + (x.uncosted ? " · " + nf(x.uncosted) + " بلا كلفة" : "")));
        li.appendChild(main);
        li.appendChild(el("span", "amt", cur(x.value)));
        ul.appendChild(li);
      });
      if (!grp.rows.length) ul.appendChild(el("li", "sx-empty", "فارغ."));
      p.appendChild(ul);
      body.appendChild(p);
    });
    if (!d.groups.length) body.appendChild(el("p", "sx-panel sx-empty list-panel", "لا مخزون بكلفة بعد."));
  }
})();
