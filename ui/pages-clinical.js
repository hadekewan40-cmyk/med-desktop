// The website's clinical-care screens drawn by the app (owner, Dec 6): the nursing board and the early-warning board, with the same
// markup and words as the website (apps/hospital/src/app/[locale]/(system)/(app)/{nursing,ews}). Online the data comes from the hospital
// (GET /api/sync/v1/online/{nursing,ews}) every 30 seconds; offline it is drawn from the encrypted copy on this computer. Each card
// carries the app's own steps for that patient (dose, vitals, fluids, tasks, assessment, note…), which work with and without the internet.
(function () {
  "use strict";
  var M = window.MED;
  if (!M || !M.ui || !M.acute) return;
  var U = M.ui, A = M.acute, esc = U.esc, icon = U.icon, nf = U.nf, tone = A.tone, pill = A.pill;
  function $(id) { return document.getElementById(id); }
  function head(title, lead, online) {
    return '<div><div class="sx-page-h"><div class="min-w-0"><p class="sx-eyebrow">الرعاية السريرية</p><h1 class="sx-h1">' + title + '</h1><p class="sx-lead">' + lead + '</p></div><div class="flex flex-wrap items-center gap-2">' + U.live(online) + "</div></div></div>";
  }
  function snapBranches() { return (M.snapshot() || {}).branches || []; }
  function pickBranch(st) { var bs = snapBranches(); return bs.filter(function (x) { return x.id === st.query.b; })[0] || bs[0]; }
  function dayOf(iso) {
    if (!iso) return "";
    var n = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) + 1;
    return n <= 1 ? "اليوم الأول" : "اليوم " + n;
  }

  // ------------------------------------------------------------------------------------------------ Nursing (التمريض)
  function drawNursing(d, online) {
    var v = $("v-nursing"), html = '<div class="sx-dm">' + head("التمريض", "لوحة التمريض في الفرع: المرضى المنوَّمون وما يستحق لكل منهم من جرعات ومهام، وخطر السقوط وتوازن السوائل.", online);
    if (d.allowed === false) { v.innerHTML = html + A.emptyPanel("lock", d.reason, "sx-panel") + "</div>"; return; }
    html += '<nav class="dm-seg mb-4 flex-wrap" aria-label="التمريض · تسليم الوردية"><a href="#" aria-current="page">التمريض</a><a href="#" data-handover="1">' + esc(d.handover || "تسليم الوردية") + "</a></nav>";
    if (d.failed) html += A.alertBox("لم نتمكن من الوصول إلى قاعدة بيانات المستشفى الآن. حاول مجددًا بعد قليل.");
    if (!d.branch) { v.innerHTML = html + A.emptyPanel("nursing", d.empty || "لا يوجد فرع بعد.", "sx-panel") + "</div>"; return; }
    html += '<div class="mb-5 flex flex-wrap items-center justify-between gap-3">' + A.counts(d.counts, function (c) { return c[1] === 0 && c[0] !== "patients" ? tone.muted : c[0] === "patients" ? tone.sunk : c[0] === "due" ? tone.warn : tone.crit; }) + A.branchNav(d) + "</div>";
    if (!d.wards.length) html += A.emptyPanel("nursing", d.empty);
    else html += '<div class="space-y-6">' + d.wards.map(function (w) {
      return '<section><h2 class="mb-2 text-lg font-semibold"><bdi>' + esc(w.name) + '</bdi></h2><ul class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">' + w.patients.map(function (p) {
        return '<li><div class="dm-panel flex h-full flex-col gap-2 p-3.5"><div class="flex items-start justify-between gap-2"><div class="min-w-0"><p class="truncate font-semibold">' + A.patientLink(p.patientId, p.name)
          + (p.allergy ? " " + icon("warning-fill", 14) : "") + '</p><p class="dm-muted text-xs"><span class="dm-num" dir="ltr">#' + esc(p.mrn) + "</span>" + (p.age != null ? ' · <span class="dm-num">' + esc(p.age) + "</span>" : "") + (p.day ? " · " + esc(p.day) : "") + "</p></div>"
          + '<div class="flex shrink-0 items-center gap-1.5">' + A.ewsPill(p.ews) + (p.bed ? pill(tone.sunk, esc(p.bed), "dm-num shrink-0 font-semibold") : "") + "</div></div>"
          + (p.reason ? '<p class="dm-muted truncate text-xs"><bdi>' + esc(p.reason) + "</bdi></p>" : "")
          + '<div class="mt-auto flex flex-wrap gap-1.5 pt-1">' + p.pills.map(function (x) { return pill(tone[x[0]] || tone.sunk, esc(x[1])); }).join("")
          + (p.balance ? pill(tone.sunk, esc(p.balanceLabel) + ' <span class="dm-num" dir="ltr">' + esc(p.balance) + "</span>") : "") + "</div>"
          + '<div class="flex flex-wrap gap-1.5 border-t border-[var(--dm-line)] pt-2" data-enc="' + esc(p.encounterId) + '"></div></div></li>';
      }).join("") + "</ul></section>";
    }).join("") + "</div>";
    v.innerHTML = html + "</div>";
    A.fill(v, "[data-enc]", function (box) { return A.dress(M.actsFor(box.dataset.enc, function () { nursing.show(); }), null, "dm-btn dm-btn-quiet min-h-9"); });
    Array.prototype.forEach.call(v.querySelectorAll("[data-handover]"), function (a) { a.addEventListener("click", function (e) { e.preventDefault(); if (M.reports) M.reports(); else $("d-rep").click(); }); });
    A.wireCommon(v, nursing, function () { nursing.show(); });
  }
  function offlineNursing() {
    var b = pickBranch(nursing);
    if (!b) { drawNursing({ allowed: true, branch: null, empty: "لا توجد نسخة محفوظة على هذا الكمبيوتر بعد." }, false); return; }
    var now = Date.now(), wards = {}, late = 0, soon = 0;
    (b.inpatients || []).forEach(function (i) {
      var p = A.pt(i.patientId), tasks = i.tasks || [];
      var over = tasks.filter(function (t) { return t.dueAt && new Date(t.dueAt).getTime() < now; }).length;
      var hour = tasks.filter(function (t) { var x = t.dueAt && new Date(t.dueAt).getTime(); return x && x >= now && x < now + 3600000; }).length;
      late += over; soon += hour;
      var pills = [];
      if (over) pills.push(["crit", over + " مهام متأخرة"]);
      if (hour) pills.push(["warn", hour + " خلال ساعة"]);
      if (!pills.length) pills.push(["ok", "لا شيء مستحق الآن"]);
      var e = (b.ews || []).filter(function (x) { return x.encounterId === i.encounterId; })[0], last = e && e.last;
      var key = i.ward || "بانتظار سرير";
      (wards[key] = wards[key] || []).push({ encounterId: i.encounterId, patientId: i.patientId, name: p.name || "مريض", mrn: p.mrn || "", age: A.ageOf(p.birthDate), day: dayOf(i.admittedAt), bed: i.bed, reason: i.reason,
        ews: last ? { tone: last.band === "high" ? "crit" : last.band === "low" ? "ok" : "warn", alert: (e.alerts || []).length > 0, score: last.score, short: "NEWS2", band: { low: "منخفض", low_medium: "منخفض-متوسط", medium: "متوسط", high: "مرتفع" }[last.band] || "" } : null,
        pills: pills, allergy: !!(p.allergies && p.allergies.length), balance: null });
    });
    var n = (b.inpatients || []).length;
    drawNursing({ allowed: true, branches: snapBranches().map(function (x) { return { id: x.id, name: x.name }; }), branch: { id: b.id, name: b.name }, empty: "لا مرضى منوَّمون في النسخة المحفوظة.", handover: "تسليم الوردية",
      counts: [["patients", n, "منوَّم"], ["tasks", late, "مهام متأخرة"], ["soon", soon, "خلال ساعة"]],
      wards: Object.keys(wards).sort(function (a, b) { return a.localeCompare(b); }).map(function (k) { return { id: k, name: k, patients: wards[k] }; }) }, false);
  }
  var nursing = A.screen("v-nursing", "d-nurse", "nursing", offlineNursing, drawNursing);

  // ------------------------------------------------------------------------------------------------ Early warning (الإنذار المبكر)
  var BAND = { low: "منخفض", low_medium: "منخفض-متوسط", medium: "متوسط", high: "مرتفع" };
  function drawEws(d, online) {
    var v = $("v-ews2"), html = '<div class="sx-dm">' + head("الإنذار المبكر", "درجة NEWS2 لكل مريض من علاماته الحيوية المسجّلة، الأسوأ أولًا. تُحسب بقواعد ثابتة داخل النظام دون أي خدمة خارجية.", online);
    if (d.allowed === false) { v.innerHTML = html + A.emptyPanel("lock", d.reason, "sx-panel") + "</div>"; return; }
    html += '<div class="mb-4"><div class="sx-alert" data-tone="info" role="status"><div>' + esc(d.disclaimer || "الدرجة أداة مساعدة تنبّه الفريق، ولا تحلّ محلّ التقييم السريري. القرار دائمًا للطبيب والممرّض.") + "</div></div></div>";
    if (d.failed) html += A.alertBox("لم نتمكن من الوصول إلى قاعدة بيانات المستشفى الآن. حاول مجددًا بعد قليل.");
    if (!d.branch) { v.innerHTML = html + A.emptyPanel("ews", d.empty || "لا يوجد فرع بعد.", "sx-panel") + "</div>"; return; }
    html += '<div class="mb-4 flex flex-wrap items-center justify-between gap-3"><nav class="dm-seg flex-wrap" aria-label="الإنذار المبكر"><a href="#" aria-current="page">' + esc((d.tabs || ["اللوحة"])[0]) + "</a></nav>" + A.branchNav(d) + "</div>";
    html += '<ul class="mb-4 flex flex-wrap gap-2">' + d.counts.map(function (c) { return '<li class="dm-pill ' + (c[1] ? tone[c[3]] : tone.muted) + '"><span class="dm-num font-semibold">' + nf.format(c[1]) + "</span> " + esc(c[2]) + "</li>"; }).join("") + "</ul>";
    var w = d.words || {};
    if (!d.rows.length) html += A.emptyPanel("ews", d.empty);
    else html += '<ul class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">' + d.rows.map(function (r) {
      var s = r.score;
      if (!r.patientId) snapBranches().forEach(function (b) { (b.ews || []).concat(b.inpatients || []).forEach(function (x) { if (x.encounterId === r.encounterId) r.patientId = x.patientId; }); });
      return '<li class="dm-panel flex flex-col gap-2 p-3.5"><div class="flex items-start justify-between gap-2"><div class="min-w-0"><p class="truncate font-semibold">' + A.patientLink(r.patientId, r.patient)
        + '</p><p class="dm-muted text-xs"><span class="dm-num" dir="ltr">#' + esc(r.mrn) + "</span>" + (r.bed ? ' · <span class="dm-num" dir="ltr">' + esc(r.bed) + "</span>" : "") + (r.ward ? " · <bdi>" + esc(r.ward) + "</bdi>" : "") + "</p></div>"
        + (s ? '<div class="flex shrink-0 flex-col items-end gap-1">' + pill(tone[s.tone] || tone.sunk, '<span class="dm-num font-semibold">' + esc(s.value) + "</span> · " + esc(s.band), "shrink-0") + (s.overdue ? pill(tone.warn, icon("warning-regular", 12) + esc(s.overdue)) : "") + "</div>"
          : pill(tone.muted, esc(w.neverScored || "لم يُقَس بعد"), "shrink-0")) + "</div>"
        + (s && s.hint ? '<p class="text-xs">' + esc(s.hint) + "</p>" : "") + (s && s.next ? '<p class="dm-muted text-xs">' + esc(s.next) + "</p>" : "")
        + (r.alerts || []).map(function (a) { return '<div class="rounded-xl border ' + (a.high ? "border-[var(--dm-crit)]" : "border-[var(--dm-line)]") + ' p-2 text-xs"><p class="font-semibold">' + (a.high ? icon("siren-regular", 12) + " " : "") + esc(a.head) + " · " + esc(a.state) + '</p><p class="dm-muted">' + esc(a.sub || "") + "</p></div>"; }).join("")
        + '<div class="mt-auto flex flex-wrap gap-1.5 pt-1" data-enc="' + esc(r.encounterId) + '"></div></li>';
    }).join("") + "</ul>";
    v.innerHTML = html + "</div>";
    A.fill(v, "[data-enc]", function (box) {
      var r = d.rows.filter(function (x) { return x.encounterId === box.dataset.enc; })[0], out = [];
      if (r && r.patientId) { var o = document.createElement("button"); o.type = "button"; o.className = "dm-btn dm-btn-quiet min-h-9"; o.textContent = w.openVisit || "فتح الزيارة"; o.addEventListener("click", function () { M.pages.showRecord(r.patientId, "overview"); }); out.push(o); }
      return out.concat(A.dress(M.actsFor(box.dataset.enc, function () { ews.show(); }), { "علامات حيوية": "علامات حيوية", "الإنذار": "الاستجابة للتنبيه" }));
    });
    A.wireCommon(v, ews, function () { ews.show(); });
  }
  function offlineEws() {
    var b = pickBranch(ews);
    if (!b) { drawEws({ allowed: true, branch: null, empty: "لا توجد نسخة محفوظة على هذا الكمبيوتر بعد." }, false); return; }
    var where = {};
    (b.inpatients || []).forEach(function (i) { where[i.encounterId] = i; });
    var rank = { high: 4, medium: 3, low_medium: 2, low: 1 };
    var rows = (b.ews || []).map(function (e) {
      var p = A.pt(e.patientId), i = where[e.encounterId] || {}, l = e.last;
      return { encounterId: e.encounterId, patientId: e.patientId, patient: p.name || "مريض", mrn: p.mrn || "", bed: i.bed || null, ward: i.ward || null,
        score: l ? { value: l.score, tone: l.band === "high" ? "crit" : l.band === "low" ? "ok" : "warn", band: BAND[l.band] || "" } : null, band: l ? l.band : null,
        alerts: (e.alerts || []).map(function (a) { return { high: a.band === "high", head: "تنبيه " + (BAND[a.band] || ""), state: "بانتظار استجابة", sub: "" }; }) };
    }).sort(function (a, c) { return (rank[c.band] || 0) - (rank[a.band] || 0); });
    var n = function (k) { return rows.filter(function (r) { return r.band === k; }).length; };
    var open = rows.reduce(function (t, r) { return t + r.alerts.length; }, 0);
    drawEws({ allowed: true, branches: snapBranches().map(function (x) { return { id: x.id, name: x.name }; }), branch: { id: b.id, name: b.name }, empty: "لا مرضى في النسخة المحفوظة.",
      counts: [["open", open, "تنبيه بانتظار استجابة", "crit"], ["high", n("high"), "مرتفع", "crit"], ["medium", n("medium"), "متوسط", "warn"], ["low_medium", n("low_medium"), "منخفض-متوسط", "warn"]], rows: rows }, false);
  }
  var ews = A.screen("v-ews2", "d-ews", "ews", offlineEws, drawEws);

  $("d-nurse").addEventListener("click", function () { nursing.show(); });
  $("d-ews").addEventListener("click", function () { ews.show(); });
  M.pages.showNursing = function () { nursing.show(); };
  M.pages.showEws = function () { ews.show(); };
})();
