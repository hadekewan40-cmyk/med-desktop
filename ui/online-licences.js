// MED desktop, online section: physician licences and their verification by the hospital (add, edit, send for review, review,
// approve, reject, suspend, reinstate, renew), the rule of which operations need a verified licence, and emergency exceptions. These
// are administration permissions, so the section needs the person's full account. Read and written live through
// /api/sync/v1/online/licences with the website's own checks. Documents are added through /online/licencedoc (up to 3 MB) and saved to Downloads through /online/licencefile.
(function () {
  "use strict";
  var M = window.MED, O = M && M.online;
  if (!O || !O.addSection) return;
  var $ = function (id) { return document.getElementById(id); };
  var el = M.el;
  var form = O.form, select = O.select, formRow = O.formRow, stepForm = O.stepForm;

  var SECTION = "licences";
  var S = { status: "", q: "", data: null };
  var STATUS = { unverified: "غير معتمد", pending_review: "بانتظار المراجعة", verified: "معتمد من المستشفى", rejected: "مرفوض", expired: "منتهٍ", suspended: "موقوف" };
  var TONE = { verified: "ok", pending_review: "accent", unverified: null, rejected: "crit", expired: "crit", suspended: "warn" };
  var OPS = { emergency_consent: "الموافقة الطارئة", prescribe: "وصف الأدوية", clinical_note: "الملاحظات السريرية", surgery_team: "فريق العمليات (جرّاح/تخدير)" };
  var OP_FIELD = { emergency_consent: "opEmergencyConsent", prescribe: "opPrescribe", clinical_note: "opClinicalNote", surgery_team: "opSurgeryTeam" };

  O.addSection({ id: "licences", icon: "shield", title: "تراخيص الأطباء", sub: "ملف ترخيص لكل طبيب ومراجعته من المستشفى، الإجراءات التي تحتاج ترخيصًا معتمدًا، واستثناءات الطوارئ. يحتاج حسابك الكامل.", open: function () { S.status = ""; S.q = ""; open(); } });
  function open() {
    M.online.full.openAdmin("الإدارة", "تراخيص الأطباء والتحقق منها", "يراجع الترخيص شخص مخوّل غير صاحبه، وكل خطوة تُسجَّل في سجل التدقيق. «معتمد» يعني أن المستشفى نفسه راجع الأوراق، ولا يوجد اتصال بالسجل الرسمي.", load);
  }
  function load() {
    $("sc-err").hidden = true;
    O.setFull(SECTION, true); O.setFull("licencedoc", true);
    return O.read(SECTION, {}).then(function (d) { S.data = d; paint(); }).catch(function (e) { M.online.full.problem(e, load); });
  }
  function chip(text, tone) { return el("span", "chip" + (tone ? " " + tone : ""), text); }
  function left(n) { return n < 0 ? "منتهٍ منذ " + Math.abs(n) + " يومًا" : n === 0 ? "ينتهي اليوم" : "متبقٍ " + n + " يومًا"; }
  function area(max) { var t = el("textarea", "sx-input"); t.maxLength = max; t.rows = 2; return t; }
  function check(text, on) { var c = O.input({ type: "checkbox" }); c.className = ""; c.checked = !!on; var l = el("label", "check-l", text); l.prepend(c); return { label: l, input: c, err: el("small") }; }
  function done(msg) { return function () { M.say("✓ " + msg); load(); }; }

  function paint() {
    var d = S.data, body = $("sc-body");
    $("sc-tabs").textContent = ""; $("sc-tabs").hidden = true; $("sc-branch").hidden = true;
    O.seg($("sc-sub"), [["", "الكل"]].concat(d.statuses.map(function (s) { return [s, STATUS[s]]; })), S.status, function (s) { S.status = s; paint(); });
    $("sc-sub").hidden = false;
    body.textContent = "";
    body.appendChild(el("p", "warn-box", "«معتمد» هنا يعني أن المستشفى نفسه راجع الأوراق. MED لا يتحقق من أي جهة حكومية أو نقابة، ولا يدّعي ذلك. إضافة المستندات من هنا حتى 3 ميغابايت، والضغط على اسم المستند يحفظه في مجلد التنزيلات."));
    body.appendChild(policyPanel(d));
    var current = d.rows.filter(function (x) { return !x.supersededAt; });
    var queueShown = !S.status && !S.q && d.can.review;
    var queue = current.filter(function (x) { return x.status === "pending_review"; });
    if (queueShown && queue.length) body.appendChild(listPanel("بانتظار المراجعة (" + queue.length + ")", queue, d, "check"));
    var soon = current.filter(function (x) { return x.status === "verified" && x.daysLeft >= 0 && x.daysLeft <= 60; }).sort(function (a, b) { return a.daysLeft - b.daysLeft; });
    if (soon.length) {
      var sp = O.panel("ينتهي خلال 60 يومًا (" + soon.length + ")", "calendar"), su = el("ul", "sx-list");
      soon.forEach(function (x) { var li = el("li", "sx-li"), m = el("div", "sx-li-main"); m.appendChild(el("span", "sx-li-t", x.name)); m.appendChild(el("span", "sx-li-s", x.validUntil + " · " + left(x.daysLeft))); li.appendChild(m); su.appendChild(li); });
      sp.appendChild(su); body.appendChild(sp);
    }
    var bar = el("div", "sx-row lic-bar"), host = el("div");
    var q = O.input({ maxlength: "80", value: S.q, placeholder: "بحث بالاسم أو الرقم" });
    q.setAttribute("aria-label", "بحث بالاسم أو الرقم");
    q.addEventListener("input", function () { S.q = q.value.trim().toLowerCase(); paintList(); });
    bar.appendChild(q);
    if (d.can.create && d.people.length) bar.appendChild(M.action("إضافة ترخيص", function () { addForm(host, d); }, "plus"));
    body.appendChild(bar); body.appendChild(host);
    var listBox = el("div");
    body.appendChild(listBox);
    function paintList() {
      listBox.textContent = "";
      var shown = current.filter(function (x) {
        return (!S.status || x.status === S.status) && (!S.q || (x.name + " " + x.legalName + " " + x.number).toLowerCase().indexOf(S.q) >= 0) && !(queueShown && !S.q && x.status === "pending_review");
      });
      var p = listPanel("الأطباء (" + shown.length + ")", shown, d, "user");
      var have = {}; current.forEach(function (x) { have[x.userId] = true; });
      var without = d.people.filter(function (x) { return !have[x.id]; });
      if (!S.status && !S.q && without.length) p.appendChild(el("p", "sx-li-s pad lic-without", "بلا ترخيص (" + without.length + "): " + without.map(function (x) { return x.name; }).join("، ")));
      listBox.appendChild(p);
      M.paintIcons(listBox);
    }
    paintList();
    if (d.overrides.length || d.can.override) body.appendChild(overridesPanel(d, current));
    M.paintIcons(body);
  }

  // ---------------------------------------------------------------- the rule
  function policyPanel(d) {
    var p = el("div", "sx-panel tgt-panel"), li = el("div", "sx-li"), m = el("div", "sx-li-main");
    m.appendChild(el("span", "sx-li-t", "الإجراءات التي تحتاج ترخيصًا معتمدًا من المستشفى"));
    m.appendChild(el("span", "sx-li-s", d.required ? "القاعدة مفعّلة: الإجراءات المختارة لا يقوم بها إلا طبيب ترخيصه معتمد من المستشفى وساري." : "القاعدة غير مفعّلة: لا يُمنع أحد بسبب الترخيص."));
    if (d.required && d.operations.length) m.appendChild(el("span", "sx-li-s", d.operations.map(function (o) { return OPS[o] || o; }).join(" · ")));
    li.appendChild(m);
    if (d.policy) {
      var b = el("button", "sx-btn sx-btn-ghost", "تعديل القاعدة"); b.type = "button"; b.dataset.size = "sm";
      b.addEventListener("click", function () {
        var fields = { required: check("تفعيل القاعدة", d.required) };
        d.ops.forEach(function (o) { fields[OP_FIELD[o]] = check(OPS[o], d.operations.indexOf(o) >= 0); });
        stepForm(li, fields, "حفظ القاعدة", SECTION, function () {
          var body = { op: "credential.policy" };
          Object.keys(fields).forEach(function (k) { body[k] = fields[k].input.checked; });
          return body;
        }, done("حُفظت القاعدة."));
      });
      li.appendChild(b);
    }
    p.appendChild(li);
    return p;
  }

  // ---------------------------------------------------------------- licences
  function detailFields(row, d) {
    var f = {
      legalName: O.field("الاسم القانوني الكامل", O.input({ maxlength: "120", value: row ? row.legalName : "" })),
      specialty: O.field("الاختصاص", O.input({ maxlength: "80", value: row && row.specialty ? row.specialty : "" })),
      number: O.field("رقم الترخيص", O.input({ maxlength: "60", dir: "ltr", value: row ? row.number : "" })),
      authority: O.field("الجهة المصدِرة", O.input({ maxlength: "80", value: row ? row.authority : "" })),
      country: O.field("البلد (رمز من حرفين)", O.input({ maxlength: "2", dir: "ltr", value: row && row.country ? row.country : "" })),
      issued: O.dateFields("تاريخ الإصدار (اختياري)", row ? row.issuedOn : ""),
      until: O.dateFields("تاريخ الانتهاء", row ? row.validUntil : "")
    };
    return f;
  }
  function detailBody(f) {
    return { legalName: f.legalName.input.value.trim(), specialty: f.specialty.input.value.trim(), number: f.number.input.value.trim(), authority: f.authority.input.value.trim(),
      country: f.country.input.value.trim().toUpperCase(), issued: f.issued.value(), until: f.until.value() };
  }
  function addForm(host, d) {
    if (host.firstChild) { host.textContent = ""; return; }
    var p = O.panel("إضافة ترخيص", "plus"), f = form("sx-panel-b"), key = O.newKey();
    p.appendChild(el("p", "sx-li-s pad", "يبدأ السجل «غير معتمد». أضف المستندات من الموقع ثم أرسله للمراجعة. لا يعتمد الطبيب ترخيصه بنفسه."));
    var fields = Object.assign({ user: O.field("الطبيب", select(d.people.map(function (x) { return [x.id, x.name]; }), "")) }, detailFields(null, d));
    var grid = el("div", "vgrid");
    Object.keys(fields).forEach(function (k) { grid.appendChild(fields[k].label); });
    f.appendChild(grid);
    var err = formRow(f, "إضافة", true);
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      O.submit(f, Object.assign({ op: "credential.save", idem: key, user: fields.user.input.value }, detailBody(fields)), fields, err, function () { host.textContent = ""; done("أُضيف الترخيص.")(); }, SECTION);
    });
    p.appendChild(f); host.appendChild(p);
  }
  function listPanel(title, rows, d, icon) {
    var p = O.panel(title, icon), ul = el("ul", "sx-list");
    rows.forEach(function (row) { ul.appendChild(card(row, d)); });
    if (!rows.length) ul.appendChild(el("li", "sx-empty", "لا توجد سجلات."));
    p.appendChild(ul);
    return p;
  }
  // A document for the licence: PDF, JPEG, PNG or WebP up to 3 MB here (the website takes up to 4 MB). The server reads the type from the
  // file's first bytes; what the computer says the type is does not count.
  // The licence's documents: each saves to the Downloads folder (the hospital checks the permission and records the opening).
  function docList(row) {
    var box = el("span", "sx-li-s doc-list"), out = el("span", "sx-li-s");
    box.appendChild(document.createTextNode("المستندات: "));
    if (!row.docs.length) box.appendChild(document.createTextNode("لا مستندات."));
    row.docs.forEach(function (x, i) {
      if (i) box.appendChild(document.createTextNode("، "));
      var b = el("button", "link-btn", x.title); b.type = "button"; b.title = "حفظ في مجلد التنزيلات";
      b.addEventListener("click", function () {
        b.disabled = true; out.textContent = "";
        M.call("licence_document", { id: x.id, mime: x.mime }).then(function (r) {
          if (r.status !== "ok") { out.textContent = (r.answer && (r.answer.message || r.answer.error)) || "لم يُحفظ المستند."; return; }
          out.appendChild(document.createTextNode(" ✓ حُفظ في: "));
          var path = el("bdi", null, r.path); path.dir = "ltr"; out.appendChild(path);
          M.say("✓ حُفظ المستند في مجلد التنزيلات.");
        }).catch(function (e) { if (e && e.code === "account") return M.online.full.problem(e, load); out.textContent = M.words(e); }).finally(function () { b.disabled = false; });
      });
      box.appendChild(b);
    });
    box.appendChild(out);
    return box;
  }
  var DOC_MAX = 3 * 1024 * 1024;
  function docForm(li, row) {
    var old = li.querySelector("form");
    if (old) { old.remove(); return; }
    var f = form("inline-form doc-form"), key = O.newKey(), err = el("small", "err"), picked = null;
    var title = O.field("عنوان المستند", O.input({ maxlength: "200", placeholder: "مثل: صورة الترخيص" }));
    var file = el("input"); file.type = "file"; file.accept = "application/pdf,image/png,image/jpeg,image/webp"; file.hidden = true; file.setAttribute("aria-label", "اختيار ملف");
    var choose = el("button", "sx-btn sx-btn-ghost", "اختيار ملف"); choose.type = "button"; choose.dataset.size = "sm";
    var name = el("span", "sx-li-s", "لم يُختر ملف."), ferr = el("small", "err");
    var go = el("button", "sx-btn sx-btn-primary", "إضافة"); go.type = "submit"; go.dataset.size = "sm";
    var pick = el("div", "doc-pick"); pick.appendChild(choose); pick.appendChild(name); pick.appendChild(file); pick.appendChild(ferr);
    f.appendChild(title.label); f.appendChild(pick); f.appendChild(go); f.appendChild(err);
    choose.addEventListener("click", function () { file.click(); });
    file.addEventListener("change", function () {
      var x = file.files && file.files[0]; file.value = ""; ferr.textContent = "";
      if (!x) return;
      if (x.size > DOC_MAX) { picked = null; name.textContent = "لم يُختر ملف."; ferr.textContent = "الملف أكبر من 3 ميغابايت. أضفه من الموقع (حتى 4 ميغابايت)."; return; }
      picked = x; name.textContent = x.name + " · " + M.ltr(Math.max(1, Math.round(x.size / 1024)) + " KB");
      if (!title.input.value.trim()) title.input.value = x.name.replace(/\.[^.]+$/, "").slice(0, 200);
    });
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      ferr.textContent = "";
      if (!picked) { ferr.textContent = "اختر ملفًا."; return; }
      var r = new FileReader();
      r.onload = function () {
        var b64 = String(r.result).split(",")[1] || "";
        O.submit(f, { idem: key, credential: row.id, title: title.input.value.trim(), file: b64 }, { title: title, file: { err: ferr } }, err, done("أُضيف المستند."), "licencedoc");
      };
      r.onerror = function () { ferr.textContent = "تعذّرت قراءة الملف."; };
      r.readAsDataURL(picked);
    });
    li.appendChild(f);
    title.input.focus();
  }
  function card(row, d) {
    var li = el("li", "sx-li lic-li"), main = el("div", "sx-li-main"), own = row.userId === d.me, can = d.can;
    main.appendChild(el("span", "sx-li-t", row.name));
    main.appendChild(el("span", "sx-li-s", row.legalName + (row.specialty ? " · " + row.specialty : "")));
    var num = el("span", null, row.number); num.dir = "ltr";
    var l3 = el("span", "sx-li-s"); l3.appendChild(num); l3.appendChild(document.createTextNode(" · " + row.authority + (row.country ? " · " + row.country : "") + " · حتى " + row.validUntil + " · " + left(row.daysLeft)));
    main.appendChild(l3);
    if (row.status === "verified" && row.verifiedBy) main.appendChild(el("span", "sx-li-s", "اعتمده: " + row.verifiedBy + (row.verifiedAt ? " · " + O.day(row.verifiedAt) : "")));
    if (row.reviewNote) main.appendChild(el("span", "sx-li-s", "ملاحظة المراجعة: " + row.reviewNote));
    if (row.status === "rejected" && row.rejectReason) main.appendChild(el("span", "sx-li-s lic-bad", "سبب الرفض: " + row.rejectReason));
    if (row.status === "suspended" && row.suspendReason) main.appendChild(el("span", "sx-li-s lic-warn", "سبب الإيقاف: " + row.suspendReason));
    main.appendChild(docList(row));
    if (own && (can.review || can.approve || can.reject || can.suspend)) main.appendChild(el("span", "sx-li-s", "هذا ترخيصك: لا يمكنك اعتماده أو رفضه أو إيقافه."));
    var old = d.rows.filter(function (x) { return x.userId === row.userId && x.supersededAt; });
    if (old.length) main.appendChild(el("span", "sx-li-s", "التاريخ: " + old.map(function (o) { return o.number + " · " + (STATUS[o.status] || o.status) + " · حتى " + o.validUntil; }).join(" | ")));
    li.appendChild(main);
    li.appendChild(chip(STATUS[row.status] || row.status, TONE[row.status]));
    var acts = el("div", "sx-li-acts");
    var reason = function (op, label, msg) {
      return function () { var fields = { reason: O.field("السبب", area(300), true) }; stepForm(li, fields, label, SECTION, function () { return { op: op, credential: row.id, reason: fields.reason.input.value.trim() }; }, done(msg)); };
    };
    if ((row.status === "unverified" || row.status === "rejected") && can.update) {
      acts.appendChild(M.action("تعديل", function () {
        var fields = detailFields(row, d);
        stepForm(li, fields, "حفظ", SECTION, function () { return Object.assign({ op: "credential.save", user: row.userId, credential: row.id }, detailBody(fields)); }, done("حُفظ الترخيص."));
      }, "note"));
      acts.appendChild(M.action("إرسال للمراجعة", function () { O.quick(SECTION, { op: "credential.submit", credential: row.id }, done("أُرسل للمراجعة."), null); }, "send"));
    }
    if (can.upload && !row.supersededAt) acts.appendChild(M.action("إضافة مستند", function () { docForm(li, row); }, "plus"));
    if (row.status === "pending_review" && !own) {
      if (can.review) acts.appendChild(M.action("بدء المراجعة", function () {
        var fields = { note: O.field("ما راجعته (الأصل، المستندات، الجهة)", area(500), true) };
        stepForm(li, fields, "حفظ", SECTION, function () { return { op: "credential.review", credential: row.id, note: fields.note.input.value.trim() }; }, done("سُجّلت المراجعة."));
      }, "assess"));
      if (can.approve) acts.appendChild(M.action("اعتماد", function () {
        var fields = { note: O.field("الملاحظة", area(500), true) };
        stepForm(li, fields, "اعتماد", SECTION, function () { return { op: "credential.approve", credential: row.id, note: fields.note.input.value.trim() }; }, done("اعتُمد الترخيص."));
      }, "check"));
      if (can.reject) acts.appendChild(M.action("رفض", reason("credential.reject", "رفض", "رُفض الترخيص."), "x"));
    }
    if (row.status === "verified" && !own && can.suspend) acts.appendChild(M.action("إيقاف", reason("credential.suspend", "إيقاف", "أُوقف الترخيص."), "warn"));
    if (row.status === "suspended" && !own && can.approve) acts.appendChild(M.action("إعادة", reason("credential.reinstate", "إعادة", "أُعيد الترخيص."), "refresh"));
    if (["verified", "expired", "suspended"].indexOf(row.status) >= 0 && can.create) acts.appendChild(M.action("تجديد", function () {
      var fields = { number: O.field("رقم الترخيص", O.input({ maxlength: "60", dir: "ltr", value: row.number })), authority: O.field("الجهة المصدِرة", O.input({ maxlength: "80", value: row.authority })),
        issued: O.dateFields("تاريخ الإصدار (اختياري)", ""), until: O.dateFields("تاريخ الانتهاء", "") };
      stepForm(li, fields, "تجديد", SECTION, function () { return { op: "credential.renew", credential: row.id, number: fields.number.input.value.trim(), authority: fields.authority.input.value.trim(), issued: fields.issued.value(), until: fields.until.value() }; }, done("سُجّل التجديد، ويلزم مراجعة جديدة."));
    }, "refresh"));
    if (acts.childNodes.length) li.appendChild(acts);
    return li;
  }

  // ---------------------------------------------------------------- emergency exceptions
  function overridesPanel(d, current) {
    var p = O.panel("استثناءات الحالات الطارئة", "alert"), li0 = el("div", "sx-li"), m = el("div", "sx-li-main");
    m.appendChild(el("span", "sx-li-s", "استثناء مسجّل (سبب، مدة حتى 24 ساعة، من منحه) يسمح لطبيب بإجراء واحد دون ترخيص معتمد من المستشفى. يُسجَّل كل استخدام. لا يمنح أحد نفسه استثناءً."));
    li0.appendChild(m);
    var seen = {}, people = d.people.concat(current.map(function (x) { return { id: x.userId, name: x.name }; })).filter(function (x) { if (seen[x.id]) return false; seen[x.id] = true; return true; });
    if (d.can.override && people.length) {
      var g = el("button", "sx-btn sx-btn-ghost", "منح استثناء"); g.type = "button"; g.dataset.size = "sm";
      g.addEventListener("click", function () {
        var fields = { user: O.field("الطبيب", select(people.map(function (x) { return [x.id, x.name]; }), "")), operation: O.field("الإجراء", select(d.ops.map(function (o) { return [o, OPS[o]]; }), d.ops[0])),
          hours: O.field("المدة (ساعات)", O.input({ inputmode: "numeric", dir: "ltr", maxlength: "2", value: "4" })), reason: O.field("السبب", area(300), true) };
        stepForm(li0, fields, "منح", SECTION, function () { return { op: "credential.override", user: fields.user.input.value, operation: fields.operation.input.value, hours: fields.hours.input.value.trim(), reason: fields.reason.input.value.trim() }; }, done("مُنح الاستثناء."));
      });
      li0.appendChild(g);
    }
    var ul = el("ul", "sx-list");
    ul.appendChild(li0);
    d.overrides.forEach(function (o) {
      var li = el("li", "sx-li"), mm = el("div", "sx-li-main");
      mm.appendChild(el("span", "sx-li-t", o.name + " · " + (OPS[o.operation] || o.operation)));
      mm.appendChild(el("span", "sx-li-s", "فعّال حتى " + new Date(o.expiresAt).toLocaleString("ar", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) + " · منحه " + (o.grantedBy || "—") + " · " + o.reason));
      li.appendChild(mm);
      li.appendChild(chip(o.active ? "فعّال" : "منتهٍ", o.active ? "warn" : null));
      if (o.active && d.can.override) {
        var e = el("button", "sx-btn sx-btn-ghost", "إنهاء"); e.type = "button"; e.dataset.size = "sm";
        e.addEventListener("click", function () { var fields = { reason: O.field("السبب", area(300), true) }; stepForm(li, fields, "إنهاء الاستثناء", SECTION, function () { return { op: "credential.overrideend", override: o.id, reason: fields.reason.input.value.trim() }; }, done("انتهى الاستثناء.")); });
        li.appendChild(e);
      }
      ul.appendChild(li);
    });
    if (!d.overrides.length) ul.appendChild(el("li", "sx-empty", "لا استثناءات."));
    p.appendChild(ul);
    return p;
  }
})();
