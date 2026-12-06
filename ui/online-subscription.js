// MED desktop, online section: the hospital's MED subscription, read-only (plan, end date, monthly prices, reported payments and their
// status). Paying and reporting a payment are done on the website: the app itself takes no payments.
(function () {
  "use strict";
  var M = window.MED, O = M && M.online;
  if (!O || !O.addSection) return;
  var $ = function (id) { return document.getElementById(id); };
  var el = M.el;
  var STATUS = { pending: "بانتظار التأكيد", confirmed: "مؤكدة", rejected: "مرفوضة" };
  var TONE = { pending: "accent", confirmed: "ok", rejected: "crit" };

  O.addSection({ id: "subscription", icon: "cash", title: "الاشتراك", sub: "باقة المستشفى وتاريخ انتهائها، الأسعار الشهرية، والدفعات المُبلَّغ عنها وحالتها.", open: function () { open(); } });
  function open() { O.openSection("الإدارة", "الاشتراك والدفع", "باقة المستشفى وتاريخ انتهائها والدفعات المُبلَّغ عنها. الدفع والإبلاغ عن دفعة من الموقع.", load); }
  function load() {
    $("sc-err").hidden = true;
    return O.read("subscription", {}).then(paint).catch(function (e) { O.problem($("sc-err"), e); });
  }
  function chip(text, tone) { return el("span", "chip" + (tone ? " " + tone : ""), text); }
  function num(v) { var x = el("span", null, Number(v).toLocaleString("en", { maximumFractionDigits: 2 })); x.dir = "ltr"; return x; }
  function paint(d) {
    var body = $("sc-body");
    $("sc-tabs").hidden = true; $("sc-sub").hidden = true; $("sc-branch").hidden = true;
    body.textContent = "";
    if (d.ended) body.appendChild(el("p", "warn-box", "انتهت مدة الاشتراك. ادفع من الموقع وسيعود النظام كاملًا فور تأكيد الدفعة."));
    var stats = el("div", "sx-stats sub-stats");
    stats.appendChild(O.tile("الباقة", d.tierName));
    stats.appendChild(O.tile("ساري حتى", d.until ? O.day(d.until) : "بلا تاريخ انتهاء", d.ended ? "crit" : "ok"));
    body.appendChild(stats);
    if (d.access === "read") body.appendChild(el("p", "sx-li-s", "الدفع والإبلاغ عنه لمدير المستشفى فقط."));
    var pp = O.panel("الأسعار الشهرية", "tag"), pu = el("ul", "sx-list");
    d.plans.forEach(function (p) {
      var li = el("li", "sx-li"), m = el("div", "sx-li-main");
      m.appendChild(el("span", "sx-li-t", p.name));
      var pr = el("span", "sx-li-s"), parts = [["usd", "USD"], ["iqd", "IQD"], ["syp", "SYP"]].filter(function (c) { return p[c[0]] != null; });
      if (!parts.length) pr.textContent = "يُحدد السعر عند التواصل";
      if (parts.length) { var ps = el("span", null, parts.map(function (c) { return Number(p[c[0]]).toLocaleString("en", { maximumFractionDigits: 2 }) + " " + c[1]; }).join("  ·  ")); ps.dir = "ltr"; pr.appendChild(ps); }
      m.appendChild(pr);
      li.appendChild(m);
      if (p.tier === d.tier) li.appendChild(chip("باقتك", "accent"));
      pu.appendChild(li);
    });
    pp.appendChild(pu); body.appendChild(pp);
    var hp = O.panel("الدفعات المُبلَّغ عنها", "invoice");
    if (!d.notices.length) { var e = el("ul", "sx-list"); e.appendChild(el("li", "sx-empty", "لا دفعات بعد.")); hp.appendChild(e); }
    else {
      var wrap = el("div", "roster-wrap"), t = el("table", "ledger cd-lines"), hr = el("tr");
      ["تاريخ الدفع", "الطريقة", "المبلغ", "المرجع", "الأشهر", "الحالة"].forEach(function (h) { hr.appendChild(el("th", null, h)); });
      var th = el("thead"); th.appendChild(hr); t.appendChild(th);
      var tb = el("tbody");
      d.notices.forEach(function (n) {
        var tr = el("tr");
        tr.appendChild(el("td", null, O.day(n.paidOn + "T12:00:00Z")));
        tr.appendChild(el("td", null, n.method));
        var a = el("td"); a.appendChild(num(n.amount)); a.appendChild(document.createTextNode(" " + n.currency)); tr.appendChild(a);
        var r = el("td"); var rs = el("span", null, n.reference); rs.dir = "ltr"; r.appendChild(rs); tr.appendChild(r);
        tr.appendChild(el("td", null, String(n.months)));
        var s = el("td"); s.appendChild(chip(STATUS[n.status] || n.status, TONE[n.status])); if (n.note && n.status === "rejected") s.appendChild(el("div", "sx-li-s", n.note)); tr.appendChild(s);
        tb.appendChild(tr);
      });
      t.appendChild(tb); wrap.appendChild(t); hp.appendChild(wrap);
    }
    body.appendChild(hp);
    M.paintIcons(body);
  }
})();
