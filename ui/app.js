// MED desktop screens (Phase 1 sign-in, Phase 2 local queue). They talk only to the app's own Rust commands, which talk to the hospital's sync gateway.
// The screens never see a token: only names and answers.
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var tauri = window.__TAURI__;
  var views = ["v-welcome", "v-signin", "v-phone", "v-code", "v-linkme", "v-pair", "v-names", "v-pin", "v-newpin", "v-home", "v-vitals", "v-dose", "v-note", "v-fluid", "v-tasks", "v-peers", "v-assess", "v-triage", "v-collect", "v-lab", "v-results", "v-pharmacy", "v-dispense", "v-order", "v-imaging", "v-study", "v-blood", "v-tx", "v-theatre", "v-case", "v-ack", "v-icu", "v-icuf", "v-newp", "v-birth", "v-ward", "v-cash", "v-pay", "v-stores", "v-issue", "v-recv", "v-reports"];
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
    first_online: "لا يوجد اتصال، والدخول بدون اتصال يحتاج أن تكون دخلت على هذا الكمبيوتر مع الاتصال خلال آخر 3 أيام.",
    account: "انتهت جلسة حسابك الكامل (أو لم يُستعمل 30 دقيقة). ادخل بحسابك من جديد.",
    disk: "تعذّرت كتابة الملف على هذا الكمبيوتر: تأكد من وجود مساحة كافية في مجلد التنزيلات.",
    other_person: "هذا الحساب لشخص آخر غير الذي دخل برمزه على هذا الكمبيوتر.",
    code: "رمز التحقق غير صحيح.",
    wrong_password: "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
    no_link: "حسابك لا يملك صلاحية ربط الأجهزة في هذا المستشفى.",
    enroll: "فعّل التحقق بخطوتين لحسابك من الموقع أولًا، ثم ادخل هنا.",
    phone: "أدخل رقم جوال صحيحًا للدولة المختارة.",
    phone_unknown: "لا يوجد حساب بهذا الرقم. الدخول لا ينشئ حسابًا جديدًا.",
    unavailable: "طريقة الدخول هذه غير مفعّلة بعد. استعمل البريد وكلمة المرور.",
    sms_code: "رمز الرسالة غير صحيح أو انتهت مدته.",
    google: "لم يكتمل الدخول عبر Google. حاول مرة أخرى.",
    failed: "حدث خطأ. حاول مجددًا."
  };

  var NET = {
    tls: "تعذّر الاتصال الآمن بالمستشفى (شهادة الأمان). غالبًا برنامج حماية يفحص الاتصالات أو VPN أو بروكسي، أو تاريخ الكمبيوتر وساعته غير صحيحين.",
    redirect: "حوّل شيءٌ على الشبكة الطلب إلى عنوان آخر. تحقّق من البروكسي أو شبكة المؤسسة.",
    body: "انقطع ردّ المستشفى قبل أن يكتمل. حاول مجددًا.",
    request: "تعذّر إرسال الطلب إلى المستشفى. تحقّق من الشبكة أو برنامج الحماية، ثم حاول مجددًا."
  };
  function say(text) { $("msg").textContent = text || ""; }
  function words(e, formatText) {
    var code = (e && e.code) || "failed";
    if (code === "locked") {
      var t = e.until ? new Date(e.until).toLocaleTimeString("ar", { hour: "2-digit", minute: "2-digit" }) : "";
      return "أُقفل دخولك مؤقتًا بعد 5 محاولات خاطئة" + (t ? " حتى " + t : "") + ".";
    }
    if (code === "format") return formatText;
    // A status or failure kind the app does not expect: name it, so the cause can be found (a proxy, a security program, the server).
    if (code === "server") return "ردّ غير متوقع من الخادم أو من برنامج بين الكمبيوتر والإنترنت (رمز " + e.status + "). حاول بعد قليل، وإذا تكرر فأرسل هذا الرمز للدعم.";
    if (code === "network") return NET[e.kind] || NET.request;
    return WORDS[code] || WORDS.failed;
  }
  // The dock: the website's sections in the website's order, names and icons (apps/hospital/src/system-ui/nav.ts, copy.ts, icons.tsx).
  // A section appears once this app has its screen and the person may use it there.
  // Groups diagnostics, supply, finance and admin sit in the side panel (ADMIN_GROUPS on the website); the rest in the bottom dock.
  // `online` names the online section (online.js) a panel row opens when the app has no screen of its own for it.
  var NAV = [
    { id: "d-today", key: "dashboard", group: "overview", icon: "today", name: "لوحة اليوم" },
    { id: "d-patients", key: "registry", group: "front", icon: "patients", name: "سجل المرضى" },
    { id: "d-appt", key: "scheduling", group: "front", icon: "calendar", name: "المواعيد والانتظار" },
    { id: "d-visits", key: "encounter", group: "clinical", icon: "visits", name: "الزيارات" },
    { id: "d-clin", key: "clinical", group: "clinical", icon: "record", name: "السجلات السريرية" },
    { id: "d-orders", key: "orders", group: "clinical", icon: "orders", name: "الطلبات والإحالات" },
    { id: "d-nurse", key: "nursing", group: "clinical", icon: "nursing", name: "التمريض" },
    { id: "d-ews", key: "ews", group: "clinical", icon: "ews", name: "الإنذار المبكر" },
    { id: "d-wards", key: "adt", group: "acute", icon: "bed", name: "الدخول والأسرّة والنقل" },
    { id: "d-er", key: "emergency", group: "acute", icon: "emergency", name: "قسم الطوارئ" },
    { id: "d-th", key: "theatre", group: "acute", icon: "theatre", name: "غرف العمليات" },
    { id: "d-an", key: "anaesthesia", group: "acute", icon: "anaesthesia", name: "التخدير" },
    { id: "d-lab", key: "lab", group: "diagnostics", icon: "lab", name: "المختبر", panel: true },
    { id: "p-labc", key: "lab_critical", group: "diagnostics", icon: "lab", name: "القيم الحرجة", panel: true, online: "lab" },
    { id: "d-bl", key: "blood_bank", group: "diagnostics", icon: "blood", name: "بنك الدم", panel: true },
    { id: "d-img", key: "imaging", group: "diagnostics", icon: "imaging", name: "الأشعة", panel: true },
    { id: "d-ph", key: "pharmacy", group: "supply", icon: "pharmacy", name: "الصيدلية", panel: true },
    { id: "d-st", key: "inventory", group: "supply", icon: "inventory", name: "المخزون والمشتريات", panel: true },
    { id: "d-cash", key: "billing", group: "finance", icon: "billing", name: "الفوترة والصندوق", panel: true },
    { id: "p-fin", key: "finance", group: "finance", icon: "ledger", name: "الحسابات العامة", panel: true, online: "finance" },
    { id: "p-pay", key: "payroll", group: "finance", icon: "payroll", name: "الرواتب", panel: true, online: "payroll" },
    { id: "p-ros", key: "workforce", group: "admin", icon: "roster", name: "جدول الموظفين", panel: true, online: "roster" },
    { id: "p-rep", key: "reports", group: "admin", icon: "reports", name: "التقارير", panel: true, online: "reports" },
    { id: "p-staff", key: "admin", group: "admin", icon: "org", name: "الموظفون والصلاحيات", panel: true, online: "staff" },
    { id: "p-aud", key: "audit", group: "admin", icon: "audit", name: "سجل التدقيق", panel: true, online: "audit" },
    { id: "p-sub", key: "subscription", group: "admin", icon: "plan", name: "الاشتراك والدفع", panel: true, online: "subscription" },
    { id: "p-more", key: "*", group: "admin", icon: "briefcase", name: "أقسام أخرى", panel: true }
  ];
  var GROUP_NAMES = { diagnostics: "التشخيص", supply: "الصيدلية والمخزون", finance: "المالية", admin: "الإدارة" };
  (function buildDock() {
    var ul = document.getElementById("dock-list"), tip = null, prev = null;
    NAV.filter(function (i) { return !i.panel; }).forEach(function (i) {
      var li = document.createElement("li");
      li.id = i.id + "-li";
      if (prev && prev.group !== i.group) li.setAttribute("data-group-start", "true");
      prev = i;
      if (i.id !== "d-today" && i.id !== "d-patients") li.hidden = true;
      var a = document.createElement("button");
      a.type = "button"; a.className = "sx-dock-i"; a.id = i.id; a.setAttribute("aria-label", i.name); a.dataset.icon = "nav-" + i.icon;
      a.addEventListener("pointerenter", function () { if (tip) tip.remove(); tip = document.createElement("span"); tip.className = "sx-dock-tip"; tip.setAttribute("aria-hidden", "true"); tip.textContent = i.name; li.insertBefore(tip, a); });
      a.addEventListener("pointerleave", function () { if (tip) { tip.remove(); tip = null; } });
      var dot = document.createElement("span"); dot.className = "sx-dock-dot"; dot.setAttribute("aria-hidden", "true");
      li.appendChild(a); li.appendChild(dot); ul.appendChild(li);
    });
    // The website's dock motion (shell.tsx Dock, dock-math.ts): icons grow around the pointer with a cosine falloff, up to 1.6x
    // within 150px, written straight to the tiles once per frame; the size eases back when the pointer leaves. Arrow keys move along it.
    var BASE = 46, MAX = 1.6, RANGE = 150, centres = [], frame = null, px = 0;
    function tiles() { return Array.prototype.filter.call(ul.querySelectorAll(".sx-dock-i"), function (el) { return !el.parentNode.hidden; }); }
    function grow(d) { d = Math.abs(d); return !isFinite(d) || d >= RANGE ? 1 : 1 + (MAX - 1) * ((Math.cos((Math.PI * d) / RANGE) + 1) / 2); }
    function paint() {
      frame = null;
      tiles().forEach(function (el, n) {
        var s = (BASE * grow(px - centres[n])).toFixed(1) + "px";
        if (el.style.width !== s) { el.style.width = s; el.style.height = s; }
      });
    }
    function settle() {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      ul.removeAttribute("data-tracking");
      tiles().forEach(function (el) { el.style.width = ""; el.style.height = ""; });
    }
    ul.addEventListener("pointerenter", function (e) {
      if (e.pointerType !== "mouse") return;
      centres = tiles().map(function (el) { var r = el.getBoundingClientRect(); return r.left + r.width / 2; });
    });
    ul.addEventListener("pointermove", function (e) {
      if (e.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches || window.innerWidth < 768) return;
      px = e.clientX;
      ul.setAttribute("data-tracking", "");
      if (frame === null) frame = requestAnimationFrame(paint);
    });
    ul.addEventListener("pointerleave", settle);
    ul.addEventListener("click", settle);
    ul.addEventListener("keydown", function (e) {
      var all = tiles(), from = all.indexOf(document.activeElement), n = all.length, to = null;
      if (from < 0 || !n) return;
      if (e.key === "ArrowLeft") to = (from + 1) % n;            // right to left, as on the website (dock-math nextIndex)
      else if (e.key === "ArrowRight") to = (from - 1 + n) % n;
      else if (e.key === "Home") to = 0;
      else if (e.key === "End") to = n - 1;
      if (to === null) return;
      e.preventDefault();
      all[to].focus();
    });
    // The name shows on keyboard focus too, as on the website.
    ul.addEventListener("focusin", function (e) {
      var a = e.target;
      if (!a.classList || !a.classList.contains("sx-dock-i") || !a.matches(":focus-visible")) return;
      if (tip) tip.remove();
      tip = document.createElement("span"); tip.className = "sx-dock-tip"; tip.setAttribute("aria-hidden", "true");
      tip.textContent = a.getAttribute("aria-label"); a.parentNode.insertBefore(tip, a);
    });
    ul.addEventListener("focusout", function () { if (tip) { tip.remove(); tip = null; } });
    // The side panel: the website's markup (shell.tsx SidePanel). The edge and the handle open it, the top bar button toggles it.
    var list = document.getElementById("sx-spanel-list"), box = null, group = null;
    NAV.filter(function (i) { return i.panel; }).forEach(function (i) {
      if (i.group !== group) {
        group = i.group;
        var g = document.createElement("div"); g.dataset.group = group;
        var h = document.createElement("p"); h.className = "sx-spanel-h"; h.textContent = GROUP_NAMES[group];
        box = document.createElement("ul");
        g.appendChild(h); g.appendChild(box); list.appendChild(g);
      }
      var li = document.createElement("li"); li.id = i.id + "-li"; li.hidden = true;
      var b = document.createElement("button"); b.type = "button"; b.className = "sx-prow w-full"; b.id = i.id; b.dataset.icon = "nav-" + i.icon;
      var ic = document.createElement("span"); ic.className = "sx-prow-i";
      var l = document.createElement("span"); l.className = "sx-prow-l text-start"; l.textContent = i.name;
      b.appendChild(ic); b.appendChild(l); li.appendChild(b); box.appendChild(li);
      b.addEventListener("click", function () {
        panel(false);
        if (i.id === "p-more") { if (window.MED.online) window.MED.online.hub(); return; }
        if (i.online && window.MED.online) window.MED.online.open(i.online);
      });
    });
  })();
  function panelGroups() {
    Array.prototype.forEach.call(document.querySelectorAll("#sx-spanel-list > div"), function (g) {
      g.hidden = !g.querySelector("li:not([hidden])");
    });
  }
  var panelTimer = null;
  function panel(open) {
    if (panelTimer) { clearTimeout(panelTimer); panelTimer = null; }
    var p = $("sx-side-panel");
    p.dataset.open = open ? "true" : "false";
    p.toggleAttribute("inert", !open);
    $("sx-spanel-scrim").dataset.open = open ? "true" : "false";
    $("sx-handle").setAttribute("aria-expanded", open ? "true" : "false");
    $("d-online").setAttribute("aria-expanded", open ? "true" : "false");
  }
  function panelLater(open, ms) { if (panelTimer) clearTimeout(panelTimer); panelTimer = setTimeout(function () { panelTimer = null; panel(open); }, ms); }
  $("d-online").addEventListener("click", function () { panel($("sx-side-panel").dataset.open !== "true"); });
  $("sx-handle").addEventListener("click", function () { panel($("sx-side-panel").dataset.open !== "true"); });
  $("sx-handle").addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") panelLater(true, 120); });
  $("sx-edge").addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") panelLater(true, 120); });
  $("sx-side-panel").addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse" && panelTimer) { clearTimeout(panelTimer); panelTimer = null; } });
  $("sx-side-panel").addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") panelLater(false, 260); });
  $("sx-spanel-scrim").addEventListener("click", function () { panel(false); });
  $("sx-spanel-close").addEventListener("click", function () { panel(false); $("sx-handle").focus(); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && $("sx-side-panel").dataset.open === "true") panel(false);
    if ((e.ctrlKey || e.metaKey) && e.key === ".") { e.preventDefault(); if (!$("dock").hidden) panel($("sx-side-panel").dataset.open !== "true"); }
  });
  function prowIcon(btn, on) {
    var i = btn.querySelector(".sx-prow-i");
    i.innerHTML = (window.MED_ICONS || {})[btn.dataset.icon + (on ? "-bold" : "-regular")] || "";
    var svg = i.querySelector("svg"); if (svg) { svg.setAttribute("width", "19"); svg.setAttribute("height", "19"); }
  }
  function dockIcon(btn, on) { btn.innerHTML = (window.MED_ICONS || {})[btn.dataset.icon + (on ? "-fill" : "-light")] || ""; }
  var AREAS = { "v-home": "d-today", "v-lab": "d-lab", "v-results": "d-lab", "v-pharmacy": "d-ph", "v-dispense": "d-ph", "v-imaging": "d-img", "v-study": "d-img", "v-blood": "d-bl", "v-tx": "d-bl", "v-theatre": "d-th", "v-case": "d-th", "v-icu": "d-wards", "v-icuf": "d-wards", "v-cash": "d-cash", "v-pay": "d-cash", "v-stores": "d-st", "v-issue": "d-st", "v-recv": "d-st" };
  var DOCK = NAV.map(function (i) { return i.id; });
  // The welcome page is the website's own (ui/landing/welcome.js), drawn over the whole window with the website's stylesheet;
  // the app's stylesheets are off meanwhile, and back on for every other screen. Without that file the plain welcome below shows.
  var PRICES = "med:v1:prices";
  function savedPrices() { try { return JSON.parse(localStorage.getItem(PRICES) || "{}") || {}; } catch { return {}; } }
  function landing(on) {
    on = on && !!window.MEDWelcome;
    $("sx-root").hidden = on; $("lp-welcome").hidden = !on;
    $("welcome-css").disabled = !on; $("site-css").disabled = on; $("app-css").disabled = on;
    document.body.className = on ? "med-ambient min-h-dvh font-sans text-fg antialiased" : "";
    if (!window.MEDWelcome) return;
    if (!on) { window.MEDWelcome.unmount(); return; }
    window.MEDWelcome.mount($("lp-welcome"), { prices: savedPrices(), signIn: function () { say(""); show("v-signin"); $("si-email").focus(); } });
    // The plan prices, as the website shows them; the last answer stays for when there is no internet.
    call("public_prices").then(function (p) {
      if (!p || typeof p !== "object") return;
      try { localStorage.setItem(PRICES, JSON.stringify(p)); } catch { /* storage full */ }
      if (!$("lp-welcome").hidden) window.MEDWelcome.prices(p);
    }).catch(function () { /* offline: the saved prices stay */ });
  }
  function show(id) {
    landing(id === "v-welcome");
    views.forEach(function (v) { $(v).hidden = v !== id; });
    // Signed-in screens get the dock and the settings menu; the sign-in screens do not.
    var inside = ["v-welcome", "v-signin", "v-phone", "v-code", "v-linkme", "v-pair", "v-names", "v-pin", "v-newpin"].indexOf(id) < 0;
    $("dock").hidden = !inside;
    $("me").hidden = !inside;
    $("d-online").hidden = !inside;
    $("sx-edge").hidden = !inside; $("sx-handle").hidden = !inside;
    if (!inside) panel(false);
    menu(false);
    // The dock shows where the person is, as on the website: the current section's icon is filled and has a dot.
    var here = AREAS[id] || (id === "v-vitals" && txCurrent ? "d-bl" : id === "v-vitals" && icuCurrent ? "d-wards" : "d-patients");
    DOCK.forEach(function (d) {
      var on = d === here;
      if (on) $(d).setAttribute("aria-current", "page"); else $(d).removeAttribute("aria-current");
      if ($(d).classList.contains("sx-prow")) { prowIcon($(d), on); return; }
      if (!$(d).classList.contains("sx-dock-i")) return;
      dockIcon($(d), on);
      $(d).nextElementSibling.toggleAttribute("data-on", on);
    });
    window.scrollTo(0, 0);
  }
  // The settings menu in the top bar, as on the website: opens under the avatar, Escape or a click outside closes it.
  function menu(open) {
    var m = $("sx-settings-menu");
    m.dataset.open = open ? "true" : "false";
    m.toggleAttribute("inert", !open);
    $("settings-btn").setAttribute("aria-expanded", open ? "true" : "false");
  }
  $("settings-btn").addEventListener("click", function (e) { e.stopPropagation(); menu($("sx-settings-menu").dataset.open !== "true"); });
  document.addEventListener("click", function (e) { if (!$("me").contains(e.target)) menu(false); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") menu(false); });
  var ICONS = window.MED_ICONS || {};
  function paintIcons(root) { Array.prototype.forEach.call((root || document).querySelectorAll("[data-icon]"), function (e) { if (!e.firstChild && ICONS[e.dataset.icon]) e.innerHTML = ICONS[e.dataset.icon]; }); }
  function initials(name) { return (name || "").trim().split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0); }).join(""); }
  paintIcons();
  function busy(form, on) { Array.prototype.forEach.call(form.querySelectorAll("button, input, select, textarea"), function (x) { x.disabled = on; }); }

  function showNet() {
    var online = navigator.onLine;
    // navigator.onLine only knows whether a network is attached, not whether the hospital is reachable.
    $("net").innerHTML = (online ? ICONS.online : ICONS.offline) || "";
    $("net").appendChild(document.createTextNode(online ? "متصل بالشبكة" : "لا توجد شبكة"));
    $("net").dataset.tone = online ? "ok" : "warn";
  }
  window.addEventListener("online", showNet);
  window.addEventListener("offline", showNet);
  showNet();

  if (!tauri || !tauri.core) { say("هذه الصفحة تعمل داخل التطبيق فقط."); return; }
  var call = tauri.core.invoke;

  function showWhere(hospital, device) {
    $("where").textContent = hospital || "تطبيق المستشفى على الكمبيوتر";
    $("device-badge").textContent = device || "";
    $("device-badge").hidden = !device;
  }

  function render(s) {
    showWhere(s.linked && s.hospital ? s.hospital : "", s.linked ? s.device : "");
    if (s.person && s.needsCode) { $("code-lead").textContent = "عاد الاتصال بالمستشفى. اكتب رمز التحقق من تطبيق المصادقة ليُرسل ما سجّلته بدون اتصال."; show("v-code"); $("mfa").focus(); return; }
    if (!s.person) { $("open-site").hidden = true; welcome(s); return; }
    if (s.person && s.mustChangePin) { show("v-newpin"); $("pin1").focus(); return; }
    $("open-site").hidden = !(s.person && !s.offline && !s.mustChangePin);
    if (s.person) { $("hello").textContent = "مرحبًا " + s.person; $("me-name").textContent = s.person; $("me-av").textContent = initials(s.person); $("offline-note").hidden = !s.offline; lastStatus = s; if (window.MED.pages) window.MED.pages.showToday(); else show("v-home"); loadQueue(); loadPatients(true); loadNav(); return; }
    loadNames();
  }

  // ---------------------------------------------------------------- welcome and sign-in with the MED account (as on the website)
  var linkedNow = false, hospitals = [];
  function welcome(s) {
    linkedNow = !!s.linked;
    $("w-desk").textContent = s.linked ? "جهاز القسم: الدخول بالاسم والرمز" : "جهاز مشترك: عندي رمز ربط";
    $("w-where").hidden = !s.linked;
    $("w-where").textContent = s.linked ? "هذا الكمبيوتر مربوط بـ " + (s.hospital || "المستشفى") + (s.device ? " · " + s.device : "") : "";
    show("v-welcome");
  }
  function home() { say(""); call("start_cancel").then(render).catch(function () { call("status").then(render); }); }
  function afterStart(v) {
    if (v.step === "in") {
      $("si-pass").value = ""; say(""); render(v.status);
      return;
    }
    if (v.step === "challenge") { $("code-lead").textContent = "اكتب الرمز من 6 أرقام الظاهر في تطبيق المصادقة على جوالك."; $("mfa").value = ""; show("v-code"); $("mfa").focus(); return; }
    if (v.step === "enroll") { show("v-signin"); say(WORDS.enroll); return; }
    if (v.step === "other_hospital") { show("v-signin"); say("هذا الكمبيوتر مربوط بمستشفى لا تعمل فيه. ادخل بحساب من ذلك المستشفى، أو اطلب من مسؤوله إلغاء ربط الكمبيوتر."); return; }
    if (v.step === "link") { linkScreen(v); }
  }
  function linkScreen(v) {
    hospitals = v.hospitals || [];
    $("lm-hello").textContent = v.name ? "أهلًا " + v.name : "أول مرة على هذا الكمبيوتر";
    var org = $("lm-org");
    org.textContent = "";
    hospitals.forEach(function (h) { var o = document.createElement("option"); o.value = h.id; o.textContent = h.name; org.appendChild(o); });
    var first = hospitals.filter(function (h) { return h.canLink; })[0] || hospitals[0];
    if (first) org.value = first.id;
    $("lm-org-row").hidden = hospitals.length < 2;
    show("v-linkme");
    say("");
    loadRoles();
  }
  function loadRoles() {
    var h = hospitals.filter(function (x) { return x.id === $("lm-org").value; })[0];
    var can = !!(h && h.canLink);
    $("lm-fields").hidden = !can;
    $("lm-cannot").hidden = can;
    $("lm-go").hidden = !can;
    if (!can) return;
    var role = $("lm-role");
    role.textContent = "";
    $("lm-go").disabled = true;
    call("start_roles", { org: h.id }).then(function (roles) {
      roles.forEach(function (r) { var o = document.createElement("option"); o.value = r.roleId; o.textContent = r.label; role.appendChild(o); });
      var mine = roles.filter(function (r) { return r.mine; })[0];
      if (mine) role.value = mine.roleId;
      $("lm-go").disabled = !roles.length;
    }).catch(function (e) { say(words(e)); if (e && e.code === "account") home(); });
  }
  $("lm-org").addEventListener("change", loadRoles);
  $("w-signin").addEventListener("click", function () { say(""); show("v-signin"); $("si-email").focus(); });
  $("w-desk").addEventListener("click", function () { say(""); if (linkedNow) loadNames(); else { show("v-pair"); $("code").focus(); } });
  $("si-back").addEventListener("click", home);
  $("code-back").addEventListener("click", home);
  $("lm-back").addEventListener("click", home);
  $("pair-back").addEventListener("click", home);
  $("names-back").addEventListener("click", home);
  $("names-account").addEventListener("click", function () { say(""); show("v-signin"); $("si-email").focus(); });
  $("lm-code").addEventListener("click", function () { call("start_cancel").catch(function () {}); say(""); show("v-pair"); $("code").focus(); });
  $("f-signin").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var form = ev.currentTarget;
    busy(form, true);
    say("جارٍ الدخول…");
    call("start_sign_in", { email: $("si-email").value, password: $("si-pass").value }).then(afterStart)
      .catch(function (e) { $("si-pass").value = ""; say(words(e, "اكتب بريدًا إلكترونيًا صحيحًا وكلمة المرور.")); })
      .finally(function () { busy(form, false); });
  });
  var COUNTRIES = ["IQ", "SA", "AE", "KW", "QA", "BH", "OM", "JO", "SY", "LB", "PS", "EG", "YE", "LY", "TN", "DZ", "MA", "SD", "TR", "IR", "GB", "DE", "SE", "US", "CA", "AU"];
  var phoneTo = "";
  (function () {
    var names = window.Intl && Intl.DisplayNames ? new Intl.DisplayNames(["ar"], { type: "region" }) : null;
    COUNTRIES.forEach(function (c) { var o = document.createElement("option"); o.value = c; o.textContent = names ? names.of(c) : c; $("ph-country").appendChild(o); });
  })();
  function phoneStage(code) {
    $("ph-number").hidden = code; $("ph-code").hidden = !code;
    $("ph-num").required = !code; $("ph-otp").required = code;
    $("ph-go").textContent = code ? "تحقّق وادخل" : "أرسل رمز التحقق";
  }
  $("si-phone").addEventListener("click", function () { say(""); phoneTo = ""; phoneStage(false); show("v-phone"); $("ph-num").focus(); });
  $("ph-back").addEventListener("click", function () { if (phoneTo) { phoneTo = ""; phoneStage(false); say(""); } else { say(""); show("v-signin"); } });
  $("f-phone").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var form = ev.currentTarget;
    busy(form, true);
    say("");
    var done = function () { busy(form, false); };
    if (!phoneTo) {
      call("start_phone_send", { phone: $("ph-num").value, country: $("ph-country").value }).then(function (r) {
        phoneTo = r.phone; $("ph-sent").textContent = "أرسلنا رمزًا من 6 أرقام إلى " + ltr(r.phone) + "."; $("ph-otp").value = ""; phoneStage(true); $("ph-otp").focus();
      }).catch(function (e) { say(words(e)); }).finally(done);
      return;
    }
    call("start_phone_verify", { phone: phoneTo, code: $("ph-otp").value.trim() }).then(afterStart)
      .catch(function (e) { $("ph-otp").value = ""; say(words(e, "الرمز 6 أرقام.")); }).finally(done);
  });
  $("si-google").addEventListener("click", function () {
    var b = $("si-google");
    b.disabled = true;
    say("فُتحت صفحة Google في المتصفح. أكمل الدخول هناك ثم ارجع إلى هنا.");
    call("start_google").then(afterStart).catch(function (e) { say(words(e)); }).finally(function () { b.disabled = false; });
  });
  $("f-code").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var form = ev.currentTarget;
    busy(form, true);
    say("");
    call("start_verify", { code: $("mfa").value.trim() }).then(afterStart)
      .catch(function (e) { $("mfa").value = ""; say(words(e)); if (e && e.code === "account") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  $("f-linkme").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var form = ev.currentTarget, hours = form.querySelector("input[name=lm-hours]:checked");
    busy(form, true);
    say("جارٍ ربط هذا الكمبيوتر…");
    call("start_link", { org: $("lm-org").value, role: $("lm-role").value, hours: Number(hours ? hours.value : 8760) }).then(afterStart)
      .catch(function (e) { say(words(e)); if (e && e.code === "account") home(); })
      .finally(function () { busy(form, false); });
  });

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
  // Also notices when an offline session became a real one, or ended because the hospital refused the code meanwhile.
  setInterval(function () {
    if ($("v-home").hidden) return;
    loadQueue();
    call("status").then(function (s) {
      if (!s.person) { say(WORDS.ended); render(s); return; }
      $("offline-note").hidden = !s.offline;
    }).catch(function () {});
  }, 10000);

  // ---------------------------------------------------------------- patients (the downtime copy kept on this computer)
  var snap = null, current = null, arrived = {}, doneHere = {}, lastStatus = null;
  var SEVERITY = { severe: "شديدة", moderate: "متوسطة", mild: "خفيفة" };

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function clock(iso) { if (!iso || Number.isNaN(new Date(iso).getTime())) return "—"; try { return new Date(iso).toLocaleString("ar", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" }); } catch (e) { return ""; } }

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
      var w = b.canWrite || {}, can = !!w.vitals, doses = !!w.doses, notes = !!w.notes, checkIn = !!w.checkIn, care = !!w.care, triage = !!w.triage;
      // The emergency department first: the most urgent patients of the copy.
      var start = out.length;
      (b.emergency || []).forEach(function (e) {
        if (goneHere[e.encounterId]) return;
        if (seenHere[e.encounterId]) { e.seen = true; e.bay = seenHere[e.encounterId]; }
        var lv = e.level ? "الفرز: " + e.level + " · " + LEVELS[e.level - 1][1] : "لم يُفرز بعد";
        out.push({ branch: b.name, patientId: e.patientId, encounterId: e.encounterId, ed: e, level: e.level,
          where: "الطوارئ" + (e.bay ? " · " + e.bay : "") + " · " + lv + (e.complaint ? " · " + e.complaint : ""), can: can, notes: notes, triage: triage });
      });
      (b.inpatients || []).forEach(function (i) {
        if (i.encounterId && goneHere[i.encounterId]) return;
        if (i.encounterId && bedHere[i.encounterId]) { i.ward = bedHere[i.encounterId].ward; i.bed = bedHere[i.encounterId].label; }
        var where = [i.ward, i.bed].filter(Boolean).join(" · ") || "بانتظار سرير";
        out.push({ branch: b.name, patientId: i.patientId, encounterId: i.encounterId || null, inp: i, bed: i.bed || null, where: where, can: can, doses: doses, notes: notes, care: care, tasks: i.tasks || null });
      });
      (b.appointments || []).forEach(function (a) {
        if (goneHere[a.id]) return;
        var clinic = "عيادة: " + (a.service || "") + " · " + clock(a.startsAt);
        if (a.status === "booked") {
          var here = !!arrived[a.id];
          out.push({ branch: b.name, patientId: a.patientId, encounterId: null, appointmentId: a.id, startsAt: a.startsAt, where: clinic + (here ? " · سُجّل وصوله هنا" : " · لم يصل بعد"), checkIn: checkIn && !here });
          return;
        }
        if (!a.encounterId || a.status === "cancelled" || a.status === "no_show") return;
        out.push({ branch: b.name, patientId: a.patientId, encounterId: a.encounterId, where: clinic, can: can, doses: doses, notes: notes });
      });
      for (var j = start; j < out.length; j++) { out[j].bedsRight = !!w.beds; out[j].edCare = !!w.edCare; out[j].dischargeRight = !!w.discharge; out[j].appts = !!w.appts; out[j].births = !!w.births; out[j].ews = !!w.ews; out[j].collect = !!w.collect; out[j].orders = !!w.orders; out[j].cancel = !!w.cancel; }
    });
    return out;
  }

  function showPatients(r) {
    lastPatients = r;
    snap = r && r.snapshot;
    mergeLocal();
    $("p-new").hidden = !regBranches().length;
    dockShow("d-lab", samples().length || ((snap && snap.branches) || []).some(function (b) { return b.lab && (b.canWrite || {}).results; }));
    dockShow("d-appt", ((snap && snap.branches) || []).some(function (b) { return (b.appointments || []).length && ((b.canWrite || {}).checkIn || (b.canWrite || {}).appts); }));
    dockShow("d-visits", rows().some(function (r) { return r.encounterId; }));
    dockShow("d-nurse", ((snap && snap.branches) || []).some(function (b) { var w = b.canWrite || {}; return (b.inpatients || []).length && (w.vitals || w.doses || w.care); }));
    dockShow("d-ews", ((snap && snap.branches) || []).some(function (b) { var w = b.canWrite || {}; return (b.ews || []).length && (w.vitals || w.ews); }));
    dockShow("d-wards", ((snap && snap.branches) || []).some(function (b) { var w = b.canWrite || {}; return (b.icu && b.icu.length && (w.icu || w.vitals)) || ((b.inpatients || []).length && (w.beds || w.discharge || w.vitals)); }));
    dockShow("d-er", ((snap && snap.branches) || []).some(function (b) { var w = b.canWrite || {}; return (b.emergency || []).length && (w.triage || w.edCare || w.vitals); }));
    dockShow("d-an", ((snap && snap.branches) || []).some(function (b) { return b.theatre && (b.canWrite || {}).anaesthesia; }));
    dockShow("d-th", ((snap && snap.branches) || []).some(function (b) { var w = b.canWrite || {}; return b.theatre && (w.theatre || w.anaesthesia); }));
    dockShow("d-bl", ((snap && snap.branches) || []).some(function (b) { return b.transfusions && (b.canWrite || {}).blood; }));
    dockShow("d-img", ((snap && snap.branches) || []).some(function (b) { var w = b.canWrite || {}; return b.imaging && (w.imaging || w.report); }));
    dockShow("d-ph", ((snap && snap.branches) || []).some(function (b) { return b.pharmacy && (b.canWrite || {}).dispense; }));
    dockShow("d-cash", ((snap && snap.branches) || []).some(function (b) { return b.invoices && (b.canWrite || {}).pay; }));
    dockShow("d-st", ((snap && snap.branches) || []).some(function (b) { var w = b.canWrite || {}; return (b.stores && b.stores.length && w.stock) || (b.supplies && b.supplies.length && w.receive); }));
    var list = $("p-list");
    list.textContent = "";
    if (!snap) { $("p-note").textContent = ""; list.appendChild(el("p", "sx-empty", "لا توجد قائمة مرضى محفوظة على هذا الكمبيوتر بعد. تُنزَّل عند توفر الاتصال.")); return; }
    var all = rows();
    $("p-note").textContent = "القائمة محفوظة مشفرة على هذا الكمبيوتر، آخر تحديث " + clock(r.savedAt) + "." + (snap.truncated ? " القائمة مقطوعة عند الحد الأقصى." : "") + lanNote;
    if (!all.length) { list.appendChild(el("p", "sx-empty", "لا يوجد مرضى منوّمون أو زيارات مسجّلة اليوم.")); return; }
    var ul = null, last = null;
    all.forEach(function (row) {
      if (row.branch !== last) { list.appendChild(el("div", "branch-h", row.branch)); ul = el("ul", "sx-list"); list.appendChild(ul); last = row.branch; }
      var p = (snap.patients || {})[row.patientId] || {};
      var li = el("li", "sx-li");
      var who = el("div", "sx-li-main");
      who.appendChild(el("span", "sx-li-t", p.name || "—"));
      who.appendChild(el("span", "sx-li-s", "رقم الملف " + (p.mrn || "—") + " · " + row.where));
      var al = allergyText(p);
      if (al) { var badge = el("span", "sx-badge", al); badge.dataset.tone = "crit"; who.appendChild(badge); }
      ewsBadges(who, row);
      if (row.level) { var lb = el("span", "sx-badge lvl", "مستوى " + row.level); lb.dataset.level = String(row.level); who.insertBefore(lb, who.firstChild.nextSibling); }
      li.appendChild(who);
      var acts = el("div", "sx-li-acts");
      actsOf(row, p).forEach(function (b) { acts.appendChild(b); });
      li.appendChild(acts);
      ul.appendChild(li);
    });
  }

  // The steps the person may record for one row of the worklist (also offered on the website-like screens, pages.js).
  function actsOf(row, p) {
    var acts = { appendChild: function (b) { this.list.push(b); }, list: [] };
    if (row.can && row.encounterId) acts.appendChild(action("علامات حيوية", function () { openVitals(row, p); }, "vitals"));
    var alerts = row.ews && row.encounterId ? openAlerts(row.encounterId) : [];
    if (alerts.length) acts.appendChild(action("الإنذار", function () { openAck(row, p, alerts[0]); }, "alert"));
    if (row.doses && row.encounterId && medsOf(p).length) acts.appendChild(action("جرعة", function () { openDose(row, p); }, "dose"));
    if (row.notes && row.encounterId) acts.appendChild(action("ملاحظة", function () { openNote(row, p); }, "note"));
    if (row.collect && toCollect(p).length) acts.appendChild(action("عينات (" + toCollect(p).length + ")", function () { showCollect(row, p); }, "lab"));
    if (row.encounterId && ((row.orders && snap.catalog) || (row.cancel && activeOrders(p, row).length))) acts.appendChild(action("طلب", function () { openOrder(row, p); }, "order"));
    if (row.triage && row.ed) acts.appendChild(action("فرز", function () { openTriage(row, p); }, "triage"));
    if (row.births && row.encounterId && p.sex === "female") acts.appendChild(action("ولادة", function () { openBirth(row, p); }, "birth"));
    if (row.care && row.encounterId) acts.appendChild(action("سوائل", function () { openFluid(row, p); }, "fluid"));
    if (row.care && row.encounterId) acts.appendChild(action("تقييم", function () { openAssess(row, p); }, "assess"));
    if (row.care && row.tasks && row.tasks.length) acts.appendChild(action("المهام (" + openTasks(row).length + ")", function () { showTasks(row, p); }, "tasks"));
    var fromPeers = peersOf(row, p);
    if (fromPeers.length) acts.appendChild(action("من أجهزة أخرى (" + fromPeers.length + ")", function () { showPeers(row, p); }, "hub"));
    if (row.edCare && row.ed && row.ed.level && !row.ed.seen) acts.appendChild(action("بدء الرعاية", function () { openWard(row, p, "care"); }, "bed"));
    if (row.edCare && row.ed && row.ed.seen) acts.appendChild(action("قرار", function () { openWard(row, p, "decision"); }));
    if (row.bedsRight && row.inp && row.encounterId && freeBedsOf(row).some(function (x) { return !goneHere[x.id]; })) acts.appendChild(action(row.bed ? "نقل سرير" : "سرير", function () { openWard(row, p, "bed"); }, "bed"));
    if (row.dischargeRight && row.inp && row.encounterId) acts.appendChild(action("خروج", function () { openWard(row, p, "discharge"); }));
    if (row.appts && row.appointmentId && !arrived[row.appointmentId]) {
      if (row.startsAt && new Date(row.startsAt) < new Date()) acts.appendChild(action("غياب", function () { noShow(row); }));
      acts.appendChild(action("إلغاء", function () { openWard(row, p, "cancel"); }));
    }
    if (row.checkIn && row.appointmentId) {
      acts.appendChild(action("تسجيل وصول", function () { checkIn(row, "normal"); }, "checkin"));
      acts.appendChild(action("وصول عاجل", function () { checkIn(row, "urgent"); }));
    }
    return acts.list;
  }

  function action(label, fn, icon) {
    var b = el("button", "sx-btn sx-btn-ghost");
    b.type = "button";
    b.dataset.size = "sm";
    if (icon && ICONS[icon]) { var i = el("span"); i.dataset.icon = icon; i.innerHTML = ICONS[icon]; b.appendChild(i); }
    b.appendChild(document.createTextNode(label));
    b.addEventListener("click", fn);
    return b;
  }
  // Prescriptions that can take a dose (copies made before offline writes have no id).
  function medsOf(p) { return (p.meds || []).filter(function (m) { return !!m.id; }); }

  function header(prefix, title, row, p) {
    $(prefix + "-who").textContent = p.name || "—";
    $(prefix + "-where").textContent = "رقم الملف " + (p.mrn || "—") + " · " + row.where;
    var al = allergyText(p);
    $(prefix + "-allergy").textContent = al;
    $(prefix + "-allergy").hidden = !al;
  }

  function openDose(row, p) {
    current = row;
    header("ds", "جرعة دواء", row, p);
    var sel = $("ds-med");
    sel.textContent = "";
    medsOf(p).forEach(function (m) {
      var o = el("option", null, [m.description, m.dose, m.route, m.frequency].filter(Boolean).join(" · "));
      o.value = m.id;
      sel.appendChild(o);
    });
    $("ds-outcome").value = "given";
    $("ds-dose").value = "";
    $("ds-note").value = "";
    $("ds-err").textContent = "";
    say("");
    show("v-dose");
    sel.focus();
  }

  // A step opened from one of the website-like screens (pages.js) goes back to that screen when saved or left.
  var returnTo = null;
  function home() { if (returnTo) returnTo(); else show("v-home"); }
  function saved() {
    say("✓ حُفظت على هذا الكمبيوتر، وتُرسل للمستشفى عند توفر الاتصال.");
    current = null;
    home();
    loadQueue();
    call("sync_now").then(showQueue).catch(function () {});
  }

  $("f-dose").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!current) return;
    var outcome = $("ds-outcome").value, dose = $("ds-dose").value.trim(), note = $("ds-note").value.trim();
    if (outcome !== "given" && !note) { $("ds-err").textContent = "اكتب سبب عدم الإعطاء."; return; }
    $("ds-err").textContent = "";
    var payload = { outcome: outcome };
    if (dose) payload.dose = dose.slice(0, 100);
    if (note) payload.note = note.slice(0, 400);
    var form = ev.currentTarget;
    busy(form, true);
    call("record_event", { kind: "dose", subject: $("ds-med").value, payload: payload })
      .then(saved)
      .catch(function (e) { say(words(e)); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  function openNote(row, p) {
    current = row;
    header("nt", "ملاحظة", row, p);
    $("nt-kind").value = "nursing";
    $("nt-body").value = "";
    $("nt-err").textContent = "";
    say("");
    show("v-note");
    $("nt-body").focus();
  }

  $("f-note").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!current) return;
    var body = $("nt-body").value.trim();
    if (!body) { $("nt-err").textContent = "اكتب نص الملاحظة."; return; }
    $("nt-err").textContent = "";
    var form = ev.currentTarget;
    busy(form, true);
    call("record_event", { kind: "note", subject: current.encounterId, payload: { body: body.slice(0, 8000), noteKind: $("nt-kind").value, locale: "ar" } })
      .then(saved)
      .catch(function (e) { say(words(e)); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  $("nt-back").addEventListener("click", function () { current = null; say(""); home(); });

  // ---------------------------------------------------------------- fluids (intake and output)
  var FLUID_KINDS = {
    in: [["oral", "فموي"], ["iv", "وريدي"], ["tube", "أنبوب تغذية"], ["blood", "دم"], ["other", "أخرى"]],
    out: [["urine", "بول"], ["drain", "مفجّر"], ["vomit", "إقياء"], ["stool", "براز"], ["other", "أخرى"]],
  };
  function fillFluidKinds() {
    var sel = $("fl-kind");
    sel.textContent = "";
    FLUID_KINDS[$("fl-dir").value].forEach(function (k) { var o = el("option", null, k[1]); o.value = k[0]; sel.appendChild(o); });
  }
  $("fl-dir").addEventListener("change", fillFluidKinds);
  function openFluid(row, p) {
    current = row;
    header("fl", "سوائل", row, p);
    $("fl-dir").value = "in";
    fillFluidKinds();
    $("fl-ml").value = "";
    $("fl-note").value = "";
    $("fl-err").textContent = "";
    say("");
    show("v-fluid");
    $("fl-ml").focus();
  }
  $("f-fluid").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!current) return;
    var ml = Number($("fl-ml").value);
    if (!Number.isInteger(ml) || ml < 1 || ml > 5000) { $("fl-err").textContent = "الكمية من 1 إلى 5000 مل."; return; }
    $("fl-err").textContent = "";
    var payload = { direction: $("fl-dir").value, fluidKind: $("fl-kind").value, volumeMl: ml };
    var note = $("fl-note").value.trim();
    if (note) payload.note = note.slice(0, 250);
    var form = ev.currentTarget;
    busy(form, true);
    call("record_event", { kind: "fluid", subject: current.encounterId, payload: payload })
      .then(saved)
      .catch(function (e) { say(words(e)); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  $("fl-back").addEventListener("click", function () { current = null; say(""); home(); });

  // ---------------------------------------------------------------- laboratory: samples to take (per patient) and results (per branch)
  var PRIORITY = { stat: "فوري", urgent: "عاجل", routine: "عادي" };
  function toCollect(p) { return (p.labToCollect || []).filter(function (o) { return !doneHere[o.orderId]; }); }
  function showCollect(row, p) {
    current = row;
    header("cl", "عينات", row, p);
    var ul = $("cl-list");
    ul.textContent = "";
    (p.labToCollect || []).forEach(function (o) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", o.test));
      main.appendChild(el("span", "sx-li-s", [PRIORITY[o.priority], o.container, "طُلب " + clock(o.orderedAt)].filter(Boolean).join(" · ")));
      if (o.priority !== "routine") { var pb = el("span", "sx-badge", PRIORITY[o.priority]); pb.dataset.tone = o.priority === "stat" ? "crit" : "warn"; main.appendChild(pb); }
      li.appendChild(main);
      var acts = el("div", "sx-li-acts");
      if (doneHere[o.orderId]) { var b = el("span", "sx-badge", "جُمعت هنا"); b.dataset.tone = "ok"; acts.appendChild(b); }
      else acts.appendChild(action("جُمعت", function (ev) { collected(row, p, o, ev.currentTarget); }, "check"));
      li.appendChild(acts);
      ul.appendChild(li);
    });
    say("");
    show("v-collect");
  }
  function collected(row, p, o, btn) {
    btn.disabled = true;
    call("record_event", { kind: "specimen_collect", subject: o.orderId, payload: {} })
      .then(function () {
        doneHere[o.orderId] = true;
        say("✓ سُجّل جمع العينة على هذا الكمبيوتر، وتُرسل للمستشفى عند توفر الاتصال.");
        showCollect(row, p);
        loadQueue();
        call("sync_now").then(showQueue).catch(function () {});
      })
      .catch(function (e) { btn.disabled = false; say(words(e)); if (e && e.code === "ended") call("status").then(render); });
  }
  $("cl-back").addEventListener("click", function () { current = null; say(""); call("patients").then(showPatients).catch(function () {}); home(); });

  var STATUS = { collected: "جُمعت", in_analysis: "قيد التحليل", resulted: "فيها نتائج" };
  // The website-like screens (pages-diag.js) replace the older lists; the forms they lead to come back to them.
  function newPage(k) { var p = window.MED && window.MED.pages && window.MED.pages.diag; if (p && p[k]) { p[k](); return true; } return false; }
  function samples() {
    var out = [];
    ((snap && snap.branches) || []).forEach(function (b) {
      if (!b.lab || !(b.canWrite || {}).results) return;
      b.lab.forEach(function (s) { out.push({ branch: b.name, s: s }); });
    });
    return out;
  }
  function showLab() {
    if (newPage("lab")) return;
    var ul = $("lb-list");
    ul.textContent = "";
    var all = samples();
    if (!all.length) { ul.appendChild(el("li", "sx-empty", "لا توجد عينات بانتظار النتائج في القائمة المحفوظة.")); }
    all.forEach(function (x) {
      var s = x.s, p = (snap.patients || {})[s.patientId] || {};
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", s.test + " · " + (p.name || "—")));
      main.appendChild(el("span", "sx-li-s", "عينة " + s.accession + " · رقم الملف " + (p.mrn || "—") + " · " + (doneHere[s.specimenId] ? "أُدخلت هنا" : STATUS[s.status]) + " · " + clock(s.collectedAt)));
      li.appendChild(main);
      var acts = el("div", "sx-li-acts");
      acts.appendChild(action("نتائج", function () { openResults(x, p); }, "lab"));
      li.appendChild(acts);
      ul.appendChild(li);
    });
    say("");
    show("v-lab");
  }
  function flagOf(a, v) {
    if (v === "") return "";
    if (a.kind === "numeric") {
      var n = Number(v);
      if (!Number.isFinite(n)) return "?";
      if (a.refHigh != null && n > a.refHigh) return "H";
      if (a.refLow != null && n < a.refLow) return "L";
      return "";
    }
    return a.refText && v.toLowerCase() !== a.refText.toLowerCase() ? "A" : "";
  }
  var labCurrent = null;
  function openResults(x, p) {
    labCurrent = x;
    $("rs-who").textContent = p.name || "—";
    $("rs-where").textContent = "رقم الملف " + (p.mrn || "—") + " · " + x.branch;
    var al = allergyText(p);
    $("rs-allergy").textContent = al; $("rs-allergy").hidden = !al;
    $("rs-test").textContent = x.s.test;
    $("rs-acc").textContent = "عينة " + x.s.accession + " · جُمعت " + clock(x.s.collectedAt);
    var box = $("rs-items");
    box.textContent = "";
    x.s.analytes.forEach(function (a) {
      var ref = a.kind === "numeric" ? [a.refLow, a.refHigh].every(function (v) { return v == null; }) ? "" : (a.refLow != null ? a.refLow : "…") + " – " + (a.refHigh != null ? a.refHigh : "…") : (a.refText || "");
      var lab = el("label", "sx-label-f"), cap = el("span", null, a.name);
      if (a.unit) { var u = el("bdi", "unit", a.unit); u.dir = "ltr"; cap.appendChild(document.createTextNode(" ")); cap.appendChild(u); }
      lab.appendChild(cap);
      var inp = el("input", "sx-input");
      inp.id = "rv-" + a.code;
      inp.value = a.value || "";
      if (a.kind === "numeric") inp.inputMode = "decimal";
      inp.maxLength = 200;
      var hint = el("small", "hint", ref ? "الطبيعي: " + ref : "");
      var fl = el("span", "sx-badge flag");
      function paint() { var f = flagOf(a, inp.value.trim()); fl.textContent = f === "H" ? "مرتفع" : f === "L" ? "منخفض" : f === "A" ? "غير طبيعي" : f === "?" ? "ليس رقمًا" : ""; fl.hidden = !f; fl.dataset.tone = f === "?" ? "crit" : "warn"; }
      inp.addEventListener("input", paint);
      lab.appendChild(inp);
      var row = el("span", "hint-row"); row.appendChild(hint); row.appendChild(fl); lab.appendChild(row);
      box.appendChild(lab);
      paint();
    });
    $("rs-err").textContent = "";
    show("v-results");
  }
  $("f-results").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!labCurrent) return;
    var values = {}, bad = false, any = false;
    labCurrent.s.analytes.forEach(function (a) {
      var v = $("rv-" + a.code).value.trim();
      if (v === "" || v === (a.value || "")) return;
      if (a.kind === "numeric" && !Number.isFinite(Number(v))) bad = true;
      values[a.code] = v.slice(0, 200); any = true;
    });
    if (bad) { $("rs-err").textContent = "بعض القيم ليست أرقامًا."; return; }
    if (!any) { $("rs-err").textContent = "اكتب نتيجة واحدة على الأقل."; return; }
    var form = ev.currentTarget, id = labCurrent.s.specimenId;
    busy(form, true);
    call("record_event", { kind: "lab_results", subject: id, payload: { values: values } })
      .then(function () {
        doneHere[id] = true;
        labCurrent = null;
        say("✓ حُفظت النتائج على هذا الكمبيوتر، وتُرسل للمستشفى عند توفر الاتصال.");
        showLab();
        loadQueue();
        call("sync_now").then(showQueue).catch(function () {});
      })
      .catch(function (e) { say(words(e)); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  $("rs-back").addEventListener("click", function () { labCurrent = null; say(""); showLab(); });
  $("d-lab").addEventListener("click", showLab);

  // ---------------------------------------------------------------- pharmacy: prescriptions to hand out (per branch)
  function rxQueue() {
    var out = [];
    ((snap && snap.branches) || []).forEach(function (b) {
      if (!b.pharmacy || !(b.canWrite || {}).dispense) return;
      b.pharmacy.forEach(function (r) { out.push({ branch: b.name, r: r }); });
    });
    return out;
  }
  // Dose, route and frequency mix Latin units with Arabic words: each part is isolated so "1 g" is not turned around.
  function sigInto(box, r) {
    [r.dose, r.route, r.frequency].filter(Boolean).forEach(function (t, i) {
      if (i) box.appendChild(document.createTextNode(" · "));
      var b = el("bdi", null, t); b.dir = "auto"; box.appendChild(b);
    });
  }
  function showPharmacy() {
    if (newPage("pharmacy")) return;
    var ul = $("ph-list");
    ul.textContent = "";
    var all = rxQueue();
    if (!all.length) ul.appendChild(el("li", "sx-empty", "لا توجد وصفات بانتظار الصرف في القائمة المحفوظة."));
    all.forEach(function (x) {
      var r = x.r, p = (snap.patients || {})[r.patientId] || {};
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", r.medicine + " · " + (p.name || "—")));
      var sub = el("span", "sx-li-s", "رقم الملف " + (p.mrn || "—") + " · الكمية " + r.quantity + " · ");
      sigInto(sub, r);
      sub.appendChild(document.createTextNode(" · " + clock(r.orderedAt)));
      main.appendChild(sub);
      if (r.priority !== "routine") { var pb = el("span", "sx-badge", PRIORITY[r.priority]); pb.dataset.tone = r.priority === "stat" ? "crit" : "warn"; main.appendChild(pb); }
      var al = allergyText(p);
      if (al) { var ab = el("span", "sx-badge", al); ab.dataset.tone = "crit"; main.appendChild(ab); }
      li.appendChild(main);
      var acts = el("div", "sx-li-acts");
      rxActs(x, p).forEach(function (a) { acts.appendChild(a); });
      li.appendChild(acts);
      ul.appendChild(li);
    });
    say("");
    show("v-pharmacy");
  }
  function rxActs(x, p) {
    var r = x.r;
    if (doneHere[r.orderId]) { var d = el("span", "sx-badge", "صُرفت هنا"); d.dataset.tone = "ok"; return [d]; }
    if (r.controlled) { var c = el("span", "sx-badge", "مراقب · يُصرف على الموقع بحضور شاهد"); c.dataset.tone = "warn"; return [c]; }
    return [action("صرف", function () { openDispense(x, p); }, "pharmacy")];
  }
  var rxCurrent = null;
  function stat(t, v, tone, sub) {
    var d = el("div", "sx-panel sx-stat");
    d.appendChild(el("span", "sx-stat-t", t));
    var n = el("span", "sx-stat-v", String(v));
    if (tone) n.style.color = "var(--sx-" + tone + "-fg)";
    d.appendChild(n);
    if (sub) d.appendChild(el("span", "sx-stat-s", sub));
    return d;
  }
  function openDispense(x, p) {
    if (x.r.controlled) return;   // never offered: the database refuses it too
    rxCurrent = x;
    var r = x.r;
    $("dp-who").textContent = p.name || "—";
    $("dp-where").textContent = "رقم الملف " + (p.mrn || "—") + " · " + x.branch;
    var al = allergyText(p);
    $("dp-allergy").textContent = al; $("dp-allergy").hidden = !al;
    $("dp-med").textContent = r.medicine;
    $("dp-sig").textContent = "";
    sigInto($("dp-sig"), r);
    var st = $("dp-stats");
    st.textContent = "";
    st.appendChild(stat("الكمية", r.quantity));
    st.appendChild(stat("في المخزون (آخر تحديث)", r.stock, r.stock < r.quantity ? "warn" : null));
    st.appendChild(stat("الأولوية", PRIORITY[r.priority] || "—", r.priority === "stat" ? "crit" : r.priority === "urgent" ? "warn" : null));
    $("dp-warn").hidden = false;
    $("dp-warn").dataset.tone = al ? "crit" : "";
    $("dp-note").value = ""; $("dp-reason").value = "";
    $("dp-err").textContent = r.stock < r.quantity ? "المخزون المسجّل أقل من الكمية. يُصرف ما سُلّم فعلًا، ويُفتح فرق مخزون للمراجعة." : "";
    show("v-dispense");
  }
  $("f-dispense").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!rxCurrent) return;
    var form = ev.currentTarget, id = rxCurrent.r.orderId, payload = {};
    var note = $("dp-note").value.trim(), reason = $("dp-reason").value.trim();
    if (note) payload.note = note.slice(0, 200);
    if (reason) payload.override = reason.slice(0, 300);
    busy(form, true);
    call("record_event", { kind: "dispense", subject: id, payload: payload })
      .then(function () {
        doneHere[id] = true;
        rxCurrent = null;
        say("✓ حُفظ الصرف على هذا الكمبيوتر، ويُرسل للمستشفى عند توفر الاتصال.");
        showPharmacy();
        loadQueue();
        call("sync_now").then(showQueue).catch(function () {});
      })
      .catch(function (e) { say(words(e)); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  $("dp-back").addEventListener("click", function () { rxCurrent = null; say(""); showPharmacy(); });
  $("d-ph").addEventListener("click", showPharmacy);

  // ---------------------------------------------------------------- imaging: images taken, not done, draft report (per branch)
  var STUDY_STATUS = { requested: "مطلوبة", scheduled: "محجوزة", in_progress: "قيد الإجراء", awaiting_report: "بانتظار التقرير" };
  var MODALITY = { xr: "أشعة سينية", us: "أمواج فوق صوتية", ct: "طبقي محوري", mr: "رنين مغناطيسي", echo: "إيكو قلب", fluoro: "تنظير شعاعي", mammo: "تصوير ثدي", other: "أخرى" };
  function studies() {
    var out = [];
    ((snap && snap.branches) || []).forEach(function (b) {
      var w = b.canWrite || {};
      if (!b.imaging || !(w.imaging || w.report)) return;
      b.imaging.forEach(function (s) { out.push({ branch: b.name, s: s, perform: !!w.imaging, report: !!w.report }); });
    });
    return out;
  }
  function showImaging() {
    if (newPage("imaging")) return;
    var ul = $("im-list");
    ul.textContent = "";
    var all = studies();
    if (!all.length) ul.appendChild(el("li", "sx-empty", "لا توجد طلبات أشعة بانتظار العمل في القائمة المحفوظة."));
    all.forEach(function (x) {
      var s = x.s, p = (snap.patients || {})[s.patientId] || {}, done = doneHere[s.orderId] || (s.studyId && doneHere[s.studyId]);
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", s.study + " · " + (p.name || "—")));
      var bits = ["رقم الملف " + (p.mrn || "—"), done ? done : STUDY_STATUS[s.status]];
      if (s.accession) bits.push("رقم الدراسة " + s.accession);
      if (s.modality) bits.push(MODALITY[s.modality] || s.modality);
      bits.push(s.scheduledAt ? "موعد " + clock(s.scheduledAt) : clock(s.orderedAt));
      main.appendChild(el("span", "sx-li-s", bits.join(" · ")));
      if (s.priority !== "routine") { var pb = el("span", "sx-badge", PRIORITY[s.priority]); pb.dataset.tone = s.priority === "stat" ? "crit" : "warn"; main.appendChild(pb); }
      var al = allergyText(p);
      if (al) { var ab = el("span", "sx-badge", al); ab.dataset.tone = "crit"; main.appendChild(ab); }
      li.appendChild(main);
      var acts = el("div", "sx-li-acts");
      imgActs(x, p).forEach(function (a) { acts.appendChild(a); });
      li.appendChild(acts);
      ul.appendChild(li);
    });
    say("");
    show("v-imaging");
  }
  function imgActs(x, p) {
    var s = x.s, done = doneHere[s.orderId] || (s.studyId && doneHere[s.studyId]), out = [];
    if (!done && x.perform && s.status !== "awaiting_report") {
      out.push(action("تم التصوير", function () { openStudy(x, p, "done"); }, "imaging"));
      out.push(action("لم يُجرَ", function () { openStudy(x, p, "nd"); }));
    }
    if (x.report && s.status === "awaiting_report" && s.studyId && !doneHere[s.studyId]) out.push(action("مسودة تقرير", function () { openStudy(x, p, "rep"); }, "note"));
    return out;
  }
  var studyCurrent = null;
  function openStudy(x, p, mode) {
    studyCurrent = { x: x, mode: mode };
    var s = x.s;
    $("sd-who").textContent = p.name || "—";
    $("sd-where").textContent = "رقم الملف " + (p.mrn || "—") + " · " + x.branch;
    var al = allergyText(p);
    $("sd-allergy").textContent = al; $("sd-allergy").hidden = !al;
    $("sd-title").textContent = s.study;
    $("sd-sub").textContent = mode === "done" ? "يُسجَّل بوقت الإجراء الآن." : mode === "nd" ? "يعود الطلب إلى قائمة العمل." : "مسودة فقط: التوقيع على الموقع.";
    $("sd-done").hidden = mode !== "done"; $("sd-nd").hidden = mode !== "nd"; $("sd-rep").hidden = mode !== "rep";
    $("sd-mod").value = s.modality || "xr";
    $("sd-tech").value = ""; $("sd-contrast").checked = false; $("sd-cnote").value = ""; $("sd-cnote-l").hidden = true;
    $("sd-reason").value = "";
    $("sd-find").value = s.findings || ""; $("sd-imp").value = s.impression || "";
    $("sd-go").textContent = mode === "done" ? "تأكيد التصوير" : mode === "nd" ? "حفظ" : "حفظ المسودة";
    $("sd-err").textContent = "";
    show("v-study");
  }
  $("sd-contrast").addEventListener("change", function () { $("sd-cnote-l").hidden = !this.checked; });
  $("f-study").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!studyCurrent) return;
    var s = studyCurrent.x.s, mode = studyCurrent.mode, kind, subject, payload, mark;
    if (mode === "done") {
      kind = "imaging_done"; subject = s.orderId; mark = s.orderId;
      payload = { modality: $("sd-mod").value, contrast: $("sd-contrast").checked };
      if ($("sd-tech").value.trim()) payload.technique = $("sd-tech").value.trim();
      if (payload.contrast) { if (!$("sd-cnote").value.trim()) { $("sd-err").textContent = "اكتب المادة الظليلة وكميتها."; return; } payload.contrast_note = $("sd-cnote").value.trim(); }
    } else if (mode === "nd") {
      if (!$("sd-reason").value.trim()) { $("sd-err").textContent = "اكتب السبب."; return; }
      kind = "imaging_not_done"; subject = s.orderId; mark = s.orderId; payload = { reason: $("sd-reason").value.trim(), modality: s.modality || undefined };
    } else {
      var f = $("sd-find").value.trim(), i = $("sd-imp").value.trim();
      if (!f && !i) { $("sd-err").textContent = "اكتب الموجودات أو الخلاصة."; return; }
      kind = "imaging_report"; subject = s.studyId; mark = s.studyId; payload = { findings: f, impression: i };
    }
    var form = ev.currentTarget;
    busy(form, true);
    call("record_event", { kind: kind, subject: subject, payload: JSON.parse(JSON.stringify(payload)) })
      .then(function () {
        doneHere[mark] = mode === "done" ? "صُوّر هنا" : mode === "nd" ? "لم يُجرَ (هنا)" : "مسودة هنا";
        studyCurrent = null;
        say("✓ حُفظ على هذا الكمبيوتر، ويُرسل للمستشفى عند توفر الاتصال.");
        showImaging();
        loadQueue();
        call("sync_now").then(showQueue).catch(function () {});
      })
      .catch(function (e) { $("sd-err").textContent = words(e); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  $("sd-back").addEventListener("click", function () { studyCurrent = null; say(""); showImaging(); });
  $("d-img").addEventListener("click", showImaging);

  // ---------------------------------------------------------------- blood transfusion at the bedside (per branch)
  var TX_STATUS = { awaiting_second: "بانتظار الفحص الثاني", checked: "فُحصت، لم يبدأ", running: "جارٍ", completed: "انتهى", stopped: "أُوقف" };
  var PRODUCT = { whole_blood: "دم كامل", red_cells: "كريات حمراء", plasma: "بلازما", platelets: "صفيحات", cryo: "راسب بارد" };
  var txCurrent = null, txDone = {};
  function txList() {
    var out = [];
    ((snap && snap.branches) || []).forEach(function (b) {
      if (!b.transfusions || !(b.canWrite || {}).blood) return;
      b.transfusions.forEach(function (t) { out.push({ branch: b.name, t: t }); });
    });
    return out;
  }
  function txState(t) { return txDone[t.id] || t.status; }
  // Unit numbers and groups (A+, O−) are Latin: isolated so the sign stays after the letter.
  function ltr(x) { return "\u2066" + x + "\u2069"; }
  function unitLine(t) { return "وحدة " + ltr(t.unitNumber) + " · " + (PRODUCT[t.product] || t.product) + " · " + ltr(t.group); }
  function showBlood() {
    if (newPage("blood")) return;
    var ul = $("bl-list");
    ul.textContent = "";
    var all = txList();
    if (!all.length) ul.appendChild(el("li", "sx-empty", "لا توجد وحدات دم مصروفة لمرضى هذا الفرع في القائمة المحفوظة."));
    all.forEach(function (x) {
      var t = x.t, p = (snap.patients || {})[t.patientId] || {}, st = txState(t);
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", (p.name || "—") + " · " + (PRODUCT[t.product] || t.product)));
      var sub = el("span", "sx-li-s", "رقم الملف " + (p.mrn || "—") + " · ");
      var num = el("bdi", null, t.unitNumber); num.dir = "ltr"; sub.appendChild(num);
      sub.appendChild(document.createTextNode(" · " + ltr(t.group) + " · " + (TX_STATUS[st] || st) + (t.startedAt ? " · بدأ " + clock(t.startedAt) : "")));
      main.appendChild(sub);
      var al = allergyText(p);
      if (al) { var ab = el("span", "sx-badge", al); ab.dataset.tone = "crit"; main.appendChild(ab); }
      li.appendChild(main);
      var acts = el("div", "sx-li-acts");
      txActs(x, p).forEach(function (a) { acts.appendChild(a); });
      li.appendChild(acts);
      ul.appendChild(li);
    });
    say("");
    show("v-blood");
  }
  function txActs(x, p) {
    var st = txState(x.t), out = [];
    if (st === "running" || st === "completed" || st === "stopped") {
      out.push(action("علامات", function () { openTxVitals(x, p); }, "vitals"));
      if (st === "running") out.push(action("إنهاء", function () { openTx(x, p, "end"); }));
      out.push(action("تفاعل", function () { openTx(x, p, "reaction"); }));
    } else {
      var b = el("span", "sx-badge", "البدء بفحص شخصين: على الموقع أو بالنموذج الورقي"); b.dataset.tone = "warn"; out.push(b);
    }
    return out;
  }
  function txHeader(prefix, x, p) {
    $(prefix + "-who").textContent = p.name || "—";
    $(prefix + "-where").textContent = "رقم الملف " + (p.mrn || "—") + " · " + x.branch;
    var al = allergyText(p);
    $(prefix + "-allergy").textContent = al; $(prefix + "-allergy").hidden = !al;
  }
  function openTxVitals(x, p) {
    current = { encounterId: x.t.encounterId }; txCurrent = x;
    txHeader("vt", x, p);
    Object.keys(VITALS).forEach(function (k) { $("vt-" + k).value = ""; $("ve-" + k).textContent = ""; });
    $("vt-tx").hidden = false; setEwsMode(false);
    $("vt-tx-unit").textContent = unitLine(x.t);
    $("vt-phase").value = txState(x.t) === "running" ? "during" : "post";
    Array.prototype.forEach.call($("vt-phase").options, function (o) { o.disabled = txState(x.t) !== "running" && o.value !== "post"; });
    $("vt-back").lastChild.textContent = "نقل الدم";
    say("");
    show("v-vitals");
  }
  var txMode = null;
  function paintSerious() {
    var serious = ["severe", "life_threatening"].indexOf($("tx-sev").value) >= 0 || ["anaphylaxis", "haemolytic", "trali"].indexOf($("tx-kind").value) >= 0;
    $("tx-serious").hidden = !serious;
    $("tx-stop").disabled = serious; if (serious) $("tx-stop").checked = true;
  }
  function openTx(x, p, mode) {
    txCurrent = x; txMode = mode;
    txHeader("tx", x, p);
    $("tx-title").textContent = mode === "end" ? "إنهاء نقل الدم" : "تفاعل نقل دم";
    $("tx-unit").textContent = unitLine(x.t);
    $("tx-end").hidden = mode !== "end"; $("tx-rx").hidden = mode !== "reaction";
    $("tx-vol").value = ""; $("tx-note").value = ""; $("tx-signs").value = ""; $("tx-act").value = "";
    $("tx-kind").value = "febrile"; $("tx-sev").value = "mild"; $("tx-stop").checked = true;
    $("tx-stop").parentElement.hidden = txState(x.t) !== "running";
    paintSerious();
    $("tx-go").textContent = mode === "end" ? "تأكيد الانتهاء" : "حفظ التفاعل";
    $("tx-err").textContent = "";
    show("v-tx");
  }
  $("tx-kind").addEventListener("change", paintSerious);
  $("tx-sev").addEventListener("change", paintSerious);
  function txSaved(msg) {
    txCurrent = null; current = null;
    showBlood();
    say(msg);
    loadQueue();
    call("sync_now").then(showQueue).catch(function () {});
  }
  $("f-tx").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!txCurrent) return;
    var t = txCurrent.t, kind, payload, after;
    if (txMode === "end") {
      var v = Number($("tx-vol").value.trim());
      if (!$("tx-vol").value.trim() || !Number.isInteger(v) || v < 0 || v > 1000) { $("tx-err").textContent = "الكمية من 0 إلى 1000 مل."; return; }
      kind = "transfusion_end"; payload = { volume: v }; after = "completed";
      if ($("tx-note").value.trim()) payload.note = $("tx-note").value.trim();
    } else {
      if ($("tx-signs").value.trim().length < 2) { $("tx-err").textContent = "اكتب العلامات والأعراض."; return; }
      kind = "transfusion_reaction";
      payload = { kind: $("tx-kind").value, severity: $("tx-sev").value, signs: $("tx-signs").value.trim(), stop: $("tx-stop").checked };
      if ($("tx-act").value.trim()) payload.action = $("tx-act").value.trim();
      after = txState(t) === "running" && (payload.stop || !$("tx-serious").hidden) ? "stopped" : null;
    }
    var form = ev.currentTarget;
    busy(form, true);
    call("record_event", { kind: kind, subject: t.id, payload: payload })
      .then(function () { if (after) txDone[t.id] = after; txSaved("✓ حُفظ على هذا الكمبيوتر، ويُرسل للمستشفى عند توفر الاتصال."); })
      .catch(function (e) { $("tx-err").textContent = words(e); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  $("tx-back").addEventListener("click", function () { txCurrent = null; say(""); showBlood(); });
  $("d-bl").addEventListener("click", showBlood);

  // ---------------------------------------------------------------- beds, emergency care and outcome, discharge, appointments (8200)
  var goneHere = {}, wardCurrent = null, seenHere = {}, bedHere = {};
  var WARD_TITLE = { care: "بدء الرعاية", decision: "قرار الطوارئ", bed: "سرير", discharge: "خروج من المستشفى", cancel: "إلغاء الموعد" };
  function freeBedsOf(row) {
    var out = [];
    ((snap && snap.branches) || []).forEach(function (b) { if (b.name === row.branch) (b.beds || []).forEach(function (x) { if (!goneHere[x.id]) out.push(x); }); });
    return out;
  }
  function openWard(row, p, mode) {
    wardCurrent = { row: row, mode: mode };
    header("wd", "", row, p);
    $("wd-title").textContent = WARD_TITLE[mode];
    $("wd-sub").textContent = mode === "discharge" ? "تُطبَّق كل فحوص الخروج على الموقع عند الإرسال؛ إن رفض أحدها تُحجز مع السبب." :
      mode === "decision" ? "يُغلق زيارة الطوارئ بوقت القرار. القبول يفتح زيارة التنويم." : mode === "bed" ? "يُسجَّل بوقت النقل الآن." : "";
    $("wd-bay-l").hidden = mode !== "care"; $("wd-outcome-l").hidden = mode !== "decision"; $("wd-text-l").hidden = mode === "care" || mode === "bed" && !row.bed;
    $("wd-bay").value = (row.ed && row.ed.bay) || ""; $("wd-outcome").value = "discharged"; $("wd-text").value = "";
    var sel = $("wd-bed"); sel.textContent = "";
    if (mode === "decision") sel.appendChild(new Option("بلا سرير الآن (بانتظار سرير)", ""));
    freeBedsOf(row).forEach(function (x) { sel.appendChild(new Option(x.ward + " · " + x.label, x.id)); });
    $("wd-text-t").textContent = mode === "decision" ? "الملخص" : mode === "discharge" ? "ملخص الخروج" : mode === "bed" ? "سبب النقل" : "سبب الإلغاء";
    $("wd-go").textContent = mode === "cancel" ? "إلغاء الموعد" : "حفظ";
    paintWard();
    $("wd-err").textContent = "";
    say("");
    show("v-ward");
  }
  function paintWard() {
    if (!wardCurrent) return;
    var m = wardCurrent.mode;
    $("wd-bed-l").hidden = !(m === "bed" || (m === "decision" && $("wd-outcome").value === "admitted"));
  }
  $("wd-outcome").addEventListener("change", paintWard);
  $("wd-back").addEventListener("click", function () { wardCurrent = null; say(""); home(); });
  $("f-ward").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!wardCurrent) return;
    var row = wardCurrent.row, m = wardCurrent.mode, text = $("wd-text").value.trim(), kind, subject = row.encounterId, payload = {}, err = null, after;
    if (m === "care") {
      payload.bay = $("wd-bay").value.trim(); kind = "ed_care";
      if (!payload.bay) err = "اكتب مكان الرعاية.";
      after = function () { seenHere[row.encounterId] = payload.bay; };
    } else if (m === "decision") {
      kind = "ed_decision"; payload.outcome = $("wd-outcome").value; payload.summary = text;
      if (payload.outcome === "admitted" && $("wd-bed").value) payload.bed_id = $("wd-bed").value;
      if (!text) err = "اكتب الملخص.";
      after = function () { goneHere[row.encounterId] = true; if (payload.bed_id) goneHere[payload.bed_id] = true; };
    } else if (m === "bed") {
      kind = "bed_move"; payload.bed_id = $("wd-bed").value;
      if (!payload.bed_id) err = "اختر السرير.";
      else if (row.bed && !text) err = "اكتب سبب النقل.";
      if (text) payload.reason = text;
      after = function () { var x = freeBedsOf(row).filter(function (b) { return b.id === payload.bed_id; })[0]; goneHere[payload.bed_id] = true; if (x) bedHere[row.encounterId] = x; };
    } else if (m === "discharge") {
      kind = "discharge"; payload.summary = text;
      if (!text) err = "اكتب ملخص الخروج.";
      after = function () { goneHere[row.encounterId] = true; };
    } else {
      kind = "appt_cancel"; subject = row.appointmentId; payload.reason = text;
      if (!text) err = "اكتب سبب الإلغاء.";
      after = function () { goneHere[row.appointmentId] = true; };
    }
    if (err) { $("wd-err").textContent = err; return; }
    var form = ev.currentTarget;
    busy(form, true);
    call("record_event", { kind: kind, subject: subject, payload: payload })
      .then(function () { after(); wardCurrent = null; saved(); loadPatients(false); })
      .catch(function (e) { $("wd-err").textContent = words(e); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  function noShow(row) {
    call("record_event", { kind: "appt_no_show", subject: row.appointmentId, payload: {} })
      .then(function () { goneHere[row.appointmentId] = true; saved(); loadPatients(false); })
      .catch(function (e) { say(words(e)); });
  }

  // ---------------------------------------------------------------- new patients, emergency arrivals and births (8100)
  // A patient registered here gets an id made on this computer, so what is charted next (triage, vital signs) already points at it.
  var localPatients = {}, localArrivals = [];
  function uuid() { return crypto.randomUUID(); }
  // Keeps what was registered here visible until the hospital's copy includes it.
  function mergeLocal() {
    if (!snap) return;
    snap.patients = snap.patients || {};
    Object.keys(localPatients).forEach(function (k) { if (!snap.patients[k]) snap.patients[k] = localPatients[k]; });
    localArrivals.forEach(function (a) {
      (snap.branches || []).forEach(function (b) {
        if (b.id !== a.branchId) return;
        b.emergency = b.emergency || [];
        if (!b.emergency.some(function (e) { return e.encounterId === a.encounterId; })) b.emergency.push(a.row);
      });
    });
  }
  function regBranches() { return ((snap && snap.branches) || []).filter(function (b) { return (b.canWrite || {}).register; }); }
  function openNewPatient() {
    var sel = $("np-branch"); sel.textContent = "";
    regBranches().forEach(function (b) { sel.appendChild(new Option(b.name, b.id)); });
    $("np-branch-l").hidden = regBranches().length < 2;
    ["given", "family", "d", "m", "y", "mobile", "cmp"].forEach(function (k) { $("np-" + k).value = ""; });
    $("np-sex").value = ""; $("np-unid").checked = false; $("np-ed").checked = false; $("np-arr").value = "walk_in";
    paintNewPatient();
    $("np-err").textContent = "";
    say("");
    show("v-newp");
    $("np-given").focus();
  }
  function paintNewPatient() {
    var b = regBranches().filter(function (x) { return x.id === $("np-branch").value; })[0], canEd = !!(b && (b.canWrite || {}).arrive);
    $("np-ed-row").hidden = !canEd; if (!canEd) $("np-ed").checked = false;
    Array.prototype.forEach.call(document.querySelectorAll(".np-ed"), function (e) { e.hidden = !$("np-ed").checked; });
  }
  $("np-ed").addEventListener("change", paintNewPatient);
  $("np-branch").addEventListener("change", paintNewPatient);
  $("p-new").addEventListener("click", openNewPatient);
  $("np-back").addEventListener("click", function () { say(""); home(); });
  $("f-newp").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var unid = $("np-unid").checked, g = $("np-given").value.trim(), f = $("np-family").value.trim(), sx = $("np-sex").value;
    var d = $("np-d").value.trim(), m = $("np-m").value.trim(), y = $("np-y").value.trim(), birth = null, err = null;
    if (d || m || y) {
      var dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
      if (!/^\d{4}$/.test(y) || !(dt.getUTCDate() === Number(d) && dt.getUTCMonth() === Number(m) - 1) || dt > new Date() || Number(y) < 1900) err = "تاريخ الميلاد غير صحيح.";
      else birth = y + "-" + ("0" + m).slice(-2) + "-" + ("0" + d).slice(-2);
    }
    if (!err && !sx) err = "اختر الجنس.";
    if (!err && !unid && (!g || !f || !birth)) err = "اكتب الاسم الأول واسم العائلة وتاريخ الميلاد، أو اختر مجهول الهوية.";
    var mob = $("np-mobile").value.replace(/[\s-]/g, "");
    if (!err && mob && !/^\+?\d{7,15}$/.test(mob)) err = "رقم الجوال من 7 إلى 15 رقمًا.";
    var toEd = $("np-ed").checked && !$("np-ed-row").hidden, cmp = $("np-cmp").value.trim();
    if (!err && toEd && !cmp) err = "اكتب الشكوى.";
    if (err) { $("np-err").textContent = err; return; }
    var branchId = $("np-branch").value, pid = uuid(), eid = uuid(), payload = { patient_id: pid, sex: sx, unidentified: unid };
    if (g) payload.given = g; if (f) payload.family = f; if (birth) payload.birth = birth; if (mob) payload.mobile = mob;
    var form = ev.currentTarget, name = unid && !g && !f ? "مجهول الهوية" : [g, f].filter(Boolean).join(" ");
    busy(form, true);
    var fileNo = null;
    call("record_numbered", { kind: "patient_register", subject: branchId, payload: payload })
      .then(function (rec) {
        fileNo = rec && rec.number ? String(rec.number) : null;
        localPatients[pid] = { id: pid, name: name, mrn: fileNo || "يُعطى عند الإرسال", sex: sx, birthDate: birth, allergies: null, meds: null };
        if (!toEd) return null;
        return call("record_event", { kind: "ed_arrival", subject: branchId, payload: { encounter_id: eid, patient_id: pid, complaint: cmp, arrival: $("np-arr").value } })
          .then(function () {
            localArrivals.push({ branchId: branchId, encounterId: eid, row: { encounterId: eid, patientId: pid, complaint: cmp, arrivedAt: new Date().toISOString(), level: null, triagedAt: null, bay: null } });
          });
      })
      .then(function () {
        mergeLocal();
        saved();
        loadPatients(false);
        say("✓ سُجّل " + name + (fileNo ? " برقم الملف " + ltr(fileNo) : "") + (toEd ? " ووصل إلى الطوارئ" : "") + " على هذا الكمبيوتر، ويُرسل للمستشفى عند توفر الاتصال.");
      })
      .catch(function (e) { $("np-err").textContent = words(e); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });

  // a birth on the mother's visit
  var birthCurrent = null;
  function openBirth(row, p) {
    birthCurrent = row;
    header("bi", "", row, p);
    var now = new Date();
    $("bi-time").value = ("0" + now.getHours()).slice(-2) + ":" + ("0" + now.getMinutes()).slice(-2); $("bi-day").value = "0";
    ["weight", "gestation", "apgar1", "apgar5"].forEach(function (k) { $("bi-" + k).value = ""; });
    $("bi-plurality").value = "1"; $("bi-order").value = "1"; $("bi-outcome").value = "live"; $("bi-sex").value = "male"; $("bi-mode").value = "spontaneous";
    paintBirth();
    $("bi-err").textContent = "";
    say("");
    show("v-birth");
  }
  function paintBirth() { Array.prototype.forEach.call(document.querySelectorAll(".bi-apgar"), function (e) { e.hidden = $("bi-outcome").value === "stillbirth"; }); }
  $("bi-outcome").addEventListener("change", paintBirth);
  $("bi-back").addEventListener("click", function () { birthCurrent = null; say(""); home(); });
  $("f-birth").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!birthCurrent) return;
    var tm = /^(\d{1,2}):(\d{2})$/.exec($("bi-time").value.trim()), err = null, born = null;
    if (!tm || Number(tm[1]) > 23 || Number(tm[2]) > 59) err = "اكتب وقت الولادة مثل 14:30.";
    else {
      born = new Date(); born.setDate(born.getDate() - Number($("bi-day").value)); born.setHours(Number(tm[1]), Number(tm[2]), 0, 0);
      if (born > new Date(Date.now() + 5 * 60000)) err = "وقت الولادة في المستقبل.";
    }
    var payload = { outcome: $("bi-outcome").value, sex: $("bi-sex").value, mode: $("bi-mode").value };
    var NUMS = { weight: [200, 7000], gestation: [20, 45], plurality: [1, 6], order: [1, 6], apgar1: [0, 10], apgar5: [0, 10] };
    Object.keys(NUMS).forEach(function (k) {
      if (err || ((k === "apgar1" || k === "apgar5") && payload.outcome === "stillbirth")) return;
      var t = $("bi-" + k).value.trim(); if (!t) return;
      var n = Number(t);
      if (!Number.isInteger(n) || n < NUMS[k][0] || n > NUMS[k][1]) err = $("bi-" + k).parentElement.firstChild.textContent + ": من " + NUMS[k][0] + " إلى " + NUMS[k][1] + ".";
      else payload[k] = n;
    });
    if (!err && (payload.order || 1) > (payload.plurality || 1)) err = "ترتيب المولود أكبر من عدد المواليد.";
    if (err) { $("bi-err").textContent = err; return; }
    payload.born_at = born.toISOString();
    var form = ev.currentTarget;
    busy(form, true);
    call("record_event", { kind: "birth", subject: birthCurrent.encounterId, payload: payload })
      .then(function () { birthCurrent = null; saved(); })
      .catch(function (e) { $("bi-err").textContent = words(e); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });

  // ---------------------------------------------------------------- early warning (NEWS2) and intensive care
  var EWS_BAND = { low: "منخفض", low_medium: "منخفض-متوسط", medium: "متوسط", high: "مرتفع" };
  var EWS_HINT = { low: "متابعة روتينية من الممرّض.", low_medium: "معامل واحد بثلاث نقاط: مراجعة عاجلة في القسم.",
    medium: "مراجعة عاجلة من الطبيب.", high: "استجابة طارئة: استدعاء الطبيب أو فريق الاستجابة فورًا." };
  var EWS_FIELDS = { resp_rate: "معدل التنفس", spo2: "تشبع الأكسجين", systolic: "الضغط الانقباضي", pulse: "النبض", temp_c: "الحرارة" };
  var ewsLocal = {}, ackedHere = {}, icuCurrent = null;
  function ewsOf(enc) {
    var hit = null;
    ((snap && snap.branches) || []).forEach(function (b) { (b.ews || []).forEach(function (e) { if (e.encounterId === enc) hit = e; }); });
    return hit;
  }
  // NEWS2 (Royal College of Physicians 2017): the same points as the database (critical.news2), so the nurse sees the score at once.
  function news2(v, cons, o2, scale) {
    var rr = v.resp_rate <= 8 ? 3 : v.resp_rate <= 11 ? 1 : v.resp_rate <= 20 ? 0 : v.resp_rate <= 24 ? 2 : 3, sp;
    if (scale === 2) sp = v.spo2 <= 83 ? 3 : v.spo2 <= 85 ? 2 : v.spo2 <= 87 ? 1 : v.spo2 <= 92 ? 0 : !o2 ? 0 : v.spo2 <= 94 ? 1 : v.spo2 <= 96 ? 2 : 3;
    else sp = v.spo2 <= 91 ? 3 : v.spo2 <= 93 ? 2 : v.spo2 <= 95 ? 1 : 0;
    var bp = v.systolic <= 90 ? 3 : v.systolic <= 100 ? 2 : v.systolic <= 110 ? 1 : v.systolic <= 219 ? 0 : 3;
    var hr = v.pulse <= 40 ? 3 : v.pulse <= 50 ? 1 : v.pulse <= 90 ? 0 : v.pulse <= 110 ? 1 : v.pulse <= 130 ? 2 : 3;
    var cv = cons === "A" ? 0 : 3;
    var tp = v.temp_c <= 35 ? 3 : v.temp_c <= 36 ? 1 : v.temp_c <= 38 ? 0 : v.temp_c <= 39 ? 1 : 2;
    var score = rr + sp + (o2 ? 2 : 0) + bp + hr + cv + tp, max = Math.max(rr, sp, bp, hr, cv, tp);
    var r = (snap && snap.ewsRules) || { medium: 5, high: 7, singleRed: true };
    var band = score >= r.high ? "high" : score >= r.medium ? "medium" : r.singleRed && max >= 3 ? "low_medium" : "low";
    return { score: score, band: band };
  }
  function ewsLast(enc) { var e = ewsOf(enc); return ewsLocal[enc] || (e && e.last) || null; }
  function openAlerts(enc) { var e = ewsOf(enc); return ((e && e.alerts) || []).filter(function (a) { return !ackedHere[a.id]; }); }
  function bandTone(b) { return b === "high" || b === "medium" ? "crit" : b === "low_medium" ? "warn" : "ok"; }
  function ewsBadges(who, row) {
    if (!row.encounterId) return;
    var last = ewsLast(row.encounterId);
    if (last) { var nb = el("span", "sx-badge", ltr("NEWS2 " + last.score) + " · " + EWS_BAND[last.band]); nb.dataset.tone = bandTone(last.band); who.appendChild(nb); }
    var al = openAlerts(row.encounterId);
    if (al.length) { var ab = el("span", "sx-badge", "إنذار بانتظار الاستجابة"); ab.dataset.tone = "crit"; who.appendChild(ab); }
  }
  var ewsMode = false;
  function paintNews() {
    if (!ewsMode) return;
    var c = checkVitals(), v = c.values, cons = $("vt-acvpu").value, miss = [];
    Object.keys(EWS_FIELDS).forEach(function (k) { if (v[k] === undefined) miss.push(EWS_FIELDS[k]); });
    if (!cons) miss.push("مستوى الوعي");
    if (miss.length) {
      $("vt-news").hidden = true;
      $("vt-news-note").textContent = "لتُحسب درجة NEWS2 أكمل: " + miss.join("، ") + ". بدونها تُحفظ العلامات فقط.";
      return;
    }
    var e = ewsOf(current.encounterId), n = news2(v, cons, $("vt-o2").checked, e && e.scale === 2 ? 2 : 1);
    $("vt-news").hidden = false; $("vt-news").dataset.tone = bandTone(n.band);
    $("vt-news-s").textContent = ltr("NEWS2 = " + n.score) + " · " + EWS_BAND[n.band] + (e && e.scale === 2 ? " (المقياس 2)" : "");
    $("vt-news-h").textContent = EWS_HINT[n.band];
    $("vt-news-note").textContent = "الدرجة أداة مساعدة ولا تحلّ محلّ التقييم السريري. تُحسب مجددًا في المستشفى عند الإرسال.";
  }
  $("f-vitals").addEventListener("input", paintNews);
  $("f-vitals").addEventListener("change", paintNews);
  function setEwsMode(on) {
    ewsMode = on;
    $("vt-ews").hidden = !on;
    $("vt-acvpu").value = ""; $("vt-o2").checked = false; $("vt-news").hidden = true; $("vt-news-note").textContent = "";
    if (on) paintNews();
  }
  // Called from the vitals form: the early-warning event when the set is complete, else null (plain vital signs).
  function ewsEvent(values) {
    if (!ewsMode) return null;
    var cons = $("vt-acvpu").value;
    if (!cons || Object.keys(EWS_FIELDS).some(function (k) { return values[k] === undefined; })) return null;
    var e = ewsOf(current.encounterId), n = news2(values, cons, $("vt-o2").checked, e && e.scale === 2 ? 2 : 1);
    return { payload: { values: values, consciousness: cons, on_oxygen: $("vt-o2").checked }, n: n };
  }

  // acknowledge an alert
  var ackCurrent = null;
  function openAck(row, p, a) {
    ackCurrent = { row: row, a: a };
    header("ak", "", row, p);
    $("ak-alert").textContent = ltr("NEWS2 " + a.score) + " · " + EWS_BAND[a.band] + " · منذ " + clock(a.raisedAt) + ". " + EWS_HINT[a.band];
    $("ak-alert").dataset.tone = bandTone(a.band);
    $("ak-resp").value = "doctor_called"; $("ak-note").value = ""; $("ak-err").textContent = "";
    say("");
    show("v-ack");
  }
  $("f-ack").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!ackCurrent) return;
    var resp = $("ak-resp").value, note = $("ak-note").value.trim(), id = ackCurrent.a.id;
    if (resp === "other" && note.length < 2) { $("ak-err").textContent = "اكتب ما فُعل."; return; }
    var payload = { response: resp }; if (note) payload.note = note;
    var form = ev.currentTarget;
    busy(form, true);
    call("record_event", { kind: "ews_ack", subject: id, payload: payload })
      .then(function () { ackedHere[id] = true; ackCurrent = null; saved(); loadPatients(false); })
      .catch(function (e) { $("ak-err").textContent = words(e); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  $("ak-back").addEventListener("click", function () { ackCurrent = null; say(""); home(); });

  // intensive care
  var VENT_MODE = { room_air: "هواء الغرفة", nasal_cannula: "قنية أنفية", face_mask: "قناع", hfnc: "تدفق عالٍ HFNC", niv_cpap: "CPAP", niv_bipap: "BiPAP",
    invasive_vc: "تهوية غازية حجمية", invasive_pc: "تهوية غازية ضغطية", invasive_psv: "دعم ضغطي", other: "غير ذلك" };
  var VENT_NUM = { fio2: [21, 100, true], peep: [0, 30, false], tidal_ml: [20, 2000, true], set_rate: [0, 80, true], peak_cmh2o: [0, 80, true], flow_lpm: [0, 80, false] };
  var ventHere = {}, handHere = {};
  function icuList() {
    var out = [];
    ((snap && snap.branches) || []).forEach(function (b) {
      if (!b.icu) return;
      b.icu.forEach(function (x) {
        var bed = null;
        (b.inpatients || []).forEach(function (i) { if (i.encounterId === x.encounterId) bed = i.bed; });
        out.push({ branch: b.name, x: x, w: b.canWrite || {}, where: x.ward + (bed ? " · " + bed : "") });
      });
    });
    return out;
  }
  function showIcu() {
    icuCurrent = null;
    var ul = $("icu-list");
    ul.textContent = "";
    var all = icuList();
    if (!all.length) ul.appendChild(el("li", "sx-empty", "لا يوجد مريض في العناية المركّزة في القائمة المحفوظة."));
    all.forEach(function (s) {
      var x = s.x, p = (snap.patients || {})[x.patientId] || {};
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", (p.name || "—") + " · " + s.where));
      var vent = ventHere[x.episodeId] || x.vent, hand = handHere[x.episodeId] || x.handover;
      var line = "رقم الملف " + (p.mrn || "—") + " · منذ " + clock(x.startedAt) + " · " + x.reason;
      main.appendChild(el("span", "sx-li-s", line));
      var vl = vent ? "التهوية: " + (VENT_MODE[vent.mode] || vent.mode) + (vent.fio2 ? " · " + ltr("FiO2 " + vent.fio2 + "%") : "") + (vent.peep != null ? " · " + ltr("PEEP " + vent.peep) : "") + " · " + clock(vent.at) : "لا توجد قراءات تهوية.";
      main.appendChild(el("span", "sx-li-s", vl));
      main.appendChild(el("span", "sx-li-s", hand ? "آخر تسليم " + clock(hand.writtenAt) + " · " + (hand.accepted ? "مقبول" : "بانتظار القبول") : "لا يوجد تسليم."));
      var al = allergyText(p);
      if (al) { var ab = el("span", "sx-badge", al); ab.dataset.tone = "crit"; main.appendChild(ab); }
      var row = { branch: s.branch, patientId: x.patientId, encounterId: x.encounterId, where: "العناية المركّزة · " + s.where, can: !!s.w.vitals, ews: !!s.w.ews };
      ewsBadges(main, row);
      li.appendChild(main);
      var acts = el("div", "sx-li-acts");
      if (row.can) acts.appendChild(action("علامات", function () { icuCurrent = s; openVitals(row, p); $("vt-back").lastChild.textContent = "العناية المركّزة"; }, "vitals"));
      var al2 = openAlerts(x.encounterId);
      if (row.ews && al2.length) acts.appendChild(action("الإنذار", function () { openAck(row, p, al2[0]); }, "alert"));
      if (s.w.icu) {
        acts.appendChild(action("التهوية", function () { openIcuForm(s, p, "vent"); }));
        acts.appendChild(action("تسليم", function () { openIcuForm(s, p, "sbar"); }));
      }
      li.appendChild(acts);
      ul.appendChild(li);
    });
    say("");
    show("v-icu");
  }
  var icuMode = null;
  function openIcuForm(s, p, mode) {
    icuCurrent = s; icuMode = mode;
    $("if-who").textContent = p.name || "—";
    $("if-where").textContent = "رقم الملف " + (p.mrn || "—") + " · " + s.branch + " · " + s.where;
    var al = allergyText(p);
    $("if-allergy").textContent = al; $("if-allergy").hidden = !al;
    $("if-title").textContent = mode === "vent" ? "تسجيل التهوية" : "التسليم SBAR";
    $("if-sub").textContent = mode === "vent" ? "يُسجَّل بوقت إدخاله الآن." : "يقبله الطبيب المستلم على الموقع، لا كاتبه. لا يُعدّل بعد كتابته.";
    $("if-vent").hidden = mode !== "vent"; $("if-sbar").hidden = mode !== "sbar";
    var last = ventHere[s.x.episodeId] || s.x.vent;
    $("iv-mode").value = last ? last.mode : "room_air"; $("iv-airway").value = last ? last.airway : "none";
    Object.keys(VENT_NUM).forEach(function (k) { $("iv-" + k).value = ""; });
    $("iv-note").value = "";
    ["situation", "background", "assessment", "recommendation"].forEach(function (k) { $("sb-" + k).value = ""; });
    $("if-go").textContent = mode === "vent" ? "حفظ القراءة" : "حفظ التسليم";
    $("if-err").textContent = "";
    show("v-icuf");
  }
  $("f-icu").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!icuCurrent) return;
    var s = icuCurrent, kind, payload = {}, err = null;
    if (icuMode === "vent") {
      kind = "icu_vent"; payload.mode = $("iv-mode").value; payload.airway = $("iv-airway").value;
      Object.keys(VENT_NUM).forEach(function (k) {
        var t = $("iv-" + k).value.trim().replace(",", "."); if (!t || err) return;
        var n = Number(t), r = VENT_NUM[k];
        if (!Number.isFinite(n) || n < r[0] || n > r[1] || (r[2] && !Number.isInteger(n))) err = $("iv-" + k).parentElement.firstChild.textContent + ": من " + r[0] + " إلى " + r[1] + ".";
        else payload[k] = n;
      });
      if (!err && payload.mode.indexOf("invasive") === 0 && payload.airway === "none") err = "التهوية الغازية تحتاج مجرى هواء (أنبوب أو فغر).";
      if ($("iv-note").value.trim()) payload.note = $("iv-note").value.trim();
    } else {
      kind = "icu_handover";
      ["situation", "background", "assessment", "recommendation"].forEach(function (k) { payload[k] = $("sb-" + k).value.trim(); if (payload[k].length < 2 && !err) err = "اكتب الأجزاء الأربعة (الوضع، الخلفية، التقييم، التوصية)."; });
    }
    if (err) { $("if-err").textContent = err; return; }
    var form = ev.currentTarget, id = s.x.episodeId, now = new Date().toISOString();
    busy(form, true);
    call("record_event", { kind: kind, subject: id, payload: payload })
      .then(function () {
        if (kind === "icu_vent") ventHere[id] = { mode: payload.mode, airway: payload.airway, fio2: payload.fio2 || null, peep: payload.peep != null ? payload.peep : null, at: now };
        else handHere[id] = { writtenAt: now, accepted: false };
        if (returnTo) returnTo(); else showIcu();
        say("✓ حُفظ على هذا الكمبيوتر، ويُرسل للمستشفى عند توفر الاتصال.");
        loadQueue();
        call("sync_now").then(showQueue).catch(function () {});
      })
      .catch(function (e) { $("if-err").textContent = words(e); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  $("if-back").addEventListener("click", function () { say(""); if (returnTo) returnTo(); else showIcu(); });
  $("d-wards").addEventListener("click", function () { if (window.MED.pages && window.MED.pages.showWards) window.MED.pages.showWards(); else showIcu(); });

  // ---------------------------------------------------------------- theatre and anaesthesia (per branch)
  var CASE_STATUS = { scheduled: "مجدولة", in_room: "في الغرفة", started: "بدأت", ended: "انتهت الجراحة", recovery: "في الإفاقة", done: "انتهت" };
  var AN_STATUS = { assessed: "قُيّم للتخدير", induced: "تحت التخدير", emerged: "في الإفاقة", discharged: "خرج من الإفاقة" };
  var STAGE_AR = { in_room: "دخل الغرفة", started: "بدء العملية", ended: "إنهاء العملية", recovery: "إلى الإفاقة", done: "إغلاق العملية" };
  var AN_STAGE_AR = { induced: "بدء التخدير", emerged: "نهاية التخدير", discharged: "الخروج من الإفاقة" };
  var CHECK_ITEMS = {
    sign_in: [["identity", "تأكدت من هوية المريض"], ["site", "موضع العملية معلَّم"], ["consent", "الموافقة موقَّعة"], ["allergies", "راجعت الحساسية"]],
    time_out: [["team_introduced", "عرّف كل أعضاء الفريق بأسمائهم وأدوارهم"], ["patient_site_procedure", "تأكيد المريض والموضع والعملية بصوت مسموع"],
      ["antibiotic", "أُعطي المضاد الحيوي الوقائي خلال 60 دقيقة أو لا حاجة له"], ["imaging", "الصور الضرورية معروضة أو لا حاجة لها"],
      ["critical_events", "نوقشت الأحداث الحرجة المتوقعة (الجراح، التخدير، التمريض)"]],
    sign_out: [["procedure_recorded", "سُجّل اسم العملية المُجراة"], ["counts_correct", "عدّ الأدوات والشاش والإبر صحيح"],
      ["specimens_labelled", "العينات موسومة باسم المريض (أو لا عينات)"], ["equipment", "مشكلات الأجهزة سُجّلت أو لا توجد"],
      ["recovery_concerns", "سُلّمت أهم ملاحظات الإفاقة والعناية بعد العملية"]],
  };
  var CHECK_TITLE = { sign_in: "قائمة التحقق قبل الدخول", time_out: "وقفة التأكد", sign_out: "تأكيد الخروج" };
  var CHECK_LEAD = { sign_in: "قبل دخول المريض إلى الغرفة.", time_out: "داخل الغرفة قبل بدء العملية، بصوت مسموع مع كل الفريق.",
    sign_out: "بعد انتهاء العملية وقبل خروج المريض من الغرفة. إن لم تكن العدّات صحيحة لا تؤكّد." };
  var ALDRETE = [["activity", "الحركة", ["لا يحرك أطرافه", "يحرك طرفين", "يحرك الأطراف الأربعة"]],
    ["respiration", "التنفس", ["لا يتنفس", "تنفس ضعيف أو محدود", "يتنفس بعمق ويسعل"]],
    ["circulation", "الدورة الدموية", ["الضغط ±50% من قبل العملية", "الضغط ±20–50%", "الضغط ±20%"]],
    ["consciousness", "الوعي", ["لا يستجيب", "يستيقظ عند مناداته", "مستيقظ تمامًا"]],
    ["saturation", "الأكسجين", ["أقل من 90% مع الأكسجين", "أكثر من 90% مع الأكسجين", "أكثر من 92% بهواء الغرفة"]]];
  var NEXT_STAGE = { scheduled: "in_room", in_room: "started", started: "ended", ended: "recovery", recovery: "done" };
  var caseCurrent = null;
  function caseList() {
    var out = [];
    ((snap && snap.branches) || []).forEach(function (b) {
      var w = b.canWrite || {};
      if (!b.theatre || !(w.theatre || w.anaesthesia)) return;
      b.theatre.forEach(function (c) { out.push({ branch: b.name, c: c, w: w }); });
    });
    return out;
  }
  // The theatre steps open to this person now, in the order the website shows them.
  function caseSteps(x) {
    var c = x.c, a = c.anaesthesia, out = [];
    if (x.w.theatre) {
      if (c.status === "scheduled") out.push(c.signIn ? { mode: "stage", stage: "in_room" } : { mode: "check", phase: "sign_in" });
      else if (c.status === "in_room") out.push(c.whoPhases && !c.timeOut ? { mode: "check", phase: "time_out" } : { mode: "stage", stage: "started" });
      else if (c.status === "started") out.push({ mode: "stage", stage: "ended" });
      else if (c.status === "ended") out.push(c.whoPhases && !c.signOut ? { mode: "check", phase: "sign_out" } : { mode: "stage", stage: "recovery" });
      else if (c.status === "recovery") out.push({ mode: "stage", stage: "done" });
    }
    if (x.w.anaesthesia && a) {
      if (a.status === "assessed" && (c.status === "in_room" || c.status === "started")) out.push({ mode: "an", stage: "induced" });
      if (a.status === "induced" || a.status === "emerged") out.push({ mode: "chart" });
      if (a.status === "induced") out.push({ mode: "an", stage: "emerged" });
      if (a.status === "emerged") { out.push({ mode: "score" }); if ((a.lastScore || 0) >= 9) out.push({ mode: "an", stage: "discharged" }); }
    }
    return out;
  }
  function stepLabel(s) {
    if (s.mode === "check") return CHECK_TITLE[s.phase];
    if (s.mode === "stage") return STAGE_AR[s.stage];
    if (s.mode === "an") return AN_STAGE_AR[s.stage];
    return s.mode === "chart" ? "سجل التخدير" : "تقييم الإفاقة";
  }
  function showTheatre() {
    var ul = $("th-list");
    ul.textContent = "";
    var all = caseList();
    if (!all.length) ul.appendChild(el("li", "sx-empty", "لا توجد عمليات لهذا اليوم في القائمة المحفوظة."));
    all.forEach(function (x) {
      var c = x.c, p = (snap.patients || {})[c.patientId] || {};
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", c.procedure + " · " + (p.name || "—")));
      var an = c.anaesthesia ? " · " + (AN_STATUS[c.anaesthesia.status] || c.anaesthesia.status) : "";
      main.appendChild(el("span", "sx-li-s", "رقم الملف " + (p.mrn || "—") + " · " + c.room + " · " + clock(c.startsAt) + " · " + (CASE_STATUS[c.status] || c.status) + an));
      var al = allergyText(p);
      if (al) { var ab = el("span", "sx-badge", al); ab.dataset.tone = "crit"; main.appendChild(ab); }
      if (!c.consent && c.status === "scheduled") { var cb = el("span", "sx-badge", "لا موافقة موقَّعة في النظام"); cb.dataset.tone = "warn"; main.appendChild(cb); }
      li.appendChild(main);
      var acts = el("div", "sx-li-acts");
      caseSteps(x).forEach(function (s) { acts.appendChild(action(stepLabel(s), function () { openCase(x, p, s); })); });
      li.appendChild(acts);
      ul.appendChild(li);
    });
    say("");
    show("v-theatre");
  }
  function paintChartKind() {
    var k = $("ch-kind").value, sub = k === "output" ? "fluid" : k;
    Array.prototype.forEach.call($("cs-chart").querySelectorAll(".sub"), function (e) { e.hidden = e.dataset.k !== sub; });
  }
  $("ch-kind").addEventListener("change", paintChartKind);
  function paintScore() {
    var sum = 0, all = true;
    ALDRETE.forEach(function (r) { var v = $("sc-" + r[0]).value; if (v === "") all = false; else sum += Number(v); });
    $("sc-total").textContent = all ? "المجموع " + sum + " · " + (sum >= 9 ? "جاهز للخروج" : "ليس جاهزًا بعد") : "";
  }
  function openCase(x, p, s) {
    caseCurrent = { x: x, s: s };
    $("cs-who").textContent = p.name || "—";
    $("cs-where").textContent = "رقم الملف " + (p.mrn || "—") + " · " + x.branch + " · " + x.c.room;
    var al = allergyText(p);
    $("cs-allergy").textContent = al; $("cs-allergy").hidden = !al;
    $("cs-icon").dataset.icon = s.mode === "chart" || s.mode === "an" || s.mode === "score" ? "anaesthesia" : "theatre";
    $("cs-icon").textContent = ""; paintIcons($("cs-icon").parentElement);
    $("cs-title").textContent = stepLabel(s);
    var sub = x.c.procedure + (x.c.side ? " · " + x.c.side : "");
    if (s.mode === "check") sub = CHECK_LEAD[s.phase];
    else if (s.stage === "ended") sub = "اكتب تقرير العملية: ما أُجري وما وُجد وأي مضاعفات.";
    else if (s.stage === "discharged") sub = "آخر تقييم يجب أن يكون 9 أو أكثر.";
    else if (s.mode === "score") sub = "كل بند من 0 إلى 2. الخروج من الإفاقة يحتاج 9 أو أكثر.";
    else if (s.mode === "chart") sub = "يُسجَّل بوقت إدخاله الآن.";
    $("cs-sub").textContent = sub;
    // checklist
    var ck = $("cs-check");
    ck.textContent = ""; ck.hidden = s.mode !== "check";
    if (s.mode === "check") {
      var box = el("div", "sx-check-list wide");
      CHECK_ITEMS[s.phase].forEach(function (it) {
        var l = el("label", "sx-check"), cb = document.createElement("input");
        cb.type = "checkbox"; cb.value = it[0]; l.appendChild(cb); l.appendChild(document.createTextNode(" " + it[1])); box.appendChild(l);
      });
      ck.appendChild(box);
    }
    // note
    var noted = s.mode === "check" || s.mode === "stage" || s.mode === "an";
    $("cs-note-row").hidden = !noted; $("cs-note").value = "";
    $("cs-note-l").firstChild.textContent = s.stage === "ended" ? "تقرير العملية" : s.stage === "discharged" ? "إلى أين ومع أي تعليمات (اختياري)" : "ملاحظة (اختياري)";
    // chart
    $("cs-chart").hidden = s.mode !== "chart";
    if (s.mode === "chart") {
      $("ch-kind").value = "vitals";
      ["hr", "sbp", "dbp", "spo2", "etco2", "temp", "dname", "dose", "fname", "vol", "note"].forEach(function (k) { $("ch-" + k).value = ""; });
      paintChartKind();
    }
    // recovery score
    var sc = $("cs-score");
    sc.textContent = ""; sc.hidden = s.mode !== "score";
    if (s.mode === "score") {
      ALDRETE.forEach(function (r) {
        var l = el("label", "sx-label-f", r[1]), sel = document.createElement("select");
        sel.className = "sx-input"; sel.id = "sc-" + r[0];
        sel.appendChild(new Option("—", ""));
        r[2].forEach(function (t, i) { sel.appendChild(new Option(i + " · " + t, String(i))); });
        sel.addEventListener("change", paintScore);
        l.appendChild(sel); sc.appendChild(l);
      });
      var pl = el("label", "sx-label-f", "الألم (0–10، اختياري)"), pi = document.createElement("input");
      pi.className = "sx-input"; pi.id = "sc-pain"; pi.inputMode = "numeric"; pi.dir = "ltr"; pl.appendChild(pi); sc.appendChild(pl);
      var nl = el("label", "sx-check"), ni = document.createElement("input");
      ni.type = "checkbox"; ni.id = "sc-nausea"; nl.appendChild(ni); nl.appendChild(document.createTextNode(" غثيان أو قيء")); sc.appendChild(nl);
      sc.appendChild(el("strong", "wide", "")).id = "sc-total";
    }
    $("cs-go").textContent = s.mode === "check" ? "تأكيد" : s.mode === "chart" ? "إضافة للسجل" : s.mode === "score" ? "حفظ التقييم" : stepLabel(s);
    $("cs-err").textContent = "";
    show("v-case");
  }
  function num(id) { var v = $(id).value.trim(); return v === "" ? undefined : Number(v); }
  function chartData() {
    var k = $("ch-kind").value, d = {};
    if (k === "vitals") {
      ["hr", "sbp", "dbp", "spo2", "etco2", "temp"].forEach(function (f) { var v = num("ch-" + f); if (v !== undefined) d[f] = v; });
      if (!Object.keys(d).length) throw "اكتب علامة حيوية واحدة على الأقل.";
      if (Object.keys(d).some(function (f) { return !Number.isFinite(d[f]); })) throw "قيمة ليست رقمًا.";
      if (d.sbp !== undefined && d.dbp !== undefined && d.dbp >= d.sbp) throw "الانبساطي يجب أن يكون أقل من الانقباضي.";
    } else if (k === "drug") {
      d.name = $("ch-dname").value.trim(); d.dose = num("ch-dose"); d.unit = $("ch-unit").value; d.route = $("ch-route").value;
      if (!d.name) throw "اكتب اسم الدواء.";
      if (!(d.dose > 0)) throw "اكتب الجرعة.";
    } else if (k === "fluid" || k === "output") {
      d.name = $("ch-fname").value.trim(); d.volume_ml = num("ch-vol");
      if (!d.name) throw "اكتب ما هو.";
      if (!Number.isInteger(d.volume_ml) || d.volume_ml < 1 || d.volume_ml > 20000) throw "الكمية من 1 إلى 20000 مل.";
    } else if (k === "airway") d.device = $("ch-device").value;
    else { d.note = $("ch-note").value.trim(); if (!d.note) throw "اكتب الملاحظة."; }
    return { kind: k, data: d };
  }
  $("f-case").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!caseCurrent) return;
    var x = caseCurrent.x, c = x.c, s = caseCurrent.s, kind, subject = c.id, payload, after;
    var note = $("cs-note").value.trim();
    try {
      if (s.mode === "check") {
        var items = Array.prototype.filter.call($("cs-check").querySelectorAll("input"), function (i) { return i.checked; }).map(function (i) { return i.value; });
        if (items.length < CHECK_ITEMS[s.phase].length) throw "أكّد كل البنود.";
        kind = "theatre_checklist"; payload = { phase: s.phase, items: items };
        if (note) payload.note = note;
        after = function () { if (s.phase === "sign_in") c.signIn = true; else if (s.phase === "time_out") c.timeOut = true; else c.signOut = true; };
      } else if (s.mode === "stage") {
        if (s.stage === "ended" && !note) throw "اكتب تقرير العملية.";
        kind = "theatre_stage"; payload = { stage: s.stage };
        if (note) payload.note = note;
        after = function () { c.status = s.stage; };
      } else if (s.mode === "an") {
        kind = "anaesthesia_stage"; subject = c.anaesthesia.id; payload = { stage: s.stage };
        if (note) payload.note = note;
        after = function () { c.anaesthesia.status = s.stage; };
      } else if (s.mode === "chart") {
        kind = "anaesthesia_chart"; subject = c.anaesthesia.id; payload = chartData();
      } else {
        payload = {}; var sum = 0;
        ALDRETE.forEach(function (r) { var v = $("sc-" + r[0]).value; if (v === "") throw "قيّم كل البنود."; payload[r[0]] = Number(v); sum += Number(v); });
        var pain = num("sc-pain");
        if (pain !== undefined) { if (!Number.isInteger(pain) || pain < 0 || pain > 10) throw "الألم من 0 إلى 10."; payload.pain = pain; }
        payload.nausea = $("sc-nausea").checked;
        kind = "recovery_score"; subject = c.anaesthesia.id;
        after = function () { c.anaesthesia.lastScore = sum; };
      }
    } catch (msg) { $("cs-err").textContent = String(msg); return; }
    var form = ev.currentTarget;
    busy(form, true);
    call("record_event", { kind: kind, subject: subject, payload: payload })
      .then(function () {
        if (after) after();
        caseCurrent = null;
        if (returnTo) returnTo(); else showTheatre();
        say("✓ حُفظ على هذا الكمبيوتر، ويُرسل للمستشفى عند توفر الاتصال.");
        loadQueue();
        call("sync_now").then(showQueue).catch(function () {});
      })
      .catch(function (e) { $("cs-err").textContent = words(e); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  $("cs-back").addEventListener("click", function () { caseCurrent = null; say(""); if (returnTo) returnTo(); else showTheatre(); });
  $("d-th").addEventListener("click", function () { if (window.MED.pages && window.MED.pages.showTheatre) window.MED.pages.showTheatre(); else showTheatre(); });

  // ---------------------------------------------------------------- orders written offline (the hospital checks them again on sending)
  var KINDS_AR = [["rx", "دواء"], ["lab", "تحليل"], ["imaging", "أشعة"], ["procedure", "إجراء"], ["referral", "إحالة"]];
  var ROUTES = [["oral", "فموي"], ["iv", "وريدي"], ["im", "عضلي"], ["sc", "تحت الجلد"], ["inhaled", "استنشاق"], ["topical", "موضعي"], ["rectal", "شرجي"],
    ["ophthalmic", "عيني"], ["otic", "أذني"], ["nasal", "أنفي"], ["sublingual", "تحت اللسان"], ["other", "أخرى"]];
  var ORDER_KIND = { lab: "تحليل", imaging: "أشعة", medication: "دواء", procedure: "إجراء", diet: "حمية", nursing: "تمريض", referral: "إحالة" };
  function activeOrders(p, row) { return (p.orders || []).filter(function (o) { return o.encounterId === row.encounterId && !doneHere[o.id]; }); }
  function fillPick(sel, items, q, label) {
    var keep = sel.value;
    sel.textContent = "";
    q = (q || "").trim().toLowerCase();
    items.filter(function (x) { return !q || label(x).toLowerCase().indexOf(q) >= 0; }).slice(0, 300).forEach(function (x) {
      var o = el("option", null, label(x)); o.value = x.id; sel.appendChild(o);
    });
    if (keep) sel.value = keep;
    if (!sel.value && sel.options.length) sel.selectedIndex = 0;
  }
  function medLabel(m) { return m.name + " " + m.strength + (m.controlled ? " · مراقب" : ""); }
  function testLabel(t) { return t.name + " (" + t.code + ")"; }
  function orderKind() { return $("or-kind").value; }
  function paintOrderKind() {
    var k = orderKind();
    $("or-rx").hidden = k !== "rx";
    $("or-lab").hidden = k !== "lab";
    $("or-free").hidden = ["imaging", "procedure", "referral"].indexOf(k) < 0;
    $("or-note-row").hidden = k === "rx";
    $("or-err").textContent = "";
  }
  function paintActive(row, p) {
    var list = activeOrders(p, row), ul = $("or-active");
    $("or-active-panel").hidden = !row.cancel || !list.length;
    $("f-stop").hidden = true;
    ul.textContent = "";
    list.forEach(function (o) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", o.description));
      main.appendChild(el("span", "sx-li-s", (ORDER_KIND[o.kind] || o.kind) + " · " + (PRIORITY[o.priority] || "") + " · " + clock(o.orderedAt)));
      li.appendChild(main);
      var acts = el("div", "sx-li-acts");
      acts.appendChild(action("إيقاف", function () { stopping = o; $("st-what").textContent = "إيقاف: " + o.description; $("st-reason").value = ""; $("st-err").textContent = ""; $("f-stop").hidden = false; $("st-reason").focus(); }));
      li.appendChild(acts);
      ul.appendChild(li);
    });
  }
  var stopping = null, orderPatient = null;
  function openOrder(row, p) {
    current = row; orderPatient = p; stopping = null;
    header("or", "طلب", row, p);
    var cat = snap.catalog || {}, kind = $("or-kind");
    kind.textContent = "";
    if (row.orders) KINDS_AR.forEach(function (k) {
      if (k[0] === "rx" && !(cat.meds && cat.meds.length)) return;
      if (k[0] === "lab" && !(cat.tests && cat.tests.length)) return;
      var o = el("option", null, k[1]); o.value = k[0]; kind.appendChild(o);
    });
    $("f-order").parentElement.hidden = !kind.options.length;
    var route = $("or-route");
    if (!route.options.length) ROUTES.forEach(function (r) { var o = el("option", null, r[1]); o.value = r[0]; route.appendChild(o); });
    ["or-med-q", "or-dose", "or-freq", "or-qty", "or-days", "or-instr", "or-override", "or-test-q", "or-desc", "or-code", "or-note"].forEach(function (id) { $(id).value = ""; });
    $("or-med").value = ""; $("or-test").value = "";
    $("or-priority").value = "routine";
    fillPick($("or-med"), cat.meds || [], "", medLabel);
    fillPick($("or-test"), cat.tests || [], "", testLabel);
    syncRoute();
    paintOrderKind();
    paintActive(row, p);
    say("");
    show("v-order");
  }
  function syncRoute() {
    var id = $("or-med").value, m = ((snap.catalog || {}).meds || []).filter(function (x) { return x.id === id; })[0];
    if (m) $("or-route").value = m.route;
  }
  $("or-kind").addEventListener("change", paintOrderKind);
  $("or-med").addEventListener("change", syncRoute);
  $("or-med-q").addEventListener("input", function () { fillPick($("or-med"), (snap.catalog || {}).meds || [], this.value, medLabel); syncRoute(); });
  $("or-test-q").addEventListener("input", function () { fillPick($("or-test"), (snap.catalog || {}).tests || [], this.value, testLabel); });
  function orderEvent() {
    var k = orderKind(), pr = $("or-priority").value, note = $("or-note").value.trim();
    if (k === "rx") {
      var qty = Number($("or-qty").value.trim()), days = $("or-days").value.trim();
      var rx = { medication_id: $("or-med").value, dose: $("or-dose").value.trim(), frequency: $("or-freq").value.trim(), quantity: qty, route: $("or-route").value, priority: pr };
      if (!rx.medication_id) return "اختر الدواء.";
      if (!rx.dose || !rx.frequency) return "اكتب الجرعة والتكرار.";
      if (!Number.isInteger(qty) || qty < 1 || qty > 10000) return "الكمية رقم صحيح من 1 إلى 10000.";
      if (days) { var d = Number(days); if (!Number.isInteger(d) || d < 1 || d > 365) return "المدة من 1 إلى 365 يومًا."; rx.days = d; }
      if ($("or-instr").value.trim()) rx.instructions = $("or-instr").value.trim();
      if ($("or-override").value.trim()) rx.override = $("or-override").value.trim();
      return { kind: "rx", payload: rx };
    }
    if (k === "lab") {
      if (!$("or-test").value) return "اختر التحليل.";
      return { kind: "lab_order", payload: { test_id: $("or-test").value, priority: pr, note: note || undefined } };
    }
    var desc = $("or-desc").value.trim(), code = $("or-code").value.trim().toUpperCase();
    if (desc.length < 2) return "اكتب وصف الطلب.";
    if (code && !/^[A-Z0-9][A-Z0-9.-]{0,19}$/.test(code)) return "الرمز أحرف لاتينية وأرقام فقط.";
    return { kind: "order", payload: { kind: k, description: desc, code: code || undefined, priority: pr, note: note || undefined } };
  }
  $("f-order").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!current) return;
    var e = orderEvent();
    if (typeof e === "string") { $("or-err").textContent = e; return; }
    var form = ev.currentTarget;
    busy(form, true);
    call("record_event", { kind: e.kind, subject: current.encounterId, payload: JSON.parse(JSON.stringify(e.payload)) })
      .then(saved)
      .catch(function (x) { $("or-err").textContent = words(x); if (x && x.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  $("f-stop").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!stopping || !current) return;
    var reason = $("st-reason").value.trim();
    if (!reason) { $("st-err").textContent = "اكتب سبب الإيقاف."; return; }
    var form = ev.currentTarget, id = stopping.id;
    busy(form, true);
    call("record_event", { kind: "order_cancel", subject: id, payload: { reason: reason } })
      .then(function () {
        doneHere[id] = true; stopping = null;
        say("✓ حُفظ الإيقاف على هذا الكمبيوتر، ويُرسل للمستشفى عند توفر الاتصال.");
        paintActive(current, orderPatient);
        loadQueue();
        call("sync_now").then(showQueue).catch(function () {});
      })
      .catch(function (x) { $("st-err").textContent = words(x); if (x && x.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  $("st-cancel").addEventListener("click", function () { stopping = null; $("f-stop").hidden = true; });
  $("or-back").addEventListener("click", function () { current = null; say(""); home(); });

  // ---------------------------------------------------------------- emergency triage (five levels)
  var LEVELS = [[1, "إنعاش"], [2, "طارئ جدًا"], [3, "عاجل"], [4, "أقل عجلة"], [5, "غير عاجل"]];   // the website's words
  var trLevel = null;
  function paintLevels() {
    Array.prototype.forEach.call($("tr-levels").children, function (b) { b.setAttribute("aria-checked", String(Number(b.dataset.level) === trLevel)); });
  }
  LEVELS.forEach(function (l) {
    var b = el("button", "level");
    b.type = "button";
    b.setAttribute("role", "radio");
    b.dataset.level = String(l[0]);
    b.appendChild(el("b", null, String(l[0])));
    b.appendChild(el("span", null, l[1]));
    b.addEventListener("click", function () { trLevel = l[0]; paintLevels(); $("tr-err").textContent = ""; });
    $("tr-levels").appendChild(b);
  });
  function openTriage(row, p) {
    current = row;
    header("tr", "فرز", row, p);
    trLevel = null;
    paintLevels();
    $("tr-note").value = "";
    $("tr-err").textContent = "";
    say("");
    show("v-triage");
  }
  $("f-triage").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!current) return;
    if (!trLevel) { $("tr-err").textContent = "اختر مستوى الفرز."; return; }
    var note = $("tr-note").value.trim();
    if (current.level && current.level !== trLevel && !note) { $("tr-err").textContent = "تغيير مستوى الفرز يحتاج ملاحظة."; return; }
    var payload = { level: trLevel };
    if (note) payload.note = note.slice(0, 300);
    var form = ev.currentTarget;
    busy(form, true);
    call("record_event", { kind: "triage", subject: current.encounterId, payload: payload })
      .then(saved)
      .catch(function (e) { say(words(e)); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  $("tr-back").addEventListener("click", function () { current = null; say(""); home(); });

  // ---------------------------------------------------------------- nursing assessments (the same items and scores as the website)
  var ASSESS = {
    fall_risk: [["history", "سقوط سابق خلال 3 أشهر", [[0, "لا"], [25, "نعم"]]], ["secondary_diagnosis", "أكثر من تشخيص طبي", [[0, "لا"], [15, "نعم"]]],
      ["ambulatory_aid", "وسيلة المساعدة على المشي", [[0, "لا شيء / سرير / ممرضة"], [15, "عكاز أو مشاية"], [30, "يستند إلى الأثاث"]]],
      ["iv_access", "خط وريدي أو محلول", [[0, "لا"], [20, "نعم"]]], ["gait", "طريقة المشي", [[0, "طبيعي أو طريح الفراش"], [10, "ضعيف"], [20, "مضطرب"]]],
      ["mental_status", "الحالة الذهنية", [[0, "يعرف حدوده"], [15, "يبالغ في قدرته أو ينسى"]]]],
    pressure: [["sensory", "الإدراك الحسي", [[1, "معدوم"], [2, "محدود جدًا"], [3, "محدود قليلًا"], [4, "سليم"]]],
      ["moisture", "الرطوبة", [[1, "رطب دائمًا"], [2, "رطب جدًا"], [3, "رطب أحيانًا"], [4, "نادرًا"]]],
      ["activity", "النشاط", [[1, "طريح الفراش"], [2, "على كرسي"], [3, "يمشي أحيانًا"], [4, "يمشي كثيرًا"]]],
      ["mobility", "الحركة", [[1, "لا يتحرك"], [2, "محدودة جدًا"], [3, "محدودة قليلًا"], [4, "بلا قيود"]]],
      ["nutrition", "التغذية", [[1, "سيئة جدًا"], [2, "غير كافية غالبًا"], [3, "كافية"], [4, "ممتازة"]]],
      ["friction", "الاحتكاك والانزلاق", [[1, "مشكلة"], [2, "مشكلة محتملة"], [3, "لا مشكلة"]]]],
    gcs: [["eye", "فتح العينين", [[1, "لا يفتح"], [2, "للألم"], [3, "للصوت"], [4, "تلقائيًا"]]],
      ["verbal", "الاستجابة اللفظية", [[1, "لا استجابة"], [2, "أصوات"], [3, "كلمات غير مناسبة"], [4, "مشوش"], [5, "واعٍ ومتوجه"]]],
      ["motor", "الاستجابة الحركية", [[1, "لا حركة"], [2, "بسط"], [3, "ثني غير طبيعي"], [4, "انسحاب من الألم"], [5, "يحدد موضع الألم"], [6, "ينفذ الأوامر"]]]],
  };
  var RISK = { none: "لا خطر", low: "منخفض", moderate: "متوسط", high: "مرتفع", very_high: "مرتفع جدًا", mild: "خفيف", severe: "شديد" };
  // Mirrors nursing.assessment_score (the hospital scores it again on sending; this is only shown).
  function riskOf(kind, s) {
    if (kind === "fall_risk") return s >= 45 ? "high" : s >= 25 ? "moderate" : "low";
    if (kind === "pressure") return s <= 9 ? "very_high" : s <= 12 ? "high" : s <= 14 ? "moderate" : s <= 18 ? "low" : "none";
    return s <= 8 ? "severe" : s <= 12 ? "moderate" : "mild";
  }
  function assessItems() {
    var box = $("as-items"), kind = $("as-kind").value;
    box.textContent = "";
    ASSESS[kind].forEach(function (it) {
      var lab = el("label", "sx-label-f", it[1]), sel = el("select", "sx-input");
      sel.id = "ai-" + it[0];
      sel.appendChild(el("option", null, "اختر"));
      sel.firstChild.value = "";
      it[2].forEach(function (c) { var o = el("option", null, c[1]); o.value = String(c[0]); sel.appendChild(o); });
      sel.addEventListener("change", assessScore);
      lab.appendChild(sel);
      box.appendChild(lab);
    });
    assessScore();
  }
  function assessValues() {
    var kind = $("as-kind").value, items = {}, missing = 0, score = 0;
    ASSESS[kind].forEach(function (it) { var v = $("ai-" + it[0]).value; if (v === "") missing++; else { items[it[0]] = Number(v); score += Number(v); } });
    return { kind: kind, items: items, missing: missing, score: score };
  }
  function assessScore() {
    var a = assessValues(), b = $("as-score");
    if (a.missing) { b.textContent = "بقي " + a.missing + " من البنود"; delete b.dataset.tone; return; }
    var r = riskOf(a.kind, a.score);
    b.textContent = "الدرجة " + a.score + " · الخطر: " + RISK[r];
    b.dataset.tone = ["high", "very_high", "severe"].indexOf(r) >= 0 ? "crit" : r === "moderate" ? "warn" : "ok";
  }
  $("as-kind").addEventListener("change", assessItems);
  function openAssess(row, p) {
    current = row;
    header("as", "تقييم", row, p);
    $("as-kind").value = "fall_risk";
    assessItems();
    $("as-note").value = "";
    $("as-err").textContent = "";
    say("");
    show("v-assess");
    $("as-kind").focus();
  }
  $("f-assess").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!current) return;
    var a = assessValues();
    if (a.missing) { $("as-err").textContent = "أجب عن كل البنود."; return; }
    $("as-err").textContent = "";
    var payload = { assessmentKind: a.kind, items: a.items }, note = $("as-note").value.trim();
    if (note) payload.note = note.slice(0, 300);
    var form = ev.currentTarget;
    busy(form, true);
    call("record_event", { kind: "assessment", subject: current.encounterId, payload: payload })
      .then(saved)
      .catch(function (e) { say(words(e)); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  $("as-back").addEventListener("click", function () { current = null; say(""); home(); });

  // ---------------------------------------------------------------- care tasks (from the copy; done ones are remembered here)
  function openTasks(row) { return (row.tasks || []).filter(function (t) { return !doneHere[t.id]; }); }
  function showTasks(row, p) {
    current = row;
    header("tk", "المهام", row, p);
    var ul = $("tk-list"), now = Date.now();
    ul.textContent = "";
    (row.tasks || []).forEach(function (t) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", t.title));
      var late = Date.parse(t.dueAt) < now;
      main.appendChild(el("span", "sx-li-s", (late ? "متأخرة · " : "") + "موعدها " + clock(t.dueAt) + (t.repeatHours ? " · تتكرر كل " + t.repeatHours + " ساعة" : "")));
      li.appendChild(main);
      var acts = el("div", "sx-li-acts");
      if (doneHere[t.id]) { var b = el("span", "sx-badge", "أُنجزت هنا"); b.dataset.tone = "ok"; acts.appendChild(b); }
      else acts.appendChild(action("تمّت", function (ev) { taskDone(row, p, t, ev.currentTarget); }, "check"));
      li.appendChild(acts);
      ul.appendChild(li);
    });
    say("");
    show("v-tasks");
  }
  function taskDone(row, p, t, btn) {
    btn.disabled = true;
    call("record_event", { kind: "task_done", subject: t.id, payload: {} })
      .then(function () {
        doneHere[t.id] = true;
        say("✓ سُجّلت المهمة على هذا الكمبيوتر، وتُرسل للمستشفى عند توفر الاتصال.");
        showTasks(row, p);
        loadQueue();
        call("sync_now").then(showQueue).catch(function () {});
      })
      .catch(function (e) { btn.disabled = false; say(words(e)); if (e && e.code === "ended") call("status").then(render); });
  }
  $("tk-back").addEventListener("click", function () { current = null; say(""); call("patients").then(showPatients).catch(function () {}); home(); });

  // Check-in of a booked visit. Recorded once per tap; the hospital answers "already checked in" for a second one.
  function checkIn(row, priority) {
    call("record_event", { kind: "check_in", subject: row.appointmentId, payload: { priority: priority } })
      .then(function () {
        say("✓ سُجّل الوصول على هذا الكمبيوتر، ويُرسل للمستشفى عند توفر الاتصال.");
        arrived[row.appointmentId] = true;
        call("patients").then(showPatients).catch(function () {});
        loadQueue();
        call("sync_now").then(showQueue).catch(function () {});
      })
      .catch(function (e) { say(words(e)); if (e && e.code === "ended") call("status").then(render); });
  }

  $("ds-back").addEventListener("click", function () { current = null; say(""); home(); });

  // ---------------------------------------------------------------- other computers on the hospital network (phase 4)
  // While the internet is down, computers of the same hospital read each other's records over the hospital's own network. They are
  // shown here to look at; each computer sends only its own records to the hospital.
  var lastPatients = null, peerRecs = [], lanNote = "";
  var PEER_KIND = { vitals: "علامات حيوية", dose: "جرعة دواء", note: "ملاحظة", fluid: "سوائل", task_done: "مهمة تمّت", assessment: "تقييم تمريضي",
    triage: "فرز", check_in: "تسجيل وصول", specimen_collect: "سحب عينة", lab_results: "نتيجة تحليل", dispense: "صرف دواء", rx: "وصفة",
    lab_order: "طلب تحليل", order: "طلب", order_cancel: "إلغاء طلب", imaging_done: "أشعة أُجريت", imaging_not_done: "أشعة لم تُجرَ",
    imaging_report: "تقرير أشعة", transfusion_obs: "مراقبة نقل دم", transfusion_end: "انتهاء نقل دم", transfusion_reaction: "تفاعل نقل دم",
    theatre_checklist: "قائمة سلامة العمليات", theatre_stage: "مرحلة عملية", anaesthesia_chart: "تخدير", anaesthesia_stage: "مرحلة تخدير",
    recovery_score: "إفاقة", ews_obs: "إنذار مبكر", ews_ack: "استجابة لإنذار", icu_vent: "تنفس اصطناعي", icu_handover: "تسليم عناية",
    patient_register: "مريض جديد", ed_arrival: "وصول طوارئ", birth: "ولادة", bed_move: "نقل سرير", ed_care: "بدء رعاية طوارئ",
    ed_decision: "قرار طوارئ", discharge: "خروج", appt_no_show: "غياب عن موعد", appt_cancel: "إلغاء موعد", payment: "دفعة", stock_issue: "صرف مخزون", po_receive: "استلام توريد" };
  var PEER_FIELD = { systolic: "الانقباضي", diastolic: "الانبساطي", pulse: "النبض", resp_rate: "التنفس", temp_c: "الحرارة", spo2: "الأكسجين", pain: "الألم",
    note: "ملاحظة", outcome: "النتيجة", dose: "الجرعة", text: "النص", volume_ml: "الحجم (مل)", level: "المستوى", complaint: "الشكوى", amount: "المبلغ" };
  var PEER_VALUE = { given: "أُعطيت", held: "أُجّلت", refused: "رفضها المريض", unavailable: "غير متوفر", cash: "نقدًا", card: "بطاقة", transfer: "تحويل" };
  function subjectsOf(row, p) {
    var set = {};
    [row.patientId, row.encounterId, row.appointmentId].forEach(function (x) { if (x) set[x] = true; });
    (p.meds || []).forEach(function (m) { if (m.id) set[m.id] = true; });
    (row.tasks || []).forEach(function (t) { if (t.id) set[t.id] = true; });
    return set;
  }
  function peersOf(row, p) { var set = subjectsOf(row, p); return peerRecs.filter(function (r) { return set[r.subject]; }); }
  function peerSummary(payload) {
    if (!payload || typeof payload !== "object") return "";
    return Object.keys(payload).filter(function (k) { var v = payload[k]; return v !== null && v !== "" && (typeof v === "string" || typeof v === "number" || typeof v === "boolean"); })
      .slice(0, 8).map(function (k) { var v = payload[k]; return (PEER_FIELD[k] || k) + ": " + (v === true ? "نعم" : v === false ? "لا" : PEER_VALUE[v] || String(v).slice(0, 120)); }).join(" · ");
  }
  function showPeers(row, p) {
    current = row;
    header("pr", "من أجهزة أخرى", row, p);
    var ul = $("pr-list");
    ul.textContent = "";
    peersOf(row, p).forEach(function (r) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", PEER_KIND[r.kind] || r.kind));
      main.appendChild(el("span", "sx-li-s", clock(r.deviceTime) + " · " + (r.personName || "—") + " · جهاز " + (r.deviceName || "—")));
      var sum = peerSummary(r.payload);
      if (sum) main.appendChild(el("span", "sx-li-s", sum));
      li.appendChild(main);
      var b = el("span", "sx-badge", "من جهاز آخر");
      var acts = el("div", "sx-li-acts");
      acts.appendChild(b);
      li.appendChild(acts);
      ul.appendChild(li);
    });
    say("");
    show("v-peers");
  }
  $("pr-back").addEventListener("click", function () { current = null; say(""); home(); });
  function loadPeers() {
    call("lan_status").then(function (s) {
      var note = !s || !s.active ? "" : s.nearby ? " شبكة المستشفى: " + s.nearby + (s.nearby === 1 ? " جهاز قريب." : " أجهزة قريبة.") : "";
      call("peer_records").then(function (list) {
        list = list || [];
        var changed = list.length !== peerRecs.length || note !== lanNote || (list[0] && peerRecs[0] && list[0].id !== peerRecs[0].id);
        peerRecs = list;
        lanNote = note;
        if (changed && lastPatients && !$("v-home").hidden) showPatients(lastPatients);
      }).catch(function () {});
    }).catch(function () {});
  }
  setInterval(function () { if (!$("v-home").hidden) loadPeers(); }, 20000);

  function loadPatients(fetchToo) {
    loadPeers();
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
    current = row; txCurrent = null; if (!row.where || row.where.indexOf("العناية المركّزة") !== 0) icuCurrent = null;
    $("vt-tx").hidden = true;
    $("vt-back").lastChild.textContent = "المرضى";
    header("vt", "العلامات الحيوية", row, p);
    Object.keys(VITALS).forEach(function (k) { $("vt-" + k).value = ""; $("ve-" + k).textContent = ""; });
    setEwsMode(!!(row.ews && ewsOf(row.encounterId)));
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
    if (txCurrent) {
      if (c.values.pulse === undefined || c.values.systolic === undefined || c.values.temp_c === undefined) { say("أثناء نقل الدم: اكتب النبض والضغط والحرارة على الأقل."); return; }
      var tid = txCurrent.t.id;
      busy(form, true);
      call("record_event", { kind: "transfusion_obs", subject: tid, payload: { phase: $("vt-phase").value, values: c.values } })
        .then(function () { txSaved("✓ حُفظت العلامات على هذا الكمبيوتر، وتُرسل للمستشفى عند توفر الاتصال."); })
        .catch(function (e) { say(words(e)); if (e && e.code === "ended") call("status").then(render); })
        .finally(function () { busy(form, false); });
      return;
    }
    var ew = ewsEvent(c.values), enc = current.encounterId, back = icuCurrent;
    busy(form, true);
    call("record_event", ew ? { kind: "ews_obs", subject: enc, payload: ew.payload } : { kind: "vitals", subject: enc, payload: { values: c.values } })
      .then(function () {
        if (ew) ewsLocal[enc] = { score: ew.n.score, band: ew.n.band, takenAt: new Date().toISOString() };
        if (back) { current = null; if (returnTo) returnTo(); else showIcu(); say("✓ حُفظت على هذا الكمبيوتر، وتُرسل للمستشفى عند توفر الاتصال."); loadQueue(); call("sync_now").then(showQueue).catch(function () {}); }
        else { saved(); loadPatients(false); }
        if (ew && ew.n.band !== "low") say("✓ حُفظت. " + ltr("NEWS2 = " + ew.n.score) + " (" + EWS_BAND[ew.n.band] + "): " + EWS_HINT[ew.n.band]);
      })
      .catch(function (e) { say(words(e)); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  $("vt-back").addEventListener("click", function () { current = null; say(""); if (txCurrent) { txCurrent = null; showBlood(); } else if (icuCurrent && !returnTo) showIcu(); else home(); });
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
      showWhere(r.hospital, r.device);
      if (!r.staff.length) { say("لا يوجد موظفون بدور هذا الجهاز ولهم رمز دخول بعد."); return; }
      say("");
      r.staff.forEach(function (p) {
        var li = document.createElement("li");
        var b = document.createElement("button");
        b.type = "button";
        b.appendChild(el("span", "sx-avatar", initials(p.name)));
        b.appendChild(el("span", null, p.name));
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

  // ---------------------------------------------------------------- the cash desk (per branch)
  var paidHere = {}, payCurrent = null;
  var METHOD = { cash: "نقدًا", card: "بطاقة", transfer: "تحويل" };
  function money(n, cur) { return ltr(Number(n).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " " + cur); }
  function dueNow(x) { return Math.max(0, Math.round((x.due - (paidHere[x.id] || 0)) * 100) / 100); }
  function showCash() {
    if (newPage("cash")) return;
    payCurrent = null;
    var ul = $("cash-list"), any = false;
    ul.textContent = "";
    ((snap && snap.branches) || []).forEach(function (b) {
      if (!b.invoices || !(b.canWrite || {}).pay) return;
      b.invoices.forEach(function (x) {
        var left = dueNow(x);
        if (left <= 0 && !paidHere[x.id]) return;
        any = true;
        var p = (snap.patients || {})[x.patientId] || {};
        var li = el("li", "sx-li"), main = el("div", "sx-li-main");
        main.appendChild(el("span", "sx-li-t", (p.name || "—") + " · فاتورة " + ltr("#" + x.number)));
        main.appendChild(el("span", "sx-li-s", "رقم الملف " + (p.mrn || "—") + " · " + b.name + " · صدرت " + clock(x.issuedAt)));
        var badge = el("span", "sx-badge", left > 0 ? "المتبقي " + money(left, x.currency) + " من " + money(x.total, x.currency) : "دُفعت على هذا الكمبيوتر");
        badge.dataset.tone = left > 0 ? "warn" : "ok";
        main.appendChild(badge);
        li.appendChild(main);
        var acts = el("div", "sx-li-acts");
        if (left > 0) acts.appendChild(action("قبض", function () { openPay(b, x, p); }, "cash"));
        li.appendChild(acts);
        ul.appendChild(li);
      });
    });
    if (!any) ul.appendChild(el("li", "sx-empty", "لا توجد فواتير بانتظار الدفع في القائمة المحفوظة."));
    say("");
    show("v-cash");
  }
  function openPay(b, x, p) {
    payCurrent = { b: b, x: x };
    $("py-who").textContent = p.name || "—";
    $("py-where").textContent = "رقم الملف " + (p.mrn || "—") + " · " + b.name + " · فاتورة " + ltr("#" + x.number);
    $("py-sub").textContent = "المتبقي " + money(dueNow(x), x.currency);
    $("py-amount").value = String(dueNow(x));
    $("py-method").value = "cash"; $("py-ref").value = ""; $("py-err").textContent = "";
    show("v-pay");
  }
  $("f-pay").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!payCurrent) return;
    var x = payCurrent.x, amt = Number($("py-amount").value.trim().replace(",", ".")), left = dueNow(x);
    if (!Number.isFinite(amt) || amt <= 0) { $("py-err").textContent = "اكتب مبلغًا أكبر من صفر."; return; }
    amt = Math.round(amt * 100) / 100;
    if (amt > left) { $("py-err").textContent = "المبلغ أكبر من المتبقي (" + money(left, x.currency) + ")."; return; }
    var payload = { amount: amt, method: $("py-method").value };
    if ($("py-ref").value.trim()) payload.reference = $("py-ref").value.trim();
    var form = ev.currentTarget;
    busy(form, true);
    call("record_numbered", { kind: "payment", subject: x.id, payload: payload })
      .then(function (rec) {
        paidHere[x.id] = (paidHere[x.id] || 0) + amt;
        showCash();
        if (rec && rec.number) say("✓ إيصال رقم " + ltr(String(rec.number)) + ": " + money(amt, x.currency) + " " + METHOD[payload.method] + ". يُرسل للمستشفى عند توفر الاتصال.");
        else say("✓ إيصال مؤقت " + ltr(String((rec && rec.id) || "").slice(0, 8).toUpperCase()) + ": " + money(amt, x.currency) + " " + METHOD[payload.method] + ". رقم الإيصال الحقيقي يصل عند الإرسال.");
        loadQueue();
        call("sync_now").then(showQueue).catch(function () {});
      })
      .catch(function (e) { $("py-err").textContent = words(e); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  $("py-back").addEventListener("click", function () { say(""); showCash(); });
  $("d-cash").addEventListener("click", showCash);

  // ---------------------------------------------------------------- stores and deliveries (per branch)
  var takenHere = {}, gotHere = {}, issueCurrent = null, recvCurrent = null;
  var FORM_UNIT = { tablet: "حبة", capsule: "كبسولة", syrup: "عبوة شراب", suspension: "عبوة معلّق", vial: "فيال", ampoule: "أمبولة", infusion: "كيس تسريب", inhaler: "بخاخ", cream: "أنبوب كريم", ointment: "أنبوب مرهم", drops: "عبوة قطرة", suppository: "تحميلة", patch: "لصاقة", sachet: "كيس", injection: "حقنة" };
  function unitOf(u) { return FORM_UNIT[u] || u; }
  function onHandNow(st, it) { return Math.max(0, it.onHand - (takenHere[st.id + "/" + it.id] || 0)); }
  function showStores() {
    if (newPage("stores")) return;
    issueCurrent = null; recvCurrent = null;
    var pl = $("po-list"), sl = $("store-list"), anyPo = false;
    pl.textContent = ""; sl.textContent = "";
    ((snap && snap.branches) || []).forEach(function (b) {
      var w = b.canWrite || {};
      if (w.receive) (b.supplies || []).forEach(function (o) {
        var open = o.lines.filter(function (l) { return l.received + (gotHere[l.id] || 0) < l.ordered; });
        if (!open.length) return;
        anyPo = true;
        var li = el("li", "sx-li"), main = el("div", "sx-li-main");
        main.appendChild(el("span", "sx-li-t", ltr("PO-" + o.number) + " · " + o.supplier));
        main.appendChild(el("span", "sx-li-s", b.name + " · إلى " + o.store + (o.sentAt ? " · أُرسل " + clock(o.sentAt) : "")));
        main.appendChild(el("span", "sx-li-s", open.map(function (l) { return l.name + " " + ltr((l.received + (gotHere[l.id] || 0)) + "/" + l.ordered); }).join(" · ")));
        li.appendChild(main);
        var acts = el("div", "sx-li-acts");
        acts.appendChild(action("استلام", function () { openRecv(b, o); }, "truck"));
        li.appendChild(acts);
        pl.appendChild(li);
      });
      if (w.stock) (b.stores || []).forEach(function (st) {
        var panel = el("div", "sx-panel list-panel"), h = el("div", "sx-panel-h"), h2 = el("h2", "sx-h2");
        h2.innerHTML = ICONS.store || ""; h2.appendChild(document.createTextNode(st.name + " · " + b.name));
        h.appendChild(h2); panel.appendChild(h);
        var ul = el("ul", "sx-list");
        st.items.forEach(function (it) {
          var q = onHandNow(st, it), li = el("li", "sx-li"), main = el("div", "sx-li-main");
          main.appendChild(el("span", "sx-li-t", it.name));
          main.appendChild(el("span", "sx-li-s", "المسجّل " + q + " " + unitOf(it.unit) + (takenHere[st.id + "/" + it.id] ? " · صُرف هنا " + ltr(takenHere[st.id + "/" + it.id]) : "")));
          li.appendChild(main);
          var acts = el("div", "sx-li-acts");
          acts.appendChild(action("صرف", function () { openIssue(b, st, it); }));
          li.appendChild(acts);
          ul.appendChild(li);
        });
        if (!st.items.length) ul.appendChild(el("li", "sx-empty", "لا يوجد مخزون مسجّل في هذا المخزن."));
        panel.appendChild(ul);
        sl.appendChild(panel);
      });
    });
    if (!anyPo) pl.appendChild(el("li", "sx-empty", "لا توجد توريدات بانتظار الاستلام."));
    say("");
    show("v-stores");
  }
  function openIssue(b, st, it) {
    issueCurrent = { b: b, st: st, it: it };
    $("is-who").textContent = it.name;
    $("is-where").textContent = st.name + " · " + b.name;
    $("is-sub").textContent = "المسجّل " + onHandNow(st, it) + " " + unitOf(it.unit);
    $("is-qty").value = ""; $("is-note").value = ""; $("is-err").textContent = ""; $("is-warn").hidden = true;
    show("v-issue");
  }
  $("is-qty").addEventListener("input", function () {
    if (!issueCurrent) return;
    var q = Number($("is-qty").value), have = onHandNow(issueCurrent.st, issueCurrent.it);
    $("is-warn").hidden = !(Number.isInteger(q) && q > have);
    $("is-warn").textContent = "أكثر من المسجّل (" + have + "). يُصرف المسجّل وتُفتح حالة جرد للمخزن عند الإرسال.";
  });
  $("f-issue").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!issueCurrent) return;
    var c = issueCurrent, q = Number($("is-qty").value.trim());
    if (!Number.isInteger(q) || q <= 0 || q > 100000) { $("is-err").textContent = "الكمية رقم صحيح أكبر من صفر."; return; }
    var payload = { item_id: c.it.id, quantity: q };
    if ($("is-note").value.trim()) payload.note = $("is-note").value.trim();
    var form = ev.currentTarget;
    busy(form, true);
    call("record_event", { kind: "stock_issue", subject: c.st.id, payload: payload })
      .then(function () {
        var k = c.st.id + "/" + c.it.id; takenHere[k] = (takenHere[k] || 0) + q;
        showStores();
        say("✓ حُفظ على هذا الكمبيوتر، ويُرسل للمستشفى عند توفر الاتصال.");
        loadQueue();
        call("sync_now").then(showQueue).catch(function () {});
      })
      .catch(function (e) { $("is-err").textContent = words(e); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  $("is-back").addEventListener("click", function () { say(""); showStores(); });

  function openRecv(b, o) {
    recvCurrent = { b: b, o: o };
    $("rv-who").textContent = "PO-" + o.number + " · " + o.supplier;
    $("rv-where").textContent = b.name + " · إلى " + o.store;
    var box = $("rv-lines");
    box.textContent = "";
    o.lines.forEach(function (l) {
      var left = l.ordered - l.received - (gotHere[l.id] || 0);
      if (left <= 0) return;
      var g = el("div", "vgrid rv-line"); g.dataset.line = l.id; g.dataset.left = left; g.dataset.lot = l.lot ? "1" : "";
      var t = el("p", "sx-li-t wide", l.name + " · المتبقي " + left + " " + unitOf(l.unit) + (l.medication ? " · دواء إلى الصيدلية" : ""));
      g.appendChild(t);
      var q = el("label", "sx-label-f", "الكمية الواصلة"); var qi = el("input", "sx-input rv-q"); qi.inputMode = "numeric"; qi.dir = "ltr"; q.appendChild(qi); g.appendChild(q);
      if (l.lot) {
        var lt = el("label", "sx-label-f", "رقم التشغيلة"); var li = el("input", "sx-input rv-lot"); li.maxLength = 40; li.dir = "ltr"; lt.appendChild(li); g.appendChild(lt);
        var ex = el("div", "sx-label-f", "تاريخ الانتهاء"), d = el("div", "dob");
        [["rv-d", "يوم", 2], ["rv-m", "شهر", 2], ["rv-y", "سنة", 4]].forEach(function (f) { var i = el("input", "sx-input " + f[0]); i.placeholder = f[1]; i.setAttribute("aria-label", "تاريخ الانتهاء: " + f[1]); i.maxLength = f[2]; i.inputMode = "numeric"; i.dir = "ltr"; d.appendChild(i); });
        ex.appendChild(d); g.appendChild(ex);
      }
      box.appendChild(g);
    });
    $("rv-ref").value = ""; $("rv-note").value = ""; $("rv-err").textContent = "";
    show("v-recv");
  }
  $("f-recv").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!recvCurrent) return;
    var lines = [], err = null, today = new Date().toISOString().slice(0, 10);
    Array.prototype.forEach.call($("rv-lines").querySelectorAll(".rv-line"), function (g) {
      if (err) return;
      var t = g.querySelector(".rv-q").value.trim(); if (!t) return;
      var q = Number(t), name = g.firstChild.textContent.split(" · ")[0];
      if (!Number.isInteger(q) || q <= 0) { err = name + ": الكمية رقم صحيح أكبر من صفر."; return; }
      if (q > Number(g.dataset.left)) { err = name + ": أكثر من المتبقي (" + g.dataset.left + ")."; return; }
      var line = { line: g.dataset.line, quantity: q };
      if (g.dataset.lot) {
        var lot = g.querySelector(".rv-lot").value.trim(), d = g.querySelector(".rv-d").value.trim(), m = g.querySelector(".rv-m").value.trim(), y = g.querySelector(".rv-y").value.trim();
        var iso = y.length === 4 && d && m ? y + "-" + ("0" + m).slice(-2) + "-" + ("0" + d).slice(-2) : "";
        var dt = iso ? new Date(iso + "T00:00:00Z") : null;
        if (!lot || !dt || Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== iso) { err = name + ": اكتب رقم التشغيلة وتاريخ انتهاء صحيحًا."; return; }
        if (iso <= today) { err = name + ": هذه التشغيلة منتهية الصلاحية."; return; }
        line.lot = lot; line.expires_on = iso;
      }
      lines.push(line);
    });
    if (!err && !lines.length) err = "اكتب كمية ما وصل.";
    if (err) { $("rv-err").textContent = err; return; }
    var payload = { lines: lines };
    if ($("rv-ref").value.trim()) payload.delivery_ref = $("rv-ref").value.trim();
    if ($("rv-note").value.trim()) payload.note = $("rv-note").value.trim();
    var form = ev.currentTarget;
    busy(form, true);
    call("record_event", { kind: "po_receive", subject: recvCurrent.o.id, payload: payload })
      .then(function () {
        lines.forEach(function (l) { gotHere[l.line] = (gotHere[l.line] || 0) + l.quantity; });
        showStores();
        say("✓ حُفظ على هذا الكمبيوتر، ويُرسل للمستشفى عند توفر الاتصال.");
        loadQueue();
        call("sync_now").then(showQueue).catch(function () {});
      })
      .catch(function (e) { $("rv-err").textContent = words(e); if (e && e.code === "ended") call("status").then(render); })
      .finally(function () { busy(form, false); });
  });
  $("rv-back").addEventListener("click", function () { say(""); showStores(); });
  $("d-st").addEventListener("click", showStores);


  // ---------------------------------------------------------------- downtime reports (from the saved copy, printable)
  var APPT_WORD = { booked: "محجوز", checked_in: "وصل", in_progress: "قيد المعاينة", completed: "انتهى", cancelled: "أُلغي", no_show: "غاب" };
  function pt(id) { return (snap && snap.patients || {})[id] || {}; }
  function eachBranch(fn) { ((snap && snap.branches) || []).forEach(fn); }
  function reportLists() {
    var L = [];
    var inp = [], ed = [], ap = [], tk = [], lb = [];
    eachBranch(function (b) {
      (b.inpatients || []).forEach(function (i) { if (goneHere && goneHere[i.encounterId]) return; inp.push([b.name, i.ward || "بانتظار سرير", i.bed || "—", pt(i.patientId).name || "—", pt(i.patientId).mrn || "—", clock(i.admittedAt), allergyText(pt(i.patientId)).replace(/^حساسية: /, "") || "—"]); });
      (b.emergency || []).forEach(function (e) { ed.push([b.name, e.level ? String(e.level) : "—", pt(e.patientId).name || "—", pt(e.patientId).mrn || "—", e.complaint || "—", clock(e.arrivedAt), e.bay || "—"]); });
      (b.appointments || []).forEach(function (a) { ap.push([b.name, clock(a.startsAt), pt(a.patientId).name || "—", pt(a.patientId).mrn || "—", a.service || "—", a.clinician || "—", APPT_WORD[a.status] || a.status]); });
      (b.inpatients || []).forEach(function (i) { (i.tasks || []).forEach(function (t) { tk.push([b.name, (i.ward || "") + " " + (i.bed || ""), pt(i.patientId).name || "—", t.title, clock(t.dueAt)]); }); });
      (b.lab || []).forEach(function (s) { lb.push([b.name, ltr("#" + s.accession), pt(s.patientId).name || "—", s.test, STATUS[s.status] || s.status]); });
    });
    ed.sort(function (a, b) { return (a[1] === "—" ? 9 : +a[1]) - (b[1] === "—" ? 9 : +b[1]); });
    L.push({ key: "inp", title: "قائمة المنوّمين", head: ["الفرع", "الجناح", "السرير", "المريض", "رقم الملف", "منذ", "حساسية"], rows: inp });
    L.push({ key: "ed", title: "لوحة الطوارئ", head: ["الفرع", "الفرز", "المريض", "رقم الملف", "الشكوى", "الوصول", "المكان"], rows: ed });
    L.push({ key: "ap", title: "مواعيد اليوم", head: ["الفرع", "الوقت", "المريض", "رقم الملف", "الخدمة", "الطبيب", "الحالة"], rows: ap });
    L.push({ key: "tk", title: "المهام التمريضية المستحقة", head: ["الفرع", "المكان", "المريض", "المهمة", "موعدها"], rows: tk });
    L.push({ key: "lb", title: "عينات بانتظار النتائج", head: ["الفرع", "الرقم", "المريض", "التحليل", "الحالة"], rows: lb });
    return L.filter(function (l) { return l.rows.length; });
  }
  function repStat(t, v, s2) {
    var d = el("div", "sx-panel sx-stat");
    d.appendChild(el("span", "sx-stat-t", t)); d.appendChild(el("span", "sx-stat-v", String(v)));
    if (s2) d.appendChild(el("span", "sx-stat-s", s2));
    return d;
  }
  function showReports() {
    var box = $("rp-stats"), ul = $("rp-lists");
    box.textContent = ""; ul.textContent = "";
    if (!snap) { ul.appendChild(el("li", "sx-empty", "لا توجد قائمة محفوظة على هذا الكمبيوتر بعد.")); show("v-reports"); return; }
    var inp = 0, waiting = 0, ed = 0, crit = 0, ap = 0, came = 0, free = 0, alerts = 0, due = 0;
    eachBranch(function (b) {
      (b.inpatients || []).forEach(function (i) { inp++; if (!i.bed) waiting++; });
      (b.emergency || []).forEach(function (e) { ed++; if (e.level && e.level <= 2) crit++; });
      (b.appointments || []).forEach(function (a) { if (a.status !== "cancelled") ap++; if (a.status === "checked_in" || a.status === "in_progress" || a.status === "completed") came++; });
      free += (b.beds || []).length;
      (b.ews || []).forEach(function (w) { alerts += (w.alerts || []).length; });
      (b.inpatients || []).forEach(function (i) { (i.tasks || []).forEach(function (t) { if (new Date(t.dueAt) < new Date()) due++; }); });
    });
    box.appendChild(repStat("المنوّمون", inp, waiting ? waiting + " بانتظار سرير" : (free ? free + " سرير فارغ" : "")));
    box.appendChild(repStat("في الطوارئ", ed, crit ? crit + " بفرز 1 أو 2" : ""));
    box.appendChild(repStat("مواعيد اليوم", ap, came + " وصلوا"));
    box.appendChild(repStat("إنذارات مفتوحة", alerts, due ? due + " مهمة متأخرة" : ""));
    $("rp-lead").textContent = "محسوبة من القائمة المحفوظة على هذا الكمبيوتر (" + [(snap.org || {}).name, snap.generatedAt ? "آخر تحديث " + clock(snap.generatedAt) : ""].filter(Boolean).join("، ") + "). الإدارة والصلاحيات والتقارير المالية تبقى على الموقع.";
    var lists = reportLists();
    if (!lists.length) ul.appendChild(el("li", "sx-empty", "لا توجد قوائم في النسخة المحفوظة."));
    lists.forEach(function (l) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", l.title));
      main.appendChild(el("span", "sx-li-s", l.rows.length + " سطر"));
      li.appendChild(main);
      var acts = el("div", "sx-li-acts");
      acts.appendChild(action("طباعة", function () { printList(l); }, "print"));
      li.appendChild(acts);
      ul.appendChild(li);
    });
    say("");
    show("v-reports");
  }
  function printList(l) {
    var area = $("print-area");
    area.textContent = "";
    area.appendChild(el("h1", "pr-h", l.title));
    area.appendChild(el("p", "pr-s", [(snap.org || {}).name, "نسخة وقت الانقطاع" + (snap.generatedAt ? " من " + clock(snap.generatedAt) : ""), "طُبعت " + clock(new Date().toISOString()), (snap.user || {}).name].filter(Boolean).join(" · ")));
    var tb = el("table", "pr-t"), tr = el("tr");
    l.head.forEach(function (h) { tr.appendChild(el("th", null, h)); });
    var th = el("thead"); th.appendChild(tr); tb.appendChild(th);
    var body = el("tbody");
    l.rows.forEach(function (r) { var row = el("tr"); r.forEach(function (c) { row.appendChild(el("td", null, c)); }); body.appendChild(row); });
    tb.appendChild(body); area.appendChild(tb);
    area.appendChild(el("p", "pr-s", "سرّي: معلومات مرضى. أعِد الورقة أو أتلفها بعد عودة النظام."));
    area.hidden = false;
    document.body.classList.add("printing");
    window.print();
    setTimeout(function () { document.body.classList.remove("printing"); area.hidden = true; }, 500);
  }
  $("d-rep").addEventListener("click", showReports);

  $("d-patients").addEventListener("click", function () { current = null; say(""); if (window.MED.pages) window.MED.pages.showRegistry(); else show("v-home"); });
  $("d-today").addEventListener("click", function () { current = null; say(""); if (window.MED.pages) window.MED.pages.showToday(); else show("v-home"); });
  $("d-send").addEventListener("click", function () { $("sync").click(); });
  $("d-refresh").addEventListener("click", function () { $("p-refresh").click(); });
  $("signout").addEventListener("click", function () { call("sign_out").then(function (s) { say(""); render(s); }); });

  // Which dock buttons show: the sections the website shows this person (asked from the hospital when online), and offline the
  // sections the copy on this computer can work with.
  var navKeys = [], dockCopy = {};
  function dockShow(id, fromCopy) {
    dockCopy[id] = !!fromCopy;
    var item = NAV.filter(function (i) { return i.id === id; })[0];
    $(id + "-li").hidden = !(dockCopy[id] || (item && (navKeys.indexOf(item.key) >= 0 || (item.key === "*" && navKeys.length > 0))));
    panelGroups();
  }
  function loadNav() {
    call("online_read", { section: "nav", query: {}, full: false }).then(function (r) {
      navKeys = (r && r.keys) || [];
      NAV.forEach(function (i) { if (i.id !== "d-today" && i.id !== "d-patients") dockShow(i.id, dockCopy[i.id]); });
    }).catch(function () {});
  }
  function wrapBack(list, back) { list.forEach(function (b) { b.addEventListener("click", function () { returnTo = back || null; }); }); return list; }
  document.getElementById("dock-list").addEventListener("click", function () { returnTo = null; }, true);

  // The online sections (online.js) use the same helpers and the same dock; they add their own screens here.
  window.MED = {
    call: call, show: show, say: say, el: el, words: words, busy: busy, action: action, stat: stat, ltr: ltr, clock: clock, paintIcons: paintIcons, icons: ICONS,
    render: render, worklist: function () { returnTo = null; current = null; say(""); show("v-home"); }, snapshot: function () { return snap; }, status: function () { return lastStatus; },
    // The website-like screens (pages.js) offer the same steps as the worklist for the patient, case or ICU stay they show.
    // `back` is where saving or leaving the step returns to.
    actsFor: function (encounterId, back) {
      if (!snap || !encounterId) return [];
      var row = rows().filter(function (r) { return r.encounterId === encounterId; })[0];
      return row ? wrapBack(actsOf(row, (snap.patients || {})[row.patientId] || {}), back) : [];
    },
    apptActs: function (appointmentId, back) {
      if (!snap || !appointmentId) return [];
      var row = rows().filter(function (r) { return r.appointmentId === appointmentId; })[0];
      return row ? wrapBack(actsOf(row, (snap.patients || {})[row.patientId] || {}), back) : [];
    },
    caseActs: function (caseId, back) {
      var x = caseList().filter(function (c) { return c.c.id === caseId; })[0];
      if (!x) return [];
      var p = (snap.patients || {})[x.c.patientId] || {};
      return wrapBack(caseSteps(x).map(function (st) { return action(stepLabel(st), function () { openCase(x, p, st); }); }), back);
    },
    icuActs: function (encounterId, back) {
      var s = icuList().filter(function (i) { return i.x.encounterId === encounterId; })[0];
      if (!s) return [];
      var x = s.x, p = (snap.patients || {})[x.patientId] || {}, out = [];
      var row = { branch: s.branch, patientId: x.patientId, encounterId: x.encounterId, where: "العناية المركّزة · " + s.where, can: !!s.w.vitals, ews: !!s.w.ews };
      if (row.can) out.push(action("علامات", function () { icuCurrent = s; openVitals(row, p); $("vt-back").lastChild.textContent = "العناية المركّزة"; }, "vitals"));
      var al = openAlerts(x.encounterId);
      if (row.ews && al.length) out.push(action("الإنذار", function () { openAck(row, p, al[0]); }, "alert"));
      if (s.w.icu) { out.push(action("التهوية", function () { openIcuForm(s, p, "vent"); })); out.push(action("تسليم", function () { openIcuForm(s, p, "sbar"); })); }
      return wrapBack(out, back);
    },
    icuList: function () { return snap ? icuList() : []; },
    caseList: function () { return snap ? caseList() : []; },
    rows: function () { return snap ? rows() : []; },
    navKeys: function () { return navKeys; },
    back: function (fn) { returnTo = fn || null; },
    refreshCopy: function () { return call("refresh_patients").then(showPatients); },
    // The diagnostics and supply screens (pages-diag.js) draw from the same lists and use the same steps as the app's own screens.
    diag: {
      samples: function () { return snap ? samples() : []; }, labDone: function (id) { return !!doneHere[id]; }, openResults: openResults, LAB_STATUS: STATUS,
      rxQueue: function () { return snap ? rxQueue() : []; }, rxActs: rxActs, rxDone: function (id) { return !!doneHere[id]; },
      studies: function () { return snap ? studies() : []; }, imgActs: imgActs, STUDY_STATUS: STUDY_STATUS, MODALITY: MODALITY, PRIORITY: PRIORITY,
      txList: function () { return snap ? txList() : []; }, txActs: txActs, txState: txState, TX_STATUS: TX_STATUS, PRODUCT: PRODUCT,
      onHand: function (st, it) { return onHandNow(st, it); }, unitOf: function (u) { return unitOf(u); }, received: function (l) { return l.received + (gotHere[l.id] || 0); },
      openIssue: function (b, st, it) { openIssue(b, st, it); }, openRecv: function (b, o) { openRecv(b, o); }, allergy: allergyText,
      cashList: function () {
        var out = [];
        ((snap && snap.branches) || []).forEach(function (b) {
          if (!b.invoices || !(b.canWrite || {}).pay) return;
          b.invoices.forEach(function (x) { var left = dueNow(x); if (left > 0 || paidHere[x.id]) out.push({ b: b, x: x, p: (snap.patients || {})[x.patientId] || {}, left: left }); });
        });
        return out;
      },
      openPay: function (b, x, p) { openPay(b, x, p); }, money: function (v, c) { return money(v, c); },
      sig: function (r) { var b = el("span"); sigInto(b, r); return b.textContent; }
    },
    // The panel row an online section belongs to, so it is marked like the website's current page.
    area: function (ids, dock) { ids.forEach(function (v) { AREAS[v] = dock; }); },
    panel: panel,
    addViews: function (ids, dock) {
      ids.forEach(function (v) { views.push(v); if (dock) AREAS[v] = dock; });
      if (dock && DOCK.indexOf(dock) < 0) DOCK.push(dock);
    }
  };

  // ---------------------------------------------------------------- the website itself, inside this window (online)
  function openSite() {
    var b = $("open-site");
    b.disabled = true;
    say("يفتح الموقع…");
    call("open_site").then(function (r) {
      if (r.ticket) {
        var f = document.createElement("form");
        f.method = "POST"; f.action = r.url; f.hidden = true;
        var i = document.createElement("input");
        i.type = "hidden"; i.name = "ticket"; i.value = r.ticket;
        f.appendChild(i); document.body.appendChild(f); f.submit();
      } else location.href = r.url;
    }).catch(function (e) { b.disabled = false; say(e && e.code === "offline" ? "لا يوجد اتصال بالمستشفى الآن. تعمل شاشات الطوارئ على هذا الكمبيوتر." : words(e)); });
  }
  $("open-site").addEventListener("click", openSite);
  if (location.hash === "#offline") say("انقطع الاتصال بالمستشفى، فرجع التطبيق إلى شاشات الطوارئ. ما تسجّله هنا يُحفظ ويُرسل عند عودة الاتصال.");

  // Starts once every script of the page has run, so the screens added by the other files (pages.js…) are there.
  function start() { call("status").then(render).catch(function () { say(WORDS.failed); }); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  if (tauri.app && tauri.app.getVersion) tauri.app.getVersion().then(function (v) { $("ver").textContent = v; });
})();
