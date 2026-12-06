// MED desktop, online sections that need the person's FULL MED account (owner's decision, Dec 5): staff, roles and hospital settings.
// The account is the same person as the code session of this computer: email, password, then the two-step code. Its tokens stay in
// the app's own process, in memory only (never on disk, never in these screens), and end on signing out, on closing the app, or
// after 30 minutes without use. Everything is read and written live with the website's own checks.
(function () {
  "use strict";
  var M = window.MED, O = M && M.online;
  if (!O) return;
  var $ = function (id) { return document.getElementById(id); };
  var el = M.el;

  // ================================================================ the full account
  function readFull(section, query) { return M.call("online_read", { section: section, query: query || {}, full: true }); }
  function writeFull(section, body) { body.locale = "ar"; return M.call("online_write", { section: section, body: body, full: true }); }
  function status() { return M.call("account_status").catch(function () { return { step: "none" }; }); }
  var SIGN_WORDS = { wrong: "البريد أو كلمة السر غير صحيحة.", code: "رمز التحقق غير صحيح. اكتب الرمز الظاهر الآن في تطبيق المصادقة.",
    throttled: "محاولات كثيرة. انتظر 15 دقيقة ثم حاول.", no_access: "هذا الحساب ليس له دور في هذا المستشفى." };
  // Plain checks instead of one pattern: one "@", text on both sides, and a dot inside the domain.
  function validEmail(v) {
    var at = v.indexOf("@"), dot = v.lastIndexOf(".");
    return v.length <= 320 && at > 0 && at === v.lastIndexOf("@") && dot > at + 1 && dot < v.length - 2 && !/\s/.test(v);
  }
  function signWords(e) { return SIGN_WORDS[e && e.code] || M.words(e); }

  // Shows the account sign-in in the section body; `then` runs once the account is ready.
  function gate(then, note) {
    var body = $("sc-body");
    body.textContent = "";
    $("sc-tabs").hidden = true; $("sc-sub").hidden = true; $("sc-branch").hidden = true;
    var p = O.panel("الدخول بحسابك الكامل", "lock");
    p.classList.add("acct-gate");
    var f = el("form", "sx-panel-b");
    f.noValidate = true; f.setAttribute("autocomplete", "off");
    f.appendChild(el("p", "sx-li-s", note || "أقسام الإدارة تحتاج حسابك في MED نفسه، لا رمز الدخول السريع. ادخل ببريدك وكلمة السر ثم رمز التحقق من تطبيق المصادقة. يبقى الدخول في ذاكرة التطبيق فقط، وينتهي عند الخروج أو بعد 30 دقيقة دون استعمال."));
    var email = O.field("البريد الإلكتروني", O.input({ type: "email", dir: "ltr", maxlength: "320", autocomplete: "off" }));
    var pw = O.field("كلمة السر", O.input({ type: "password", dir: "ltr", maxlength: "128", autocomplete: "off" }));
    var err = el("small", "err block"), go = el("button", "sx-btn sx-btn-primary", "متابعة");
    go.type = "submit";
    f.appendChild(email.label); f.appendChild(pw.label); f.appendChild(err); f.appendChild(go);
    p.appendChild(f);
    body.appendChild(p);
    M.paintIcons(p);
    email.input.focus();
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      err.textContent = "";
      if (!validEmail(email.input.value.trim())) { err.textContent = "اكتب بريدًا صحيحًا."; return; }
      if (!pw.input.value) { err.textContent = "اكتب كلمة السر."; return; }
      M.busy(f, true);
      M.call("account_sign_in", { email: email.input.value.trim(), password: pw.input.value }).then(function (r) {
        pw.input.value = "";
        if (r.step === "ok") { then(); return; }
        if (r.step === "enroll") { err.textContent = "لم تفعّل التحقق بخطوتين بعد. فعّله مرة واحدة من الموقع (حسابي ← التحقق بخطوتين)، ثم ادخل هنا."; return; }
        codeStep(p, then);
      }).catch(function (e) { pw.input.value = ""; err.textContent = signWords(e); })
        .finally(function () { M.busy(f, false); });
    });
  }
  function codeStep(p, then) {
    var old = p.querySelector("form");
    var f = el("form", "sx-panel-b");
    f.noValidate = true; f.setAttribute("autocomplete", "off");
    f.appendChild(el("p", "sx-li-s", "افتح تطبيق المصادقة على هاتفك واكتب الرمز المكوّن من 6 أرقام."));
    var code = O.field("رمز التحقق", O.input({ inputmode: "numeric", dir: "ltr", maxlength: "6", autocomplete: "one-time-code" }));
    code.input.classList.add("acct-code");
    var err = el("small", "err block"), go = el("button", "sx-btn sx-btn-primary", "تحقّق");
    go.type = "submit";
    f.appendChild(code.label); f.appendChild(err); f.appendChild(go);
    old.replaceWith(f);
    code.input.focus();
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var v = code.input.value.replace(/\D/g, "");
      if (v.length !== 6) { err.textContent = "الرمز 6 أرقام."; return; }
      M.busy(f, true);
      M.call("account_verify", { code: v }).then(function (r) { if (r.step === "ok") then(); else gate(then); })
        .catch(function (e) { code.input.value = ""; err.textContent = signWords(e); if (e && e.code === "account") gate(then, M.words(e)); })
        .finally(function () { M.busy(f, false); });
    });
  }
  // Opens a section that needs the account: asks for it first when it is not ready, and again whenever the hospital says it ended.
  function openAdmin(eyebrow, title, lead, load) {
    var guarded = function () {
      return status().then(function (a) {
        if (a.step !== "ok") { gate(guarded); return; }
        return load();
      });
    };
    O.openSection(eyebrow, title, lead, guarded);
  }
  function problem(e, again) {
    if (e && e.code === "account") { gate(again, M.words(e)); return; }
    O.problem($("sc-err"), e);
  }
  O.onHub(function () {
    var box = $("on-account");
    status().then(function (a) {
      box.textContent = "";
      if (a.step !== "ok") { box.hidden = true; return; }
      var t = el("p", "sx-li-s", "داخل بحسابك الكامل: " + (a.name || "") + ". ينتهي بعد 30 دقيقة دون استعمال.");
      var out = el("button", "sx-btn sx-btn-ghost", "خروج من الحساب الكامل");
      out.type = "button"; out.dataset.size = "sm";
      out.addEventListener("click", function () { M.call("account_sign_out").then(function () { box.hidden = true; M.say("✓ خرجت من حسابك الكامل. رمزك ما زال داخلًا."); }); });
      box.appendChild(t); box.appendChild(out);
      box.hidden = false;
    });
  });
  M.online.full = { read: readFull, write: writeFull, openAdmin: openAdmin, problem: problem, gate: gate };

  // ================================================================ staff, roles and settings
  var S = { v: null, data: null };
  var VIEWS = { staff: "الموظفون", devices: "الأجهزة ورموز الدخول", roles: "الأدوار والصلاحيات", settings: "إعدادات المستشفى" };
  var RESET_STATUS = { pending: "بانتظار الموافقة", approved: "موافق عليه", running: "قيد التنفيذ", done: "تم", rejected: "مرفوض", expired: "منتهي" };
  var METHODS = [["in_person", "حضوريًا، مع بطاقة الموظف"], ["call_back", "اتصلت به على الرقم المسجّل"], ["video_call", "مكالمة فيديو، الوجه والبطاقة"]];

  O.addSection({ id: "staff", icon: "user", title: "الموظفون والأدوار", sub: "الموظفون وأدوارهم، الأجهزة المربوطة ورموز الدخول، الأدوار والصلاحيات، اسم المستشفى والفروع والأقسام والمنطقة الزمنية. يحتاج حسابك الكامل.", open: function () { S.v = null; openStaff(); } });
  function openStaff() { openAdmin("الإدارة", "الموظفون والأدوار", "كما في الموقع: من يعمل هنا وبأي دور، وما يسمح به كل دور، وإعدادات المستشفى. كل تغيير يُفحص ويُسجَّل في سجل التدقيق.", loadStaff); }

  function loadStaff() {
    var q = {};
    if (S.v) q.v = S.v;
    $("sc-err").hidden = true;
    return readFull("staff", q).then(function (d) { S.data = d; S.v = d.view; paintStaff(); }).catch(function (e) { problem(e, loadStaff); });
  }
  function send(body, err, done) {
    return writeFull("staff", body).then(function (r) {
      if (r && r.status === "ok") { M.say("✓ حُفظ."); (done || loadStaff)(r); return true; }
      if (err) err.textContent = (r && r.message) || "لم يُحفظ."; else M.say((r && r.message) || "لم يُحفظ.");
      return false;
    }).catch(function (e) { if (e && e.code === "account") return gate(loadStaff, M.words(e)); var t = M.words(e); if (err) err.textContent = t; else M.say(t); });
  }
  function select(options, value, label) {
    var s = el("select", "sx-input");
    options.forEach(function (o) { var op = new Option(o[1], o[0]); if (o[0] === value) op.selected = true; s.appendChild(op); });
    if (label) s.setAttribute("aria-label", label);
    return s;
  }
  function btn(text, ghost) { var b = el("button", "sx-btn " + (ghost ? "sx-btn-ghost" : "sx-btn-primary"), text); b.type = "button"; b.dataset.size = "sm"; return b; }

  function paintStaff() {
    var d = S.data, body = $("sc-body");
    O.seg($("sc-tabs"), d.views.map(function (v) { return [v, VIEWS[v]]; }), S.v, function (v) { S.v = v; loadStaff(); });
    $("sc-sub").hidden = true; $("sc-branch").hidden = true;
    body.textContent = "";
    ({ staff: staffList, devices: devicesList, roles: rolesList, settings: settings }[d.view] || settings)(body, d);
    M.paintIcons(body);
  }

  // ---------------------------------------------------------------- devices and staff codes
  // The same as the web's "Devices" tab: computers linked to a role, where staff sign in with their name and a code. Linking THIS
  // computer is what the app already did; here the account makes a one-time code for ANOTHER copy of the app, unlinks devices and
  // adds staff who sign in with a code. The code is hashed on the server; the app never keeps it.
  var HOURS = [["12", "وردية واحدة (12 ساعة)"], ["8760", "سنة (جهاز ثابت في المستشفى)"]];
  function stamp(iso) { return iso ? new Date(iso).toLocaleString("ar", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "أبدًا"; }
  function devicesList(body, d) {
    var top = el("div", "sx-row");
    top.style.marginBottom = "12px";
    top.appendChild(el("p", "sx-li-s", "الأجهزة المربوطة بدور في المستشفى. الموظف يدخل عليها باسمه ورمزه، والرمز لا يفتح إلا على جهاز مربوط."));
    var acts = el("div", "sx-li-acts");
    if (d.can.twoStep) { var pair = btn("ربط نسخة أخرى من التطبيق"); pair.addEventListener("click", function () { pairForm(body, d); }); acts.appendChild(pair); }
    if (d.can.staff && d.can.roles) { var add = btn("موظف يدخل برمز", true); add.addEventListener("click", function () { addPinForm(body, d); }); acts.appendChild(add); }
    top.appendChild(acts);
    body.appendChild(top);
    var active = d.devices.filter(function (x) { return x.active; }).length;
    var p = O.panel("الأجهزة (" + active + " مربوط)", "lock"), ul = el("ul", "sx-list");
    d.devices.forEach(function (x) {
      var li = el("li", "sx-li" + (x.active ? "" : " off")), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", x.name + (x.id === d.here ? " (هذا الجهاز)" : "")));
      main.appendChild(el("span", "sx-li-s", "ربطه " + (x.linkedBy || "—") + " · " + stamp(x.linkedAt) + " · ينتهي " + stamp(x.expiresAt) + " · آخر استخدام " + stamp(x.lastSeenAt)));
      li.appendChild(main);
      var st = el("span", "sx-li-s", x.active ? "مربوط" : x.revokedAt ? "أُلغي ربطه" : "انتهى");
      if (x.active) st.style.color = "var(--sx-ok-fg)";
      li.appendChild(st);
      if (x.active) {
        var un = btn("إلغاء الربط", true);
        un.classList.add("danger");
        un.addEventListener("click", function () {
          var here = x.id === d.here;
          if (un.dataset.sure !== "1") { un.dataset.sure = "1"; un.textContent = here ? "تأكيد: سيخرج هذا الجهاز" : "تأكيد إلغاء الربط"; return; }
          un.disabled = true;
          send({ op: "revokeDevice", id: x.id }, null, function () { if (here) M.say("✓ أُلغي ربط هذا الجهاز. اربطه من جديد برمز من الموقع."); loadStaff(); }).then(function (ok) { if (!ok) un.disabled = false; });
        });
        li.appendChild(un);
      }
      ul.appendChild(li);
    });
    if (!d.devices.length) ul.appendChild(el("li", "sx-empty", "لا توجد أجهزة مربوطة."));
    p.appendChild(ul);
    body.appendChild(p);
    if (!d.can.twoStep) body.appendChild(el("p", "err block", "ربط جهاز جديد يحتاج دخولًا بالتحقق بخطوتين."));
  }
  function topForm(body) {
    var old = body.querySelector(".top-form");
    if (old) { old.remove(); return null; }
    var f = el("form", "top-form sx-panel sx-panel-b");
    f.noValidate = true; f.style.marginBottom = "14px";
    body.insertBefore(f, body.children[1] || null);
    return f;
  }
  function roleSelect(d) { return select([["", "اختر دورًا"]].concat(d.roles.map(function (r) { return [r.roleId, r.label]; })), ""); }
  function pairForm(body, d) {
    var f = topForm(body);
    if (!f) return;
    f.appendChild(el("p", "sx-li-s", "يظهر رمز لمرة واحدة، صالح 10 دقائق. اكتبه في التطبيق على الجهاز الآخر. الجهاز يُربط بالدور الذي تختاره."));
    var g = el("div", "vgrid");
    var role = O.field("الدور", roleSelect(d)), hours = O.field("مدة الربط", select(HOURS, "12"));
    g.appendChild(role.label); g.appendChild(hours.label); f.appendChild(g);
    var row = el("div", "sx-row"), err = el("small", "err"), go = el("button", "sx-btn sx-btn-primary", "إنشاء الرمز");
    go.type = "submit"; row.appendChild(err); row.appendChild(go); f.appendChild(row);
    var out = el("div", "pair-out");
    out.hidden = true; f.appendChild(out);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      role.err.textContent = "";
      if (!role.input.value) { role.err.textContent = "اختر دورًا."; return; }
      M.busy(f, true);
      send({ op: "pairDesktop", role: role.input.value, hours: hours.input.value }, err, function (r) {
        out.hidden = false; out.textContent = "";
        var c = el("strong", "pair-code", r.data.code);
        c.dir = "ltr";
        out.appendChild(c);
        out.appendChild(el("span", "sx-li-s", "صالح حتى " + stamp(r.data.expiresAt) + ". لا يظهر مرة أخرى."));
        go.hidden = true;
      }).finally(function () { M.busy(f, false); });
    });
  }
  function pinFields(f) {
    var g = el("div", "vgrid");
    var pin = O.field("الرمز (6 أرقام)", O.input({ type: "password", inputmode: "numeric", dir: "ltr", maxlength: "6", autocomplete: "off" }));
    var pin2 = O.field("أعد الرمز", O.input({ type: "password", inputmode: "numeric", dir: "ltr", maxlength: "6", autocomplete: "off" }));
    g.appendChild(pin.label); g.appendChild(pin2.label); f.appendChild(g);
    return { pin: pin, pin2: pin2, check: function () {
      pin.err.textContent = ""; pin2.err.textContent = "";
      if (!/^\d{6}$/.test(pin.input.value)) { pin.err.textContent = "6 أرقام بالضبط."; return false; }
      if (pin.input.value !== pin2.input.value) { pin2.err.textContent = "الرمزان غير متطابقين."; return false; }
      return true;
    }, clear: function () { pin.input.value = ""; pin2.input.value = ""; } };
  }
  function shown(r, fields) { if (r && r.fields && r.fields.pin) fields.pin.err.textContent = r.fields.pin; }
  function addPinForm(body, d) {
    var f = topForm(body);
    if (!f) return;
    f.appendChild(el("p", "sx-li-s", "موظف بلا بريد إلكتروني، يدخل باسمه ورمز من 6 أرقام على الأجهزة المربوطة فقط. يختار رمزه الخاص عند أول دخول."));
    var g = el("div", "vgrid");
    var name = O.field("الاسم الكامل", O.input({ maxlength: "120" })), role = O.field("الدور", roleSelect(d));
    var branch = O.field("الفرع", select([["", "كل الفروع"]].concat(d.branches.map(function (b) { return [b.id, b.name]; })), ""));
    g.appendChild(name.label); g.appendChild(role.label); g.appendChild(branch.label); f.appendChild(g);
    var p = pinFields(f);
    var row = el("div", "sx-row"), err = el("small", "err"), go = el("button", "sx-btn sx-btn-primary", "إضافة الموظف");
    go.type = "submit"; row.appendChild(err); row.appendChild(go); f.appendChild(row);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      name.err.textContent = ""; role.err.textContent = "";
      var ok = true;
      if (name.input.value.trim().length < 2) { name.err.textContent = "اسم من حرفين على الأقل."; ok = false; }
      if (!role.input.value) { role.err.textContent = "اختر دورًا."; ok = false; }
      if (!p.check() || !ok) return;
      M.busy(f, true);
      writeFull("staff", { op: "addPinStaff", name: name.input.value.trim(), role: role.input.value, branch: branch.input.value, pin: p.pin.input.value, pin2: p.pin2.input.value }).then(function (r) {
        p.clear();
        if (r && r.status === "ok") { M.say("✓ أُضيف الموظف. يدخل باسمه ورمزه على الأجهزة المربوطة."); loadStaff(); return; }
        shown(r, p);
        if (r && r.fields && r.fields.name) name.err.textContent = r.fields.name;
        err.textContent = (r && r.message) || "لم يُحفظ.";
      }).catch(function (e) { p.clear(); if (e && e.code === "account") return gate(loadStaff, M.words(e)); err.textContent = M.words(e); })
        .finally(function () { M.busy(f, false); });
    });
    name.input.focus();
  }
  function pinForm(li, m) {
    var f = inline(li);
    if (!f) return;
    f.appendChild(el("p", "sx-li-s", "رمز جديد لـ " + m.displayName + " (نسي رمزه أو قُفل). تنتهي جلساته، ويُطلب منه اختيار رمزه الخاص عند الدخول."));
    var p = pinFields(f);
    var row = el("div", "sx-row"), err = el("small", "err"), go = el("button", "sx-btn sx-btn-primary", "تعيين الرمز");
    go.type = "submit"; row.appendChild(err); row.appendChild(go); f.appendChild(row);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (!p.check()) return;
      M.busy(f, true);
      writeFull("staff", { op: "setStaffPin", user: m.userId, pin: p.pin.input.value, pin2: p.pin2.input.value }).then(function (r) {
        p.clear();
        if (r && r.status === "ok") { M.say("✓ عُيّن الرمز الجديد."); loadStaff(); return; }
        shown(r, p);
        err.textContent = (r && r.message) || "لم يُحفظ.";
      }).catch(function (e) { p.clear(); if (e && e.code === "account") return gate(loadStaff, M.words(e)); err.textContent = M.words(e); })
        .finally(function () { M.busy(f, false); });
    });
    p.pin.input.focus();
  }

  // ---------------------------------------------------------------- staff
  function staffList(body, d) {
    if (d.resets && d.resets.length) body.appendChild(resets(d));
    var p = O.panel("الموظفون (" + d.staff.length + ")", "user"), ul = el("ul", "sx-list");
    d.staff.forEach(function (m) { ul.appendChild(staffRow(d, m)); });
    if (!d.staff.length) ul.appendChild(el("li", "sx-empty", "لا يوجد موظفون بعد."));
    p.appendChild(ul);
    body.appendChild(p);
  }
  function staffRow(d, m) {
    var li = el("li", "sx-li"), main = el("div", "sx-li-main");
    main.appendChild(el("span", "sx-li-t", m.displayName + (m.isMe ? " (أنت)" : "")));
    var sub = [];
    if (m.email) sub.push(m.email);
    if (m.pin) sub.push(m.pin.lockedUntil ? "دخول بالرمز · مقفل مؤقتًا" : m.pin.mustChange ? "دخول بالرمز · لم يختر رمزه بعد" : "دخول بالرمز");
    if (sub.length) main.appendChild(el("span", "sx-li-s", sub.join(" · ")));
    var chips = el("div", "chips");
    m.roles.forEach(function (x) {
      var c = el("span", "chip", x.label + (x.branchName ? " · " + x.branchName : ""));
      if (d.can.roles) {
        var rm = el("button", null, "×");
        rm.type = "button"; rm.setAttribute("aria-label", "إزالة دور " + x.label);
        rm.addEventListener("click", function () { rm.disabled = true; send({ op: "removeRole", id: x.memberRoleId }).then(function (ok) { if (!ok) rm.disabled = false; }); });
        c.appendChild(rm);
      }
      chips.appendChild(c);
    });
    if (!m.roles.length) chips.appendChild(el("span", "sx-li-s", "بلا دور"));
    main.appendChild(chips);
    li.appendChild(main);
    var tone = m.status === "active" ? "ok" : "warn";
    var st = el("span", "sx-li-s", m.status === "active" ? "نشط" : "موقوف");
    st.style.color = "var(--sx-" + tone + "-fg)";
    li.appendChild(st);
    var acts = el("div", "sx-li-acts");
    if (d.can.roles) { var add = btn("إضافة دور", true); add.addEventListener("click", function () { assignForm(li, d, m); }); acts.appendChild(add); }
    if (d.can.reset && !m.isMe && m.status === "active") { var rs = btn("إعادة تعيين التحقق", true); rs.addEventListener("click", function () { resetForm(li, d, m); }); acts.appendChild(rs); }
    if (d.can.staff && m.pin && m.status === "active") { var pc = btn("رمز جديد", true); pc.addEventListener("click", function () { pinForm(li, m); }); acts.appendChild(pc); }
    if (d.can.staff && !m.isMe) {
      var sus = btn(m.status === "active" ? "إيقاف" : "إعادة تفعيل", true);
      if (m.status === "active") sus.classList.add("danger");
      sus.addEventListener("click", function () { sus.disabled = true; send({ op: "setStaffStatus", user: m.userId, status: m.status === "active" ? "suspended" : "active" }).then(function (ok) { if (!ok) sus.disabled = false; }); });
      acts.appendChild(sus);
    }
    li.appendChild(acts);
    return li;
  }
  function inline(li) {
    var old = li.querySelector(".inline-form");
    if (old) { old.remove(); return null; }
    var f = el("form", "inline-form sx-panel-b");
    f.noValidate = true;
    li.appendChild(f);
    return f;
  }
  function assignForm(li, d, m) {
    var f = inline(li);
    if (!f) return;
    var g = el("div", "vgrid");
    var role = O.field("الدور", select([["", "اختر دورًا"]].concat(d.roles.map(function (r) { return [r.roleId, r.label]; })), ""));
    var branch = O.field("الفرع", select([["", "كل الفروع"]].concat(d.branches.map(function (b) { return [b.id, b.name]; })), ""));
    g.appendChild(role.label); g.appendChild(branch.label); f.appendChild(g);
    var row = el("div", "sx-row"), err = el("small", "err"), go = el("button", "sx-btn sx-btn-primary", "إضافة الدور");
    go.type = "submit";
    row.appendChild(err); row.appendChild(go); f.appendChild(row);
    var key = O.newKey();
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (!role.input.value) { role.err.textContent = "اختر دورًا."; return; }
      M.busy(f, true);
      send({ op: "assignRole", user: m.userId, role: role.input.value, branch: branch.input.value, idem: key }, err).finally(function () { M.busy(f, false); });
    });
  }
  function resetForm(li, d, m) {
    var f = inline(li);
    if (!f) return;
    if (!d.configured) { f.appendChild(el("p", "err block", "إعادة التعيين غير مفعّلة بعد: مفتاح الخادم غير موجود. اطلب ذلك من مالك النظام.")); return; }
    f.appendChild(el("p", "sx-li-s", m.privileged ? "هذا الشخص مسؤول: يجب أن يوافق مسؤول آخر قبل التنفيذ." : "يُحذف تطبيق المصادقة لهذا الشخص فورًا، ويضبطه من جديد عند دخوله التالي."));
    var g = el("div", "vgrid");
    var reason = O.field("ماذا حدث ومن طلب", O.input({ maxlength: "500" }), true);
    var how = O.field("كيف تحققت من هويته", select([["", "اختر"]].concat(METHODS), ""));
    g.appendChild(reason.label); g.appendChild(how.label); f.appendChild(g);
    var row = el("div", "sx-row"), err = el("small", "err"), go = el("button", "sx-btn sx-btn-primary", "إعادة التعيين");
    go.type = "submit";
    row.appendChild(err); row.appendChild(go); f.appendChild(row);
    var key = O.newKey();
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      reason.err.textContent = ""; how.err.textContent = "";
      if (reason.input.value.trim().length < 10) { reason.err.textContent = "10 أحرف على الأقل."; return; }
      if (!how.input.value) { how.err.textContent = "اختر طريقة التحقق."; return; }
      M.busy(f, true);
      send({ op: "requestMfaReset", user: m.userId, reason: reason.input.value.trim(), verification: how.input.value, idem: key }, err, function (r) {
        M.say(r.data && r.data.outcome === "pending" ? "✓ أُرسل الطلب. ينتظر موافقة مسؤول آخر." : "✓ أُعيد تعيين التحقق بخطوتين.");
        loadStaff();
      }).finally(function () { M.busy(f, false); });
    });
  }
  function resets(d) {
    var p = O.panel("طلبات إعادة تعيين التحقق بخطوتين", "shield"), ul = el("ul", "sx-list");
    d.resets.forEach(function (q) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", (q.targetName || "—") + " · " + (RESET_STATUS[q.status] || q.status)));
      main.appendChild(el("span", "sx-li-s", q.reason + " · طلبه: " + (q.requesterName || "—") + (q.deciderName ? " · وافق: " + q.deciderName : "")));
      li.appendChild(main);
      var acts = el("div", "sx-li-acts");
      if (q.status === "pending" && !q.mine && q.target !== d.me) {
        var ok = btn("موافقة وتنفيذ"), no = btn("رفض", true);
        ok.addEventListener("click", function () { ok.disabled = true; send({ op: "decideMfaReset", id: q.id, decision: "approve" }).then(function (x) { if (!x) ok.disabled = false; }); });
        no.addEventListener("click", function () { no.disabled = true; send({ op: "decideMfaReset", id: q.id, decision: "reject" }).then(function (x) { if (!x) no.disabled = false; }); });
        acts.appendChild(ok); acts.appendChild(no);
      } else if (q.status === "pending" && q.mine) acts.appendChild(el("span", "sx-li-s", "طلبك: ينتظر مسؤولًا آخر"));
      else if (q.status === "approved") { var again = btn("حاول مجددًا", true); again.addEventListener("click", function () { again.disabled = true; send({ op: "retryMfaReset", id: q.id }).then(function (x) { if (!x) again.disabled = false; }); }); acts.appendChild(again); }
      li.appendChild(acts);
      ul.appendChild(li);
    });
    p.appendChild(ul);
    p.style.marginBottom = "14px";
    return p;
  }

  // ---------------------------------------------------------------- roles
  function rolesList(body, d) {
    if (d.can.roles) {
      var top = el("div", "sx-row");
      top.style.marginTop = "0";
      var add = btn("دور جديد");
      add.addEventListener("click", function () { roleEditor(body, d, null); });
      top.appendChild(add);
      if (d.missingStd) {
        var std = btn("إضافة الأدوار القياسية (" + d.missingStd + ")", true);
        std.addEventListener("click", function () { std.disabled = true; send({ op: "addStandardRoles" }).then(function (x) { if (!x) std.disabled = false; }); });
        top.appendChild(std);
      }
      body.appendChild(top);
    }
    var p = O.panel("الأدوار (" + d.roles.length + ")", "shield"), ul = el("ul", "sx-list");
    p.style.marginTop = "14px";
    d.roles.forEach(function (r) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", r.label + (r.admin ? " · صلاحيات إدارية" : "")));
      main.appendChild(el("span", "sx-li-s", (r.about ? r.about + " · " : "") + r.permissions.length + " صلاحية · يحمله " + r.holders));
      li.appendChild(main);
      var acts = el("div", "sx-li-acts");
      if (d.can.roles) {
        var ed = btn("تعديل", true);
        ed.addEventListener("click", function () { roleEditor(body, d, r); });
        acts.appendChild(ed);
        if (!r.fixed) {
          var del = btn("حذف", true);
          del.classList.add("danger");
          del.addEventListener("click", function () { del.disabled = true; send({ op: "deleteRole", id: r.roleId }).then(function (x) { if (!x) del.disabled = false; }); });
          acts.appendChild(del);
        }
      }
      li.appendChild(acts);
      ul.appendChild(li);
    });
    p.appendChild(ul);
    body.appendChild(p);
  }
  function roleEditor(body, d, r) {
    body.textContent = "";
    var p = O.panel(r ? "تعديل الدور: " + r.label : "دور جديد", "shield"), f = el("form", "sx-panel-b");
    f.noValidate = true; f.setAttribute("autocomplete", "off");
    var name = O.field("اسم الدور", O.input({ maxlength: "80", value: r ? r.label : "" }));
    f.appendChild(name.label);
    var picked = {};
    (r ? r.permissions : []).forEach(function (x) { picked[x] = true; });
    var count = el("p", "sx-li-s");
    var refresh = function () { count.textContent = Object.keys(picked).filter(function (k) { return picked[k]; }).length + " صلاحية مختارة"; };
    f.appendChild(count);
    var grid = el("div", "perm-grid");
    d.groups.forEach(function (g) {
      var set = el("div", "perm-set");
      set.setAttribute("role", "group"); set.setAttribute("aria-label", g.label);
      set.appendChild(el("b", null, g.label));
      g.perms.forEach(function (x) {
        var l = el("label", "check-l"), c = el("input");
        c.type = "checkbox"; c.checked = !!picked[x.key];
        c.addEventListener("change", function () { picked[x.key] = c.checked; refresh(); });
        l.appendChild(c); l.appendChild(el("span", null, x.label));
        set.appendChild(l);
      });
      grid.appendChild(set);
    });
    f.appendChild(grid);
    refresh();
    var row = el("div", "sx-row"), err = el("small", "err"), back = btn("رجوع", true), go = el("button", "sx-btn sx-btn-primary", "حفظ الدور");
    go.type = "submit";
    back.addEventListener("click", function () { paintStaff(); });
    row.appendChild(err); row.appendChild(back); row.appendChild(go); f.appendChild(row);
    var key = O.newKey();
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      name.err.textContent = "";
      var perms = Object.keys(picked).filter(function (k) { return picked[k]; });
      if (name.input.value.trim().length < 2) { name.err.textContent = "اسم من حرفين على الأقل."; return; }
      if (!perms.length) { err.textContent = "اختر صلاحية واحدة على الأقل."; return; }
      M.busy(f, true);
      var b = { op: "saveRole", name: name.input.value.trim(), perms: perms.join(","), idem: key };
      if (r) b.id = r.roleId;
      send(b, err).finally(function () { M.busy(f, false); });
    });
    p.appendChild(f);
    body.appendChild(p);
    M.paintIcons(p);
    name.input.focus();
  }

  // ---------------------------------------------------------------- settings
  function settings(body, d) {
    var s = d.settings, can = d.can;
    var name = O.panel("اسم المستشفى", "hub"), nf = el("form", "sx-panel-b");
    nf.noValidate = true;
    var n = O.field("الاسم كما يظهر في النظام والطباعة", O.input({ maxlength: "120", value: s.name }), true);
    n.input.disabled = !can.org;
    nf.appendChild(n.label);
    if (can.org) {
      var row = el("div", "sx-row"), err = el("small", "err"), go = el("button", "sx-btn sx-btn-primary", "حفظ الاسم");
      go.type = "submit"; row.appendChild(err); row.appendChild(go); nf.appendChild(row);
      nf.addEventListener("submit", function (ev) { ev.preventDefault(); M.busy(nf, true); send({ op: "renameHospital", name: n.input.value.trim() }, err).finally(function () { M.busy(nf, false); }); });
    }
    name.appendChild(nf);
    body.appendChild(name);

    var br = O.panel("الفروع", "hub"), ul = el("ul", "sx-list");
    br.style.marginTop = "14px";
    s.branches.forEach(function (b) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", b.name));
      li.appendChild(main);
      if (can.branches) { var ed = btn("إعادة تسمية", true); ed.addEventListener("click", function () { branchForm(li, b); }); li.appendChild(ed); }
      ul.appendChild(li);
    });
    if (!s.branches.length) ul.appendChild(el("li", "sx-empty", "لا فروع بعد."));
    br.appendChild(ul);
    if (can.branches) { var addB = el("div", "sx-panel-b"), ab = btn("فرع جديد", true); ab.addEventListener("click", function () { branchForm(addB, null); }); addB.appendChild(ab); br.appendChild(addB); }
    body.appendChild(br);

    var tz = O.panel("المنطقة الزمنية", "calendar"), tf = el("form", "sx-panel-b");
    tz.style.marginTop = "14px";
    tf.noValidate = true;
    var z = O.field("كل الأوقات في النظام تُعرض بها", select(d.zones.map(function (x) { return [x.tz, x.label]; }), d.timezone), true);
    z.input.disabled = !can.org;
    z.input.dir = "ltr";
    tf.appendChild(z.label);
    if (can.org) {
      var zr = el("div", "sx-row"), ze = el("small", "err"), zg = el("button", "sx-btn sx-btn-primary", "حفظ المنطقة الزمنية");
      zg.type = "submit"; zr.appendChild(ze); zr.appendChild(zg); tf.appendChild(zr);
      tf.addEventListener("submit", function (ev) { ev.preventDefault(); M.busy(tf, true); send({ op: "setTimezone", timezone: z.input.value }, ze).finally(function () { M.busy(tf, false); }); });
    }
    tz.appendChild(tf);
    body.appendChild(tz);

    var sec = O.panel("الأقسام", "hub"), sl = el("ul", "sx-list");
    sec.style.marginTop = "14px";
    sec.appendChild(el("p", "sx-li-s sx-panel-b", "القسم الموقوف يبقى للقراءة فقط ولا تُسجَّل فيه بيانات جديدة حتى تعيد تشغيله. لا يُحذف شيء."));
    s.sections.slice().sort(function (a, b) { return Number(b.inPlan) - Number(a.inPlan) || a.label.localeCompare(b.label, "ar"); }).forEach(function (m) {
      var li = el("li", "sx-li" + (m.inPlan ? "" : " off")), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", m.label));
      main.appendChild(el("span", "sx-li-s", !m.inPlan ? "ليس في الاشتراك" : m.enabled ? "يعمل" : "موقوف"));
      li.appendChild(main);
      if (m.inPlan && can.modules) {
        var t = btn(m.enabled ? "إيقاف" : "تشغيل", true);
        t.addEventListener("click", function () { t.disabled = true; send({ op: "setSection", key: m.key, enabled: m.enabled ? "0" : "1" }).then(function (x) { if (!x) t.disabled = false; }); });
        li.appendChild(t);
      }
      sl.appendChild(li);
    });
    sec.appendChild(sl);
    body.appendChild(sec);
  }
  function branchForm(host, b) {
    var f = inline(host);
    if (!f) return;
    var n = O.field(b ? "الاسم الجديد" : "اسم الفرع", O.input({ maxlength: "120", value: b ? b.name : "" }), true);
    f.appendChild(n.label);
    var row = el("div", "sx-row"), err = el("small", "err"), go = el("button", "sx-btn sx-btn-primary", b ? "حفظ" : "إضافة الفرع");
    go.type = "submit"; row.appendChild(err); row.appendChild(go); f.appendChild(row);
    var key = O.newKey();
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (n.input.value.trim().length < 2) { n.err.textContent = "اسم من حرفين على الأقل."; return; }
      M.busy(f, true);
      var body = { op: "saveBranch", name: n.input.value.trim(), idem: key };
      if (b) body.id = b.id;
      send(body, err).finally(function () { M.busy(f, false); });
    });
    n.input.focus();
  }
  // ================================================================ backup
  // The same as the web's Backup screen (migration 7000): an encrypted copy of ALL the hospital's data, saved straight into this
  // computer's Downloads folder. The password encrypts the file on the server and is kept nowhere; without it nobody can open the
  // file, not even MED. Needs the full account with two-step verification; one copy every 10 minutes; every copy is recorded.
  var B = {};
  var BACKUP_STATE = { running: "قيد التجهيز", done: "مكتملة", failed: "لم تكتمل" };
  function size(n) { if (n == null) return "—"; var u = ["B", "KB", "MB", "GB"], i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; } return M.ltr((i ? n.toFixed(1) : n) + " " + u[i]); }
  O.addSection({ id: "backup", icon: "shield", title: "النسخ الاحتياطي", sub: "نسخة مشفّرة كاملة من بيانات المستشفى، تُحفظ في مجلد التنزيلات على هذا الكمبيوتر. يحتاج حسابك الكامل.", open: function () { openBackup(); } });
  function openBackup() { openAdmin("الإدارة", "النسخ الاحتياطي", "نسخة كاملة من بيانات المستشفى في ملف واحد مشفّر تحفظونها عندكم. تُفتح دون إنترنت بكلمة سر تكتبونها أنتم ولا تُحفظ في أي مكان.", loadBackup); }
  function loadBackup() {
    $("sc-err").hidden = true;
    return readFull("backup", {}).then(function (d) { B.data = d; paintBackup(); }).catch(function (e) { problem(e, loadBackup); });
  }
  function paintBackup() {
    var d = B.data, body = $("sc-body");
    $("sc-tabs").textContent = ""; $("sc-tabs").hidden = true;
    $("sc-sub").hidden = true; $("sc-branch").hidden = true;
    body.textContent = "";
    if (!d.allowed) { body.appendChild(el("p", "sx-empty", "تنزيل النسخة لمدير المستشفى فقط (صلاحية «تنزيل نسخة احتياطية من كل البيانات»).")); return; }
    var st = O.panel("آخر نسخة", "check"), sb = el("div", "sx-panel-b");
    sb.appendChild(el("p", "sx-li-t", d.last ? "آخر نسخة كاملة: " + d.ago + " · " + O.day(d.last.startedAt) + " · " + size(d.last.bytes) : "لم تُنزَّل أي نسخة بعد."));
    sb.appendChild(el("p", d.overdue ? "err block" : "sx-li-s", d.overdue && d.last ? "مضى أكثر من أسبوع على آخر نسخة. ننصح بنسخة كل أسبوع على الأقل، ونسخة قبل أي تغيير كبير." : "ننصح بنسخة كل أسبوع على الأقل."));
    st.appendChild(sb); body.appendChild(st);

    var p = O.panel("تنزيل نسخة", "lock"), f = el("form", "sx-panel-b");
    p.style.marginTop = "14px";
    f.noValidate = true;
    var steps = el("ol", "steps");
    ["أداة الفتح على الموقع، في صفحة النسخ الاحتياطي: نزّلها مرة واحدة واحفظها على حاسوب المستشفى. تفتح النسخة دون إنترنت وتحوّل كل جدول إلى ملف Excel (CSV).",
     "اكتب كلمة سر من " + d.min + " حرفًا على الأقل، مرتين. احفظها بعيدًا عن الملف: إن ضاعت لا يمكن لأحد فتح النسخة، ولا حتى MED.",
     "اضغط «تنزيل النسخة» وانتظر. قد يستغرق دقائق في مستشفى كبير. يُحفظ الملف في مجلد التنزيلات.",
     "احفظ الملف في مكانين على الأقل: قرص خارجي في المستشفى، ونسخة خارجه."].forEach(function (t) { steps.appendChild(el("li", "sx-li-s", t)); });
    f.appendChild(steps);
    if (!d.twoStep) { f.appendChild(el("p", "err block", "تنزيل النسخة يحتاج التحقق بخطوتين.")); p.appendChild(f); body.appendChild(p); historyPanel(body, d); return; }
    var g = el("div", "vgrid");
    var pw = O.field("كلمة السر", O.input({ type: "password", maxlength: "256", autocomplete: "new-password" }));
    var pw2 = O.field("كلمة السر مرة أخرى", O.input({ type: "password", maxlength: "256", autocomplete: "new-password" }));
    g.appendChild(pw.label); g.appendChild(pw2.label); f.appendChild(g);
    var row = el("div", "sx-row"), err = el("small", "err"), go = el("button", "sx-btn sx-btn-primary", "تنزيل النسخة");
    go.type = "submit"; row.appendChild(err); row.appendChild(go); f.appendChild(row);
    var out = el("p", "sx-li-s");
    out.hidden = true; f.appendChild(out);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      pw.err.textContent = ""; pw2.err.textContent = ""; err.textContent = "";
      if (Array.from(pw.input.value).length < d.min) { pw.err.textContent = "كلمة السر أقصر من " + d.min + " حرفًا."; return; }
      if (pw.input.value !== pw2.input.value) { pw2.err.textContent = "كلمتا السر غير متطابقتين."; return; }
      M.busy(f, true);
      out.hidden = false; out.textContent = "يجري تجهيز النسخة وتنزيلها. لا تغلق التطبيق حتى يكتمل.";
      var now = new Date(), day = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
      M.call("backup_download", { password: pw.input.value, again: pw2.input.value, day: day }).then(function (r) {
        pw.input.value = ""; pw2.input.value = "";
        if (r.status === "ok") {
          out.textContent = "";
          out.appendChild(document.createTextNode("✓ حُفظت النسخة (" + size(r.bytes) + ") في: "));
          var path = el("bdi", null, r.path);
          path.dir = "ltr";
          out.appendChild(path);
          M.say("✓ حُفظت النسخة في مجلد التنزيلات.");
          readFull("backup", {}).then(function (x) { B.data = x; var h = body.querySelector(".backup-history"); if (h) h.remove(); historyPanel(body, x); }).catch(function () { /* the file is saved; the list refreshes next time */ });
          return;
        }
        out.hidden = true;
        err.textContent = (r.answer && r.answer.message) || "تعذّر بدء النسخة. حاول مرة أخرى.";
      }).catch(function (e) {
        pw.input.value = ""; pw2.input.value = ""; out.hidden = true;
        if (e && e.code === "account") return gate(loadBackup, M.words(e));
        err.textContent = M.words(e);
      }).finally(function () { M.busy(f, false); });
    });
    p.appendChild(f); body.appendChild(p);
    var what = O.panel("ما في النسخة", "book");
    what.style.marginTop = "14px";
    what.appendChild(el("p", "sx-li-s sx-panel-b", "كل بيانات المستشفى: المرضى، والزيارات، والسجلات السريرية، والطلبات والنتائج، والصيدلية، وبنك الدم، والفواتير والمحاسبة، والمخزون، والموظفون والأدوار، وسجل التدقيق، والملفات المرفوعة. لا تدخلها كلمات السر ورموز ربط الأجهزة."));
    body.appendChild(what);
    historyPanel(body, d);
  }
  function historyPanel(body, d) {
    var h = O.panel("سجل النسخ", "calendar"), ul = el("ul", "sx-list");
    h.classList.add("backup-history"); h.style.marginTop = "14px";
    d.history.forEach(function (x) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", O.day(x.startedAt) + " · " + new Date(x.startedAt).toLocaleTimeString("ar", { hour: "2-digit", minute: "2-digit" })));
      main.appendChild(el("span", "sx-li-s", (x.by || "—") + " · " + (x.tables == null ? "—" : x.tables) + " جدول · " + (x.rows == null ? "—" : x.rows.toLocaleString("en")) + " سجل"));
      li.appendChild(main);
      li.appendChild(el("span", "sx-li-s", size(x.bytes)));
      var s = el("span", "sx-li-s", BACKUP_STATE[x.status] || x.status);
      if (x.status === "done") s.style.color = "var(--sx-ok-fg)";
      if (x.status === "failed") s.style.color = "var(--sx-warn-fg)";
      li.appendChild(s);
      ul.appendChild(li);
    });
    if (!d.history.length) ul.appendChild(el("li", "sx-empty", "لا توجد نسخ بعد."));
    h.appendChild(ul); body.appendChild(h);
  }
  // ================================================================ import
  // The same as the web's Import screen: patients, medications, lab tests, prices and staff from an Excel (.xlsx) or CSV file. The
  // file goes to the hospital's own server only, which reads it with the website's reader and checks every row; nothing is saved
  // before "Import", and a file is saved whole or not at all. Staff first codes are shown once here and kept nowhere.
  var I = {};
  O.addSection({ id: "import", icon: "plus", title: "استيراد البيانات", sub: "المرضى والأدوية والتحاليل والأسعار والموظفون من ملفات Excel أو CSV، مع معاينة قبل الحفظ. يحتاج حسابك الكامل.", open: function () { I.kind = null; I.file = null; I.preview = null; I.done = null; openImport(); } });
  function openImport() { openAdmin("الإدارة", "استيراد البيانات", "انقل قوائم المستشفى من ملفات Excel أو CSV بدل إدخالها واحدًا واحدًا. تظهر معاينة لكل صف، ولا يُحفظ شيء قبل أن تضغط «استيراد».", loadImport); }
  function loadImport() {
    $("sc-err").hidden = true;
    return readFull("import", {}).then(function (d) { I.data = d; paintImport(); }).catch(function (e) { problem(e, loadImport); });
  }
  function kindOf(k) { return I.data.kinds.filter(function (x) { return x.key === k; })[0]; }
  function paintImport() {
    var d = I.data, body = $("sc-body");
    $("sc-tabs").textContent = ""; $("sc-tabs").hidden = true;
    $("sc-sub").hidden = true; $("sc-branch").hidden = true;
    body.textContent = "";
    if (!d.allowed) { body.appendChild(el("p", "sx-empty", "يحتاج الاستيراد صلاحية «استيراد البيانات من الملفات»، وهي لمدير المستشفى.")); return; }
    if (I.done) { body.appendChild(donePanel()); importHistory(body, d); M.paintIcons(body); return; }

    var k = O.panel("1. ماذا تستورد؟", "book"), grid = el("div", "kind-grid sx-panel-b");
    d.kinds.forEach(function (x) {
      var b = el("button", "kind-card" + (I.kind === x.key ? " on" : ""));
      b.type = "button"; b.disabled = !x.can;
      b.setAttribute("aria-pressed", I.kind === x.key ? "true" : "false");
      b.appendChild(el("span", "sx-li-t", x.label));
      b.appendChild(el("span", "sx-li-s", x.can ? x.about : "ليست لديك صلاحية هذا النوع."));
      b.addEventListener("click", function () { I.kind = x.key; I.file = null; I.preview = null; paintImport(); });
      grid.appendChild(b);
    });
    k.appendChild(grid); body.appendChild(k);

    if (I.kind) {
      var kd = kindOf(I.kind);
      var f = O.panel("2. اختر الملف", "plus"), fb = el("div", "sx-panel-b");
      f.style.marginTop = "14px";
      fb.appendChild(el("p", "sx-li-s", "‎.xlsx أو ‎.csv حتى " + Math.round(d.maxFile / 1048576) + " ميغابايت، وحتى " + kd.maxRows.toLocaleString("en") + " صف. للملفات الأكبر: صفحة الاستيراد في الموقع. يكفي أن تطابق عناوين الأعمدة القالب بالعربية أو الإنجليزية."));
      var cols = el("div", "chips");
      kd.columns.forEach(function (c) { var ch = el("span", "chip", c.label + (c.required ? " *" : "")); ch.title = c.hint + (c.example ? " · مثال: " + c.example : ""); cols.appendChild(ch); });
      fb.appendChild(cols);
      fb.appendChild(templateRow(I.kind));
      var pick = el("label", "file-pick");
      var input = el("input");
      input.type = "file"; input.accept = ".xlsx,.csv,.txt,.tsv";
      pick.appendChild(input);
      pick.appendChild(el("span", "sx-btn sx-btn-primary", I.file ? "ملف آخر" : "اختيار ملف"));
      if (I.file) pick.appendChild(el("bdi", "sx-li-s", I.file.name));
      var ferr = el("p", "err block");
      fb.appendChild(pick); fb.appendChild(ferr);
      input.addEventListener("change", function () {
        var file = input.files && input.files[0];
        ferr.textContent = "";
        if (!file) return;
        if (file.size > d.maxFile) { ferr.textContent = "الملف أكبر من " + Math.round(d.maxFile / 1048576) + " ميغابايت. استورده من صفحة الاستيراد في الموقع، أو قسّمه إلى ملفات أصغر."; return; }
        var r = new FileReader();
        r.onload = function () { I.file = { name: file.name, data: String(r.result).replace(/^data:[^,]*,/, "") }; I.key = O.newKey(); check(); };
        r.onerror = function () { ferr.textContent = "تعذّرت قراءة الملف. احفظه من جديد واختره مرة أخرى."; };
        r.readAsDataURL(file);
      });
      f.appendChild(fb); body.appendChild(f);
      if (I.preview) body.appendChild(previewPanel(kd));
      else if (I.checking) { var w = el("p", "sx-li-s", "جارٍ فحص الصفوف…"); w.style.marginTop = "14px"; body.appendChild(w); }
    }
    importHistory(body, d);
    M.paintIcons(body);
  }
  // The empty template of this kind, saved in the Downloads folder: first sheet to fill, an example on the second, column notes on the third.
  function templateRow(kind) {
    var row = el("div", "tpl-dl"), out = el("p", "sx-li-s");
    row.appendChild(el("span", "sx-li-s", "تنزيل قالب فارغ:"));
    [["xlsx", "قالب Excel"], ["csv", "قالب CSV"]].forEach(function (x) {
      var b = el("button", "sx-btn sx-btn-ghost", x[1]); b.type = "button"; b.dataset.size = "sm";
      b.addEventListener("click", function () {
        b.disabled = true; out.textContent = "";
        M.call("import_template", { kind: kind, fmt: x[0] }).then(function (r) {
          if (r.status !== "ok") { out.textContent = (r.answer && (r.answer.message || r.answer.error)) || "لم يُحفظ القالب."; return; }
          out.appendChild(document.createTextNode("✓ حُفظ القالب في: "));
          var path = el("bdi", null, r.path); path.dir = "ltr"; out.appendChild(path);
          M.say("✓ حُفظ القالب في مجلد التنزيلات.");
        }).catch(function (e) { out.textContent = e && e.code === "offline" ? "لا يوجد اتصال. حاول عند عودة الاتصال." : M.words(e); }).finally(function () { b.disabled = false; });
      });
      row.appendChild(b);
    });
    var wrap = el("div"); wrap.appendChild(row); wrap.appendChild(out);
    wrap.appendChild(el("p", "sx-li-s", "املأ الورقة الأولى. في الورقة الثانية مثال، وفي الثالثة شرح كل عمود."));
    return wrap;
  }
  function check() {
    I.checking = true; I.preview = null; I.error = null; paintImport();
    writeFull("import", { op: "preview", kind: I.kind, name: I.file.name, file: I.file.data, branch: I.branch || "" }).then(function (r) {
      I.checking = false;
      if (r.ok) I.preview = r.preview; else { I.file = null; M.say(r.message); }
      paintImport();
    }).catch(function (e) { I.checking = false; if (e && e.code === "account") return gate(loadImport, M.words(e)); I.file = null; M.say(M.words(e)); paintImport(); });
  }
  function previewPanel(kd) {
    var p = I.preview, d = I.data;
    var box = O.panel("3. راجع ثم استورد", "check"), b = el("div", "sx-panel-b");
    box.style.marginTop = "14px";
    var tiles = el("div", "sx-grid sx-stats");
    [["ready", "جاهزة للاستيراد"], ["duplicate", "مكررات محتملة"], ["exists", "موجودة من قبل (ستُتخطّى)"], ["error", "فيها أخطاء (ستُتخطّى)"]].forEach(function (x) { tiles.appendChild(O.tile(x[1], String(p.counts[x[0]]))); });
    b.appendChild(tiles);
    if (p.missing) b.appendChild(el("p", "err block", p.missing));
    if (p.unknown) b.appendChild(el("p", "sx-li-s", p.unknown));
    p.blocked.forEach(function (x) { b.appendChild(el("p", "err block", x)); });
    var g = el("div", "vgrid");
    var branch = null, dup = null;
    if (p.needsBranch) {
      branch = O.field("الفرع الذي يستلم المخزون الافتتاحي", select([["", "اختر الفرع"]].concat(d.branches.map(function (x) { return [x.id, x.name]; })), I.branch || ""));
      branch.input.addEventListener("change", function () { I.branch = branch.input.value; paintGo(); });
      g.appendChild(branch.label);
    }
    if (p.counts.duplicate > 0) {
      var lab = el("label", "check-line"), cb = el("input");
      cb.type = "checkbox"; cb.checked = !!I.withDup;
      cb.addEventListener("change", function () { I.withDup = cb.checked; paintGo(); });
      lab.appendChild(cb); lab.appendChild(el("span", null, "استورد المكررات المحتملة أيضًا (تُسجَّل كملفات جديدة وتظهر في مراجعة المكررات لتدمجها لاحقًا)."));
      dup = lab; g.appendChild(lab);
    }
    if (g.children.length) b.appendChild(g);

    var seg = el("div", "sx-seg");
    seg.style.margin = "14px 0 6px";
    var showAll = I.filter !== "attention";
    var table = el("div");
    O.seg(seg, [["all", "كل الصفوف (" + p.total + ")"], ["attention", "ما يحتاج انتباهًا (" + p.attentionTotal + ")"]], showAll ? "all" : "attention", function (v) { I.filter = v; paintImport(); });
    b.appendChild(seg);
    var rows = showAll ? p.rows : p.attention, all = showAll ? p.total : p.attentionTotal;
    var ul = el("ul", "sx-list import-rows");
    rows.forEach(function (r) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", "الصف " + r.row + " · " + r.cells.map(function (c) { return c || "—"; }).join(" · ")));
      r.problems.forEach(function (x) { main.appendChild(el("span", "sx-li-s err", x)); });
      r.matches.forEach(function (x) { main.appendChild(el("span", "sx-li-s", x)); });
      if (r.note) main.appendChild(el("span", "sx-li-s", r.note));
      li.appendChild(main);
      var st = el("span", "sx-li-s", r.statusLabel);
      st.style.color = r.status === "ready" ? "var(--sx-ok-fg)" : r.status === "error" ? "var(--sx-crit-fg)" : "var(--sx-warn-fg)";
      li.appendChild(st);
      ul.appendChild(li);
    });
    if (!rows.length) ul.appendChild(el("li", "sx-empty", "لا توجد صفوف هنا."));
    table.appendChild(ul);
    if (all > rows.length) table.appendChild(el("p", "sx-li-s", "يُعرض أول " + rows.length + " من " + all + " صف."));
    b.appendChild(table);

    var row = el("div", "sx-row"), err = el("small", "err"), go = el("button", "sx-btn sx-btn-primary");
    go.type = "button";
    b.appendChild(el("p", "sx-li-s", "يُحفظ الملف كاملًا أو لا يُحفظ شيء: إن رُفض صف عند الحفظ لا يُضاف أي صف."));
    row.appendChild(err); row.appendChild(go); b.appendChild(row);
    if (I.error) err.textContent = I.error;
    function ready() { return p.counts.ready + (I.withDup ? p.counts.duplicate : 0); }
    function paintGo() {
      go.textContent = "استيراد الصفوف الجاهزة: " + ready().toLocaleString("en");
      go.disabled = !!p.missing || p.blocked.length > 0 || (p.needsBranch && !I.branch) || ready() === 0;
    }
    paintGo();
    go.addEventListener("click", function () {
      M.busy(b, true); err.textContent = ""; go.textContent = "جارٍ الاستيراد…";
      writeFull("import", { op: "run", kind: I.kind, name: I.file.name, file: I.file.data, branch: I.branch || "", withDuplicates: !!I.withDup, key: I.key }).then(function (r) {
        I.key = O.newKey();
        if (r.ok) { I.done = r; I.preview = null; I.file = null; return readFull("import", {}).then(function (x) { I.data = x; }).catch(function () { /* the import is saved; the list refreshes next time */ }).then(paintImport); }
        I.error = r.message; if (r.preview) I.preview = r.preview;
        paintImport();
      }).catch(function (e) { if (e && e.code === "account") return gate(loadImport, M.words(e)); err.textContent = M.words(e); paintGo(); })
        .finally(function () { M.busy(b, false); });
    });
    box.appendChild(b);
    return box;
  }
  function donePanel() {
    var r = I.done, p = O.panel("تم الاستيراد", "check"), b = el("div", "sx-panel-b"), copy = null;
    r.lines.forEach(function (x, i) { b.appendChild(el("p", i ? "sx-li-s" : "sx-li-t", x)); });
    if (r.codes && r.codes.length) {
      b.appendChild(el("p", "sx-li-t", "رموز الدخول الأولى"));
      b.appendChild(el("p", "err block", "تظهر هذه الرموز مرة واحدة فقط ولا تُحفظ. انسخها أو اكتبها وسلّم كل موظف رمزه، وسيختار رمزه الخاص عند أول دخول."));
      var ul = el("ul", "sx-list");
      r.codes.forEach(function (c) {
        var li = el("li", "sx-li");
        li.appendChild(el("span", "sx-li-t", c.name));
        var code = el("strong", "pair-code", c.code);
        li.appendChild(code); ul.appendChild(li);
      });
      b.appendChild(ul);
      copy = btn("نسخ الرموز", true);
      copy.addEventListener("click", function () {
        var text = r.codes.map(function (c) { return c.name + "\t" + c.code; }).join("\n");
        navigator.clipboard.writeText(text).then(function () { M.say("✓ نُسخت الرموز."); }, function () { M.say("تعذّر النسخ. اكتب الرموز يدويًا."); });
      });
    }
    var acts = el("div", "sx-li-acts");
    acts.style.marginTop = "12px";
    if (copy) acts.appendChild(copy);
    var again = btn("استيراد ملف آخر");
    again.addEventListener("click", function () { I.done = null; I.kind = null; paintImport(); });
    acts.appendChild(again);
    b.appendChild(acts);
    p.appendChild(b);
    return p;
  }
  function importHistory(body, d) {
    var h = O.panel("عمليات الاستيراد السابقة", "calendar"), ul = el("ul", "sx-list");
    h.style.marginTop = "14px";
    d.history.forEach(function (x) {
      var li = el("li", "sx-li"), main = el("div", "sx-li-main");
      main.appendChild(el("span", "sx-li-t", x.kindLabel + " · "));
      main.firstChild.appendChild(el("bdi", null, x.fileName));
      main.appendChild(el("span", "sx-li-s", O.day(x.at) + " · " + (x.by || "—")));
      li.appendChild(main);
      li.appendChild(el("span", "sx-li-s", "أُضيف " + x.created + " · تُخطّي " + x.skipped));
      ul.appendChild(li);
    });
    if (!d.history.length) ul.appendChild(el("li", "sx-empty", "لم يُستورد أي ملف بعد."));
    h.appendChild(ul); body.appendChild(h);
  }
})();
