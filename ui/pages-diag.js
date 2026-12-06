// The website's diagnostics and supply screens drawn by the app (owner, Dec 6): laboratory, blood bank, imaging, pharmacy and stores,
// with the same layout and words as the website's pages (apps/hospital/src/app/[locale]/(system)/(app)/{lab,blood,imaging,pharmacy,inventory}).
// They are drawn from the copy on this computer, which is refreshed from the hospital every minute while the screen is open and the
// internet is there. The buttons are the app's own steps (results, dispensing, imaging done / not done / draft report, transfusion
// observations, issuing and receiving stock), recorded on this computer and sent to the hospital, so they work with and without the internet.
(function () {
  "use strict";
  var M = window.MED;
  if (!M || !M.ui || !M.acute || !M.diag) return;
  var U = M.ui, A = M.acute, D = M.diag, esc = U.esc, icon = U.icon, nf = U.nf, tone = A.tone, pill = A.pill;
  function $(id) { return document.getElementById(id); }
  var dt = new Intl.DateTimeFormat("ar-u-nu-latn", { day: "2-digit", month: "2-digit", year: "numeric", hour: "numeric", minute: "2-digit" });
  function when(iso) { return iso ? dt.format(new Date(iso)) : "—"; }
  function head(eyebrow, title, lead, online, extra) {
    return '<div><div class="sx-page-h"><div class="min-w-0"><p class="sx-eyebrow">' + eyebrow + '</p><h1 class="sx-h1">' + title + '</h1><p class="sx-lead">' + lead + '</p></div><div class="flex flex-wrap items-center gap-2">' + U.live(online) + (extra || "") + "</div></div></div>";
  }
  function pt(id) { return A.pt(id); }
  function online() { return navigator.onLine && !(M.status() || {}).offline; }
  function prio(p) { return p && p !== "routine" ? pill(p === "stat" ? tone.crit : tone.warn, esc(D.PRIORITY[p])) : ""; }
  function seg(list, current, attr) {
    return '<nav class="dm-seg flex-wrap">' + list.map(function (t) { return '<a href="#" data-' + attr + '="' + esc(t[0]) + '"' + (t[0] === current ? ' aria-current="true"' : "") + ">" + t[1] + (t[2] != null ? ' <span class="dm-num font-semibold">' + nf.format(t[2]) + "</span>" : "") + "</a>"; }).join("") + "</nav>";
  }
  function branchNames() { return ((M.snapshot() || {}).branches || []).map(function (b) { return b.name; }).filter(function (n, i, a) { return a.indexOf(n) === i; }).join(" · "); }

  // One screen: a section element, drawn from the copy; while open and online the copy is fetched again every minute.
  function page(id, dock, draw) {
    var st = { sel: null, tab: null, timer: null, draw: function () { draw(st); } };
    var sec = document.createElement("section"); sec.id = id; sec.hidden = true;
    var anchor = $("v-record"); anchor.parentNode.insertBefore(sec, anchor.nextSibling);
    M.addViews([id], dock);
    st.show = function () {
      M.back(st.show); M.panel(false);
      M.show(id); draw(st);
      if (!M.snapshot() || online()) M.refreshCopy().then(function () { if (!$(id).hidden) draw(st); }).catch(function () {});
      clearInterval(st.timer);
      st.timer = setInterval(function () {
        if ($(id).hidden) { clearInterval(st.timer); return; }
        if (!online() || ($(id).contains(document.activeElement) && document.activeElement !== document.body)) return;
        M.refreshCopy().then(function () { if (!$(id).hidden) draw(st); }).catch(function () {});
      }, 60000);
    };
    st.el = sec;
    return st;
  }
  function wire(v, st) {
    Array.prototype.forEach.call(v.querySelectorAll("[data-sel]"), function (a) { a.addEventListener("click", function (e) { e.preventDefault(); st.sel = a.dataset.sel; st.draw(); }); });
    Array.prototype.forEach.call(v.querySelectorAll("[data-tab]"), function (a) { a.addEventListener("click", function (e) { e.preventDefault(); st.tab = a.dataset.tab; st.sel = null; st.draw(); }); });
    Array.prototype.forEach.call(v.querySelectorAll("[data-patient]"), function (a) { a.addEventListener("click", function (e) { e.preventDefault(); M.pages.showRecord(a.dataset.patient, "overview"); }); });
  }
  function bars(n, of) { var h = ""; for (var i = 1; i <= of; i++) h += '<span class="h-1 flex-1 rounded-full ' + (i <= n ? "bg-[var(--accent)]" : "bg-[var(--dm-line)]") + '"></span>'; return '<span class="mt-1 flex gap-1" aria-hidden="true">' + h + "</span>"; }
  function steps(labels, at) {
    return '<ol class="mt-5 grid gap-2" style="grid-template-columns:repeat(' + labels.length + ',minmax(0,1fr))">' + labels.map(function (l, i) {
      var on = i + 1 <= at, cur = i + 1 === at;
      return '<li class="text-center text-xs"' + (cur ? ' aria-current="step"' : "") + '><span class="mx-auto mb-1.5 grid size-7 place-items-center rounded-full font-bold ' + (on ? "bg-[var(--accent)] text-[var(--accent-fg)]" : "bg-[var(--dm-sunk)] text-[var(--dm-faint)]") + '">' + (i + 1) + '</span><span class="' + (cur ? "font-semibold" : "dm-muted") + '">' + l + "</span></li>";
    }).join("") + "</ol>";
  }
  function facts(list) { return '<dl class="mt-5 grid gap-3 rounded-xl bg-[var(--dm-hover)] p-3.5 text-sm sm:grid-cols-2">' + list.map(function (f) { return '<div><dt class="dm-muted">' + f[0] + '</dt><dd class="font-medium">' + f[1] + "</dd></div>"; }).join("") + "</dl>"; }
  function detailHead(ic, title, sub, right) {
    return '<div class="flex flex-wrap items-center gap-3"><span class="grid size-10 place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-ink)]">' + icon(ic + "-regular", 20) + '</span><div class="min-w-[10rem] flex-1"><h2 class="font-semibold"><bdi>' + esc(title) + '</bdi></h2><p class="dm-muted text-sm">' + sub + "</p></div>" + (right || "") + "</div>";
  }
  function who(p, id) { return (id ? '<a href="#" class="hover:underline" data-patient="' + esc(id) + '"><bdi>' + esc(p.name || "مريض") + "</bdi></a>" : "<bdi>" + esc(p.name || "مريض") + "</bdi>") + ' · <span class="dm-num" dir="ltr">#' + esc(p.mrn || "—") + "</span>"; }
  function actsBox(v, list) {
    var box = v.querySelector("[data-acts]");
    if (!box) return;
    A.dress(list, null, "dm-btn dm-btn-primary").forEach(function (b, i) { if (i) b.className = "dm-btn dm-btn-quiet"; if (b.classList.contains("sx-badge")) b.className = "dm-pill " + tone.warn; box.appendChild(b); });
    if (!box.firstChild) box.parentNode.removeChild(box);
  }
  function masterDetail(listHtml, detailHtml) {
    return '<div class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]"><div class="min-w-0">' + listHtml + "</div>" + detailHtml + "</div>";
  }
  function row(id, on, top, line, progress) {
    return '<li><a href="#" data-sel="' + esc(id) + '"' + (on ? ' aria-current="true"' : "") + ' class="dm-row flex w-full flex-col gap-1 p-3.5 text-start text-sm aria-[current=true]:bg-[var(--accent-soft)]"><span class="flex w-full items-center gap-2">' + top + "</span><span>" + line + "</span>" + (progress || "") + "</a></li>";
  }
  var emptyCopy = "لا توجد نسخة محفوظة على هذا الكمبيوتر بعد.";

  // ------------------------------------------------------------------------------------------------ Laboratory (المختبر)
  var LAB_STEPS = ["مطلوب", "سُحبت العينة", "قيد التحليل", "معتمد"], LAB_AT = { collected: 2, in_analysis: 3, resulted: 3 };
  var LAB_WORD = { collected: "سُحبت العينة", in_analysis: "قيد التحليل", resulted: "أولية" };
  function drawLab(st) {
    var v = st.el, all = D.samples(), html = '<div class="sx-dm">' + head("التشخيص", "المختبر", "طلبات التحاليل حسب الفئة: مطلوب ← سُحبت العينة ← قيد التحليل ← معتمد. النتائج أولية حتى تُعتمد.", online());
    if (!M.snapshot()) { v.innerHTML = html + A.emptyPanel("lab", emptyCopy, "sx-panel") + "</div>"; return; }
    var cur = all.filter(function (x) { return x.s.specimenId === st.sel; })[0] || all[0];
    var list = '<div class="mb-3 flex flex-wrap items-center justify-between gap-2">' + seg([["all", "الكل"]], "all", "tab") + '<span class="dm-muted text-sm"><bdi>' + esc(branchNames()) + "</bdi> · " + nf.format(all.length) + " طلبًا مفتوحًا</span></div>";
    list += !all.length ? A.emptyPanel("lab", "لا توجد عينات بانتظار النتائج في النسخة المحفوظة.") : '<ul class="dm-panel divide-y divide-[var(--dm-line)]">' + all.map(function (x) {
      var s = x.s, p = pt(s.patientId), done = D.labDone(s.specimenId);
      return row(s.specimenId, x === cur, '<span class="dm-num font-semibold" dir="ltr">LAB-' + esc(s.accession) + '</span><span class="ms-auto ' + (done ? "text-[var(--dm-ok)]" : "dm-muted") + '">' + (done ? "أُدخلت هنا" : LAB_WORD[s.status] || "") + "</span>",
        "<bdi>" + esc(p.name || "مريض") + '</bdi> · <span class="dm-muted"><bdi>' + esc(s.test) + "</bdi></span>", bars(done ? 3 : LAB_AT[s.status] || 2, 4));
    }).join("") + "</ul>";
    var det = "";
    if (cur) {
      var s = cur.s, p = pt(s.patientId), al = D.allergy(p), res = (s.analytes || []).filter(function (a) { return a.value != null && a.value !== ""; });
      det = '<section class="dm-panel p-5">' + detailHead("lab", s.test, who(p, s.patientId) + ' · <span class="dm-num" dir="ltr">LAB-' + esc(s.accession) + "</span>", al ? pill(tone.crit, esc(al)) : "")
        + steps(LAB_STEPS, LAB_AT[s.status] || 2) + facts([["رقم العينة", '<span class="dm-num" dir="ltr">' + esc(s.accession) + "</span>"], ["وقت سحب العينة", esc(when(s.collectedAt))], ["الفرع", "<bdi>" + esc(cur.branch) + "</bdi>"]])
        + '<h3 class="mt-5 flex items-center gap-2 font-semibold">النتائج</h3>'
        + (res.length ? '<div class="mt-2 overflow-x-auto"><table class="w-full text-sm"><thead><tr class="dm-muted text-xs"><th class="p-2 text-start font-semibold">التحليل</th><th class="p-2 text-start font-semibold">النتيجة</th><th class="p-2 text-start font-semibold">المرجع</th></tr></thead><tbody>' + res.map(function (a) {
          var n = Number(a.value), out = a.kind === "numeric" && Number.isFinite(n) && ((a.refHigh != null && n > a.refHigh) || (a.refLow != null && n < a.refLow));
          return '<tr class="border-t border-[var(--dm-line)]"><td class="p-2"><bdi>' + esc(a.name) + '</bdi></td><td class="dm-num p-2 font-semibold ' + (out ? "text-[var(--dm-crit)]" : "") + '" dir="ltr">' + esc(a.value) + (a.unit ? " " + esc(a.unit) : "") + '</td><td class="dm-muted dm-num p-2" dir="ltr">' + esc(a.refText || (a.refLow != null || a.refHigh != null ? (a.refLow != null ? a.refLow : "") + "–" + (a.refHigh != null ? a.refHigh : "") : "")) + "</td></tr>";
        }).join("") + "</tbody></table></div>" : '<p class="dm-muted mt-2 text-sm">لم تُدخل نتائج بعد.</p>')
        + '<div class="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-[var(--dm-line)] pt-4" data-acts="1"></div></section>';
    } else det = '<section class="dm-panel p-5">' + U.empty("lab", "اختر طلبًا من القائمة.") + "</section>";
    v.innerHTML = html + masterDetail(list, det) + "</div>";
    if (cur && !D.labDone(cur.s.specimenId)) { var b = M.action("إدخال النتائج", function () { D.openResults(cur, pt(cur.s.patientId)); }, "lab"); actsBox(v, [b]); } else actsBox(v, []);
    wire(v, st);
  }
  var lab = page("v-lab2", "d-lab", drawLab);

  // ------------------------------------------------------------------------------------------------ Pharmacy (الصيدلية)
  function drawPharmacy(st) {
    var v = st.el, all = D.rxQueue(), html = '<div class="sx-dm">' + head("الصيدلية والمخزون", "الصيدلية", "الأدوية ومخزون الفرع، والدفعات حسب الأقرب انتهاءً، والوصفات بانتظار الصرف.", online());
    if (!M.snapshot()) { v.innerHTML = html + A.emptyPanel("pharmacy", emptyCopy, "sx-panel") + "</div>"; return; }
    var cur = all.filter(function (x) { return x.r.orderId === st.sel; })[0] || all[0];
    var list = '<div class="mb-3">' + seg([["queue", "بانتظار الصرف", all.length]], "queue", "tab") + '</div><p class="dm-muted mb-3 text-sm"><bdi>' + esc(branchNames()) + "</bdi></p>";
    list += !all.length ? A.emptyPanel("pharmacy", "لا توجد وصفات بانتظار الصرف في النسخة المحفوظة.") : '<ul class="dm-panel divide-y divide-[var(--dm-line)]">' + all.map(function (x) {
      var r = x.r, p = pt(r.patientId), done = D.rxDone(r.orderId);
      return row(r.orderId, x === cur, '<span class="font-semibold"><bdi>' + esc(r.medicine.split(" · ")[0]) + "</bdi></span>" + prio(r.priority) + (r.controlled ? pill(tone.warn, "مراقب") : "") + '<span class="ms-auto ' + (done ? "text-[var(--dm-ok)]" : "dm-muted dm-num") + '">' + (done ? "صُرفت هنا" : nf.format(r.quantity)) + "</span>",
        "<bdi>" + esc(p.name || "مريض") + '</bdi> · <span class="dm-muted">' + esc(when(r.orderedAt)) + "</span>");
    }).join("") + "</ul>";
    var det = "";
    if (cur) {
      var r = cur.r, p = pt(r.patientId), al = D.allergy(p), low = r.stock != null && r.stock < r.quantity;
      det = '<section class="dm-panel p-5">' + detailHead("pharmacy", r.medicine.split(" · ")[0], who(p, r.patientId), al ? pill(tone.crit, esc(al)) : prio(r.priority))
        + '<div class="mt-5 grid grid-cols-3 gap-3 rounded-2xl bg-[var(--dm-hover)] p-4 text-sm"><div><p class="dm-muted">الكمية</p><p class="dm-num text-lg font-semibold">' + nf.format(r.quantity) + '</p></div><div><p class="dm-muted">المتوفر</p><p class="dm-num text-lg font-semibold ' + (low ? "text-[var(--dm-warn)]" : "") + '">' + (r.stock != null ? nf.format(r.stock) : "—") + '</p></div><div><p class="dm-muted">الأولوية</p><p class="text-lg font-semibold">' + esc(D.PRIORITY[r.priority] || "") + "</p></div></div>"
        + facts([["الجرعة والطريقة والتكرار", "<bdi>" + esc(D.sig(r)) + "</bdi>"], ["وقت الوصفة", esc(when(r.orderedAt))], ["الوصفة", "<bdi>" + esc(r.medicine) + "</bdi>"], ["الفرع", "<bdi>" + esc(cur.branch) + "</bdi>"]])
        + '<div class="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-[var(--dm-line)] pt-4" data-acts="1"></div></section>';
    } else det = '<section class="dm-panel p-5">' + U.empty("pharmacy", "اختر وصفة من القائمة.") + "</section>";
    v.innerHTML = html + masterDetail(list, det) + "</div>";
    actsBox(v, cur ? D.rxActs(cur, pt(cur.r.patientId)) : []);
    wire(v, st);
  }
  var pharmacy = page("v-ph2", "d-ph", drawPharmacy);

  // ------------------------------------------------------------------------------------------------ Imaging (الأشعة)
  var IMG_TABS = [["requested", "طلبات جديدة"], ["scheduled", "مواعيد"], ["in_progress", "قيد التصوير"], ["awaiting_report", "بانتظار التقرير"]];
  function drawImaging(st) {
    var v = st.el, all = D.studies(), html = '<div class="sx-dm">' + head("التشخيص", "الأشعة", "قائمة عمل قسم الأشعة في الفرع: الطلبات الجديدة، والمواعيد، والفحوص الجارية، والتقارير بانتظار التوقيع.", online());
    if (!M.snapshot()) { v.innerHTML = html + A.emptyPanel("imaging", emptyCopy, "sx-panel") + "</div>"; return; }
    var tab = st.tab || (IMG_TABS.filter(function (t) { return all.some(function (x) { return x.s.status === t[0]; }); })[0] || IMG_TABS[0])[0];
    html += '<div class="mb-4 flex flex-wrap items-center justify-between gap-3">' + seg(IMG_TABS.map(function (t) { return [t[0], t[1], all.filter(function (x) { return x.s.status === t[0]; }).length]; }), tab, "tab") + '<span class="dm-muted text-sm"><bdi>' + esc(branchNames()) + "</bdi></span></div>";
    var list = all.filter(function (x) { return x.s.status === tab; });
    html += !list.length ? A.emptyPanel("imaging", "لا شيء في هذه القائمة في النسخة المحفوظة.") : '<ul class="space-y-2.5">' + list.map(function (x, i) {
      var s = x.s, p = pt(s.patientId);
      return '<li class="dm-panel flex flex-wrap items-center gap-3 p-3.5"><div class="min-w-[12rem] flex-1"><p class="font-semibold"><bdi>' + esc(s.study) + '</bdi></p><p class="dm-muted text-sm">' + who(p, s.patientId) + (s.accession ? ' · <span class="dm-num" dir="ltr">IMG-' + esc(s.accession) + "</span>" : "") + "</p></div>"
        + '<div class="flex flex-wrap items-center gap-1.5">' + (s.modality ? pill(tone.accent, esc(D.MODALITY[s.modality] || s.modality)) : "") + prio(s.priority) + '<span class="dm-muted dm-num text-xs">' + esc(s.scheduledAt ? "موعد " + A.time(s.scheduledAt) : "منذ " + A.time(s.orderedAt)) + "</span></div>"
        + '<div class="flex w-full flex-wrap justify-end gap-1.5" data-row="' + i + '"></div></li>';
    }).join("") + "</ul>";
    v.innerHTML = html + "</div>";
    A.fill(v, "[data-row]", function (box) { var x = list[Number(box.dataset.row)]; return A.dress(D.imgActs(x, pt(x.s.patientId)), null, "dm-btn dm-btn-quiet min-h-9"); });
    wire(v, st);
  }
  var imaging = page("v-img2", "d-img", drawImaging);

  // ------------------------------------------------------------------------------------------------ Blood bank (بنك الدم)
  var TX_STEPS = ["بانتظار الفحص الثاني", "فُحصت", "جارٍ", "انتهى"], TX_AT = { awaiting_second: 1, checked: 2, running: 3, completed: 4, stopped: 4 };
  function drawBlood(st) {
    var v = st.el, all = D.txList(), html = '<div class="sx-dm">' + head("التشخيص", "بنك الدم", "زمرة المريض وتحرّي الأضداد، ومخزون الأكياس وصلاحيتها، والتصالب والصرف والإعادة، والتحقق عند السرير بشخصين، وسجل النقل والتفاعلات.", online());
    html += '<div class="mb-4"><div class="sx-alert" data-tone="info" role="status"><div>النظام يرفض كل كيس غير متوافق أو منتهي الصلاحية أو بلا تصالب صالح، ويطلب شخصين مختلفين للتحقق عند السرير. التحقق البشري يبقى واجبًا في كل خطوة.</div></div></div>';
    if (!M.snapshot()) { v.innerHTML = html + A.emptyPanel("blood", emptyCopy, "sx-panel") + "</div>"; return; }
    html += '<div class="mb-4 flex flex-wrap items-center justify-between gap-3">' + seg([["tx", "النقل عند السرير", all.length]], "tx", "tab") + '<span class="dm-muted text-sm"><bdi>' + esc(branchNames()) + "</bdi></span></div>";
    var cur = all.filter(function (x) { return x.t.id === st.sel; })[0] || all[0];
    if (!all.length) { v.innerHTML = html + A.emptyPanel("blood", "لا توجد وحدات دم مصروفة لمرضى هذا الفرع في النسخة المحفوظة.") + "</div>"; return; }
    var list = '<ul class="dm-panel divide-y divide-[var(--dm-line)]">' + all.map(function (x) {
      var t = x.t, p = pt(t.patientId), s = D.txState(t);
      return row(t.id, x === cur, '<span class="dm-num font-semibold" dir="ltr">' + esc(t.unitNumber) + '</span><span class="dm-pill ' + tone.crit + ' dm-num" dir="ltr">' + esc(t.group) + '</span><span class="ms-auto dm-muted">' + esc(D.TX_STATUS[s] || s) + "</span>",
        "<bdi>" + esc(p.name || "مريض") + '</bdi> · <span class="dm-muted">' + esc(D.PRODUCT[t.product] || t.product) + "</span>", bars(TX_AT[s] || 1, 4));
    }).join("") + "</ul>";
    var t = cur.t, p = pt(t.patientId), s = D.txState(t), al = D.allergy(p);
    var det = '<section class="dm-panel p-5">' + detailHead("blood", D.PRODUCT[t.product] || t.product, who(p, t.patientId), al ? pill(tone.crit, esc(al)) : "")
      + steps(TX_STEPS, TX_AT[s] || 1) + facts([["رقم الكيس", '<span class="dm-num" dir="ltr">' + esc(t.unitNumber) + "</span>"], ["الزمرة", '<span class="dm-num" dir="ltr">' + esc(t.group) + "</span>"], ["بدأ", esc(when(t.startedAt))], ["الفرع", "<bdi>" + esc(cur.branch) + "</bdi>"]])
      + '<div class="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-[var(--dm-line)] pt-4" data-acts="1"></div></section>';
    v.innerHTML = html + masterDetail(list, det) + "</div>";
    actsBox(v, D.txActs(cur, p));
    wire(v, st);
  }
  var blood = page("v-bl2", "d-bl", drawBlood);

  // ------------------------------------------------------------------------------------------------ Stores (المخازن)
  function drawStores(st) {
    var v = st.el, snap = M.snapshot(), html = '<div class="sx-dm">' + head("الصيدلية والمخزون", "المخازن", "المستلزمات في المستودع الرئيسي ومستودعات الأقسام: المتوفر وحد إعادة الطلب، والاستلام والنقل والصرف، وكل حركة مسجّلة.", online());
    if (!snap) { v.innerHTML = html + A.emptyPanel("inventory", emptyCopy, "sx-panel") + "</div>"; return; }
    var stores = [], pos = [];
    (snap.branches || []).forEach(function (b) {
      var w = b.canWrite || {};
      if (w.stock) (b.stores || []).forEach(function (s) { stores.push({ b: b, s: s }); });
      if (w.receive) (b.supplies || []).forEach(function (o) { var open = o.lines.filter(function (l) { return D.received(l) < l.ordered; }); if (open.length) pos.push({ b: b, o: o, open: open }); });
    });
    var tab = st.tab && stores.some(function (x) { return x.s.id === st.tab; }) ? st.tab : (stores[0] && stores[0].s.id);
    var cur = stores.filter(function (x) { return x.s.id === tab; })[0];
    var main = "";
    if (stores.length) {
      main += '<div class="mb-4 flex flex-wrap items-center justify-between gap-3">' + seg(stores.map(function (x) { return [x.s.id, "<bdi>" + esc(x.s.name) + "</bdi>"]; }), tab, "tab") + "</div>";
      main += '<div class="dm-panel mt-3 overflow-x-auto"><table class="w-full min-w-[520px] text-sm"><thead><tr class="dm-muted text-xs"><th class="p-3 text-start font-semibold">الصنف</th><th class="p-3 text-end font-semibold">المتوفر</th><th class="p-3 text-end font-semibold">الحالة</th><th class="p-3"></th></tr></thead><tbody>' + cur.s.items.map(function (it, i) {
        var q = D.onHand(cur.s, it);
        return '<tr class="dm-row border-t border-[var(--dm-line)]"><td class="p-3 font-medium"><bdi>' + esc(it.name) + '</bdi></td><td class="dm-num p-3 text-end font-semibold">' + nf.format(q) + ' <span class="dm-muted text-xs font-normal"><bdi>' + esc(D.unitOf(it.unit)) + '</bdi></span></td><td class="p-3 text-end">' + pill(q > 0 ? tone.ok : tone.crit, q > 0 ? "جيد" : "نفد") + '</td><td class="p-2 text-end" data-issue="' + i + '"></td></tr>';
      }).join("") + (!cur.s.items.length ? '<tr><td colspan="4" class="dm-muted py-4 text-center">لا يوجد مخزون مسجّل في هذا المخزن.</td></tr>' : "") + "</tbody></table></div>";
    } else main += A.emptyPanel("inventory", "لا مخازن يمكنك الصرف منها في النسخة المحفوظة.");
    var side = '<section class="dm-panel p-4"><h2 class="mb-2 flex items-center gap-2 font-semibold">' + icon("inventory-regular", 18) + "أوامر شراء بانتظار الاستلام</h2>"
      + (!pos.length ? '<p class="dm-muted text-sm">لا توجد توريدات بانتظار الاستلام.</p>' : '<ul class="divide-y divide-[var(--dm-line)]">' + pos.map(function (x, i) {
        return '<li class="py-2.5 text-sm"><p class="font-medium"><span class="dm-num" dir="ltr">PO-' + esc(x.o.number) + "</span> · <bdi>" + esc(x.o.supplier) + '</bdi></p><p class="dm-muted text-xs"><bdi>' + esc(x.o.store) + "</bdi>" + (x.o.sentAt ? " · " + esc(when(x.o.sentAt)) : "") + '</p><p class="dm-muted text-xs">' + x.open.map(function (l) { return "<bdi>" + esc(l.name) + '</bdi> <span class="dm-num" dir="ltr">' + D.received(l) + "/" + l.ordered + "</span>"; }).join(" · ") + '</p><div class="mt-1.5 flex justify-end" data-po="' + i + '"></div></li>';
      }).join("") + "</ul>") + "</section>";
    v.innerHTML = html + '<div class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]" style="grid-template-columns:minmax(0,1.6fr) minmax(0,1fr)"><div class="min-w-0">' + main + "</div><div>" + side + "</div></div></div>";
    if (cur) A.fill(v, "[data-issue]", function (box) { var it = cur.s.items[Number(box.dataset.issue)]; return A.dress([M.action("صرف", function () { D.openIssue(cur.b, cur.s, it); })], null, "dm-btn dm-btn-quiet min-h-9"); });
    A.fill(v, "[data-po]", function (box) { var x = pos[Number(box.dataset.po)]; return A.dress([M.action("استلام", function () { D.openRecv(x.b, x.o); }, "truck")], null, "dm-btn dm-btn-quiet min-h-9"); });
    wire(v, st);
  }
  var stores = page("v-st2", "d-st", drawStores);

  // The panel rows open these screens instead of the older lists (which stay for the forms they lead to).
  // ------------------------------------------------------------------------------------------------ Billing and cash (الفوترة والصندوق)
  // Online the side panel row opens the billing section itself (online.js); without the internet, the cashier's list from the copy.
  function drawCash(st) {
    var v = st.el, all = D.cashList(), html = '<div class="sx-dm">' + head("المالية", "الفوترة والصندوق", "فواتير الزيارات في هذا الفرع: بنودها وأسعارها، ثم الإصدار وتسجيل الدفع.", false);
    if (!M.snapshot()) { v.innerHTML = html + A.emptyPanel("billing", emptyCopy, "sx-panel") + "</div>"; return; }
    html += '<div class="mb-4 flex flex-wrap items-center justify-between gap-3">' + seg([["open", "الفواتير المفتوحة", all.filter(function (x) { return x.left > 0; }).length]], "open", "tab") + '<span class="dm-muted text-sm"><bdi>' + esc(branchNames()) + "</bdi></span></div>";
    html += !all.length ? A.emptyPanel("billing", "لا توجد فواتير بانتظار الدفع في النسخة المحفوظة.") : '<div class="dm-panel overflow-x-auto"><table class="w-full min-w-[520px] text-sm"><thead><tr class="dm-muted text-xs"><th class="p-3 text-start font-semibold">الفاتورة</th><th class="p-3 text-start font-semibold">المريض</th><th class="p-3 text-end font-semibold">الإجمالي</th><th class="p-3 text-end font-semibold">المتبقي</th><th class="p-3 text-end font-semibold">الحالة</th><th class="p-3"></th></tr></thead><tbody>' + all.map(function (c, i) {
      return '<tr class="dm-row border-t border-[var(--dm-line)]"><td class="dm-num p-3 font-semibold" dir="ltr">INV-' + esc(c.x.number) + '</td><td class="p-3">' + who(c.p, c.x.patientId) + '</td><td class="dm-num p-3 text-end" dir="ltr">' + esc(D.money(c.x.total, c.x.currency)) + '</td><td class="dm-num p-3 text-end font-semibold" dir="ltr">' + esc(D.money(c.left, c.x.currency)) + '</td><td class="p-3 text-end">'
        + (c.left > 0 ? pill(tone.warn, "غير مسددة") : pill(tone.ok, "دُفعت هنا")) + '</td><td class="p-2 text-end" data-pay="' + i + '"></td></tr>';
    }).join("") + "</tbody></table></div>";
    v.innerHTML = html + "</div>";
    A.fill(v, "[data-pay]", function (box) { var c = all[Number(box.dataset.pay)]; return c.left > 0 ? A.dress([M.action("تسجيل دفعة", function () { D.openPay(c.b, c.x, c.p); }, "cash")], null, "dm-btn dm-btn-quiet min-h-9") : []; });
    wire(v, st);
  }
  var cash = page("v-cash2", "d-cash", drawCash);
  function showCash() {
    if (online() && M.online && M.navKeys().indexOf("billing") >= 0) { M.panel(false); M.online.open("billing"); return; }
    cash.show();
  }

  M.pages.diag = { cash: showCash, lab: lab.show, pharmacy: pharmacy.show, imaging: imaging.show, blood: blood.show, stores: stores.show };
  M.pages.showLab = lab.show; M.pages.showPharmacy = pharmacy.show; M.pages.showImaging = imaging.show; M.pages.showBlood = blood.show; M.pages.showStores = stores.show;
})();
