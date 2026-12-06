// The website's acute-care screens drawn by the app (owner, Dec 6): wards and beds, the ICU beds and ICU patients, the emergency board,
// the operating list and the anaesthetist's list, with the same markup and words as the website's pages
// (apps/hospital/src/app/[locale]/(system)/(app)/{wards,icu,emergency,theatre,anaesthesia}). With the internet the data comes from the
// hospital (GET /api/sync/v1/online/<page>) every 30 seconds; without it the screen is drawn from the encrypted copy on this computer.
// The buttons are the app's own steps (move, discharge, triage, care, decision, theatre checklist and stages, ventilation, handover…),
// which are recorded on this computer and sent to the hospital, so they work the same with and without the internet.
(function () {
  "use strict";
  var M = window.MED;
  if (!M || !M.ui) return;
  var U = M.ui, esc = U.esc, icon = U.icon, nf = U.nf;
  function $(id) { return document.getElementById(id); }
  var tone = {
    occupied: "bg-[var(--accent-soft)] text-[var(--accent-ink)]", available: "bg-[var(--dm-ok-soft)] text-[var(--dm-ok)]",
    cleaning: "bg-[var(--dm-warn-soft)] text-[var(--dm-warn)]", out_of_service: "bg-[var(--dm-sunk)] text-[var(--dm-muted)]",
    ok: "bg-[var(--dm-ok-soft)] text-[var(--dm-ok)]", warn: "bg-[var(--dm-warn-soft)] text-[var(--dm-warn)]", crit: "bg-[var(--dm-crit-soft)] text-[var(--dm-crit)]",
    sunk: "bg-[var(--dm-sunk)] text-[var(--dm-ink)]", muted: "bg-[var(--dm-sunk)] text-[var(--dm-muted)]", accent: "bg-[var(--accent-soft)] text-[var(--accent-ink)]"
  };
  function pill(cls, html, extra) { return '<span class="dm-pill ' + (extra ? extra + " " : "") + cls + '">' + html + "</span>"; }
  function head(title, lead, online) {
    return '<div><div class="sx-page-h"><div class="min-w-0"><p class="sx-eyebrow">التنويم والطوارئ</p><h1 class="sx-h1">' + title + '</h1><p class="sx-lead">' + lead + '</p></div><div class="flex flex-wrap items-center gap-2">' + U.live(online) + "</div></div></div>";
  }
  function alertBox(text) { return '<div class="mb-4"><div class="sx-alert" data-tone="error" role="alert"><div>' + esc(text) + "</div></div></div>"; }
  function emptyPanel(iconName, text, cls) { return '<div class="' + (cls || "dm-panel") + '">' + U.empty(iconName, esc(text)) + "</div>"; }
  function counts(list, cls) {
    return '<ul class="flex flex-wrap gap-2">' + list.map(function (c) { return '<li class="dm-pill ' + (typeof cls === "function" ? cls(c) : cls) + '"><span class="dm-num font-semibold">' + nf.format(c[1]) + "</span> " + esc(c[2]) + "</li>"; }).join("") + "</ul>";
  }
  function branchNav(d, onPick) {
    if (!d.branches || d.branches.length < 2) return d.branch ? '<span class="dm-muted text-sm"><bdi>' + esc(d.branch.name) + "</bdi></span>" : "";
    return '<nav aria-label="الفرع" class="dm-seg">' + d.branches.map(function (b) { return '<a href="#" data-branch="' + esc(b.id) + '"' + (d.branch && b.id === d.branch.id ? ' aria-current="true"' : "") + "><bdi>" + esc(b.name) + "</bdi></a>"; }).join("") + "</nav>";
  }
  var hm = new Intl.DateTimeFormat("ar-u-nu-latn", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  function time(iso) { return iso ? hm.format(new Date(iso)) : ""; }
  var stamp = new Intl.DateTimeFormat("ar-u-nu-latn", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  function ageOf(birth) { if (!birth) return null; return Math.floor((Date.now() - new Date(birth + "T00:00:00Z").getTime()) / (365.25 * 86400000)); }
  function pt(id) { return (((M.snapshot() || {}).patients) || {})[id] || {}; }
  function patientLink(id, name, cls) { return id ? '<a href="#" class="' + (cls || "hover:underline") + '" data-patient="' + esc(id) + '"><bdi>' + esc(name) + "</bdi></a>" : "<bdi>" + esc(name) + "</bdi>"; }

  // The app's own steps, dressed as the website's buttons; `pick` keeps and renames the ones the website shows in that place.
  function dress(btns, pick, cls) {
    return btns.filter(function (b) { return !pick || Object.prototype.hasOwnProperty.call(pick, b.textContent); }).map(function (b) {
      var label = b.textContent;
      if (pick && pick[label]) { b.lastChild.textContent = pick[label]; }
      if (label === "نقل سرير" && b.firstChild && b.firstChild.dataset) b.firstChild.innerHTML = icon("swap-regular", 15);
      b.className = cls || "dm-btn dm-btn-quiet min-h-9";
      b.removeAttribute("data-size");
      return b;
    });
  }
  function fill(root, sel, make) {
    Array.prototype.forEach.call(root.querySelectorAll(sel), function (box) { make(box).forEach(function (b) { box.appendChild(b); }); if (!box.firstChild) box.remove(); });
  }

  // One screen = one section element, a loader (online), an offline drawer and a 30-second refresh while it is open.
  function screen(id, dock, section, offline, draw) {
    var st = { query: {}, timer: null };
    function load() {
      M.call("online_read", { section: section, query: st.query, full: false }).then(function (d) {
        if ($(id).hidden) return;
        draw(d, true);
      }).catch(function () { if (!$(id).hidden) offline(); });
    }
    function showIt(query) {
      if (query) st.query = query;
      M.show(id);
      if (!$(id).firstChild) offline();
      load();
      clearInterval(st.timer);
      st.timer = setInterval(function () { if ($(id).hidden) { clearInterval(st.timer); return; } if (!$(id).contains(document.activeElement) || document.activeElement === document.body) load(); }, 30000);
    }
    var sec = document.createElement("section"); sec.id = id; sec.hidden = true;
    var anchor = $("v-record"); anchor.parentNode.insertBefore(sec, anchor.nextSibling);
    M.addViews([id], dock);
    st.show = showIt; st.load = load;
    return st;
  }
  function wireCommon(v, st, again) {
    Array.prototype.forEach.call(v.querySelectorAll("[data-branch]"), function (a) { a.addEventListener("click", function (e) { e.preventDefault(); st.query.b = a.dataset.branch; again(); }); });
    Array.prototype.forEach.call(v.querySelectorAll("[data-patient]"), function (a) { a.addEventListener("click", function (e) { e.preventDefault(); M.pages.showRecord(a.dataset.patient, "overview"); }); });
  }

  // ------------------------------------------------------------------------------------------------ Wards and beds (الأجنحة والأسرّة)
  var VIEWS = { floor: "أسرّة الطوابق", icuBeds: "أسرّة العناية المركّزة", icu: "مرضى العناية المركّزة" };
  function wardSwitch(current) {
    return '<nav class="dm-seg mb-4 flex-wrap" aria-label="الأجنحة والأسرّة · العناية المركّزة">' + ["floor", "icuBeds", "icu"].map(function (k) {
      return '<a href="#" data-view="' + k + '"' + (current === k ? ' aria-current="page"' : "") + ">" + VIEWS[k] + "</a>";
    }).join("") + "</nav>";
  }
  function wireSwitch(v) {
    Array.prototype.forEach.call(v.querySelectorAll("[data-view]"), function (a) {
      a.addEventListener("click", function (e) { e.preventDefault(); var k = a.dataset.view; if (k === "icu") icu.show(); else wards.show({ b: wards.query.b, k: k === "icuBeds" ? "icu" : "" }); });
    });
  }
  function ewsPill(e) {
    if (!e) return "";
    return '<span class="dm-pill shrink-0 ' + tone[e.tone] + '" title="' + esc(e.short + " " + e.score + " · " + e.band + (e.overdue ? " · " + e.overdue : "")) + '">' + (e.alert ? icon("siren-regular", 12) : "")
      + "<span>" + esc(e.short) + '</span> <span class="dm-num font-semibold">' + e.score + '</span><span class="max-sm:hidden"> · ' + esc(e.band) + "</span>" + (e.overdue ? icon("warning-regular", 12) : "") + "</span>";
  }
  // A free bed's own buttons (online only, as on the website): ready after cleaning, out of service, back in service.
  function bedButtons(b, w, d) {
    if (!d.can || !d.bedIds) return "";
    var c = d.can, out = "";
    var btn = function (status, label, cls) { return '<button type="button" class="dm-btn ' + cls + ' min-h-9 w-full" data-bed-status="' + status + '" data-bed-id="' + esc(b.id) + '">' + label + "</button>"; };
    if (b.state === "cleaning" && c.clean) out += btn("available", "جاهز للاستخدام", "dm-btn-quiet");
    if (c.manage && b.state !== "out_of_service") out += btn("out_of_service", "خارج الخدمة", "dm-btn-text");
    if (c.manage && b.state === "out_of_service") out += btn("available", "إعادة للخدمة", "dm-btn-quiet");
    return out;
  }
  var BED_STEPS = { "نقل سرير": "نقل", "خروج": "خروج" }, WAIT_STEPS = { "سرير": "تخصيص سرير" };
  function drawWards(d, online) {
    var v = $("v-wards"), html = '<div class="sx-dm">' + head("الأجنحة والأسرّة", "لوحة الأسرّة في الفرع: من في كل سرير ومنذ متى، والأسرّة الجاهزة، والتنويم والنقل والخروج.", online);
    if (d.allowed === false) { v.innerHTML = html + emptyPanel("lock", d.reason, "sx-panel") + "</div>"; return; }
    html += wardSwitch(d.icuView ? "icuBeds" : "floor");
    if (d.failed) html += alertBox("لم نتمكن من الوصول إلى قاعدة بيانات المستشفى الآن. حاول مجددًا بعد قليل.");
    if (!d.branch) { v.innerHTML = html + emptyPanel("bed", d.empty || "لا يوجد فرع بعد.", "sx-panel") + "</div>"; wireSwitch(v); return; }
    html += '<div class="mb-4 flex flex-wrap items-center justify-between gap-3">' + counts(d.counts, function (c) { return tone[c[0]]; }) + branchNav(d) + "</div>";
    if (d.waiting.length) {
      html += '<section class="dm-panel mb-5 p-4"><h2 class="font-semibold">بانتظار سرير</h2><p class="dm-muted text-sm">مرضى نُوِّموا ولم يُخصَّص لهم سرير بعد.</p><ul class="mt-2 divide-y divide-[var(--dm-line)]">'
        + d.waiting.map(function (w) {
          return '<li class="flex flex-wrap items-center gap-3 py-2.5 text-sm"><div class="min-w-[12rem] flex-1"><p class="font-medium">' + patientLink(w.patientId, w.name) + ' <span class="dm-muted dm-num text-xs" dir="ltr">#' + esc(w.mrn) + '</span></p><p class="dm-muted text-xs"><bdi>' + esc(w.sub) + '</bdi></p></div><div class="flex flex-wrap gap-1.5" data-wait="' + esc(w.encounterId) + '"></div></li>';
        }).join("") + "</ul></section>";
    }
    if (!d.wards.length) html += emptyPanel("bed", d.words ? d.words.noWard : "لا يوجد جناح بعد.");
    else html += '<div class="space-y-6">' + d.wards.map(function (w) {
      return '<section><div class="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1"><h2 class="text-lg font-semibold"><bdi>' + esc(w.name) + '</bdi></h2><span class="dm-muted text-sm">' + esc(w.sub) + "</span>"
        + (w.closed ? pill(tone.muted, "مغلق") : "") + '</div><ul class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">' + w.beds.map(function (b) {
          var o = b.occupant;
          var top = '<div class="flex items-center justify-between gap-2"><span class="dm-num font-semibold" dir="ltr">' + esc(b.label) + '</span><span class="flex flex-wrap items-center justify-end gap-1">' + (o ? ewsPill(o.ews) : "") + pill(tone[b.state] || tone.muted, esc(b.status)) + "</span></div>";
          var body = o ? '<div class="min-w-0 flex-1 text-sm"><p class="truncate font-medium">' + patientLink(o.patientId, o.name) + '</p><p class="dm-muted text-xs"><span class="dm-num" dir="ltr">#' + esc(o.mrn) + "</span>" + (o.age !== null && o.age !== undefined ? ' · <span class="dm-num">' + o.age + "</span>" : "") + (o.day ? " · " + esc(o.day) : "") + '</p><p class="dm-muted truncate text-xs"><bdi>' + esc(o.reason) + '</bdi></p></div><div class="flex flex-wrap gap-1.5" data-bed="' + esc(o.encounterId) + '" data-nursing="' + (d.nursing ? 1 : 0) + '"></div>'
            : '<div class="mt-auto space-y-1.5">' + bedButtons(b, w, d) + "</div>";
          return '<li class="dm-panel flex min-h-[9.5rem] flex-col gap-2 p-3.5 ' + (o ? "" : "border-dashed") + '" data-state="' + esc(b.state) + '">' + top + body + "</li>";
        }).join("") + "</ul></section>";
    }).join("") + "</div>";
    v.innerHTML = html + "</div>";
    var back = function () { wards.show(); };
    fill(v, "[data-bed]", function (box) {
      var out = [];
      if (box.dataset.nursing === "1") { var n = document.createElement("button"); n.type = "button"; n.className = "dm-btn dm-btn-quiet min-h-9"; n.innerHTML = icon("heartbeat-regular", 15) + "التمريض"; n.addEventListener("click", function () { M.worklist(); }); out.push(n); }
      return out.concat(dress(M.actsFor(box.dataset.bed, back), BED_STEPS));
    });
    fill(v, "[data-wait]", function (box) { return dress(M.actsFor(box.dataset.wait, back), WAIT_STEPS); });
    Array.prototype.forEach.call(v.querySelectorAll("[data-bed-status]"), function (b) {
      b.addEventListener("click", function () {
        b.disabled = true;
        M.call("online_write", { section: "wards", body: { op: "bed_status", bed: b.dataset.bedId, status: b.dataset.bedStatus }, full: false })
          .then(function (r) { if (r && r.status === "error") { M.say(r.message || "تعذّر الحفظ."); b.disabled = false; } else { M.say(""); wards.load(); } })
          .catch(function (e) { b.disabled = false; M.say(e && e.code === "offline" ? "تغيير حالة السرير يحتاج اتصالًا بالمستشفى." : M.words(e)); });
      });
    });
    wireSwitch(v); wireCommon(v, wards, function () { wards.show(); });
  }
  // Without the internet: the beds in the copy (who lies where, and the ready beds); cleaning and closed beds are known only online.
  function offlineWards() {
    var snap = M.snapshot() || {}, icuView = wards.query.k === "icu", out = [];
    (snap.branches || []).forEach(function (b) {
      var byWard = {};
      var put = function (ward, bed) { (byWard[ward] = byWard[ward] || []).push(bed); };
      var icuWards = {};
      (b.icu || []).forEach(function (x) { if (x.ward) icuWards[x.ward] = true; });
      (b.beds || []).forEach(function (x) { if (/icu|عناية/i.test(x.ward)) icuWards[x.ward] = true; put(x.ward, { id: x.id, label: x.label, state: "available", status: "جاهز", occupant: null }); });
      var waiting = [];
      (b.inpatients || []).forEach(function (i) {
        var p = pt(i.patientId);
        if (!i.bed) { waiting.push({ encounterId: i.encounterId, patientId: i.patientId, name: p.name || "مريض", mrn: p.mrn || "", sub: i.reason || "" }); return; }
        var days = Math.max(0, Math.floor((Date.now() - new Date(i.admittedAt).getTime()) / 86400000));
        put(i.ward || "", { id: i.encounterId, label: i.bed, state: "occupied", status: "مشغول", occupant: { encounterId: i.encounterId, patientId: i.patientId, name: p.name || "مريض", mrn: p.mrn || "", age: ageOf(p.birthDate), day: days === 0 ? "اليوم" : "اليوم " + (days + 1), reason: i.reason || "", ews: null } });
      });
      var wardsOut = Object.keys(byWard).filter(function (w) { return !!icuWards[w] === icuView; }).sort(function (a, b) { return String(a).localeCompare(String(b)); }).map(function (w) {
        var beds = byWard[w].sort(function (x, y) { return x.label.length - y.label.length || (x.label < y.label ? -1 : 1); });
        var ready = beds.filter(function (x) { return !x.occupant; }).length;
        return { id: w, name: w, sub: ready + " جاهز من " + beds.length + " في النسخة المحفوظة", beds: beds };
      });
      var all = wardsOut.reduce(function (a, w) { return a.concat(w.beds); }, []);
      out.push({ branch: { id: b.id, name: b.name }, wards: wardsOut, waiting: waiting, counts: [["occupied", all.filter(function (x) { return x.occupant; }).length, "مشغول"], ["available", all.filter(function (x) { return !x.occupant; }).length, "جاهز"]] });
    });
    var pick = out.filter(function (x) { return x.branch.id === wards.query.b; })[0] || out[0];
    if (!pick) { drawWards({ allowed: true, branches: [], branch: null, empty: "لا توجد نسخة محفوظة على هذا الكمبيوتر بعد." }, false); return; }
    drawWards({ allowed: true, branches: out.map(function (x) { return x.branch; }), branch: pick.branch, icuView: icuView, counts: pick.counts, waiting: pick.waiting, wards: pick.wards, nursing: true, words: { noWard: "لا أسرّة في النسخة المحفوظة." } }, false);
  }
  var wards = screen("v-wards", "d-wards", "wards", function () { offlineWards(); }, function (d, online) { d.bedIds = online; drawWards(d, online); });

  // ------------------------------------------------------------------------------------------------ ICU patients (العناية المركّزة)
  var riskTone = { low: tone.ok, low_medium: tone.warn, medium: tone.warn, high: tone.crit };
  var VENT = { room_air: "هواء الغرفة", nasal_cannula: "قنية أنفية", face_mask: "قناع", hfnc: "تدفق عالٍ HFNC", niv_cpap: "CPAP", niv_bipap: "BiPAP", invasive_vc: "تهوية غازية حجمية", invasive_pc: "تهوية غازية ضغطية", invasive_psv: "دعم ضغطي", other: "غير ذلك" };
  var AIRWAY = { none: "لا يوجد", ett: "أنبوب رغامي", tracheostomy: "فغر رغامي", other: "غير ذلك" };
  var ICU_STEPS = { "علامات": "تسجيل علامات وحساب NEWS2", "التهوية": "تسجيل التهوية", "تسليم": "كتابة تسليم", "الإنذار": "استجابة" };
  function drawIcu(d, online) {
    var v = $("v-icu2"), w = d.words || {};
    var html = '<div class="sx-dm">' + head("العناية المركّزة", "مرضى العناية المركّزة في الفرع: درجة NEWS2 واتجاهها، التنبيهات والاستجابة لها، التهوية، توازن السوائل، والتسليم بصيغة SBAR.", online) + wardSwitch("icu");
    if (d.allowed === false) { v.innerHTML = html + emptyPanel("lock", d.reason, "sx-panel") + "</div>"; wireSwitch(v); return; }
    if (d.readOnly) html += '<div class="mb-4"><div class="sx-alert" data-tone="warn" role="status"><div>' + esc(d.readOnly) + "</div></div></div>";
    if (d.failed) html += alertBox(w.unavailable || "تعذّر تحميل البيانات الآن. حاول بعد قليل.");
    if (d.candidates && d.candidates.length) html += '<section class="dm-panel mb-4 p-4"><h2 class="mb-2 font-semibold">' + esc(d.candidatesTitle) + '</h2><ul class="divide-y divide-[var(--dm-line)]">'
      + d.candidates.map(function (x) { return '<li class="flex flex-wrap items-center justify-between gap-2 py-2"><span><bdi>' + esc(x.text) + '</bdi> <span class="dm-muted dm-num text-xs">#' + esc(x.mrn) + "</span> · <bdi>" + esc(x.bed) + "</bdi></span></li>"; }).join("") + "</ul></section>";
    if (!d.episodes || !d.episodes.length) { v.innerHTML = html + emptyPanel("heartbeat", d.empty || "لا يوجد مريض في العناية المركّزة الآن.") + "</div>"; wireSwitch(v); return; }
    var c = d.chosen;
    html += '<div class="grid gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]"><ul class="dm-panel h-fit divide-y divide-[var(--dm-line)] p-2">' + d.episodes.map(function (e) {
      return '<li><a href="#" data-episode="' + esc(e.id) + '"' + (c && c.id === e.id ? ' aria-current="true"' : "") + ' class="block rounded-xl p-3 hover:bg-[var(--dm-sunk)] aria-[current=true]:bg-[var(--dm-sunk)]"><span class="flex items-start justify-between gap-2"><span class="min-w-0"><span class="block font-semibold"><bdi>' + esc(e.patient) + '</bdi></span><span class="dm-muted text-xs">#' + esc(e.mrn) + (e.bed ? " · <bdi>" + esc(e.bed) + "</bdi>" : "") + "</span></span>"
        + (e.score !== null && e.score !== undefined ? pill(riskTone[e.risk] || tone.ok, '<span class="dm-num font-semibold">' + e.score + "</span>", "shrink-0") : "") + "</span>"
        + (e.alerts ? '<span class="mt-1 flex items-center gap-1 text-xs text-[var(--dm-crit)]">' + icon("siren-regular", 14) + esc(e.alerts) + "</span>" : "") + "</a></li>";
    }).join("") + "</ul>";
    if (c) {
      html += '<div class="space-y-4"><section class="dm-panel p-4"><div class="flex flex-wrap items-start justify-between gap-3"><div class="min-w-0"><h2 class="text-lg font-semibold"><bdi>' + esc(c.patient) + '</bdi> <span class="dm-muted dm-num text-sm font-normal">#' + esc(c.mrn) + '</span></h2><p class="dm-muted text-sm"><bdi>' + esc(c.sub) + '</bdi></p></div><div class="flex flex-wrap gap-2" data-icu="' + esc(c.encounterId) + '"></div></div></section>';
      html += '<section class="dm-panel p-4"><h3 class="mb-3 font-semibold">' + esc(w.trend) + "</h3>" + (!c.trend.length ? '<p class="dm-muted text-sm">' + esc(w.noScores) + "</p>"
        : '<ol class="flex items-end gap-1.5 overflow-x-auto pb-1" dir="ltr">' + c.trend.map(function (s) {
          return '<li class="flex w-9 shrink-0 flex-col items-center gap-1"><span class="dm-num text-xs font-semibold">' + s.score + '</span><span class="w-full rounded-t ' + (riskTone[s.risk] || tone.ok) + '" style="height:' + Math.max(6, (s.score / c.max) * 80) + 'px"></span><span class="dm-muted dm-num text-[10px]">' + esc(s.at) + "</span></li>";
        }).join("") + "</ol>") + (c.last ? '<p class="mt-2 text-sm">' + esc(c.last) + "</p>" : "") + "</section>";
      html += '<section class="dm-panel p-4"><div class="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 class="font-semibold">' + esc(w.alerts) + "</h3></div>" + (!c.alerts.length ? '<p class="dm-muted text-sm">' + esc(w.noAlerts) + "</p>"
        : '<ul class="divide-y divide-[var(--dm-line)]">' + c.alerts.map(function (a) { return '<li class="py-2"><p class="font-semibold ' + (a.high ? "text-[var(--dm-crit)]" : "text-[var(--dm-warn)]") + '">' + esc(a.head) + '</p><p class="text-sm"><bdi>' + esc(a.detail) + '</bdi></p><p class="dm-muted text-xs"><span class="dm-num">' + esc(a.sub) + "</span></p></li>"; }).join("") + "</ul>") + "</section>";
      html += '<div class="grid gap-4 xl:grid-cols-2"><section class="dm-panel p-4"><h3 class="mb-3 font-semibold">' + esc(w.vent) + "</h3>" + (!c.vent.length ? '<p class="dm-muted text-sm">' + esc(w.noVent) + "</p>"
        : '<ul class="divide-y divide-[var(--dm-line)] text-sm">' + c.vent.map(function (x) { return '<li class="flex flex-wrap items-center justify-between gap-2 py-2 ' + (x.inError ? "line-through opacity-60" : "") + '"><span>' + esc(x.text) + '</span><span class="dm-muted dm-num text-xs">' + esc(x.at) + "</span></li>"; }).join("") + "</ul>") + "</section>";
      html += '<section class="dm-panel p-4"><h3 class="mb-3 font-semibold">' + esc(w.fluid) + "</h3>" + (c.fluid ? '<dl class="grid grid-cols-3 gap-2 text-center">' + c.fluid.map(function (f) { return '<div class="rounded-xl bg-[var(--dm-sunk)] p-2"><dt class="dm-muted text-xs">' + esc(f[0]) + '</dt><dd class="dm-num font-semibold" dir="ltr">' + esc(f[1]) + " ml</dd></div>"; }).join("") + "</dl>" : '<p class="dm-muted text-sm">' + esc(w.none) + "</p>") + "</section></div>";
      html += '<section class="dm-panel p-4"><h3 class="mb-3 font-semibold">' + esc(w.handover) + "</h3>" + (!c.handovers.length ? '<p class="dm-muted text-sm">' + esc(w.noHandover) + "</p>"
        : '<ul class="space-y-3">' + c.handovers.map(function (h) { return '<li class="rounded-xl border border-[var(--dm-line)] p-3 text-sm"><dl class="grid gap-1 sm:grid-cols-[auto_1fr] sm:gap-x-3">' + h.parts.map(function (x) { return '<div class="contents"><dt class="font-semibold">' + esc(x[0]) + "</dt><dd><bdi>" + esc(x[1]) + "</bdi></dd></div>"; }).join("") + '</dl><p class="dm-muted mt-2 text-xs">' + esc(h.sub) + "</p></li>"; }).join("") + "</ul>") + "</section></div>";
    }
    v.innerHTML = html + "</div></div>";
    fill(v, "[data-icu]", function (box) { return dress(M.icuActs(box.dataset.icu, function () { icu.show(); }), ICU_STEPS); });
    var firstBtn = v.querySelector("[data-icu] button"); if (firstBtn) firstBtn.className = "dm-btn dm-btn-primary min-h-9";
    Array.prototype.forEach.call(v.querySelectorAll("[data-episode]"), function (a) { a.addEventListener("click", function (e) { e.preventDefault(); icu.query.e = a.dataset.episode; icu.show(); }); });
    wireSwitch(v); wireCommon(v, icu, function () { icu.show(); });
  }
  function offlineIcu() {
    var list = M.icuList();
    var eps = list.map(function (s) { var p = pt(s.x.patientId); return { id: s.x.episodeId, encounterId: s.x.encounterId, patient: p.name || "مريض", mrn: p.mrn || "", bed: s.where, score: null, risk: "low", alerts: null, s: s }; });
    var c = eps.filter(function (e) { return e.id === icu.query.e; })[0] || eps[0];
    var chosen = c ? (function () {
      var x = c.s.x, vent = x.vent ? [{ text: (VENT[x.vent.mode] || x.vent.mode) + " · " + (AIRWAY[x.vent.airway] || x.vent.airway) + (x.vent.fio2 ? " · FiO2 " + x.vent.fio2 : "") + (x.vent.peep != null ? " · PEEP " + x.vent.peep : ""), at: stamp.format(new Date(x.vent.at)) }] : [];
      return { id: c.id, encounterId: c.encounterId, patient: c.patient, mrn: c.mrn, sub: (x.reason || "") + " · منذ " + stamp.format(new Date(x.startedAt)), trend: [], max: 7, last: null, alerts: [], vent: vent, fluid: null,
        handovers: x.handover ? [{ parts: [], sub: stamp.format(new Date(x.handover.writtenAt)) + " · " + (x.handover.accepted ? "مقبول" : "بانتظار القبول") }] : [] };
    })() : null;
    drawIcu({ allowed: true, episodes: eps, chosen: chosen, empty: "لا يوجد مريض في العناية المركّزة في النسخة المحفوظة.",
      words: { trend: "الاتجاه (آخر الدرجات)", noScores: "تظهر الدرجات عند توفر الاتصال بالمستشفى.", alerts: "التنبيهات", noAlerts: "تظهر التنبيهات عند توفر الاتصال بالمستشفى.", vent: "التهوية", noVent: "لا توجد قراءات تهوية.", fluid: "توازن السوائل (24 ساعة)", none: "يظهر عند توفر الاتصال بالمستشفى.", handover: "التسليم SBAR", noHandover: "لا يوجد تسليم." } }, false);
  }
  var icu = screen("v-icu2", "d-wards", "icu", offlineIcu, drawIcu);

  // ------------------------------------------------------------------------------------------------ Emergency board (قسم الطوارئ)
  var LEVEL_TONE = { 1: "bg-[var(--dm-crit-soft)] text-[var(--dm-crit)] ring-1 ring-[var(--dm-crit)]", 2: tone.crit, 3: tone.warn, 4: tone.ok, 5: tone.muted };
  var LEVELS = { 1: "إنعاش", 2: "طارئ جدًا", 3: "عاجل", 4: "أقل عجلة", 5: "غير عاجل" }, TARGET = { 0: 15, 1: 0, 2: 15, 3: 30, 4: 60, 5: 120 };
  var TARGET_TEXT = { 1: "فورًا", 2: "خلال 15 دقيقة", 3: "خلال 30 دقيقة", 4: "خلال ساعة", 5: "خلال ساعتين" };
  function mins(n) { return n < 60 ? n + " د" : Math.floor(n / 60) + " س " + (n % 60) + " د"; }
  var ER_STEPS = { "فرز": "فرز", "بدء الرعاية": "بدء العلاج", "قرار": "القرار" };
  function drawEr(d, online) {
    var v = $("v-er"), html = '<div class="sx-dm">' + head("قسم الطوارئ", "لوحة الطوارئ في الفرع: المرضى حسب درجة الفرز ومدة الانتظار، والوصول والفرز والعلاج والقرار النهائي.", online);
    if (d.allowed === false) { v.innerHTML = html + emptyPanel("lock", d.reason, "sx-panel") + "</div>"; return; }
    if (d.failed) html += alertBox("لم نتمكن من الوصول إلى قاعدة بيانات المستشفى الآن. حاول مجددًا بعد قليل.");
    if (!d.branch) { v.innerHTML = html + emptyPanel("siren", d.empty || "لا يوجد فرع بعد.", "sx-panel") + "</div>"; return; }
    html += '<div class="mb-4 flex flex-wrap items-center justify-between gap-3">' + counts(d.counts, function (c) { return c[0] === "over" && c[1] ? tone.crit : c[0] === "care" ? tone.accent : tone.sunk; }) + branchNav(d) + "</div>";
    if (!d.patients.length) html += emptyPanel("siren", d.empty, "dm-panel mb-5");
    else html += '<ul class="mb-6 space-y-2.5" aria-label="قسم الطوارئ">' + d.patients.map(function (p) {
      return '<li class="dm-panel flex flex-wrap items-center gap-x-4 gap-y-3 p-3.5 ' + (p.late ? "ring-1 ring-[var(--dm-crit)]" : "") + '" data-level="' + (p.level || 0) + '"><div class="flex w-[7.5rem] shrink-0 flex-col items-start gap-1">'
        + (p.level ? pill(LEVEL_TONE[p.level], esc(p.levelText), "dm-num font-semibold") : pill("border border-dashed border-[var(--dm-line)] text-[var(--dm-muted)]", esc(p.levelText)))
        + (p.ambulance ? '<span class="dm-muted inline-flex items-center gap-1 text-xs">' + icon("ambulance-regular", 14) + esc(p.arrival) + "</span>" : '<span class="dm-muted text-xs">' + esc(p.arrival) + "</span>") + "</div>"
        + '<div class="min-w-[12rem] flex-1 text-sm"><p class="font-medium">' + patientLink(p.patientId, p.name) + ' <span class="dm-muted dm-num text-xs" dir="ltr">#' + esc(p.mrn) + "</span>" + (p.age !== null && p.age !== undefined ? '<span class="dm-muted text-xs"> · <span class="dm-num">' + p.age + "</span></span>" : "") + "</p>"
        + '<p class="dm-muted"><bdi>' + esc(p.complaint) + "</bdi></p>" + (p.note ? '<p class="dm-muted text-xs"><bdi>' + esc(p.note) + "</bdi></p>" : "") + "</div>"
        + '<div class="min-w-[9rem] text-sm"><p class="' + (p.late ? "font-semibold text-[var(--dm-crit)]" : "font-medium") + '">' + esc(p.wait) + '</p><p class="dm-muted text-xs">' + esc(p.waitSub) + "</p></div>"
        + '<div class="flex flex-wrap gap-1.5" data-er="' + esc(p.encounterId) + '" data-lv="' + (p.level || "") + '"></div></li>';
    }).join("") + "</ul>";
    if (d.done && d.done.length) html += '<section class="dm-panel p-4"><h2 class="font-semibold">' + esc(d.doneTitle) + '</h2><ul class="mt-2 divide-y divide-[var(--dm-line)]">'
      + d.done.map(function (x) { return '<li class="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"><span class="font-medium"><bdi>' + esc(x.name) + '</bdi></span><span class="dm-muted">' + esc(x.sub) + "</span></li>"; }).join("") + "</ul></section>";
    v.innerHTML = html + "</div>";
    fill(v, "[data-er]", function (box) { return dress(M.actsFor(box.dataset.er, function () { er.show(); }), box.dataset.lv ? { "فرز": "إعادة الفرز", "بدء الرعاية": "بدء العلاج", "قرار": "القرار" } : ER_STEPS); });
    wireCommon(v, er, function () { er.show(); });
  }
  function offlineEr() {
    var snap = M.snapshot() || {}, bs = snap.branches || [];
    var b = bs.filter(function (x) { return x.id === er.query.b; })[0] || bs[0];
    if (!b) { drawEr({ allowed: true, branch: null, empty: "لا توجد نسخة محفوظة على هذا الكمبيوتر بعد." }, false); return; }
    var now = Date.now(), m = function (iso) { return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000)); };
    var list = (b.emergency || []).map(function (e) {
      var p = pt(e.patientId), late = !e.seen && m(e.arrivedAt) > TARGET[e.level || 0], stage = e.seen ? "care" : e.level ? "waiting" : "triage";
      return { encounterId: e.encounterId, patientId: e.patientId, name: p.name || "مريض", mrn: p.mrn || "", age: ageOf(p.birthDate), level: e.level, levelText: e.level ? e.level + " · " + LEVELS[e.level] : "لم يُفرز",
        ambulance: false, arrival: "", complaint: e.complaint || "", note: null, late: late, stage: stage,
        wait: e.seen && e.bay ? "في " + e.bay : "ينتظر منذ " + mins(m(e.arrivedAt)), waitSub: late ? "تجاوز الوقت المستهدف" : e.level && !e.seen ? TARGET_TEXT[e.level] : stamp.format(new Date(e.arrivedAt)) };
    }).sort(function (x, y) { return (x.level ? 1 : 0) - (y.level ? 1 : 0) || (x.level || 0) - (y.level || 0); });
    var cnt = function (k) { return list.filter(function (p) { return k === "over" ? p.late : p.stage === k; }).length; };
    drawEr({ allowed: true, branches: bs.map(function (x) { return { id: x.id, name: x.name }; }), branch: { id: b.id, name: b.name }, empty: "لا مرضى في الطوارئ في النسخة المحفوظة.",
      counts: [["triage", cnt("triage"), "بانتظار الفرز"], ["waiting", cnt("waiting"), "بانتظار الطبيب"], ["care", cnt("care"), "قيد العلاج"], ["over", cnt("over"), "تجاوزوا وقت الانتظار"]], patients: list, done: [] }, false);
  }
  var er = screen("v-er", "d-er", "emergency", offlineEr, drawEr);

  // ------------------------------------------------------------------------------------------------ Operating list (غرف العمليات)
  var CASE_TONE = { scheduled: tone.sunk, in_room: tone.accent, started: tone.crit, ended: tone.warn, recovery: tone.warn, done: tone.ok, cancelled: tone.muted + " line-through" };
  var CASE_STATUS = { scheduled: "مجدولة", in_room: "في الغرفة", started: "بدأت", ended: "انتهت الجراحة", recovery: "في الإفاقة", done: "انتهت", cancelled: "أُلغيت" };
  function dayNav(d, st) {
    var x = d.day;
    if (!x) return "<span></span>";
    return '<nav aria-label="اليوم" class="flex items-center gap-2"><a href="#" data-day="' + x.prev + '" class="sx-cal-nav" aria-label="اليوم السابق">' + icon("caretleft-regular", 16).replace("<svg", '<svg class="sx-flip"') + "</a>"
      + '<span class="min-w-[10rem] text-center font-semibold">' + esc(x.label) + '</span><a href="#" data-day="' + x.next + '" class="sx-cal-nav" aria-label="اليوم التالي">' + icon("caret-regular", 16).replace("<svg", '<svg class="sx-flip"') + "</a>"
      + (x.day !== x.today ? '<a href="#" data-day="' + x.today + '" class="dm-btn dm-btn-text min-h-9">' + esc(x.todayWord) + "</a>" : "") + "</nav>";
  }
  function wireDays(v, st) { Array.prototype.forEach.call(v.querySelectorAll("[data-day]"), function (a) { a.addEventListener("click", function (e) { e.preventDefault(); st.query.d = a.dataset.day; st.show(); }); }); }
  function drawTheatre(d, online) {
    var v = $("v-theatre2"), html = '<div class="sx-dm">' + head("غرف العمليات", "قائمة العمليات لليوم في كل غرفة: الحجز، وقائمة التحقق قبل الدخول، ومراحل العملية حتى الإفاقة.", online);
    if (d.allowed === false) { v.innerHTML = html + emptyPanel("lock", d.reason, "sx-panel") + "</div>"; return; }
    if (d.failed) html += alertBox("لم نتمكن من الوصول إلى قاعدة بيانات المستشفى الآن. حاول مجددًا بعد قليل.");
    if (!d.branch) { v.innerHTML = html + emptyPanel("scissors", d.empty || "لا يوجد فرع بعد.", "sx-panel") + "</div>"; return; }
    html += '<div class="mb-4 flex flex-wrap items-center justify-between gap-3">' + dayNav(d, theatre) + branchNav(d) + "</div>";
    html += '<div class="mb-5">' + counts(d.counts || [], tone.sunk) + "</div>";
    if (!d.rooms || !d.rooms.length) html += emptyPanel("scissors", d.noRoom || "لا توجد غرفة عمليات بعد.");
    else html += '<div class="grid gap-5 lg:grid-cols-2">' + d.rooms.map(function (r) {
      return '<section class="dm-panel p-4"><div class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1"><h2 class="text-lg font-semibold"><bdi>' + esc(r.name) + "</bdi></h2>" + (r.closed ? pill(tone.muted, esc(d.closedTag)) : "") + "</div>"
        + (!r.cases.length ? '<p class="dm-muted py-3 text-sm">' + esc(d.noCases) + "</p>" : '<ol class="space-y-2.5">' + r.cases.map(function (c) {
          return '<li class="rounded-2xl border border-[var(--dm-line)] p-3" data-status="' + esc(c.status) + '"><div class="flex flex-wrap items-start justify-between gap-2"><p class="dm-num text-sm font-semibold" dir="ltr">' + esc(c.time) + "</p>"
            + (c.priority ? pill(tone.crit, esc(c.priority)) : "") + pill(CASE_TONE[c.status] || tone.sunk, esc(c.statusText) + (c.stageAt ? '<span class="dm-num font-normal"> · ' + esc(c.stageAt) + "</span>" : "")) + "</div>"
            + '<p class="mt-1 font-medium"><bdi>' + esc(c.procedure) + '</bdi></p><p class="dm-muted text-sm">' + patientLink(c.patientId, c.name) + ' <span class="dm-num text-xs" dir="ltr">#' + esc(c.mrn) + "</span>" + c.sub.map(function (x) { return x ? " · <bdi>" + esc(x) + "</bdi>" : ""; }).join("") + "</p>"
            + (c.cancelReason ? '<p class="dm-muted mt-1 text-xs"><bdi>' + esc(c.cancelReason) + "</bdi></p>" : "") + (c.opNote ? '<p class="dm-muted mt-1 line-clamp-2 text-xs"><bdi>' + esc(c.opNote) + "</bdi></p>" : "")
            + (c.checklist ? '<p class="mt-1.5 inline-flex items-center gap-1 text-xs ' + (c.checklist.done ? "text-[var(--dm-ok)]" : "dm-muted") + '">' + icon(c.checklist.done ? "check-fill" : "check-regular", 14) + esc(c.checklist.text) + "</p>" : "")
            + (c.phases && c.phases.length ? '<p class="mt-1.5 inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--dm-ok)]">' + c.phases.map(function (x) { return '<span class="inline-flex items-center gap-1">' + icon("check-fill", 14) + esc(x) + "</span>"; }).join("") + "</p>" : "")
            + (c.anaes ? '<a href="#" class="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-ink)] hover:underline" data-anaes="1">' + icon("anaesthesia-regular", 14) + esc(c.anaes) + "</a>" : "")
            + '<div class="mt-2.5 flex flex-wrap gap-1.5" data-case="' + esc(c.id) + '"></div></li>';
        }).join("") + "</ol>") + "</section>";
    }).join("") + "</div>";
    v.innerHTML = html + "</div>";
    fill(v, "[data-case]", function (box) { return dress(M.caseActs(box.dataset.case, function () { theatre.show(); }), null); });
    Array.prototype.forEach.call(v.querySelectorAll("[data-anaes]"), function (a) { a.addEventListener("click", function (e) { e.preventDefault(); anaes.show({ b: theatre.query.b, d: theatre.query.d }); }); });
    wireDays(v, theatre); wireCommon(v, theatre, function () { theatre.show(); });
  }
  function caseRows(b) {
    return (b.theatre || []).map(function (c) {
      var p = pt(c.patientId);
      return { c: c, p: p, row: { id: c.id, patientId: c.patientId, name: p.name || "مريض", mrn: p.mrn || "", status: c.status, time: time(c.startsAt), priority: null, statusText: CASE_STATUS[c.status] || c.status, stageAt: null,
        procedure: c.procedure, sub: [], cancelReason: null, opNote: null, checklist: c.status === "scheduled" ? { done: !!c.signIn, text: c.signIn ? "قائمة التحقق مؤكدة" : "قائمة التحقق لم تؤكَّد" } : null,
        phases: [c.timeOut ? "وقفة التأكد مؤكدة" : null, c.signOut ? "تأكيد الخروج مؤكد" : null].filter(Boolean), anaes: c.anaesthesia ? "سجل التخدير" : null } };
    });
  }
  function offlineTheatre() {
    var bs = (M.snapshot() || {}).branches || [], b = bs.filter(function (x) { return x.id === theatre.query.b; })[0] || bs[0];
    if (!b) { drawTheatre({ allowed: true, branch: null, empty: "لا توجد نسخة محفوظة على هذا الكمبيوتر بعد." }, false); return; }
    var all = caseRows(b), rooms = {};
    all.forEach(function (x) { (rooms[x.c.room] = rooms[x.c.room] || []).push(x.row); });
    var grp = function (s) { return s === "in_room" || s === "started" || s === "ended" ? "active" : s; };
    var n = function (k) { return all.filter(function (x) { return grp(x.c.status) === k; }).length; };
    drawTheatre({ allowed: true, branches: bs.map(function (x) { return { id: x.id, name: x.name }; }), branch: { id: b.id, name: b.name }, day: null, noRoom: "لا عمليات لهذا اليوم في النسخة المحفوظة.", noCases: "", closedTag: "",
      counts: [["scheduled", n("scheduled"), "مجدولة"], ["active", n("active"), "جارية"], ["recovery", n("recovery"), "في الإفاقة"], ["done", n("done"), "انتهت"]],
      rooms: Object.keys(rooms).sort(function (a, b) { return String(a).localeCompare(String(b)); }).map(function (r) { return { id: r, name: r, cases: rooms[r] }; }) }, false);
  }
  var theatre = screen("v-theatre2", "d-th", "theatre", offlineTheatre, drawTheatre);

  // ------------------------------------------------------------------------------------------------ Anaesthetist's list (التخدير)
  var STAGE_TONE = { none: tone.warn, assessed: tone.sunk, induced: tone.crit, emerged: tone.accent, discharged: tone.ok };
  var STAGE = { none: "بلا تقييم", assessed: "مقيَّم", induced: "تحت التخدير", emerged: "في الإفاقة", discharged: "خرج من الإفاقة" };
  var PLAN = { general: "تخدير عام", regional: "تخدير موضعي ناحي", local: "تخدير موضعي", sedation: "تهدئة" };
  function drawAnaes(d, online) {
    var v = $("v-anaes"), html = '<div class="sx-dm"><div><div class="sx-page-h"><div class="min-w-0"><p class="sx-eyebrow">التنويم والطوارئ</p><h1 class="sx-h1">التخدير</h1><p class="sx-lead">عمليات اليوم من جهة التخدير: التقييم قبل العملية، وسجل التخدير أثناءها، ثم الإفاقة والخروج منها.</p></div><div class="flex flex-wrap items-center gap-2">'
      + U.live(online) + '<button type="button" class="dm-btn dm-btn-quiet min-h-10" data-open-theatre="1">' + esc(d.openTheatre || "قائمة العمليات") + "</button></div></div></div>";
    if (d.allowed === false) { v.innerHTML = html + emptyPanel("lock", d.reason, "sx-panel") + "</div>"; return; }
    if (d.failed) html += alertBox("لم نتمكن من الوصول إلى قاعدة بيانات المستشفى الآن. حاول مجددًا بعد قليل.");
    if (!d.branch) { v.innerHTML = html + emptyPanel("anaesthesia", d.empty || "لا يوجد فرع بعد.", "sx-panel") + "</div>"; return; }
    html += '<div class="mb-4 flex flex-wrap items-center justify-between gap-3">' + dayNav(d, anaes) + branchNav(d) + "</div><div class=\"mb-5\">" + counts(d.counts || [], tone.sunk) + "</div>";
    if (!d.cases.length) html += emptyPanel("anaesthesia", d.noCases);
    else html += '<ol class="grid gap-3 lg:grid-cols-2">' + d.cases.map(function (c) {
      return '<li><div class="dm-panel block p-4" data-stage="' + esc(c.stage) + '"><div class="flex flex-wrap items-start justify-between gap-2"><p class="text-sm font-semibold"><span class="dm-num" dir="ltr">' + esc(c.time) + "</span> · <bdi>" + esc(c.room) + "</bdi></p>"
        + pill(STAGE_TONE[c.stage], esc(c.stageText) + (c.score ? '<span class="dm-num font-normal"> · ' + esc(c.score) + "</span>" : "")) + "</div>"
        + '<p class="mt-1 font-medium"><bdi>' + esc(c.name) + '</bdi> <span class="dm-muted dm-num text-xs" dir="ltr">#' + esc(c.mrn) + '</span></p><p class="dm-muted text-sm"><bdi>' + esc(c.procedure) + "</bdi>" + (c.surgeon ? " · <bdi>" + esc(c.surgeon) + "</bdi>" : "") + "</p>"
        + '<div class="mt-2 flex flex-wrap gap-1.5 text-xs">' + (c.plan ? pill(tone.sunk, esc(c.plan)) : "") + (c.caseStatus ? pill(tone.sunk, esc(c.caseStatus)) : "")
        + (c.asa ? pill(c.asa.warn ? tone.warn : tone.sunk, esc(c.asa.text), "dm-num") : "") + (c.difficult ? pill(tone.crit, icon("warning-regular", 12) + esc(c.difficult)) : "") + "</div>"
        + '<div class="mt-2.5 flex flex-wrap gap-1.5" data-case="' + esc(c.id) + '"></div></div></li>';
    }).join("") + "</ol>";
    v.innerHTML = html + "</div>";
    fill(v, "[data-case]", function (box) { return dress(M.caseActs(box.dataset.case, function () { anaes.show(); }), { "بدء التخدير": "بدء التخدير", "سجل التخدير": "سجل التخدير", "نهاية التخدير": "نهاية التخدير", "تقييم الإفاقة": "تقييم الإفاقة", "الخروج من الإفاقة": "الخروج من الإفاقة" }); });
    Array.prototype.forEach.call(v.querySelectorAll("[data-open-theatre]"), function (b) { b.addEventListener("click", function () { theatre.show({ b: anaes.query.b, d: anaes.query.d }); }); });
    wireDays(v, anaes); wireCommon(v, anaes, function () { anaes.show(); });
  }
  function offlineAnaes() {
    var bs = (M.snapshot() || {}).branches || [], b = bs.filter(function (x) { return x.id === anaes.query.b; })[0] || bs[0];
    if (!b) { drawAnaes({ allowed: true, branch: null, empty: "لا توجد نسخة محفوظة على هذا الكمبيوتر بعد." }, false); return; }
    var list = (b.theatre || []).map(function (c) {
      var p = pt(c.patientId), a = c.anaesthesia, st = a ? a.status : "none";
      return { id: c.id, stage: st, stageText: STAGE[st] || st, score: st === "emerged" && a && a.lastScore != null ? a.lastScore + "/10" : null, time: time(c.startsAt), room: c.room, name: p.name || "مريض", mrn: p.mrn || "",
        procedure: c.procedure, surgeon: "", plan: a ? PLAN[a.plan] : "", caseStatus: CASE_STATUS[c.status], asa: null, difficult: null };
    });
    var n = function (k) { return list.filter(function (c) { return c.stage === k; }).length; };
    drawAnaes({ allowed: true, branches: bs.map(function (x) { return { id: x.id, name: x.name }; }), branch: { id: b.id, name: b.name }, day: null, noCases: "لا عمليات في النسخة المحفوظة.",
      counts: [["none", n("none"), "بلا تقييم"], ["assessed", n("assessed"), "مقيَّمون"], ["induced", n("induced"), "تحت التخدير"], ["emerged", n("emerged"), "في الإفاقة"], ["discharged", n("discharged"), "خرجوا"]], cases: list }, false);
  }
  var anaes = screen("v-anaes", "d-an", "anaesthesia", offlineAnaes, drawAnaes);

  $("d-er").addEventListener("click", function () { er.show(); });
  $("d-an").addEventListener("click", function () { anaes.show(); });
  // Shared with the other website-like screen files (pages-clinical.js, pages-diag.js…).
  M.acute = { tone: tone, pill: pill, counts: counts, branchNav: branchNav, alertBox: alertBox, emptyPanel: emptyPanel, patientLink: patientLink, dress: dress, fill: fill,
    screen: screen, wireCommon: wireCommon, ewsPill: ewsPill, time: time, stamp: stamp, ageOf: ageOf, pt: pt };
  M.pages.showWards = function () { wards.show(); };
  M.pages.showIcu = function () { icu.show(); };
  M.pages.showEmergency = function () { er.show(); };
  M.pages.showTheatre = function () { theatre.show(); };
  M.pages.showAnaesthesia = function () { anaes.show(); };
})();
