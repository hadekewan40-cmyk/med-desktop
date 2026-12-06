// MED desktop, online section: print identity (the hospital's own logo, name, address, colours and paper for everything it prints,
// and a branch's own values where they differ). Administration permissions, so it needs the person's full account. Read and written
// live through /api/sync/v1/online/print with the website's own checks.
(function () {
  "use strict";
  var M = window.MED, O = M && M.online;
  if (!O || !O.addSection) return;
  var $ = function (id) { return document.getElementById(id); };
  var el = M.el;

  var SECTION = "print";
  var S = { b: "", data: null };
  var MODES = { full: "كامل", name: "الاسم فقط", blank: "فارغ" };
  var MODE_HINTS = { full: "الشعار والاسم والعنوان والهاتف.", name: "اسم المستشفى فقط.", blank: "يترك الأعلى فارغًا لتطبع على ورقتكم المطبوعة مسبقًا (الترويسة الجاهزة)." };
  var PAPERS = { a4: "A4", a5: "A5", thermal80: "رول حراري 80 مم", thermal58: "رول حراري 58 مم" };
  var SWATCHES = ["#064e52", "#1f3a8a", "#7c2d12", "#14532d", "#4a1d96", "#9f1239", "#374151", "#000000"];
  var TEXT = [["displayName", "الاسم على الورقة", 120], ["tagline", "شعار نصي أو وصف قصير", 160], ["address", "العنوان", 300], ["phone", "الهاتف", 80, true], ["email", "البريد", 120, true],
    ["website", "الموقع", 120, true], ["regNo", "رقم الترخيص", 80, true], ["footerText", "نص أسفل الورقة", 240]];

  O.addSection({ id: "print", icon: "print", title: "هوية الطباعة", sub: "شعار المستشفى واسمه وعنوانه وألوانه ومقاس الورق على كل ما يطبعه، وقيم خاصة لكل فرع. يحتاج حسابك الكامل.", open: function () { S.b = ""; open(); } });
  function open() { M.online.full.openAdmin("الإدارة", "هوية الطباعة", "كل مستشفى يطبع على ورقته هو: شعاره واسمه وعنوانه وألوانه. لا يظهر شعار النظام ولا اسمه على أي ورقة.", load); }
  function load() {
    $("sc-err").hidden = true;
    O.useFull(SECTION, true);
    return O.read(SECTION, {}).then(function (d) { S.data = d; paint(); }).catch(function (e) { M.online.full.problem(e, load); });
  }
  function choice(box, items, current, pick) {
    box.textContent = "";
    items.forEach(function (it) {
      var b = el("button", "sx-btn " + (it[0] === current ? "sx-btn-primary" : "sx-btn-ghost"), it[1]);
      b.type = "button"; b.dataset.size = "sm"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", it[0] === current ? "true" : "false");
      b.addEventListener("click", function () { pick(it[0]); });
      box.appendChild(b);
    });
  }
  // A PNG/JPEG/WebP within the size limit as is; a larger one is drawn smaller, as the website does.
  function shrink(file, max) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return Promise.resolve(null);
    if (file.size <= max) return Promise.resolve(file);
    return createImageBitmap(file).then(function (bmp) {
      var tries = [];
      [640, 480, 320].forEach(function (side) { [["image/png", undefined], ["image/webp", 0.9], ["image/webp", 0.7]].forEach(function (t) { tries.push([side, t[0], t[1]]); }); });
      var next = function (i) {
        if (i >= tries.length) return Promise.resolve(null);
        var k = Math.min(1, tries[i][0] / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
        c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
        return new Promise(function (res) { c.toBlob(res, tries[i][1], tries[i][2]); }).then(function (b) { return b && b.type === tries[i][1] && b.size <= max ? b : next(i + 1); });
      };
      return next(0);
    });
  }
  function base64(blob) {
    return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(String(r.result).split(",")[1] || ""); }; r.onerror = rej; r.readAsDataURL(blob); });
  }

  function paint() {
    var d = S.data, body = $("sc-body");
    $("sc-tabs").textContent = ""; $("sc-tabs").hidden = true; $("sc-sub").hidden = true;
    O.seg($("sc-branch"), [["", "المستشفى كله"]].concat(d.branches.map(function (b) { return [b.id, b.name]; })), S.b, function (id) { S.b = id; paint(); });
    $("sc-branch").hidden = d.branches.length === 0;
    body.textContent = "";
    var inherit = !!S.b, base = d.profiles.find(function (p) { return p.branchId === null; }) || null;
    var own = d.profiles.find(function (p) { return p.branchId === (S.b || null); }) || null;
    if (inherit) body.appendChild(el("p", "warn-box", "للفرع قيم خاصة به فقط حيث تكتب شيئًا. ما تتركه فارغًا يرث من المستشفى."));
    var v = {
      headerMode: own && own.headerMode ? own.headerMode : (inherit ? "" : "full"), paper: own && own.paper ? own.paper : (inherit ? "" : "a4"), accent: own && own.accent ? own.accent : "",
      logoOp: "keep", logoBlob: null, logoUrl: own ? own.logo : null
    };
    var grid = el("div", "split print-split"), p = O.panel("الإعدادات", "print"), f = O.form("sx-panel-b print-form"), key = O.newKey();
    var pv = O.panel("معاينة", "report"), prev = el("div", "print-prev");
    pv.appendChild(prev);

    // logo
    f.appendChild(el("h3", "sx-h3", "الشعار"));
    var lrow = el("div", "sx-row logo-row"), img = el("span", "logo-box"), file = el("input");
    file.type = "file"; file.accept = "image/png,image/jpeg,image/webp"; file.hidden = true; file.setAttribute("aria-label", "اختيار شعار");
    var choose = el("button", "sx-btn sx-btn-ghost", "اختيار شعار"); choose.type = "button"; choose.dataset.size = "sm";
    var remove = el("button", "sx-btn sx-btn-ghost", "إزالة الشعار"); remove.type = "button"; remove.dataset.size = "sm";
    var lerr = el("small", "err");
    lrow.appendChild(img); lrow.appendChild(choose); lrow.appendChild(remove); lrow.appendChild(file);
    f.appendChild(lrow); f.appendChild(el("p", "sx-li-s", "صورة PNG أو JPEG أو WebP حتى 300 كيلوبايت. نصغّرها تلقائيًا إن لزم.")); f.appendChild(lerr);
    choose.addEventListener("click", function () { file.click(); });
    file.addEventListener("change", function () {
      var picked = file.files && file.files[0];
      file.value = ""; lerr.textContent = "";
      if (!picked) return;
      shrink(picked, d.maxLogo).then(function (b) {
        if (!b) { lerr.textContent = /^image\/(png|jpeg|webp)$/.test(picked.type) ? "الصورة كبيرة جدًا حتى بعد التصغير. جرّب صورة أبسط." : "اختر صورة PNG أو JPEG أو WebP."; return; }
        if (v.logoUrl && v.logoUrl.indexOf("blob:") === 0) URL.revokeObjectURL(v.logoUrl);
        v.logoBlob = b; v.logoOp = "set"; v.logoUrl = URL.createObjectURL(b); refresh();
      }).catch(function () { lerr.textContent = "اختر صورة PNG أو JPEG أو WebP."; });
    });
    remove.addEventListener("click", function () { v.logoBlob = null; v.logoUrl = null; v.logoOp = own && own.logo || v.logoOp === "set" ? "clear" : "keep"; refresh(); });

    // header and paper
    f.appendChild(el("h3", "sx-h3", "رأس الورقة"));
    var modes = el("div", "sx-row choice-row"); modes.setAttribute("role", "radiogroup"); modes.setAttribute("aria-label", "رأس الورقة");
    var modeHint = el("p", "sx-li-s");
    f.appendChild(modes); f.appendChild(modeHint);
    var blank = el("div", "vgrid"), top = O.field("ارتفاع الترويسة (مم)", O.input({ inputmode: "numeric", dir: "ltr", maxlength: "2", value: own && own.blankTopMm != null ? String(own.blankTopMm) : "", placeholder: String(base && base.blankTopMm != null ? base.blankTopMm : 40) })),
      bottom = O.field("هامش الأسفل (مم)", O.input({ inputmode: "numeric", dir: "ltr", maxlength: "2", value: own && own.blankBottomMm != null ? String(own.blankBottomMm) : "", placeholder: String(base && base.blankBottomMm != null ? base.blankBottomMm : 15) }));
    blank.appendChild(top.label); blank.appendChild(bottom.label);
    f.appendChild(blank);

    // name and contact
    f.appendChild(el("h3", "sx-h3", "الاسم والتواصل"));
    var tg = el("div", "vgrid"), text = {};
    TEXT.forEach(function (t) {
      var i = O.input({ maxlength: String(t[2]), value: own ? own[t[0]] || "" : "", placeholder: inherit && base ? base[t[0]] || "" : "" });
      if (t[3]) i.dir = "ltr";
      text[t[0]] = O.field(t[1], i, !t[3]);
      i.addEventListener("input", refresh);
      tg.appendChild(text[t[0]].label);
    });
    f.appendChild(tg);

    // look
    f.appendChild(el("h3", "sx-h3", "الشكل"));
    f.appendChild(el("span", "sx-li-s", "مقاس الورق"));
    var papers = el("div", "sx-row choice-row"); f.appendChild(papers);
    f.appendChild(el("span", "sx-li-s", "لون العناوين"));
    var sw = el("div", "sx-row swatches"); f.appendChild(sw);
    var hex = O.field("لون آخر (6 خانات مثل 0A5C5C)", O.input({ maxlength: "7", dir: "ltr", value: v.accent, placeholder: "#0a5c5c" }));
    hex.input.addEventListener("input", function () { v.accent = hex.input.value.trim(); refresh(); });
    f.appendChild(hex.label);
    f.appendChild(el("p", "sx-li-s", "ملاحظة: تذييل «MED» الصغير مغلق دائمًا ولا يفتحه إلا مالك النظام."));
    var err = d.manage ? O.formRow(f, "حفظ", true) : el("small");
    if (!d.manage) { f.querySelectorAll("input, button").forEach(function (x) { x.disabled = true; }); f.prepend(el("p", "warn-box", "لا تملك صلاحية تعديل هوية الطباعة.")); }

    function eff(k) { var mine = k in text ? text[k].input.value.trim() : ""; return mine || (inherit && base ? base[k] || "" : ""); }
    function refresh() {
      var mode = v.headerMode || (base && base.headerMode) || "full";
      choice(modes, (inherit ? [["", "نفس المستشفى"]] : []).concat(d.modes.map(function (m) { return [m, MODES[m]]; })), v.headerMode, function (m) { v.headerMode = m; refresh(); });
      modeHint.textContent = MODE_HINTS[mode];
      blank.hidden = mode !== "blank";
      choice(papers, (inherit ? [["", "نفس المستشفى"]] : []).concat(d.papers.map(function (x) { return [x, PAPERS[x]]; })), v.paper, function (x) { v.paper = x; refresh(); });
      sw.textContent = "";
      var def = el("button", "sx-btn " + (v.accent === "" ? "sx-btn-primary" : "sx-btn-ghost"), inherit ? "نفس المستشفى" : "الافتراضي"); def.type = "button"; def.dataset.size = "sm";
      def.addEventListener("click", function () { v.accent = ""; hex.input.value = ""; refresh(); });
      sw.appendChild(def);
      SWATCHES.forEach(function (c) {
        var b = el("button", "swatch" + (v.accent.toLowerCase() === c ? " on" : "")); b.type = "button"; b.style.background = c; b.setAttribute("aria-label", c);
        b.addEventListener("click", function () { v.accent = c; hex.input.value = c; refresh(); });
        sw.appendChild(b);
      });
      if (!d.manage) sw.querySelectorAll("button").forEach(function (x) { x.disabled = true; });
      var shown = v.logoOp === "clear" ? null : v.logoUrl || (inherit && v.logoOp === "keep" && !(own && own.logo) && base ? base.logo : null);
      img.textContent = "";
      if (shown) { var im = el("img"); im.src = shown; im.alt = ""; img.appendChild(im); }
      remove.hidden = !shown || (inherit && !(own && own.logo) && v.logoOp === "keep");
      // preview, drawn from what is typed
      var accent = /^#[0-9a-f]{6}$/i.test(v.accent) ? v.accent : (base && base.accent) || "#064e52";
      prev.textContent = "";
      prev.style.setProperty("--pa", accent);
      if (mode === "blank") prev.appendChild(el("div", "pp-blank", "مساحة الترويسة المطبوعة مسبقًا"));
      else {
        var head = el("div", "pp-head");
        if (mode === "full" && shown) { var li = el("img"); li.src = shown; li.alt = ""; head.appendChild(li); }
        var nm = el("div", "pp-name"); nm.appendChild(el("b", null, eff("displayName") || "—"));
        if (mode === "full" && eff("tagline")) nm.appendChild(el("span", null, eff("tagline")));
        head.appendChild(nm); prev.appendChild(head);
        if (mode === "full") { var c = ["address", "phone", "email", "website"].map(function (k) { var x = eff(k); return x && k !== "address" ? M.ltr(x) : x; }).filter(Boolean).join(" · "); if (c) prev.appendChild(el("div", "pp-contact", c)); }
      }
      prev.appendChild(el("div", "pp-title", "مثال: مريض (وهمي)"));
      prev.appendChild(el("div", "pp-lines"));
      if (eff("footerText")) prev.appendChild(el("div", "pp-foot", eff("footerText")));
    }
    refresh();

    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var b = { idem: key, branch: S.b, headerMode: v.headerMode, paper: v.paper, accent: v.accent, blankTop: top.input.value.trim(), blankBottom: bottom.input.value.trim(), logoOp: v.logoOp === "keep" ? "" : v.logoOp };
      Object.keys(text).forEach(function (k) { b[k] = text[k].input.value.trim(); });
      var fields = Object.assign({ accent: hex, logo: { err: lerr } }, text);
      var go = v.logoOp === "set" && v.logoBlob ? base64(v.logoBlob).then(function (x) { b.logo = x; b.logoType = v.logoBlob.type; }) : Promise.resolve();
      go.then(function () { O.submit(f, b, fields, err, function () { M.say("✓ حُفظ. ستظهر الهوية على الأوراق التالية."); load(); }, SECTION); }, function () { lerr.textContent = "تعذّرت قراءة ملف الشعار."; lerr.hidden = false; });
    });
    p.appendChild(f);
    grid.appendChild(p); grid.appendChild(pv);
    body.appendChild(grid);
    M.paintIcons(body);
  }
})();
