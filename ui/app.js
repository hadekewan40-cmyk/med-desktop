// MED desktop screens (Phase 1 sign-in, Phase 2 local queue). They talk only to the app's own Rust commands, which talk to the hospital's sync gateway.
// The screens never see a token: only names and answers.
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var tauri = window.__TAURI__;
  var views = ["v-pair", "v-names", "v-pin", "v-newpin", "v-home", "v-vitals"];
  var chosen = null;

  var WORDS = {
    offline: "لا يوجد اتصال بالمستشفى. تحقّق من الإنترنت وحاول مجددًا.",
    device: "هذا الكمبيوتر لم يعد مربوطًا بالمستشفى. اطلب رمز ربط جديدًا من حساب المستشفى.",
    device_locked: "أُقفل هذا الجهاز مؤقتًا بعد محاولات خاطئة كثيرة. حاول بعد 15 دقيقة.",
    wrong: "الرمز غير صحيح.",
    new_pin: "اختر رمزك الخاص أولًا.",
    weak: "رمز سهل التخمين: تجنّب تكرار الرقم والتسلسل مثل 123456 والرموز الشائعة.",
    same: "اختر رمزًا مختلفًا عن الرمز المؤقت.",
    ended: "انتهت الجلسة. ادخل من جديد.",
    throttled: "محاولات كثيرة من هذا الاتصال. انتظر قليلًا ثم حاول.",
    invalid: "رمز الربط غير صحيح أو انتهت مدته. اطلب رمزًا جديدًا.",
    no_access: "دورك لا يسمح بعرض المرضى على هذا الجهاز.",
    failed: "حدث خطأ. حاول مجددًا."
  };

  function say(text) { $("msg").textContent = text || ""; }
  function words(e, formatText) {
    var code = (e && e.code) || "failed";
    if (code === "locked") {
      var t = e.until ? new Date(e.until).toLocaleTimeString("ar", { hour: "2-digit", minute: "2-digit" }) : "";
      return "أُقفل دخولك مؤقتًا بعد 5 محاولات خاطئة" + (t ? " حتى " + t : "") + ".";
    }
    if (code === "format") return formatText;
    return WORDS[code] || WORDS.failed;
  }
  function show(id) { views.forEach(function (v) { $(v).hidden = v !== id; }); }
  function busy(form, on) { Array.prototype.forEach.call(form.querySelectorAll("button, input"), function (x) { x.disabled = on; }); }

  function showNet() {
    var online = navigator.onLine;
    // navigator.onLine only knows whether a network is attached, not whether the hospital is reachable.
    $("net").textContent = online ? "متصل بالشبكة" : "لا توجد شبكة";
    $("net").className = "pill " + (online ? "on" : "off");
  }
  window.addEventListener("online", showNet);
  window.addEventListener("offline", showNet);
  showNet();

  if (!tauri || !tauri.core) { say("هذه الصفحة تعمل داخل التطبيق فقط."); return; }
  var call = tauri.core.invoke;

  function render(s) {
    $("where").textContent = s.linked && s.hospital ? s.hospital + " · " + (s.device || "") : "تطبيق المستشفى على الكمبيوتر";
    if (!s.linked) { show("v-pair"); return; }
    if (s.person && s.mustChangePin) { show("v-newpin"); $("pin1").focus(); return; }
    if (s.person) { $("hello").textContent = "مرحبًا " + s.person; show("v-home"); loadQueue(); loadPatients(true); return; }
    loadNames();
  }

  function showQueue(q) {
    var c = q.counts || {};
    $("q-queued").textContent = c.queued || 0;
    $("q-sent").textContent = c.sent || 0;
    $("q-held").textContent = c.held || 0;
    $("q-failed").textContent = (c.failed || 0) + (c.rejected || 0);
    $("q-note").textContent = q.ready ? "" : "تعذّر فتح القاعدة المحلية على هذا الكمبيوتر، فلن يُحفظ شيء بدون إنترنت. أعد تشغيل التطبيق، وإن تكرر تواصل مع الدعم.";
  }
  function loadQueue() { call("queue_status").then(showQueue).catch(function () {}); }
  // Keeps the numbers fresh while the home screen is open; sending itself runs in the app every 30 seconds.
  setInterval(function () { if (!$("v-home").hidden) loadQueue(); }, 10000);

  // ---------------------------------------------------------------- patients (the downtime copy kept on this computer)
  var snap = null, current = null;
  var SEVERITY = { severe: "شديدة", moderate: "متوسطة", mild: "خفيفة" };

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function clock(iso) { try { return new Date(iso).toLocaleString("ar", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" }); } catch (e) { return ""; } }

  function allergyText(p) {
    if (!p || !p.allergies) return "";
    if (p.allergies.list && p.allergies.list.length) {
      return "حساسية: " + p.allergies.list.map(function (a) { return a.substance + (SEVERITY[a.severity] ? " (" + SEVERITY[a.severity] + ")" : ""); }).join("، ");
    }
    return "";
  }

  function rows() {
    // Inpatients, then visits already checked in today: both have a visit to record vitals on.
    var out = [];
    (snap.branches || []).forEach(function (b) {
      var can = !!(b.canWrite && b.canWrite.vitals);
      (b.inpatients || []).forEach(function (i) {
        var where = [i.ward, i.bed].filter(Boolean).join(" · ") || "بانتظار سرير";
        out.push({ branch: b.name, patientId: i.patientId, encounterId: i.encounterId || null, where: where, can: can });
      });
      (b.appointments || []).forEach(function (a) {
        if (!a.encounterId || a.status === "cancelled" || a.status === "no_show") return;
        out.push({ branch: b.name, patientId: a.patientId, encounterId: a.encounterId, where: "عيادة: " + (a.service || ""), can: can });
      });
    });
    return out;
  }

  function showPatients(r) {
    snap = r && r.snapshot;
    var list = $("p-list");
    list.textContent = "";
    if (!snap) { $("p-note").textContent = "لا توجد قائمة مرضى محفوظة على هذا الكمبيوتر بعد. تُنزَّل عند توفر الاتصال."; return; }
    var all = rows();
    $("p-note").textContent = "القائمة محفوظة مشفرة على هذا الكمبيوتر، آخر تحديث " + clock(r.savedAt) + "." + (snap.truncated ? " القائمة مقطوعة عند الحد الأقصى." : "");
    if (!all.length) { list.appendChild(el("p", "hint", "لا يوجد مرضى منوّمون أو زيارات مسجّلة اليوم.")); return; }
    var ul = null, last = null;
    all.forEach(function (row) {
      if (row.branch !== last) { list.appendChild(el("div", "branch", row.branch)); ul = el("ul", "plist"); list.appendChild(ul); last = row.branch; }
      var p = (snap.patients || {})[row.patientId] || {};
      var li = el("li");
      var who = el("div", "who");
      who.appendChild(el("strong", null, p.name || "—"));
      who.appendChild(el("span", "meta", "رقم الملف " + (p.mrn || "—") + " · " + row.where));
      var al = allergyText(p);
      if (al) who.appendChild(el("span", "allergy", al));
      li.appendChild(who);
      if (row.can && row.encounterId) {
        var b = el("button", null, "علامات حيوية");
        b.type = "button";
        b.addEventListener("click", function () { openVitals(row, p); });
        li.appendChild(b);
      }
      ul.appendChild(li);
    });
  }

  function loadPatients(fetchToo) {
    call("patients").then(showPatients).catch(function () {});
    if (fetchToo) call("refresh_patients").then(showPatients).catch(function () {});
  }

  var VITALS = { systolic: [40, 300, true], diastolic: [20, 200, true], pulse: [20, 300, true], resp_rate: [4, 80, true], temp_c: [30, 45, false], spo2: [50, 100, true], pain: [0, 10, true] };

  // The same rules as the website's offline form (apps/hospital/src/offline/events.ts, checkVitals); the server checks again.
  function checkVitals() {
    var values = {}, errors = {};
    Object.keys(VITALS).forEach(function (k) {
      var s = $("vt-" + k).value.trim().replace(",", ".");
      if (!s) return;
      var n = Number(s), r = VITALS[k];
      if (!Number.isFinite(n) || n < r[0] || n > r[1] || (r[2] && !Number.isInteger(n))) errors[k] = "من " + r[0] + " إلى " + r[1];
      else values[k] = r[2] ? n : Math.round(n * 10) / 10;
    });
    if ((values.systolic === undefined) !== (values.diastolic === undefined)) errors[values.systolic === undefined ? "systolic" : "diastolic"] = "اكتب الرقمين معًا";
    else if (values.systolic !== undefined && values.systolic <= values.diastolic) errors.diastolic = "أقل من الانقباضي";
    return { values: values, errors: errors };
  }

  function openVitals(row, p) {
    current = row;
    $("vt-who").textContent = "العلامات الحيوية: " + (p.name || "—");
    $("vt-where").textContent = "رقم الملف " + (p.mrn || "—") + " · " + row.where;
    var al = allergyText(p);
    $("vt-allergy").textContent = al;
    $("vt-allergy").hidden = !al;
    Object.keys(VITALS).forEach(function (k) { $("vt-" + k).value = ""; $("ve-" + k).textContent = ""; });
    say("");
    show("v-vitals");
    $("vt-systolic").focus();
  }

  $("f-vitals").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!current) return;
    var c = checkVitals();
    Object.keys(VITALS).forEach(function (k) { $("ve-" + k).textContent = c.errors[k] || ""; });
    if (Object.keys(c.errors).length) return;
    if (!Object.keys(c.values).length) { say("اكتب قراءة واحدة على الأقل."); return; }
    var form = ev.currentTarget;
    busy(form, true);
    call("record_event", { kind: "vitals", subject: current.encounterId, payload: { values: c.values } })
      .then(function () {
        say("✓ حُفظت على هذا الكمبيوتر، وتُرسل للمستشفى عند توفر الاتصال.");
        current = null;
        show("v-home");
        loadQueue();
        call("sync_now").then(showQueue).catch(function () {});
      })
      .catch(function (e) { say(words(e)); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  $("vt-back").addEventListener("click", function () { current = null; say(""); show("v-home"); });
  $("p-refresh").addEventListener("click", function () {
    var b = $("p-refresh");
    b.disabled = true;
    call("refresh_patients").then(function (r) { showPatients(r); say(""); })
      .catch(function (e) { say(words(e)); if (e && (e.code === "device" || e.code === "ended")) call("status").then(render); })
      .finally(function () { b.disabled = false; });
  });

  function loadNames() {
    show("v-names");
    var list = $("names");
    list.textContent = "";
    call("roster").then(function (r) {
      $("where").textContent = r.hospital + " · " + r.device;
      if (!r.staff.length) { say("لا يوجد موظفون بدور هذا الجهاز ولهم رمز دخول بعد."); return; }
      say("");
      r.staff.forEach(function (p) {
        var li = document.createElement("li");
        var b = document.createElement("button");
        b.type = "button";
        b.textContent = p.name;
        b.addEventListener("click", function () { chosen = p; $("pin-who").textContent = p.name; $("pin").value = ""; say(""); show("v-pin"); $("pin").focus(); });
        li.appendChild(b);
        list.appendChild(li);
      });
    }).catch(function (e) {
      say(words(e));
      if (e && e.code === "device") call("status").then(render);
    });
  }

  $("f-pair").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var form = ev.currentTarget;
    busy(form, true);
    say("جارٍ الربط…");
    call("pair", { code: $("code").value }).then(function (s) { $("code").value = ""; say("✓ رُبط هذا الكمبيوتر بالمستشفى"); render(s); })
      .catch(function (e) { say(words(e, "اكتب الرمز كما يظهر: 10 خانات من حروف وأرقام.")); })
      .finally(function () { busy(form, false); });
  });

  $("f-pin").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!chosen) return;
    var form = ev.currentTarget;
    busy(form, true);
    say("");
    call("sign_in", { user: chosen.id, pin: $("pin").value }).then(function (s) { $("pin").value = ""; render(s); })
      .catch(function (e) {
        $("pin").value = "";
        say(words(e, "الرمز 6 أرقام بالضبط."));
        if (e && e.code === "device") call("status").then(render);
      })
      .finally(function () { busy(form, false); });
  });

  $("f-newpin").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var form = ev.currentTarget;
    if ($("pin1").value !== $("pin2").value) { say("الرمزان غير متطابقين."); return; }
    busy(form, true);
    call("change_pin", { pin: $("pin1").value }).then(function (s) { say("✓ حُفظ رمزك الجديد"); render(s); })
      .catch(function (e) { say(words(e, "الرمز 6 أرقام بالضبط.")); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { $("pin1").value = ""; $("pin2").value = ""; busy(form, false); });
  });

  $("back").addEventListener("click", function () { chosen = null; say(""); show("v-names"); });
  $("refresh").addEventListener("click", loadNames);
  $("sync").addEventListener("click", function () {
    var b = $("sync");
    b.disabled = true;
    say("جارٍ الإرسال…");
    call("sync_now").then(function (q) { showQueue(q); say(q.counts && q.counts.queued ? "بقي بعضها بانتظار المحاولة التالية." : "✓ أُرسل كل شيء"); })
      .catch(function (e) { say(words(e)); if (e && (e.code === "device" || e.code === "ended")) call("status").then(render); })
      .finally(function () { b.disabled = false; });
  });
  $("signout").addEventListener("click", function () { call("sign_out").then(function (s) { say(""); render(s); }); });

  call("status").then(render).catch(function () { say(WORDS.failed); });
  if (tauri.app && tauri.app.getVersion) tauri.app.getVersion().then(function (v) { $("ver").textContent = v; });
})();
