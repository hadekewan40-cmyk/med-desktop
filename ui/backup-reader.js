// MED desktop: open a hospital backup (.medbak), the same as the website's public/backup-reader.html. Works with no internet: the file
// is read, checked and decrypted on this computer with the webview's own Web Crypto (PBKDF2-SHA256 key, AES-256-GCM with the prefix as
// additional data, gzip lines of JSON). Each table can be saved as CSV or JSON in the Downloads folder (save_export command). Nothing
// from the file is sent anywhere, and nothing is kept after the screen is left.
(function () {
  "use strict";
  var M = window.MED, O = M && M.online;
  if (!O || !O.addSection) return;
  var $ = function (id) { return document.getElementById(id); };
  var el = M.el;
  var LABELS = {
    "registry.patients": "المرضى", "encounter.encounters": "الزيارات", "clinical.notes": "الملاحظات السريرية", "clinical.diagnoses": "التشخيصات",
    "clinical.vitals": "العلامات الحيوية", "clinical.allergies": "الحساسيات", "orders.orders": "الطلبات", "lab.results": "نتائج المختبر",
    "pharmacy.dispenses": "صرف الأدوية", "billing.invoices": "الفواتير", "billing.invoice_lines": "بنود الفواتير", "billing.payments": "الدفعات",
    "scheduling.appointments": "المواعيد", "audit.events": "سجل التدقيق", "identity.staff": "الموظفون", "org.organizations": "المستشفى", "org.branches": "الفروع"
  };
  var data = null;

  O.addSection({ id: "backupreader", icon: "lock", title: "فتح نسخة احتياطية", sub: "افتح ملف ‎.medbak بكلمة السر واحفظ جداوله، دون إنترنت. لا يخرج شيء من هذا الكمبيوتر.", open: function () { data = null; open(); } });
  function open() { O.openSection("الإدارة", "فتح نسخة احتياطية", "يعمل دون إنترنت ودون حساب. اختر ملف النسخة واكتب كلمة السر التي كُتبت عند تنزيلها. يُفك التشفير على هذا الكمبيوتر فقط.", paint); }

  var b64 = function (s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); };
  // One CSV cell: quoted; a leading = + - @ is neutralised so a spreadsheet never runs it as a formula.
  function cell(v) {
    var s = v === null || v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function csv(rows) {
    var cols = [], seen = new Set();
    rows.forEach(function (r) { Object.keys(r).forEach(function (k) { if (!seen.has(k)) { seen.add(k); cols.push(k); } }); });
    var lines = [cols.map(cell).join(",")];
    rows.forEach(function (r) { lines.push(cols.map(function (c) { return cell(r[c]); }).join(",")); });
    return "﻿" + lines.join("\r\n") + "\r\n";
  }
  function saveFile(name, text, out) {
    out.textContent = "";
    return M.call("save_export", { name: name, text: text }).then(function (r) {
      out.appendChild(document.createTextNode("✓ حُفظ في: "));
      var p = el("bdi", null, r.path); p.dir = "ltr"; out.appendChild(p);
      M.say("✓ حُفظ الملف في مجلد التنزيلات.");
    }).catch(function (e) { out.textContent = M.words(e); });
  }

  function decrypt(buf, pw) {
    var magic = new TextDecoder().decode(buf.subarray(0, 6));
    if (magic !== "MEDBAK" || buf.length < 11) return Promise.reject(new Error("not-a-backup"));
    if (buf[6] !== 1) return Promise.reject(new Error("version"));
    var len = new DataView(buf.buffer, buf.byteOffset + 7, 4).getUint32(0);
    if (11 + len > buf.length) return Promise.reject(new Error("not-a-backup"));
    var prefix = buf.subarray(0, 11 + len), header;
    try { header = JSON.parse(new TextDecoder().decode(buf.subarray(11, 11 + len))); } catch (e) { return Promise.reject(new Error("not-a-backup")); }
    if (!header || header.format !== "med-backup" || !header.kdf || header.kdf.name !== "PBKDF2" || !header.cipher || header.cipher.name !== "AES-GCM") return Promise.reject(new Error("not-a-backup"));
    return crypto.subtle.importKey("raw", new TextEncoder().encode(pw.normalize("NFC")), "PBKDF2", false, ["deriveKey"]).then(function (base) {
      return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: b64(header.kdf.salt), iterations: header.kdf.iterations }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    }).then(function (key) {
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(header.cipher.iv), additionalData: prefix, tagLength: 128 }, key, buf.subarray(11 + len)).catch(function () { throw new Error("password"); });
    }).then(function (plain) { return readLines(plain); });
  }
  function readLines(plain) {
    var reader = new Blob([plain]).stream().pipeThrough(new DecompressionStream("gzip")).pipeThrough(new TextDecoderStream()).getReader();
    var tables = new Map(), meta = null, end = null, rest = "", counted = {};
    function line(s) {
      if (!s) return;
      var o = JSON.parse(s);
      if (o.type === "backup") { meta = o; o.tables.forEach(function (t) { tables.set(t, []); }); }
      else if (o.type === "row") { if (!tables.has(o.table)) tables.set(o.table, []); tables.get(o.table).push(o.row); }
      else if (o.type === "table") counted[o.table] = o.rows;
      else if (o.type === "end") end = o;
    }
    function pump() {
      return reader.read().then(function (x) {
        if (x.done) { line(rest); return; }
        rest += x.value;
        var i;
        while ((i = rest.indexOf("\n")) >= 0) { line(rest.slice(0, i)); rest = rest.slice(i + 1); }
        return pump();
      });
    }
    return pump().then(function () {
      if (!meta) throw new Error("not-a-backup");
      var total = 0, whole = !!end;
      tables.forEach(function (rows, t) { total += rows.length; if (counted[t] !== rows.length) whole = false; });
      if (end && end.rows !== total) whole = false;
      return { meta: meta, tables: tables, total: total, whole: whole };
    });
  }

  function paint() {
    var body = $("sc-body");
    body.textContent = "";
    var p = O.panel("الملف وكلمة السر", "lock"), f = O.form("sx-panel-b"), msg = el("p", "sx-li-s"), picked = null;
    var file = el("input"); file.type = "file"; file.accept = ".medbak,application/octet-stream"; file.hidden = true; file.setAttribute("aria-label", "ملف النسخة");
    var choose = el("button", "sx-btn sx-btn-ghost", "اختيار ملف النسخة (‎.medbak)"); choose.type = "button";
    var name = el("span", "sx-li-s", "لم يُختر ملف.");
    var row = el("div", "doc-pick"); row.appendChild(choose); row.appendChild(name); row.appendChild(file);
    var pw = O.field("كلمة السر", O.input({ type: "password", autocomplete: "off" }), true);
    f.appendChild(row); f.appendChild(pw.label);
    var err = O.formRow(f, "افتح النسخة", true);
    f.appendChild(msg);
    choose.addEventListener("click", function () { file.click(); });
    file.addEventListener("change", function () { picked = file.files && file.files[0]; name.textContent = picked ? picked.name : "لم يُختر ملف."; err.textContent = ""; });
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      err.textContent = "";
      if (!picked) { err.textContent = "اختر ملف النسخة أولًا."; return; }
      if (!pw.input.value) { err.textContent = "اكتب كلمة السر."; return; }
      M.busy(f, true); msg.textContent = "جارٍ فتح النسخة… قد يستغرق ذلك دقيقة لنسخة كبيرة.";
      picked.arrayBuffer().then(function (ab) { return decrypt(new Uint8Array(ab), pw.input.value); }).then(function (d) {
        pw.input.value = ""; data = d; msg.textContent = ""; contents(body);
      }).catch(function (e) {
        var m = e && e.message;
        msg.textContent = "";
        err.textContent = m === "password" ? "كلمة السر غير صحيحة، أو أن الملف تغيّر بعد تنزيله."
          : m === "version" ? "هذه النسخة من إصدار أحدث من هذا التطبيق. حدّث التطبيق أو افتحها بأداة الموقع."
          : m === "not-a-backup" ? "هذا الملف ليس نسخة احتياطية من MED."
          : "تعذّر فتح الملف. قد يكون ناقصًا أو تالفًا.";
      }).finally(function () { M.busy(f, false); });
    });
    p.appendChild(f); body.appendChild(p);
    M.paintIcons(body);
  }

  function contents(body) {
    var old = body.querySelector(".br-out"); if (old) old.remove();
    var d = data, p = O.panel("محتوى النسخة", "book"), b = el("div", "sx-panel-b br-out-b");
    p.classList.add("br-out"); p.style.marginTop = "14px";
    var tiles = el("div", "sx-grid sx-stats");
    tiles.appendChild(O.tile("المستشفى", d.meta.hospital || "—"));
    tiles.appendChild(O.tile("الجداول", d.tables.size.toLocaleString("en")));
    tiles.appendChild(O.tile("السجلات", d.total.toLocaleString("en")));
    b.appendChild(tiles);
    var when = new Date(d.meta.createdAt).toLocaleString("ar-SY-u-nu-latn", { timeZone: d.meta.timezone || "UTC", dateStyle: "long", timeStyle: "short" });
    b.appendChild(el("p", "sx-li-s", "تاريخ النسخة: " + when + " (" + M.ltr(d.meta.timezone || "UTC") + ")"));
    b.appendChild(el("p", d.whole ? "ok-note" : "warn-box", d.whole ? "النسخة كاملة ولم تُعدَّل." : "النسخة ناقصة: انقطع تنزيلها قبل نهايته."));
    var out = el("p", "sx-li-s");
    var tools = el("div", "sx-row br-tools");
    var q = O.input({ type: "search", placeholder: "بحث عن جدول، مثل registry.patients" }); q.setAttribute("aria-label", "بحث عن جدول");
    var empty = O.select([["0", "الجداول التي فيها سجلات"], ["1", "كل الجداول"]], "0"); empty.setAttribute("aria-label", "الجداول المعروضة");
    var all = el("button", "sx-btn sx-btn-ghost", "حفظ كل شيء (JSON)"); all.type = "button"; all.dataset.size = "sm";
    all.addEventListener("click", function () {
      var o = { backup: d.meta, tables: {} }; d.tables.forEach(function (rows, t) { o.tables[t] = rows; });
      saveFile("med-backup-" + String(d.meta.createdAt || "").slice(0, 10) + ".json", JSON.stringify(o), out);
    });
    tools.appendChild(q); tools.appendChild(empty); tools.appendChild(all);
    b.appendChild(tools); b.appendChild(out);
    var wrap = el("div", "roster-wrap"), t = el("table", "ledger"), hr = el("tr");
    ["الجدول", "السجلات", "حفظ"].forEach(function (h) { hr.appendChild(el("th", null, h)); });
    var th = el("thead"); th.appendChild(hr); t.appendChild(th);
    var tb = el("tbody"); t.appendChild(tb); wrap.appendChild(t); b.appendChild(wrap);
    function render() {
      var s = q.value.trim().toLowerCase();
      tb.textContent = "";
      d.tables.forEach(function (rows, name) {
        var label = LABELS[name] || "";
        if (s && name.indexOf(s) < 0 && label.indexOf(s) < 0) return;
        if (!rows.length && empty.value !== "1") return;
        var tr = el("tr"), a = el("td"), code = el("bdi", null, name); code.dir = "ltr"; a.appendChild(code);
        if (label) { a.appendChild(document.createTextNode(" ")); a.appendChild(el("span", "sx-li-s", label)); }
        tr.appendChild(a);
        tr.appendChild(el("td", "n", rows.length.toLocaleString("en")));
        var c = el("td"), safe = name.replace(/[^a-z0-9_.]/gi, "_");
        [["csv", "CSV"], ["json", "JSON"]].forEach(function (x) {
          var btn = el("button", "sx-btn sx-btn-ghost", x[1]); btn.type = "button"; btn.dataset.size = "sm"; btn.disabled = !rows.length;
          btn.addEventListener("click", function () { saveFile(safe + "." + x[0], x[0] === "csv" ? csv(rows) : JSON.stringify(rows, null, 1), out); });
          c.appendChild(btn);
        });
        tr.appendChild(c); tb.appendChild(tr);
      });
    }
    q.addEventListener("input", render); empty.addEventListener("change", render);
    render();
    p.appendChild(b); body.appendChild(p);
    M.paintIcons(body);
  }
})();
