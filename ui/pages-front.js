// The website's front-desk and clinical pages drawn by the app (owner, Dec 6): appointments and the waiting queue, visits, the
// clinical records desk, and orders and results, with the same markup and words as the website
// (apps/hospital/src/app/[locale]/(system)/(app)/{appointments,visits,clinical,orders}). Online the data comes from the hospital
// (GET /api/sync/v1/online/<page>) every 30 seconds; offline appointments and visits are drawn from the copy on this computer.
// The buttons are the app's own steps (check-in, no-show, cancel, vitals, note, order…), which work with and without the internet;
// signing notes and marking results reviewed stay on the website.
(function () {
  "use strict";
  var M = window.MED;
  if (!M || !M.ui || !M.acute) return;
  var U = M.ui, A = M.acute, esc = U.esc, icon = U.icon, nf = U.nf, tone = A.tone, pill = A.pill;
  function $(id) { return document.getElementById(id); }
  function head(eyebrow, title, lead, online) {
    return '<div><div class="sx-page-h"><div class="min-w-0"><p class="sx-eyebrow">' + eyebrow + '</p><h1 class="sx-h1">' + title + '</h1><p class="sx-lead">' + lead + '</p></div><div class="flex flex-wrap items-center gap-2">' + U.live(online) + "</div></div></div>";
  }
  function snapBranches() { return (M.snapshot() || {}).branches || []; }
  function link(id, name, cls) { return A.patientLink(id, name, cls || "font-semibold hover:underline"); }
  function wireQ(v, st, key) {
    Array.prototype.forEach.call(v.querySelectorAll("[data-q]"), function (a) {
      a.addEventListener("click", function (e) { e.preventDefault(); var kv = a.dataset.q.split("="); st.query[kv[0]] = kv[1]; if (key && kv[0] !== key) delete st.query[key]; st.show(); });
    });
  }
  function openRecordBtn(patientId, label, cls) {
    var b = document.createElement("button"); b.type = "button"; b.className = cls || "dm-btn dm-btn-quiet min-h-9"; b.textContent = label;
    b.addEventListener("click", function () { M.pages.showRecord(patientId, "overview"); });
    return b;
  }
  var onlineOnly = "هذه الصفحة تُقرأ من المستشفى مع الاتصال فقط. خطوات المريض نفسها (الملاحظة، الطلب، العلامات الحيوية) تعمل من ملفه دون اتصال.";

  // ------------------------------------------------------------------------------------------------ Appointments (المواعيد والانتظار)
  var APPT_TONE = { booked: "accent", checked_in: "ok", completed: "neutral", cancelled: "neutral", no_show: "warn" };
  var T_TONE = { waiting: "accent", called: "warn", in_consultation: "ok", done: "neutral", left: "neutral" };
  var APPT_WORD = { booked: "محجوز", checked_in: "وصل", completed: "اكتمل", cancelled: "ملغى", no_show: "لم يحضر" };
  function drawAppts(d, online) {
    var v = $("v-appt"), html = '<div class="sx-dm">' + head("الاستقبال والمرضى", "المواعيد والانتظار", "احجز موعدًا في ثلاث خطوات، وسجّل وصول المريض فيدخل قائمة الانتظار وتُفتح زيارته.", online);
    if (d.allowed === false) { v.innerHTML = html + A.emptyPanel("lock", d.reason, "sx-panel") + "</div>"; return; }
    if (d.failed) html += A.alertBox("لم نتمكن من الوصول إلى قاعدة بيانات المستشفى الآن. حاول مجددًا بعد قليل.");
    if (!d.branch) { v.innerHTML = html + A.emptyPanel("calendar", d.empty || "لا يوجد فرع بعد.", "sx-panel") + "</div>"; return; }
    html += '<div class="mb-4 flex flex-wrap items-center justify-between gap-3"><nav class="flex gap-1">' + (d.tabs || []).map(function (t) {
      return '<a href="#" class="dm-tab" data-q="tab=' + t[0] + '"' + (d.tab === t[0] ? ' aria-current="page"' : "") + ">" + esc(t[1]) + (t[2] ? '<span class="dm-num ms-1.5 rounded-full bg-[var(--accent-soft)] px-1.5 text-xs">' + nf.format(t[2]) + "</span>" : "") + "</a>";
    }).join("") + "</nav>" + A.branchNav(d) + "</div>";
    if (d.tab === "queue") {
      html += '<section class="dm-panel p-2 sm:p-3">' + (!d.tickets.length ? U.empty("users", esc(d.emptyQueue)) : '<ul class="divide-y divide-[var(--dm-line)]">' + d.tickets.map(function (k) {
        return '<li class="grid grid-cols-[56px_1fr] gap-x-3 gap-y-2 px-2 py-3 sm:grid-cols-[72px_1fr_auto] sm:items-center"><div class="grid size-14 place-items-center rounded-2xl bg-[var(--dm-sunk)] text-center"><span class="dm-num text-xl font-bold">' + esc(k.number) + '</span></div><div class="min-w-0"><div class="flex flex-wrap items-center gap-2">' + link(k.patientId, k.name)
          + ' <span class="dm-muted dm-num text-sm" dir="ltr">#' + esc(k.mrn) + "</span>" + U.badge(T_TONE[k.status] || "neutral", esc(k.statusText), true) + (k.urgent ? U.badge("crit", esc(k.urgent)) : "") + '</div><p class="dm-muted text-sm"><bdi>' + esc(k.service) + '</bdi> · <span class="dm-num" dir="ltr">' + esc(k.arrived) + "</span></p></div><div></div></li>";
      }).join("") + "</ul>") + "</section>";
    } else {
      if (d.strip) html += '<nav class="mb-4 flex items-center gap-2"><a href="#" class="sx-cal-nav" data-q="d=' + esc(d.prev) + '" aria-label="الأسبوع السابق">' + icon("caretleft-regular", 16).replace("<svg", '<svg class="sx-flip"') + '</a><div class="grid flex-1 grid-cols-7 gap-2">' + d.strip.map(function (x) {
        return '<a href="#" data-q="d=' + esc(x.day) + '"' + (x.day === d.day ? ' aria-current="date"' : "") + ' class="dm-panel dm-row flex flex-col items-center gap-0.5 px-1 py-2.5 aria-[current=date]:border-[var(--accent)] aria-[current=date]:bg-[var(--accent-soft)]"><span class="text-[11px] font-semibold uppercase text-[var(--dm-muted)]">' + esc(x.top) + '</span><span class="dm-num text-lg font-semibold">' + esc(x.n) + '</span><span class="text-[11px] text-[var(--dm-muted)]">' + esc(x.month) + "</span></a>";
      }).join("") + '</div><a href="#" class="sx-cal-nav" data-q="d=' + esc(d.next) + '" aria-label="الأسبوع التالي">' + icon("caret-regular", 16).replace("<svg", '<svg class="sx-flip"') + "</a></nav>";
      html += '<section class="dm-panel p-2 sm:p-3"><div class="flex items-center justify-between px-2 pb-2 pt-1"><h2 class="font-semibold">' + esc(d.dayTitle || "") + '</h2><span class="dm-muted text-sm">' + esc(d.count || "") + "</span></div>"
        + (!d.appointments.length ? U.empty("calendar", esc(d.empty)) : '<ul class="divide-y divide-[var(--dm-line)]">' + d.appointments.map(function (a) {
          return '<li class="grid grid-cols-[64px_1fr] gap-x-3 gap-y-2 px-2 py-3 sm:grid-cols-[84px_1fr_auto] sm:items-center"><div class="dm-num text-lg font-semibold"><span dir="ltr">' + esc(a.start) + '</span><span class="dm-muted block text-xs font-normal" dir="ltr">' + esc(a.end || "") + '</span></div><div class="min-w-0"><div class="flex flex-wrap items-center gap-2">' + link(a.patientId, a.name)
            + ' <span class="dm-muted dm-num text-sm" dir="ltr">#' + esc(a.mrn) + "</span>" + U.badge(APPT_TONE[a.status] || "neutral", esc(a.statusText), true) + '</div><p class="dm-muted truncate text-sm">' + a.sub.map(function (x) { return "<bdi>" + esc(x) + "</bdi>"; }).join(" · ") + '</p></div><div class="col-span-2 flex flex-wrap gap-1.5 sm:col-span-1" data-appt="' + esc(a.id) + '" data-enc="' + esc(a.encounterId || "") + '" data-p="' + esc(a.patientId) + '"></div></li>';
        }).join("") + "</ul>") + "</section>";
    }
    v.innerHTML = html + "</div>";
    A.fill(v, "[data-appt]", function (box) {
      var acts = A.dress(M.apptActs(box.dataset.appt, function () { appts.show(); }), { "تسجيل وصول": "تسجيل الوصول", "غياب": "لم يحضر", "إلغاء": "إلغاء الموعد" });
      if (!acts.length && box.dataset.enc) acts = [openRecordBtn(box.dataset.p, d.openVisit || "فتح الزيارة")];
      return acts;
    });
    wireQ(v, appts); A.wireCommon(v, appts, function () { appts.show(); });
  }
  function offlineAppts() {
    var bs = snapBranches(), b = bs.filter(function (x) { return x.id === appts.query.b; })[0] || bs[0];
    if (!b) { drawAppts({ allowed: true, branch: null, empty: "لا توجد نسخة محفوظة على هذا الكمبيوتر بعد." }, false); return; }
    var list = (b.appointments || []).map(function (a) {
      var p = A.pt(a.patientId);
      return { id: a.id, patientId: a.patientId, name: p.name || "مريض", mrn: p.mrn || "", start: A.time(a.startsAt), end: "", status: a.status, statusText: APPT_WORD[a.status] || a.status, sub: [a.service].filter(Boolean), encounterId: a.encounterId };
    });
    drawAppts({ allowed: true, branches: bs.map(function (x) { return { id: x.id, name: x.name }; }), branch: { id: b.id, name: b.name }, tab: "schedule", tabs: [["schedule", "جدول اليوم", 0]],
      dayTitle: new Intl.DateTimeFormat("ar-u-nu-latn", { weekday: "long", day: "numeric", month: "long" }).format(new Date()), count: list.length + " موعد في النسخة المحفوظة", empty: "لا مواعيد في النسخة المحفوظة.", appointments: list }, false);
  }
  var appts = A.screen("v-appt", "d-appt", "appointments", offlineAppts, drawAppts);

  // ------------------------------------------------------------------------------------------------ Visits (الزيارات)
  var KIND_TONE = { emergency: "crit", inpatient: "warn", outpatient: "neutral" };
  function drawVisits(d, online) {
    var v = $("v-visits2"), html = head("الرعاية السريرية", "الزيارات", "كل زيارة تبدأ مفتوحة، وتُغلق بملخص بعد انتهاء طلباتها.", online);
    if (d.allowed === false) { v.innerHTML = html + '<div class="sx-panel">' + U.empty("lock", esc(d.reason)) + "</div>"; return; }
    var w = d.words;
    html += '<section class="sx-panel"><div class="sx-toolbar"><nav class="sx-tabs">' + w.tabs.map(function (t) { return '<a href="#" class="sx-tab" data-q="status=' + t[0] + '"' + (t[0] === d.status ? ' aria-current="page"' : "") + ">" + esc(t[1]) + "</a>"; }).join("")
      + '</nav><nav class="sx-tabs">' + w.kinds.map(function (t) { return '<a href="#" class="sx-tab" data-q="kind=' + t[0] + '"' + (t[0] === d.kind ? ' aria-current="page"' : "") + ">" + esc(t[1]) + "</a>"; }).join("")
      + '</nav><span class="ms-auto text-[13px] text-[color:var(--lp-muted)]" role="status">' + esc(d.count || "") + "</span></div>";
    if (d.failed) html += '<div class="p-4">' + A.alertBox("لم نتمكن من الوصول إلى قاعدة بيانات المستشفى الآن. حاول مجددًا بعد قليل.") + "</div>";
    else if (!d.rows.length) html += U.empty("visits", esc(w.empty));
    else html += '<div class="sx-table-wrap"><table class="sx-table"><thead><tr>' + w.head.map(function (h) { return '<th scope="col">' + esc(h) + "</th>"; }).join("") + '<th scope="col"><span class="sr-only">الخطوات</span></th></tr></thead><tbody>' + d.rows.map(function (e) {
      return '<tr><td><a href="#" class="sx-rowlink" data-patient="' + esc(e.patientId) + '"><span class="sx-mono" dir="ltr">#' + esc(e.number) + '</span></a></td><td><a href="#" class="relative z-[1] font-medium hover:underline" data-patient="' + esc(e.patientId) + '"><bdi>' + esc(e.name) + '</bdi></a><span class="ms-2 sx-mono text-[12.5px] text-[color:var(--lp-muted)]" dir="ltr">#' + esc(e.mrn) + "</span></td>"
        + "<td>" + U.badge(KIND_TONE[e.kind] || "neutral", esc(e.kindText)) + '</td><td class="sx-cell-muted max-w-[320px]"><bdi>' + esc(e.reason || "") + '</bdi></td><td class="sx-cell-muted whitespace-nowrap">' + esc(e.started || "") + "</td><td>" + U.badge(e.status === "open" ? "ok" : "neutral", esc(e.statusText), e.status === "open") + '</td><td class="sx-cell-act"><div class="flex flex-wrap justify-end gap-1.5" data-enc="' + esc(e.id) + '"></div></td></tr>';
    }).join("") + "</tbody></table></div>";
    v.innerHTML = html + "</section>";
    A.fill(v, "[data-enc]", function (box) { return A.dress(M.actsFor(box.dataset.enc, function () { visits.show(); }), { "علامات حيوية": "علامات حيوية", "ملاحظة": "ملاحظة", "طلب": "طلب" }, "sx-btn sx-btn-sm sx-btn-ghost"); });
    wireQ(v, visits); A.wireCommon(v, visits, function () { visits.show(); });
  }
  function offlineVisits() {
    var KIND = { emergency: "طوارئ", inpatient: "تنويم", outpatient: "عيادات خارجية" };
    var list = M.rows().filter(function (r) { return r.encounterId; }).map(function (r, i) {
      var p = A.pt(r.patientId), k = r.ed ? "emergency" : r.inp ? "inpatient" : "outpatient";
      return { id: r.encounterId, number: i + 1, patientId: r.patientId, name: p.name || "مريض", mrn: p.mrn || "", kind: k, kindText: KIND[k], reason: (r.inp && r.inp.reason) || (r.ed && r.ed.complaint) || r.where, started: r.inp ? A.time(r.inp.admittedAt) : "", status: "open", statusText: "مفتوحة" };
    });
    drawVisits({ allowed: true, status: "open", kind: "all", count: list.length + " زيارة في النسخة المحفوظة", rows: list,
      words: { tabs: [["open", "المفتوحة"]], kinds: [["all", "كل الأنواع"]], head: ["رقم الزيارة", "المريض", "النوع", "سبب الزيارة", "البدء", "الحالة"], empty: "لا زيارات في النسخة المحفوظة." } }, false);
  }
  var visits = A.screen("v-visits2", "d-visits", "visits", offlineVisits, drawVisits);

  // ------------------------------------------------------------------------------------------------ Clinical records (السجلات السريرية)
  var VTONE = { emergency: tone.crit, inpatient: tone.warn, outpatient: tone.accent };
  function drawClinical(d, online) {
    var v = $("v-clin"), html = '<div class="sx-dm">' + head("الرعاية السريرية", "السجلات السريرية", "ملاحظاتك غير الموقّعة، والزيارات المفتوحة التي لا تحمل ملاحظة موقّعة بعد، وما وُقّع مؤخرًا في الفرع.", online);
    if (d.offline) { v.innerHTML = html + A.emptyPanel("record", onlineOnly, "sx-panel") + "</div>"; return; }
    if (d.allowed === false) { v.innerHTML = html + A.emptyPanel("lock", d.reason, "sx-panel") + "</div>"; return; }
    if (d.failed) html += A.alertBox("لم نتمكن من الوصول إلى قاعدة بيانات المستشفى الآن. حاول مجددًا بعد قليل.");
    if (!d.branch) { v.innerHTML = html + A.emptyPanel("record", d.empty || "لا يوجد فرع بعد.", "sx-panel") + "</div>"; return; }
    html += '<div class="mb-4 flex flex-wrap items-center justify-between gap-3"><nav class="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">' + d.tabs.map(function (k) {
      return '<a href="#" class="dm-tab" data-q="tab=' + k.key + '"' + (d.tab === k.key ? ' aria-current="page"' : "") + ">" + esc(k.label) + ' <span class="dm-num ms-1 font-semibold">' + nf.format(k.n) + "</span>" + (k.late ? '<span class="dm-pill ms-1.5 ' + tone.crit + '">' + nf.format(k.late) + " " + esc(d.late) + "</span>" : "") + "</a>";
    }).join("") + '</nav><div class="flex flex-wrap items-center gap-2">' + (d.tab === "signed" ? '<nav class="dm-seg">' + d.dayTabs.map(function (x) { return '<a href="#" data-q="n=' + x[0] + '"' + (x[0] === d.days ? ' aria-current="true"' : "") + ">" + esc(x[1]) + "</a>"; }).join("") + "</nav>" : "") + A.branchNav(d) + "</div></div>";
    if (d.tab !== "signed") html += '<p class="dm-muted mb-3 flex items-center gap-2 text-xs">' + icon("warning-regular", 14) + esc(d.lateHint) + "</p>";
    if (d.blocked) html += A.emptyPanel("lock", d.blocked);
    else if (!d.items.length) html += A.emptyPanel(d.tab === "visits" ? "stethoscope" : "record", d.empty);
    else html += '<ul class="dm-panel divide-y divide-[var(--dm-line)]">' + d.items.map(function (i, n) {
      return '<li class="flex flex-wrap items-start gap-3 p-4 text-sm"><div class="min-w-0 flex-1"><p class="flex flex-wrap items-center gap-x-2 gap-y-1">' + link(i.patientId, i.name) + (i.mrn !== null ? ' <span class="dm-muted dm-num text-xs" dir="ltr">#' + esc(i.mrn) + "</span>" : "")
        + pill(VTONE[i.visitKind] || tone.sunk, esc(i.visitKindText)) + '<span class="dm-muted text-xs">' + esc(i.visitNo) + "</span>" + (i.noteKind ? '<span class="dm-muted text-xs">· ' + esc(i.noteKind) + "</span>" : "") + (i.amended ? '<span class="dm-muted text-xs">· ' + esc(i.amended) + "</span>" : "") + "</p>"
        + '<p class="mt-1 ' + (d.tab === "visits" ? "" : "dm-muted line-clamp-2") + '"><bdi>' + esc(i.body || "") + '</bdi></p><p class="dm-muted mt-1 flex flex-wrap items-center gap-x-2 text-xs"><span class="' + (i.isLate ? "font-semibold text-[var(--dm-crit)]" : "") + '">' + esc(i.when) + (i.isLate ? " · " + esc(d.late) : "") + "</span>" + (i.myDraft ? pill(tone.warn, esc(i.myDraft)) : "") + '</p></div><div class="flex flex-wrap gap-1.5" data-item="' + n + '"></div></li>';
    }).join("") + "</ul>";
    v.innerHTML = html + "</div>";
    A.fill(v, "[data-item]", function (box) {
      var i = d.items[Number(box.dataset.item)], out = A.dress(M.actsFor(i.encounterId, function () { clinical.show(); }), { "ملاحظة": "ملاحظة" });
      if (i.patientId) out.push(openRecordBtn(i.patientId, d.openVisit));
      return out;
    });
    wireQ(v, clinical); A.wireCommon(v, clinical, function () { clinical.show(); });
  }
  var clinical = A.screen("v-clin", "d-clin", "clinical", function () { drawClinical({ offline: true }, false); }, drawClinical);

  // ------------------------------------------------------------------------------------------------ Orders and results (الطلبات والنتائج)
  var PR = { routine: tone.muted, urgent: tone.warn, stat: tone.crit };
  function drawOrders(d, online) {
    var v = $("v-orders"), html = '<div class="sx-dm">' + head("الرعاية السريرية", "الطلبات والنتائج", "النتائج المنتهية تنتظر أن يراها الطبيب، والطلبات المفتوحة مع مدة انتظارها. النتيجة غير الطبيعية تظهر أولًا، ولا تُغلق إلا بملاحظة علمًا قبل.", online);
    if (d.offline) { v.innerHTML = html + A.emptyPanel("orders", onlineOnly, "sx-panel") + "</div>"; return; }
    if (d.allowed === false) { v.innerHTML = html + A.emptyPanel("lock", d.reason, "sx-panel") + "</div>"; return; }
    if (d.failed) html += A.alertBox("لم نتمكن من الوصول إلى قاعدة بيانات المستشفى الآن. حاول مجددًا بعد قليل.");
    if (!d.branch) { v.innerHTML = html + A.emptyPanel("orders", d.empty || "لا يوجد فرع بعد.", "sx-panel") + "</div>"; return; }
    var w = d.words, c = d.counts;
    var cnt = function (n, crit) { return '<span class="dm-num ms-1.5 rounded-full px-1.5 text-xs ' + (crit ? "bg-[var(--dm-crit)] text-white" : "bg-[var(--dm-hover)]") + '" dir="ltr">' + n + "</span>"; };
    html += '<div class="mb-3 flex flex-wrap items-center justify-between gap-2"><nav class="dm-seg flex-wrap">' + w.tabs.map(function (t) {
      return '<a href="#" data-q="t=' + t[0] + '"' + (d.tab === t[0] ? ' aria-current="true"' : "") + ">" + esc(t[1]) + (t[0] === "review" ? cnt(c.toReview, c.abnormal) : t[0] === "open" ? cnt(c.open) : "") + "</a>";
    }).join("") + '</nav><div class="flex flex-wrap items-center gap-2"><nav class="dm-seg"><a href="#" data-q="s=mine"' + (d.mine ? ' aria-current="true"' : "") + ">" + esc(w.mine) + '</a><a href="#" data-q="s=all"' + (!d.mine ? ' aria-current="true"' : "") + ">" + esc(w.all) + "</a></nav>" + A.branchNav(d) + "</div></div>";
    html += '<nav class="dm-seg mb-4 flex-wrap"><a href="#" data-q="k="' + (!d.kind ? ' aria-current="true"' : "") + ">" + esc(w.anyKind) + "</a>" + w.kinds.map(function (k) { return '<a href="#" data-q="k=' + k[0] + '"' + (d.kind === k[0] ? ' aria-current="true"' : "") + ">" + esc(k[1]) + "</a>"; }).join("") + "</nav>";
    if (d.tab === "review" && w.abnormalN) html += '<p class="mb-3 flex items-center gap-2 text-sm font-medium text-[var(--dm-crit)]">' + icon("warning-fill", 16) + esc(w.abnormalN) + "</p>";
    if (d.tab === "open" && w.lateN) html += '<p class="mb-3 flex items-center gap-2 text-sm font-medium text-[var(--dm-warn)]">' + icon("warning-fill", 16) + esc(w.lateN) + "</p>";
    var tag = function (o) { return '<span class="dm-pill bg-[var(--dm-hover)] text-[var(--dm-muted)]">' + esc(o.kindText) + "</span>"; };
    if (d.tab === "open") {
      html += !d.orders.length ? A.emptyPanel("orders", w.empty) : '<ul class="dm-panel divide-y divide-[var(--dm-line)]">' + d.orders.map(function (o) {
        return '<li class="flex flex-wrap items-center gap-x-3 gap-y-1 p-3.5 text-sm"><span class="dm-num dm-muted w-20 shrink-0 text-xs" dir="ltr">#' + esc(o.number) + '</span><span class="min-w-[12rem] flex-1"><span class="font-medium"><bdi>' + esc(o.name) + '</bdi></span><span class="dm-muted"> · ' + A.patientLink(o.patientId, o.patient) + ' <span class="dm-num" dir="ltr">#' + esc(o.mrn) + "</span></span>" + (o.orderedBy ? '<span class="dm-muted block text-xs"><bdi>' + esc(o.orderedBy) + "</bdi></span>" : "") + "</span>"
          + tag(o) + (o.priority !== "routine" ? pill(PR[o.priority], esc(o.priorityText)) : "") + '<span class="flex items-center gap-1 text-xs ' + (o.late ? "font-semibold text-[var(--dm-warn)]" : "dm-muted") + '">' + esc(o.waited) + "</span></li>";
      }).join("") + "</ul>";
    } else if (!d.orders.length) html += A.emptyPanel("check", w.empty);
    else {
      var sel = d.orders.filter(function (o) { return o.id === orders.query.o; })[0] || d.orders[0];
      html += '<div class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]"><ul class="dm-panel h-fit divide-y divide-[var(--dm-line)]">' + d.orders.map(function (o) {
        return '<li><a href="#" data-q="o=' + esc(o.id) + '"' + (o === sel ? ' aria-current="true"' : "") + ' class="dm-row flex w-full flex-col gap-1 p-3.5 text-start text-sm aria-[current=true]:bg-[var(--accent-soft)]"><span class="flex w-full items-center gap-2"><span class="font-semibold"><bdi>' + esc(o.name) + "</bdi></span>" + (o.abnormal ? pill(tone.crit, esc(w.abnormal)) : "") + (o.priority !== "routine" ? pill(PR[o.priority], esc(o.priorityText)) : "") + '<span class="ms-auto">' + tag(o) + '</span></span><span class="dm-muted"><bdi>' + esc(o.patient) + '</bdi> · <span class="dm-num" dir="ltr">#' + esc(o.mrn) + "</span> · " + esc(o.at) + "</span></a></li>";
      }).join("") + "</ul>";
      html += '<section class="dm-panel h-fit p-5"><div class="flex flex-wrap items-start gap-3"><div class="min-w-[12rem] flex-1"><h2 class="text-lg font-semibold"><bdi>' + esc(sel.name) + '</bdi></h2><p class="dm-muted text-sm">' + A.patientLink(sel.patientId, sel.patient) + ' · <span class="dm-num" dir="ltr">#' + esc(sel.mrn) + '</span> · <span class="dm-num" dir="ltr">#' + esc(sel.number) + '</span></p><p class="dm-muted text-xs"><bdi>' + esc(sel.sub) + "</bdi></p></div>" + tag(sel) + "</div>"
        + (sel.values.length ? '<div class="mt-4 overflow-x-auto"><table class="w-full text-sm"><thead><tr class="dm-muted text-xs"><th class="py-1.5 text-start font-semibold">' + esc(w.result) + '</th><th class="py-1.5 text-end font-semibold"></th><th class="py-1.5 ps-4 text-end font-semibold">' + esc(w.reference) + "</th></tr></thead><tbody>" + sel.values.map(function (x) {
          return '<tr class="border-t border-[var(--dm-line)] ' + (x.flag ? "text-[var(--dm-crit)]" : "") + '"><td class="py-2"><bdi>' + esc(x.name) + '</bdi></td><td class="py-2 text-end font-semibold"><span class="dm-num" dir="ltr">' + esc(x.value) + "</span>" + (x.flag === "H" ? " ↑" : x.flag === "L" ? " ↓" : x.flag ? " !" : "") + '</td><td class="dm-muted dm-num py-2 ps-4 text-end text-xs"><bdi>' + esc(x.reference || "") + "</bdi></td></tr>";
        }).join("") + "</tbody></table></div>" : "")
        + (sel.performedNote ? '<div class="mt-4 rounded-xl bg-[var(--dm-hover)] p-3 text-sm"><p class="dm-muted text-xs">' + esc(w.done) + '</p><p class="mt-1"><bdi>' + esc(sel.performedNote) + "</bdi></p></div>" : "")
        + (sel.review ? '<div class="mt-4 rounded-xl bg-[var(--dm-ok-soft)] p-3 text-sm"><p class="flex items-center gap-2 font-medium text-[var(--dm-ok)]">' + icon("check-fill", 16) + "<bdi>" + esc(sel.review.text) + "</bdi></p>" + (sel.review.note ? '<p class="mt-1"><bdi>' + esc(sel.review.note) + "</bdi></p>" : "") + "</div>" : "")
        + '<div class="mt-5 flex flex-wrap items-center justify-end gap-2" data-sel="1"></div></section></div>';
    }
    if (w.window) html += '<p class="dm-muted mt-3 text-xs">' + esc(w.window) + "</p>";
    v.innerHTML = html + "</div>";
    var box = v.querySelector("[data-sel]");
    if (box && sel && sel.patientId) box.appendChild(openRecordBtn(sel.patientId, w.openVisit, "dm-btn dm-btn-quiet"));
    wireQ(v, orders); A.wireCommon(v, orders, function () { orders.show(); });
  }
  var orders = A.screen("v-orders", "d-orders", "orders", function () { drawOrders({ offline: true }, false); }, drawOrders);

  $("d-appt").addEventListener("click", function () { appts.show(); });
  $("d-visits").addEventListener("click", function () { visits.show(); });
  $("d-clin").addEventListener("click", function () { clinical.show(); });
  $("d-orders").addEventListener("click", function () { orders.show(); });
  M.pages.showAppointments = function () { appts.show(); };
  M.pages.showVisits = function () { visits.show(); };
})();
