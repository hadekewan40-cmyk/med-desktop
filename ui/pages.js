// The website's screens drawn by the app (owner, Dec 6): the same markup and words as the website's pages
// (apps/hospital/src/app/[locale]/(system)/(app)/…), so a screen looks the same here as on the web. With the internet the data comes
// from the hospital (GET /api/sync/v1/online/<page>, the web page's own server functions, as the signed-in person) and refreshes every
// 30 seconds; without it the screen is drawn from the encrypted copy of today on this computer.
(function () {
  "use strict";
  var M = window.MED;
  if (!M) return;
  var I = M.icons;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function icon(name, size) { var s = I["nav-" + name] || ""; return size ? s.replace(/width="1em" height="1em"/, 'width="' + size + '" height="' + size + '"') : s; }
  var nf = new Intl.NumberFormat("ar-u-nu-latn");
  function badge(tone, text, dot) { return '<span class="sx-badge" data-tone="' + tone + '">' + (dot ? '<span class="sx-dot"></span>' : "") + text + "</span>"; }
  function panel(title, action, body, cls) {
    return '<section class="sx-panel ' + (cls || "") + '"><div class="sx-panel-h"><h2 class="sx-h2">' + title + "</h2>" + (action || "") + "</div>" + body + "</section>";
  }
  function empty(iconName, text) { return '<div class="sx-empty">' + icon(iconName + "-regular", 22) + "<p>" + text + "</p></div>"; }
  function pageHead(eyebrow, title, right) {
    return '<div class="sx-page-h" data-flush><div class="min-w-0"><p class="sx-eyebrow">' + eyebrow + '</p><h1 class="sx-h1">' + title + "</h1></div>" + (right ? '<div class="flex flex-wrap items-center gap-2">' + right + "</div>" : "") + "</div>";
  }
  // Where a line of the website opens: the app's own screen when it has one (the dock button), otherwise nothing yet.
  var GO = { "/lab": "d-lab", "/pharmacy": "d-ph", "/imaging": "d-img", "/blood": "d-bl", "/theatre": "d-th", "/icu": "d-wards", "/billing": "d-cash", "/inventory": "d-st", "/patients": "d-patients", "/wards": "d-wards" };
  function target(path) { var p = String(path || "").split("?")[0]; var k = Object.keys(GO).filter(function (x) { return p === x || p.indexOf(x + "/") === 0; })[0]; return k ? GO[k] : null; }
  function wire(root) {
    Array.prototype.forEach.call(root.querySelectorAll("[data-go]"), function (a) {
      a.addEventListener("click", function (e) { e.preventDefault(); var b = $(a.dataset.go); if (b && !b.closest("li").hidden) b.click(); });
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-patient]"), function (a) {
      a.addEventListener("click", function (e) { e.preventDefault(); showRecord(a.dataset.patient, "overview"); });
    });
  }
  function live(online) {
    return online
      ? '<span class="sx-live" data-state="auto"><span class="sx-live-dot"></span>تحديث تلقائي<span class="sr-only">. تتحقق الشاشة من التغييرات كل 30 ثانية.</span></span>'
      : badge("warn", "بدون اتصال · من النسخة المحفوظة على هذا الكمبيوتر", true);
  }

  // ------------------------------------------------------------------------------------------------ Today (لوحة اليوم)
  var todayBranch = null, todayTimer = null;
  function stat(label, iconName, value) {
    return '<div class="sx-panel sx-stat"><div class="sx-stat-t">' + icon(iconName + "-regular", 16) + label + "</div>"
      + (value === null || value === undefined ? '<div class="sx-stat-v" data-none="true"><span class="inline-flex items-center gap-1.5">' + icon("lock-regular", 15) + "خارج صلاحيتك</span></div>" : '<div class="sx-stat-v">' + nf.format(value) + "</div>") + "</div>";
  }
  function assistPanel(d) {
    var head = '<span class="inline-flex items-center gap-2">' + icon("sparkle-fill", 16) + "مساعد MED: ما يحتاج انتباهك اليوم</span>";
    var seg = (d.branches || []).length > 1 ? '<nav aria-label="الفرع" class="flex flex-wrap gap-1.5">' + d.branches.map(function (b) {
      return '<a href="#" class="sx-seg-a" data-branch="' + esc(b.id) + '"' + (d.branch && b.id === d.branch.id ? ' aria-current="true"' : "") + "><bdi>" + esc(b.name) + "</bdi></a>";
    }).join("") + "</nav>" : "";
    var body = '<p class="sx-hint px-[18px] pt-3">قائمة يحسبها النظام من بيانات المشفى حسب صلاحياتك. اضغط أي بند لتنجزه في شاشته.</p>';
    if (d.assist === null) body += empty("warning", "تعذّر حساب القائمة الآن. حاول بعد قليل.");
    else if (!d.assist.length) body += empty("check", "لا شيء يحتاج انتباهك الآن.");
    else body += '<ul class="sx-list">' + d.assist.map(function (i) {
      var go = target(i.path), tone = i.tone === "crit" ? "crit" : i.tone === "warn" ? "warn" : "neutral";
      var lines = i.lines.map(function (l) { return '<span class="block truncate"><bdi>' + esc(l[0]) + "</bdi>" + l.slice(1).map(function (f) { return "<span> · <bdi>" + esc(f) + "</bdi></span>"; }).join("") + "</span>"; }).join("");
      var inner = '<span class="sx-li-main"><span class="sx-li-t flex items-center gap-2">' + badge(tone, nf.format(i.count), true) + "<span>" + esc(i.title) + '</span></span><span class="sx-li-s block">' + lines + (i.more ? '<span class="block">' + esc(i.more) + "</span>" : "") + "</span></span>";
      return '<li data-tone="' + esc(i.tone) + '">' + (go ? '<a href="#" class="sx-li" data-go="' + go + '">' + inner + '<span class="sx-flip shrink-0">' + icon("caret-regular", 16) + "</span></a>" : '<div class="sx-li">' + inner + "</div>") + "</li>";
    }).join("") + "</ul>";
    return panel(head, seg, body, "sx-assist");
  }
  function drawToday(d, online) {
    var v = $("v-today");
    var html = '<div class="grid gap-[clamp(16px,2vw,24px)]">';
    html += pageHead("لوحة اليوم · " + esc(d.today), "أهلًا، <bdi>" + esc(d.first) + "</bdi>", live(online) + (d.org ? badge("neutral", "<bdi>" + esc(d.org) + "</bdi>") : "") + (d.tier ? badge("accent", esc(d.tier)) : ""));
    if (d.failed) html += '<div class="sx-alert" data-tone="error">تعذّر الوصول إلى بيانات المستشفى الآن. حاول بعد قليل.</div>';
    if (d.assist !== undefined) html += assistPanel(d);
    if (d.stats) html += '<div class="sx-grid sx-stats">' + d.stats.map(function (s) { return stat(s[0], s[1], s[2]); }).join("") + "</div>";
    if (d.schedule) {
      var s = d.schedule;
      html += panel("مواعيد اليوم", "", '<div class="flex flex-wrap gap-2 border-b border-[var(--lp-line)] px-[18px] py-3">'
        + (s.booked !== null ? badge("accent", nf.format(s.booked) + " موعد اليوم") : "") + (s.arrived !== null ? badge("ok", "وصل " + nf.format(s.arrived), true) : "")
        + (s.waiting !== null ? badge(s.waiting ? "warn" : "neutral", s.waiting ? nf.format(s.waiting) + " في الانتظار الآن" : "لا أحد ينتظر", true) : "") + "</div>");
    }
    var recent = d.recent === null ? empty("lock", "لا تملك صلاحية الاطلاع على سجل المرضى.") : !d.recent.length ? empty("users", "لم يُسجَّل أي مريض بعد.")
      : '<ul class="sx-list">' + d.recent.map(function (p) {
        return '<li><a href="#" class="sx-li"' + (p.id ? ' data-patient="' + esc(p.id) + '"' : ' data-go="d-patients"') + '><span class="sx-avatar" aria-hidden="true">' + esc(p.initial) + '</span><span class="sx-li-main"><span class="sx-li-t block"><bdi>' + esc(p.name) + '</bdi></span><span class="sx-li-s block">' + esc(p.sub) + '</span></span><span class="sx-mono text-[13px] text-[color:var(--lp-muted)]" dir="ltr">' + (p.mrn ? "#" + esc(p.mrn) : "") + "</span></a></li>";
      }).join("") + "</ul>";
    var open = d.open === null ? empty("lock", "لا تملك صلاحية الاطلاع على الزيارات.") : !d.open.length ? empty("stethoscope", "لا توجد زيارات مفتوحة الآن.")
      : '<ul class="sx-list">' + d.open.map(function (e) {
        return '<li><a href="#" class="sx-li"' + (e.patientId ? ' data-patient="' + esc(e.patientId) + '"' : ' data-go="d-patients"') + '><span class="sx-li-main"><span class="sx-li-t block"><bdi>' + esc(e.name) + '</bdi></span><span class="sx-li-s block"><bdi>' + esc(e.reason) + "</bdi></span></span>" + badge(e.kind === "emergency" ? "crit" : e.kind === "inpatient" ? "warn" : "neutral", esc(e.kindName)) + "</a></li>";
      }).join("") + "</ul>";
    var seeAll = '<a href="#" class="sx-panel-link" data-go="d-patients">عرض الكل<span class="sx-flip">' + icon("caret-regular", 14) + "</span></a>";
    html += '<div class="sx-grid sx-two">' + panel(d.recentTitle || "أحدث المرضى", d.recent ? seeAll : "", recent) + panel(d.openTitle || "الزيارات المفتوحة", "", open) + "</div>";
    html += "</div>";
    v.innerHTML = html;
    Array.prototype.forEach.call(v.querySelectorAll("[data-flush]"), function (x) { x.style.marginBottom = "0"; });
    Array.prototype.forEach.call(v.querySelectorAll("[data-branch]"), function (a) { a.addEventListener("click", function (e) { e.preventDefault(); todayBranch = a.dataset.branch; loadToday(); }); });
    wire(v);
  }
  // Without the internet: the same screen from the copy of today kept on this computer.
  function offlineToday() {
    var s = M.status() || {}, snap = M.snapshot() || {}, br = snap.branches || [];
    var patients = snap.patients || {}, day = new Intl.DateTimeFormat("ar-u-nu-latn", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date());
    var sum = function (k) { return br.reduce(function (n, b) { return n + ((b[k] || []).length); }, 0); };
    var rows = [];
    br.forEach(function (b) { (b.inpatients || []).forEach(function (r) { var p = patients[r.patientId] || {}; rows.push({ name: p.name || "مريض", reason: [r.ward, r.bed].filter(Boolean).join(" · "), kind: "inpatient", kindName: "منوَّم" }); }); });
    br.forEach(function (b) { (b.emergency || []).forEach(function (r) { var p = patients[r.patientId] || {}; rows.push({ name: p.name || "مريض", reason: r.complaint || "", kind: "emergency", kindName: "طوارئ" }); }); });
    drawToday({
      first: (s.person || "").split(/\s+/)[0], today: day, org: s.hospital, tier: null,
      stats: [["المرضى في النسخة المحفوظة", "users", Object.keys(patients).length], ["المنوّمون", "idcard", sum("inpatients")], ["مواعيد اليوم", "stethoscope", sum("appointments")], ["في الطوارئ", "idcard", sum("emergency")]],
      recent: Object.keys(patients).slice(0, 8).map(function (id) { var p = patients[id]; return { id: id, mrn: p.mrn, name: p.name, initial: (p.name || "?").charAt(0), sub: p.sex === "male" ? "ذكر" : p.sex === "female" ? "أنثى" : "" }; }),
      recentTitle: "مرضى النسخة المحفوظة", open: rows, openTitle: "المنوّمون والطوارئ"
    }, false);
  }
  function loadToday() {
    M.call("online_read", { section: "today", query: todayBranch ? { b: todayBranch } : {}, full: false }).then(function (d) {
      if ($("v-today").hidden) return;
      d.stats = d.stats && [["المرضى المسجلون", "users", d.stats.patients], ["سُجّلوا اليوم", "userplus", d.stats.newToday], ["زيارات مفتوحة", "stethoscope", d.stats.openVisits], ["زيارات اليوم", "idcard", d.stats.visitsToday]];
      drawToday(d, true);
    }).catch(function () { if (!$("v-today").hidden) offlineToday(); });
  }
  function showToday() {
    M.show("v-today");
    if (!$("v-today").firstChild) offlineToday(); // something on screen at once, then the hospital's numbers
    loadToday();
    clearInterval(todayTimer);
    todayTimer = setInterval(function () { if ($("v-today").hidden) { clearInterval(todayTimer); return; } loadToday(); }, 30000);
  }

  // ------------------------------------------------------------------------------------------------ Patients (سجل المرضى)
  var regQ = "", regTimer = null;
  function regHead(canCreate) {
    return '<div><div class="sx-page-h"><div class="min-w-0"><p class="sx-eyebrow">الاستقبال والمرضى</p><h1 class="sx-h1">سجل المرضى</h1><p class="sx-lead">سجل واحد لكل مريض في المنظمة. رقم الملف ثابت لا يتغير.</p></div><div class="flex flex-wrap items-center gap-2">'
      + (canCreate ? '<button type="button" class="sx-btn sx-btn-primary" data-act="register">' + icon("userplus-regular", 18) + "تسجيل مريض</button>" : "")
      + '<button type="button" class="sx-btn sx-btn-ghost" data-act="worklist">' + icon("stethoscope-regular", 18) + "قائمة اليوم</button></div></div></div>";
  }
  function drawRegistry(d, online) {
    var v = $("v-registry");
    if (d.allowed === false) { v.innerHTML = regHead(false) + '<section class="sx-panel">' + empty("lock", "لا تملك صلاحية الاطلاع على سجل المرضى.") + "</section>"; wireRegistry(v); return; }
    var html = regHead(d.canCreate) + (online ? "" : '<div class="mb-3">' + live(false) + "</div>");
    html += '<section class="sx-panel" aria-label="سجل المرضى"><form class="sx-toolbar" role="search" id="reg-form"><div class="sx-searchfield">' + icon("search-regular", 18)
      + '<input class="sx-input" id="reg-q" placeholder="ابحث بالاسم أو رقم الملف أو رقم الهوية" aria-label="ابحث بالاسم أو رقم الملف أو رقم الهوية" name="q" value="' + esc(d.q) + '"></div>'
      + '<button type="submit" class="sx-btn sx-btn-ghost">بحث</button><span class="ms-auto text-[13px] text-[color:var(--lp-muted)]" role="status">' + esc(d.count) + "</span></form>";
    if (!d.rows.length) html += empty("users", d.q ? "لا يوجد مريض بهذا البحث." : "لم يُسجَّل أي مريض بعد.");
    else html += '<div class="sx-table-wrap"><table class="sx-table"><thead><tr><th scope="col">رقم الملف</th><th scope="col">الاسم</th><th scope="col">الجنس</th><th scope="col">العمر</th><th scope="col">تاريخ الميلاد</th><th scope="col">تاريخ التسجيل</th></tr></thead><tbody>'
      + d.rows.map(function (r) {
        return '<tr><td data-label="رقم الملف"><span class="sx-mono" dir="ltr">#' + esc(r.mrn) + '</span></td><td data-label="الاسم"><a class="sx-rowlink" href="#" data-patient="' + esc(r.id) + '"><bdi>' + esc(r.name) + "</bdi></a></td>"
          + '<td data-label="الجنس" class="sx-cell-muted">' + esc(r.sex) + '</td><td data-label="العمر" class="sx-cell-muted">' + esc(r.age) + '</td><td data-label="تاريخ الميلاد" class="sx-cell-muted">' + esc(r.birth) + '</td><td data-label="تاريخ التسجيل" class="sx-cell-muted">' + esc(r.registered) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    v.innerHTML = html + "</section>";
    $("reg-form").addEventListener("submit", function (e) { e.preventDefault(); regQ = $("reg-q").value.trim(); loadRegistry(); });
    wireRegistry(v);
  }
  function wireRegistry(v) {
    Array.prototype.forEach.call(v.querySelectorAll("[data-patient]"), function (a) { a.addEventListener("click", function (e) { e.preventDefault(); showRecord(a.dataset.patient, "overview"); }); });
    Array.prototype.forEach.call(v.querySelectorAll("[data-act]"), function (b) {
      b.addEventListener("click", function () { if (b.dataset.act === "register") $("p-new").click(); else M.worklist(); });
    });
  }
  var SEX = { male: "ذكر", female: "أنثى" };
  function ageOf(birth) {
    if (!birth) return "";
    var b = new Date(birth), n = new Date(), y = n.getFullYear() - b.getFullYear();
    if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) y--;
    return y === 1 ? "سنة واحدة" : y === 2 ? "سنتان" : y >= 3 && y <= 10 ? nf.format(y) + " سنوات" : nf.format(y) + " سنة";
  }
  function dayOf(d) { return d ? new Intl.DateTimeFormat("ar-u-nu-latn", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(d)) : ""; }
  function offlineRegistry() {
    var all = (M.snapshot() || {}).patients || {}, q = regQ.toLowerCase();
    var rows = Object.keys(all).map(function (id) { return all[id]; }).filter(function (p) { return !q || (p.name || "").toLowerCase().indexOf(q) >= 0 || String(p.mrn).indexOf(q) >= 0; })
      .sort(function (a, b) { return Number(b.mrn) - Number(a.mrn); })
      .map(function (p) { return { id: p.id, mrn: p.mrn, name: p.name, sex: SEX[p.sex] || "", age: ageOf(p.birthDate), birth: dayOf(p.birthDate), registered: "" }; });
    drawRegistry({ allowed: true, q: regQ, canCreate: !$("p-new").hidden, count: nf.format(rows.length) + " في النسخة المحفوظة", rows: rows }, false);
  }
  function loadRegistry() {
    M.call("online_read", { section: "patients", query: regQ ? { q: regQ } : {}, full: false }).then(function (d) {
      if ($("v-registry").hidden) return;
      d.canCreate = d.canCreate && !$("p-new").hidden; // registering a patient here is the app's own screen (it works offline too)
      drawRegistry(d, true);
    }).catch(function () { if (!$("v-registry").hidden) offlineRegistry(); });
  }
  function showRegistry() {
    M.show("v-registry");
    if (!$("v-registry").firstChild) offlineRegistry();
    loadRegistry();
    clearInterval(regTimer);
    regTimer = setInterval(function () { if ($("v-registry").hidden) { clearInterval(regTimer); return; } if (document.activeElement !== $("reg-q")) loadRegistry(); }, 30000);
  }

  // ------------------------------------------------------------------------------------------------ Patient record (ملف المريض)
  var recId = null, recTab = "overview", recMetric = 0;
  var pill = { crit: "bg-[var(--dm-crit-soft)] text-[var(--dm-crit)]", warn: "bg-[var(--dm-warn-soft)] text-[var(--dm-warn)]", ok: "bg-[var(--dm-ok-soft)] text-[var(--dm-ok)]", none: "bg-[var(--dm-sunk)] text-[var(--dm-muted)]" };
  function dmPill(tone, text, extra) { return '<span class="dm-pill ' + (extra ? extra + " " : "") + pill[tone] + '">' + esc(text) + "</span>"; }
  function dl(rows) {
    return '<dl class="mt-2 grid gap-1.5 text-sm sm:grid-cols-2">' + rows.map(function (r) {
      return '<div class="flex gap-2"><dt class="dm-muted flex shrink-0 gap-2 before:mt-2 before:size-1.5 before:shrink-0 before:rounded-full before:bg-[var(--dm-faint)] before:content-[\'\']">' + esc(r[0]) + ':</dt><dd class="min-w-0 font-medium"><bdi>' + esc(r[1]) + "</bdi></dd></div>";
    }).join("") + "</dl>";
  }
  function muted(text) { return '<p class="dm-muted mt-2 text-sm">' + esc(text) + "</p>"; }
  function recHeader(d, online) {
    var h = d.header;
    var al = h.allergies === null ? "" : h.allergies.tone === "crit"
      ? '<p class="flex w-full items-center gap-2 rounded-xl bg-[var(--dm-crit-soft)] px-3 py-2 text-sm font-medium text-[var(--dm-crit)]">' + icon("warning-regular", 18) + "<bdi>" + esc(h.allergies.text) + "</bdi></p>"
      : '<p class="flex w-full items-center gap-2 rounded-xl ' + (h.allergies.tone === "ok" ? "bg-[var(--dm-ok-soft)] text-[var(--dm-ok)]" : "bg-[var(--dm-sunk)] text-[var(--dm-muted)]") + ' px-3 py-2 text-sm font-medium">' + icon(h.allergies.tone === "ok" ? "check-regular" : "warning-regular", 18) + esc(h.allergies.text) + "</p>";
    return '<a class="sx-back" href="#" data-act="back">' + icon("arrow-regular", 16) + "سجل المرضى</a>"
      + '<section class="dm-panel mb-4 flex flex-wrap items-center gap-4 p-4" aria-labelledby="pt-name"><span class="grid size-12 place-items-center rounded-full bg-[var(--accent)] text-lg font-semibold text-[var(--accent-fg)]" aria-hidden="true">' + esc(h.initial) + "</span>"
      + '<div class="min-w-0 flex-1"><h1 id="pt-name" class="text-lg font-semibold"><bdi>' + esc(h.name) + "</bdi></h1>"
      + '<p class="dm-muted text-sm">' + esc(h.meta) + (h.mrn ? ' · <span dir="ltr" class="dm-num">#' + esc(h.mrn) + "</span>" : "") + (h.flags || []).map(function (f) { return " · " + esc(f); }).join("") + (h.incomplete ? " · " + esc(h.incomplete) : "") + "</p></div>"
      + (h.open ? '<div class="text-sm sm:text-end"><p class="font-medium">' + esc(h.open.title) + '</p><p class="dm-muted"><bdi>' + esc(h.open.sub) + "</bdi></p></div>" : "")
      + (online ? "" : live(false))
      + '<button type="button" class="dm-btn dm-btn-quiet min-h-10" data-act="worklist">' + icon("stethoscope-regular", 18) + "قائمة اليوم</button>"
      + al + "</section>"
      + '<nav aria-label="أقسام السجل" class="-mx-1 mb-4 flex gap-1 overflow-x-auto px-1 pb-1">' + d.tabs.map(function (t) {
        return '<a class="dm-tab" href="#" data-tab="' + t[0] + '"' + (t[0] === d.tab ? ' aria-current="page"' : "") + ">" + esc(t[1]) + "</a>";
      }).join("") + "</nav>";
  }
  function emptyPanel(text) { return '<div class="dm-panel">' + empty("stethoscope", text) + "</div>"; }
  function recOverview(o, locked) {
    var t = o.titles, html = '<div class="grid gap-4 md:grid-cols-3"><section class="dm-panel p-4 md:col-span-2"><h2 class="font-semibold">' + esc(t.problems) + "</h2>";
    if (o.problems === null) html += muted(locked);
    else if (!o.problems.length) html += muted(o.noProblems);
    else html += '<ul class="mt-2 divide-y divide-[var(--dm-line)] text-sm">' + o.problems.map(function (x) {
      return '<li class="flex flex-wrap items-start gap-2 py-2"><span class="mt-2 size-1.5 shrink-0 rounded-full bg-[var(--accent)]"></span><div class="min-w-0 flex-1"><p><span class="font-medium"><bdi>' + esc(x.name) + "</bdi></span>"
        + (x.code ? '<span class="dm-muted dm-num" dir="ltr"> · ' + esc(x.code) + "</span>" : "") + "</p>" + (x.sub ? '<p class="dm-muted text-xs"><bdi>' + esc(x.sub) + "</bdi></p>" : "") + "</div></li>";
    }).join("") + "</ul>";
    if (o.resolved && o.resolved.length) html += '<details class="mt-2 text-sm"><summary class="dm-muted cursor-pointer text-xs font-semibold">' + esc(o.showResolved) + '</summary><ul class="mt-1.5 space-y-1.5">'
      + o.resolved.map(function (r) { return '<li class="dm-muted flex gap-2"><span class="mt-2 size-1.5 shrink-0 rounded-full bg-[var(--dm-faint)]"></span><span><bdi>' + esc(r) + "</bdi></span></li>"; }).join("") + "</ul></details>";
    if (o.diagnoses !== null) {
      html += '<h3 class="dm-muted mt-4 text-xs font-semibold uppercase tracking-wide">' + esc(t.recentDx) + "</h3>";
      html += o.diagnoses.length ? '<ul class="mt-1 divide-y divide-[var(--dm-line)] text-sm">' + o.diagnoses.map(function (x) { return '<li class="py-1.5"><bdi>' + esc(x) + "</bdi></li>"; }).join("") + "</ul>" : muted(o.noDx);
    }
    if (o.contact !== undefined) html += '<h2 class="mt-5 font-semibold">' + esc(t.contact) + "</h2>" + (o.contact && o.contact.length ? dl(o.contact) : muted(o.noContact));
    if (o.coverage !== undefined) html += '<h2 class="mt-5 font-semibold">' + esc(t.coverage) + "</h2>" + (o.coverage && o.coverage.length ? dl(o.coverage) : muted(o.noCoverage));
    if (o.ids && o.ids.length) html += '<h2 class="mt-5 font-semibold">' + esc(t.ids) + "</h2>" + dl(o.ids);
    html += '</section><section class="dm-panel p-4"><h2 class="font-semibold">' + esc(t.latest) + "</h2>";
    html += o.latest === null ? muted(locked) : !o.latest.length ? muted(o.noVitals)
      : '<dl class="mt-3 space-y-3 text-sm">' + o.latest.map(function (x) { return '<div class="flex justify-between"><dt class="dm-muted">' + esc(x[0]) + '</dt><dd class="dm-num font-semibold" dir="ltr">' + esc(x[1]) + "</dd></div>"; }).join("") + "</dl>";
    html += "</section>";
    if (o.history !== undefined) {
      html += '<section class="dm-panel p-4 md:col-span-3"><h2 class="font-semibold">' + esc(t.history) + "</h2>";
      html += o.history === null ? muted(locked) : !o.history.length ? muted(o.noHistory)
        : '<ol class="mt-3 grid gap-3 sm:grid-cols-4">' + o.history.map(function (x) { return '<li class="border-s-2 border-[var(--accent-soft)] ps-3 text-sm"><span class="dm-num block font-semibold">' + esc(x[0]) + '</span><span class="dm-muted"><bdi>' + esc(x[1]) + "</bdi></span></li>"; }).join("") + "</ol>";
      html += "</section>";
    }
    return html + "</div>";
  }
  function recVisits(d) {
    if (d.visits === null) return emptyPanel(d.locked);
    if (!d.visits.length) return emptyPanel(d.empty);
    return '<section aria-label="الزيارات"><ul class="dm-panel divide-y divide-[var(--dm-line)]">' + d.visits.map(function (e) {
      return '<li class="flex flex-wrap items-center gap-3 p-4 text-sm">' + dmPill(e.kind === "emergency" ? "crit" : e.kind === "inpatient" ? "warn" : "none", e.kindName)
        + '<span class="font-medium"><bdi>' + esc(e.reason) + '</bdi></span><span class="dm-muted min-w-0 flex-1"><bdi>' + esc(e.sub) + "</bdi></span>"
        + dmPill(e.open ? "ok" : "none", e.status) + '<span class="dm-muted dm-num">' + esc(e.when) + "</span></li>";
    }).join("") + "</ul></section>";
  }
  function chart(points) {
    // The website draws the chosen sign over time; the same line here (oldest to newest), with the last value under it.
    var vals = points.map(function (p) { return p[1]; }), lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    if (hi === lo) { hi += 1; lo -= 1; }
    var W = 720, H = 200, pad = 24, n = points.length;
    var xy = points.map(function (p, i) { return [pad + (n === 1 ? (W - 2 * pad) / 2 : i * (W - 2 * pad) / (n - 1)), H - pad - (p[1] - lo) * (H - 2 * pad) / (hi - lo)]; });
    var line = xy.map(function (q) { return q[0].toFixed(1) + "," + q[1].toFixed(1); }).join(" ");
    return '<svg viewBox="0 0 ' + W + " " + H + '" class="block w-full" role="img" aria-label="رسم العلامة عبر الزمن" dir="ltr">'
      + '<line x1="' + pad + '" y1="' + (H - pad) + '" x2="' + (W - pad) + '" y2="' + (H - pad) + '" stroke="var(--dm-line)"/>'
      + '<text x="' + pad + '" y="14" font-size="12" fill="var(--dm-muted)">' + hi + "</text>" + '<text x="' + pad + '" y="' + (H - pad - 6) + '" font-size="12" fill="var(--dm-muted)">' + lo + "</text>"
      + '<polyline points="' + line + '" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>'
      + xy.map(function (q) { return '<circle cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="3.5" fill="var(--accent)"/>'; }).join("") + "</svg>";
  }
  function recVitals(d) {
    if (d.vitals === null) return emptyPanel(d.locked);
    if (!d.vitals.length) return emptyPanel(d.empty);
    var keys = ["temp", "hr", "bp", "spo2"], k = keys[recMetric], units = ["°م", "/د", "ملم زئبق", "%"];
    var pts = d.vitals.slice().reverse().filter(function (v) { return v[k] !== null && v[k] !== undefined; }).map(function (v) { return [v.when, k === "bp" ? Number(String(v.bp).split("/")[0]) : Number(v[k])]; });
    var lastRow = d.vitals.filter(function (v) { return v[k] !== null && v[k] !== undefined; })[0];
    var html = '<div><div class="mb-3 flex flex-wrap items-center justify-between gap-3"><div class="dm-seg" role="group" aria-label="العلامات الحيوية">'
      + d.heads.map(function (h, i) { return '<a href="#" data-metric="' + i + '"' + (i === recMetric ? ' aria-current="true"' : "") + ">" + esc(h) + "</a>"; }).join("") + "</div></div>";
    html += pts.length ? '<figure class="dm-panel p-4">' + chart(pts) + "</figure>" : emptyPanel(d.empty);
    if (lastRow) html += '<p class="dm-muted mt-2 flex items-center gap-2 text-sm">' + esc(d.heads[recMetric]) + ': <span class="dm-num font-semibold text-[var(--dm-ink)]" dir="ltr">' + esc(lastRow[k]) + "</span> " + units[recMetric] + "</p>";
    html += '<div class="sx-panel mt-4"><div class="sx-table-wrap"><table class="sx-table"><thead><tr><th scope="col">الوقت</th>' + d.heads.map(function (h) { return '<th scope="col">' + esc(h) + "</th>"; }).join("") + "</tr></thead><tbody>"
      + d.vitals.slice(0, 12).map(function (v) { return '<tr><td class="sx-cell-muted">' + esc(v.when) + "</td>" + keys.map(function (x) { return '<td><span class="sx-mono" dir="ltr">' + (v[x] === null ? "—" : esc(v[x])) + "</span></td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div></div>";
    return html + "</div>";
  }
  function recResults(d) {
    if (d.results === null) return emptyPanel(d.locked);
    if (!d.results.length) return emptyPanel(d.empty);
    return '<div class="space-y-3"><p class="dm-muted text-sm">' + esc(d.lead) + "</p>" + d.results.map(function (o) {
      return '<section class="dm-panel p-4 text-sm"><p class="font-semibold"><bdi>' + esc(o.title) + '</bdi> <span class="dm-muted font-normal">· ' + esc(o.sub) + "</span></p>"
        + '<table class="sx-table mt-2"><thead><tr>' + d.heads.map(function (h) { return '<th scope="col">' + esc(h) + "</th>"; }).join("") + "</tr></thead><tbody>"
        + o.rows.map(function (r) { return "<tr><td><bdi>" + esc(r.name) + '</bdi></td><td><span class="dm-num font-semibold" dir="ltr">' + esc(r.value) + " " + esc(r.unit) + "</span>" + (r.flag ? " " + dmPill("crit", r.flag) : "") + '</td><td class="sx-cell-muted"><span dir="ltr">' + esc(r.ref) + "</span></td></tr>"; }).join("")
        + "</tbody></table></section>";
    }).join("") + "</div>";
  }
  function recMeds(d) {
    if (d.meds === null) return emptyPanel(d.locked);
    if (!d.meds.length) return emptyPanel(d.empty);
    return '<div class="space-y-3"><p class="dm-muted text-sm">' + esc(d.lead) + '</p><ul class="dm-panel divide-y divide-[var(--dm-line)]">' + d.meds.map(function (m) {
      return '<li class="p-4 text-sm"><div class="flex flex-wrap items-center gap-2"><span class="font-medium"><bdi>' + esc(m.name) + "</bdi></span>" + dmPill(m.done ? "ok" : "warn", m.status, "ms-auto") + "</div>"
        + '<p class="dm-muted mt-1 text-xs"><bdi>' + esc(m.sub) + "</bdi></p>" + (m.override ? '<p class="mt-1 text-xs text-[var(--dm-crit)]">' + esc(m.override) + "</p>" : "") + "</li>";
    }).join("") + "</ul></div>";
  }
  function recNotes(d) {
    if (d.notes === null) return emptyPanel(d.locked);
    if (!d.notes.length) return emptyPanel(d.empty);
    return '<div class="space-y-3">' + d.notes.map(function (n) {
      return '<article class="dm-panel p-4 text-sm"><p class="font-semibold"><bdi>' + esc(n.author) + '</bdi> <span class="dm-muted font-normal">· ' + esc(n.sub) + '</span></p><p class="dm-muted mt-1 whitespace-pre-wrap"><bdi>' + esc(n.body) + "</bdi></p></article>";
    }).join("") + "</div>";
  }
  function drawRecord(d, online) {
    var v = $("v-record");
    if (d.allowed === false || d.found === false) {
      v.innerHTML = '<div class="sx-dm"><a class="sx-back" href="#" data-act="back">' + icon("arrow-regular", 16) + "سجل المرضى</a>" + emptyPanel(d.allowed === false ? "لا تملك صلاحية الاطلاع على سجل المرضى." : "لم يُعثر على هذا المريض.") + "</div>";
    } else {
      var body = d.tab === "visits" ? recVisits(d) : d.tab === "vitals" ? recVitals(d) : d.tab === "results" ? recResults(d) : d.tab === "meds" ? recMeds(d) : d.tab === "notes" ? recNotes(d)
        : d.overview ? recOverview(d.overview, d.locked) : emptyPanel(d.empty || d.locked);
      v.innerHTML = '<div class="sx-dm">' + recHeader(d, online) + '<div class="sx-step">' + body + "</div></div>";
    }
    Array.prototype.forEach.call(v.querySelectorAll("[data-act]"), function (a) {
      a.addEventListener("click", function (e) { e.preventDefault(); if (a.dataset.act === "back") showRegistry(); else M.worklist(); });
    });
    Array.prototype.forEach.call(v.querySelectorAll("[data-tab]"), function (a) { a.addEventListener("click", function (e) { e.preventDefault(); recTab = a.dataset.tab; loadRecord(); }); });
    Array.prototype.forEach.call(v.querySelectorAll("[data-metric]"), function (a) { a.addEventListener("click", function (e) { e.preventDefault(); recMetric = Number(a.dataset.metric); loadRecord(); }); });
  }
  // Without the internet: what the copy on this computer holds for the patient (name, allergies, medicines); the rest waits for the connection.
  function offlineRecord() {
    var p = ((M.snapshot() || {}).patients || {})[recId];
    if (!p) { drawRecord({ found: false }, false); return; }
    var SEV = { mild: "خفيفة", moderate: "متوسطة", severe: "شديدة" };
    var al = p.allergies === null ? null : p.allergies.list.length
      ? { tone: "crit", text: "الحساسية: " + p.allergies.list.map(function (a) { return a.substance + (a.reaction ? " (" + a.reaction + ")" : "") + (SEV[a.severity] ? " " + SEV[a.severity] : ""); }).join(" · ") }
      : { tone: p.allergies.noKnown ? "ok" : "none", text: p.allergies.noKnown ? "لا حساسية معروفة" : "لم تُسجَّل الحساسية بعد" };
    var only = "يظهر هذا القسم عند توفر الاتصال بالمستشفى.";
    var d = { allowed: true, found: true, id: p.id, tab: recTab === "meds" ? "meds" : "overview", locked: "ليست لديك صلاحية عرض هذا القسم.",
      header: { initial: (p.name || "?").charAt(0), name: p.name, meta: [SEX[p.sex], ageOf(p.birthDate)].filter(Boolean).join(" · "), mrn: p.mrn, flags: [], incomplete: null, open: null, allergies: al },
      tabs: [["overview", "نظرة عامة"], ["meds", "الأدوية"]] };
    if (d.tab === "meds") {
      d.lead = "الأدوية المحفوظة على هذا الكمبيوتر."; d.empty = "لا أدوية في النسخة المحفوظة.";
      d.meds = p.meds === null ? null : p.meds.map(function (m) { return { name: m.description, done: m.status === "completed", status: m.status === "completed" ? "منتهية" : "فعّالة", sub: [m.dose, m.frequency].filter(Boolean).join(" · "), override: null }; });
    } else d.overview = { titles: { problems: "قائمة المشكلات", latest: "آخر العلامات الحيوية" }, problems: [], noProblems: only, diagnoses: null, latest: [], noVitals: only };
    drawRecord(d, false);
  }
  function loadRecord() {
    var id = recId;
    M.call("online_read", { section: "patient", query: { id: id, tab: recTab }, full: false }).then(function (d) {
      if ($("v-record").hidden || id !== recId) return;
      drawRecord(d, true);
    }).catch(function () { if (!$("v-record").hidden && id === recId) offlineRecord(); });
  }
  function showRecord(id, tab) {
    if (id !== recId) { $("v-record").textContent = ""; recMetric = 0; }
    recId = id; recTab = tab || "overview";
    M.show("v-record");
    loadRecord();
  }

  M.addViews(["v-today"], "d-today");
  M.addViews(["v-registry", "v-record"], "d-patients");
  M.pages = { showToday: showToday, showRegistry: showRegistry, showRecord: showRecord };
  // Shared with the other website-like screens (pages-acute.js…).
  M.ui = { esc: esc, icon: icon, badge: badge, panel: panel, empty: empty, pageHead: pageHead, live: live, nf: nf, wire: wire };
})();
