// MED desktop, online section: training guides for each job (what to do on the first day, the daily steps, safety rules and a
// first-day checklist), the same as the website's. They hold no hospital data; the list of screens shows only what this hospital uses.
(function () {
  "use strict";
  var M = window.MED, O = M && M.online;
  if (!O || !O.addSection) return;
  var $ = function (id) { return document.getElementById(id); };
  var el = M.el;
  var S = { role: "basics", data: null };

  O.addSection({ id: "training", icon: "book", title: "أدلة التدريب", sub: "دليل قصير لكل عمل: الاستقبال والأطباء والتمريض والصيدلية والمختبر والأشعة والمحاسبة والإدارة.", open: function () { S.role = "basics"; open(); } });
  function open() { O.openSection("عام", "أدلة التدريب", "اقرأ الدليل مع الزميل الجديد، ثم أكملا قائمة التحقق معًا.", load); }
  function load() {
    $("sc-err").hidden = true;
    if (S.data) { paint(); return Promise.resolve(); }
    return O.read("training", {}).then(function (d) { S.data = d; paint(); }).catch(function (e) { O.problem($("sc-err"), e); });
  }
  function paint() {
    var d = S.data, body = $("sc-body");
    $("sc-tabs").textContent = ""; $("sc-tabs").hidden = true; $("sc-branch").hidden = true;
    O.seg($("sc-sub"), d.guides.map(function (g) { return [g.key, g.title]; }), S.role, function (k) { S.role = k; paint(); });
    $("sc-sub").hidden = false;
    body.textContent = "";
    var g = d.guides.find(function (x) { return x.key === S.role; }) || d.guides[0];
    var p = O.panel(g.title, "book"), b = el("div", "sx-panel-b tr-body");
    b.appendChild(el("p", "sx-li-s", g.who + " · نحو " + g.minutes + " دقيقة" + (g.key !== "basics" ? " · يبدأ الجميع بدليل: " + d.guides[0].title : "")));
    if (g.screens.length) {
      b.appendChild(el("h3", "sx-h3", "الشاشات التي ستستخدمها"));
      var sc = el("div", "refs"); g.screens.forEach(function (s) { sc.appendChild(el("span", "ref", s)); }); b.appendChild(sc);
    }
    g.sections.forEach(function (s, i) {
      b.appendChild(el("h3", "sx-h3", (i + 1) + ". " + s.title));
      var ol = el("ol", "tr-steps"); s.steps.forEach(function (x) { ol.appendChild(el("li", null, x)); }); b.appendChild(ol);
    });
    p.appendChild(b);
    body.appendChild(p);
    var two = el("div", "split tr-two");
    var r = O.panel("قواعد تحفظ سلامة المرضى والبيانات", "shield"), ru = el("ul", "tr-steps pad-list");
    g.rules.forEach(function (x) { ru.appendChild(el("li", null, x)); }); r.appendChild(ru);
    var c = O.panel("قائمة التحقق في اليوم الأول", "check"), cb = el("div", "sx-panel-b");
    cb.appendChild(el("p", "sx-li-s", d.checklistHint));
    g.checklist.forEach(function (x) { var i = O.input({ type: "checkbox" }); i.className = ""; var l = el("label", "check-l", x); l.prepend(i); cb.appendChild(l); });
    c.appendChild(cb);
    two.appendChild(r); two.appendChild(c);
    body.appendChild(two);
    M.paintIcons(body);
  }
})();
