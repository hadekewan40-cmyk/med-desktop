// Light or dark as the device is set, like the website's "Auto" (html.light / html.dark), and following changes while open.
(function () {
  // The choice made on the welcome page (Auto, Light, Dark) is kept under the website's own key; Auto follows the device.
  var q = window.matchMedia("(prefers-color-scheme: light)");
  function pick() {
    var v = null;
    try { v = localStorage.getItem("med:v1:theme"); } catch { v = null; }
    return v === "light" || v === "dark" ? v : (q.matches ? "light" : "dark");
  }
  function apply() { var t = pick(); document.documentElement.className = t; document.documentElement.style.colorScheme = t; }
  window.MEDTheme = { apply: apply };
  apply();
  if (q.addEventListener) q.addEventListener("change", apply);
  // The page's Content Security Policy refuses style attributes in the markup: the backdrop's offsets are applied from here instead.
  document.addEventListener("DOMContentLoaded", function () {
    Array.prototype.forEach.call(document.querySelectorAll("[data-style]"), function (el) {
      el.getAttribute("data-style").split(";").forEach(function (d) { var kv = d.split(":"); if (kv.length === 2) el.style.setProperty(kv[0].trim(), kv[1].trim()); });
    });
    var dock = document.getElementById("dock-list");
    if (dock) dock.style.height = "64px";
  });
})();
